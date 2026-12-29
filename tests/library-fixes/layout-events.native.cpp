#include <cassert>
#include <cstdio>
#include <functional>
#include <memory>
#include <mutex>
#include <unordered_set>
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
struct ViewProps { bool onLayout = true; };
struct ShadowNodeFamily;
struct LayoutableShadowNode {
  virtual ~LayoutableShadowNode() = default;
  LayoutMetrics metrics = EmptyLayoutMetrics;
  std::shared_ptr<ViewProps> props = std::make_shared<ViewProps>();
  std::shared_ptr<ShadowNodeFamily> family = std::make_shared<ShadowNodeFamily>();
  std::vector<std::shared_ptr<LayoutableShadowNode>> children;
  const auto& getChildren() const { return children; }
  auto getLayoutMetrics() const { return metrics; }
  auto getProps() const { return props; }
  auto getFamilyShared() const { return family; }
};
using RootShadowNode = LayoutableShadowNode;
struct ShadowNodeFamily {
  using Shared = std::shared_ptr<const ShadowNodeFamily>;
  using Path = std::vector<std::pair<std::reference_wrapper<const LayoutableShadowNode>, size_t>>;
  Path getAncestors(const LayoutableShadowNode& root) const {
    for (size_t i = 0; i < root.children.size(); ++i) {
      const auto& child = *root.children[i];
      auto path = getAncestors(child);
      if (child.family.get() == this || !path.empty()) {
        path.insert(path.begin(), {std::cref(root), i});
        return path;
      }
    }
    return {};
  }
};

enum class CommitStatus { Succeeded, Failed, Cancelled };
struct CommitOptions {};
using ShadowTreeCommitTransaction = std::function<void()>;
static constexpr int MAX_COMMIT_ATTEMPTS_BEFORE_LOCKING = 3;
struct ReactNativeFeatureFlags {
  static inline bool exhaustion = false;
  static bool preventShadowTreeCommitExhaustion() { return exhaustion; }
};
using Nodes = std::vector<const LayoutableShadowNode*>;
using Pending = std::unordered_set<ShadowNodeFamily::Shared>;
static void rememberLayoutListeners(const Nodes&, Pending&);
static void restoreLayoutListeners(const RootShadowNode&, Nodes&, Pending&);
struct ShadowTree {
  mutable std::recursive_mutex commitMutexRecursive_;
  mutable int failures = 0;
  RootShadowNode root;
  mutable Nodes events;
  bool cancelled = false;
  CommitStatus commit(const ShadowTreeCommitTransaction&, const CommitOptions&) const;
  CommitStatus tryCommitWithLayout(const ShadowTreeCommitTransaction& transaction, const CommitOptions&, Pending& pending) const {
    if (failures-- > 0) {
      rememberLayoutListeners({root.children.at(0).get()}, pending);
      return CommitStatus::Failed;
    }
    if (cancelled) return CommitStatus::Cancelled;
    transaction();
    restoreLayoutListeners(root, events, pending);
    return CommitStatus::Succeeded;
  }
};
#include "Commit.inc"

int main() {
  for (bool exhaustion : {false, true}) {
    ReactNativeFeatureFlags::exhaustion = exhaustion;
    auto row = std::make_shared<LayoutableShadowNode>();
    row->metrics.height = 668;
    ShadowTree tree;
    tree.root.metrics.height = 800;
    tree.root.children = {row};
    tree.failures = 3;
    auto latest = std::make_shared<LayoutableShadowNode>(*row);
    latest->metrics.height = 720;
    tree.commit([&] { tree.root.children = {latest}; }, {});
    assert(tree.events == Nodes{latest.get()});
    tree.events.clear();
    tree.failures = 1;
    tree.commit([&] { tree.root.children.clear(); }, {});
    assert(tree.events.empty());
    tree.root.children = {row};
    tree.failures = 1;
    tree.cancelled = true;
    assert(tree.commit([] {}, {}) == CommitStatus::Cancelled);
    assert(tree.events.empty());

    Pending pending;
    auto unrelated = std::make_shared<LayoutableShadowNode>();
    unrelated->props->onLayout = false;
    rememberLayoutListeners({row.get(), unrelated.get()}, pending);
    assert(pending.size() == 1);
    auto hidden = std::make_shared<LayoutableShadowNode>();
    hidden->metrics = {0, DisplayType::None};
    hidden->children = {row};
    tree.root.children = {hidden, unrelated};
    restoreLayoutListeners(tree.root, tree.events, pending);
    assert(tree.events.empty());
    hidden->metrics = {800};
    tree.events = {row.get()};
    restoreLayoutListeners(tree.root, tree.events, pending);
    assert(tree.events.size() == 1);
  }
  puts("Layout events passed");
}
