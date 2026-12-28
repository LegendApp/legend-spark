#include <cassert>
#include <cstdio>
#include <functional>
#include <memory>
#include <mutex>
#include <utility>
#include <vector>

#define react_native_assert assert

enum class DisplayType { None, Flex };
struct LayoutMetrics {
  int height;
  DisplayType displayType = DisplayType::Flex;
  bool operator==(const LayoutMetrics&) const = default;
};
static const LayoutMetrics EmptyLayoutMetrics{-1};

struct ShadowNode {
  virtual ~ShadowNode() = default;
  const std::vector<std::shared_ptr<const ShadowNode>>& getChildren() const { return children; }
  std::vector<std::shared_ptr<const ShadowNode>> children;
};
struct LayoutableShadowNode : ShadowNode {
  LayoutMetrics getLayoutMetrics() const { return metrics; }
  LayoutMetrics metrics = EmptyLayoutMetrics;
  // What JavaScript was told last. An emitter skips a frame that it has already sent.
  mutable int reported = -1;
  mutable int events = 0;
};

enum class CommitStatus { Succeeded, Failed, Cancelled };
struct CommitOptions {};
struct ShadowTreeRevision {
  std::shared_ptr<const ShadowNode> rootShadowNode;
  int number;
};
using ShadowTreeCommitTransaction = std::function<void()>;
static constexpr int MAX_COMMIT_ATTEMPTS_BEFORE_LOCKING = 3;
struct ReactNativeFeatureFlags {
  static inline bool exhaustion = false;
  static bool preventShadowTreeCommitExhaustion() { return exhaustion; }
};

struct ShadowTree {
  CommitStatus commit(const ShadowTreeCommitTransaction&, const CommitOptions&) const;
  // Lays out the nodes, and then fails while another thread was faster. Only changed nodes are affected, as in Yoga.
  CommitStatus tryCommit(const ShadowTreeCommitTransaction& transaction, const CommitOptions&) const {
    std::vector<const LayoutableShadowNode*> affected;
    for (auto* node : {list.get(), hidden.get()}) {
      if (node->metrics.height != height) { node->metrics.height = height; affected.push_back(node); }
    }
    transaction();
    if (failures-- > 0) return CommitStatus::Failed;
    if (cancelled) return CommitStatus::Cancelled;
    number++;
    emitLayoutEvents(affected);
    return CommitStatus::Succeeded;
  }
  ShadowTreeRevision getCurrentRevision() const { return {root, number}; }
  void emitLayoutEvents(std::vector<const LayoutableShadowNode*>& nodes) const {
    for (const auto* node : nodes) {
      if (node->reported != node->metrics.height) { node->reported = node->metrics.height; node->events++; }
    }
    if (afterEmit) std::exchange(afterEmit, nullptr)();
  }

  std::shared_ptr<LayoutableShadowNode> list = std::make_shared<LayoutableShadowNode>(), hidden = std::make_shared<LayoutableShadowNode>(),
    insideHidden = std::make_shared<LayoutableShadowNode>(), unlaid = std::make_shared<LayoutableShadowNode>();
  std::shared_ptr<ShadowNode> root = std::make_shared<ShadowNode>();
  mutable std::recursive_mutex commitMutexRecursive_;
  mutable std::function<void()> afterEmit;
  mutable int failures = 0, number = 0;
  int height = 0;
  bool cancelled = false;

  ShadowTree() {
    hidden->metrics.displayType = DisplayType::None;
    insideHidden->metrics.height = 5;
    hidden->children = {insideHidden};
    // A piece of text has no frame of its own.
    root->children = {std::make_shared<ShadowNode>(), list, hidden, unlaid};
    commit([] {}, {});
  }
};

#include "Commit.inc"

static int failed = 0;
static void expect(bool passed, const char* what) {
  if (!passed) { printf("FAIL %s\n", what); failed = 1; }
}

int main() {
  for (bool exhaustion : {false, true}) {
    ReactNativeFeatureFlags::exhaustion = exhaustion;
    for (int failures : {0, 1, 3}) {
      ShadowTree tree;
      expect(tree.list->reported == 0, "the first frame is reported");
      tree.height = 720;
      tree.failures = failures;
      expect(tree.commit([] {}, {}) == CommitStatus::Succeeded, "the commit succeeds");
      expect(tree.list->reported == 720, "a list learns its new height after the commit was tried again");
      expect(tree.list->events == 2, "the new height is reported once");
      expect(tree.insideHidden->events == 0, "nothing inside a hidden view is reported");
      expect(tree.unlaid->events == 0, "a view without a frame is not reported");
    }

    // Another thread commits a newer height while the events of a second attempt go out.
    ShadowTree tree;
    tree.height = 668;
    tree.failures = 1;
    tree.afterEmit = [&] {
      tree.afterEmit = [&] { tree.list->metrics.height = 720; tree.number++; };
    };
    tree.commit([] {}, {});
    expect(tree.list->reported == 720, "the newest height is reported last");

    ShadowTree stopped;
    stopped.height = 720;
    stopped.failures = 1;
    stopped.cancelled = true;
    expect(stopped.commit([] {}, {}) == CommitStatus::Cancelled, "a commit can be cancelled");
    expect(stopped.list->reported == 0, "a cancelled commit reports nothing");
  }
  if (!failed) puts("Layout events passed");
  return failed;
}
