#include "HybridFffFactory.hpp"

#include <cmath>
#include <mutex>
#include <queue>
#include <unordered_map>

#include "Results.hpp"

namespace margelo::nitro::fff {
namespace {

using namespace std;
using Handle = unique_ptr<void, decltype(&fff_destroy)>;
using Callback = function<void(const vector<WatchEvent>&)>;
template <typename T>
using Async = shared_ptr<Promise<T>>;

template <typename T = uint32_t>
T integer(double value) {
  if (!isfinite(value) || trunc(value) != value || value < numeric_limits<T>::lowest() ||
      value > min(static_cast<double>(numeric_limits<T>::max()), 9007199254740991.0))
    throw invalid_argument("fff expected an integer in range");
  return static_cast<T>(value);
}

uint32_t number(optional<double> value) { return integer(value.value_or(0)); }

const char* str(const string& s) {
  if (s.find('\0') != string::npos) throw invalid_argument("fff strings cannot contain NUL");
  return s.c_str();
}

const char* nullable(const optional<string>& s) { return s ? str(*s) : nullptr; }

string join(const vector<string>& values) {
  string joined;
  for (const auto& value : values) {
    if (value.empty() || value.find('\n') != string::npos)
      throw invalid_argument("Expected non-empty single-line patterns");
    if (!joined.empty()) joined += '\n';
    joined += value;
  }
  return joined;
}

string stringResult(FffResult* raw) { return take<char, fff_free_string>(raw).get(); }

// Only the worker accesses the handle. Rust delivers watch batches on its own threads.
struct Worker {
  mutex listenersMutex;
  unordered_map<uint64_t, Callback> listeners;
  Handle handle;

  explicit Worker(Handle instance) : handle(std::move(instance)) {}

  static void deliver(uint64_t id, FffWatchEventBatch* batch, void* user) noexcept {
    unique_ptr<FffWatchEventBatch, decltype(&fff_free_watch_events)> owned(batch, fff_free_watch_events);
    try {
      auto& self = *static_cast<Worker*>(user);
      Callback callback;
      {
        lock_guard lock(self.listenersMutex);
        auto it = self.listeners.find(id);
        if (it == self.listeners.end()) return;
        callback = it->second;
      }
      vector<WatchEvent> events;
      events.reserve(batch->count);
      for (uint32_t i = 0; i < batch->count; ++i) {
        auto& event = events.emplace_back();
        event.path = batch->events[i].path;
        event.kind = static_cast<WatchEventKind>(batch->events[i].kind);
        if (auto from = fff_watch_events_get_from_path(batch, i)) event.from = from;
      }
      callback(events);
    } catch (...) {
      // A torn-down JS dispatcher must not unwind into Rust.
    }
  }
};

struct Queue : enable_shared_from_this<Queue> {
  Worker worker;
  mutex gate;
  queue<function<void(Worker&)>> tasks;
  atomic<uint64_t> generation{0};
  Async<void> closing;

  explicit Queue(Handle instance) : worker(std::move(instance)) {}

  // The front task stays queued while running, so only one drain can be scheduled.
  void push(function<void(Worker&)> task) {
    tasks.push(std::move(task));
    if (tasks.size() != 1) return;
    ThreadPool::shared().run([self = shared_from_this()] {
      unique_lock lock(self->gate);
      while (!self->tasks.empty()) {
        auto next = std::move(self->tasks.front());
        lock.unlock();
        next(self->worker);
        lock.lock();
        self->tasks.pop();
      }
    });
  }

  template <typename F>
  auto submit(F fn, bool search = false) {
    using T = invoke_result_t<F, Worker&>;
    auto promise = Promise<T>::create();
    lock_guard lock(gate);
    if (closing) {
      promise->reject(make_exception_ptr(runtime_error("FileFinder is closed")));
      return promise;
    }
    push([this, fn = std::move(fn), promise, search, version = generation.load()](Worker& worker) {
      try {
        auto check = [&] {
          if (search && generation != version) throw runtime_error("Search cancelled");
        };
        check();
        if constexpr (is_void_v<T>) {
          fn(worker);
          promise->resolve();
        } else {
          auto result = fn(worker);
          check();
          promise->resolve(std::move(result));
        }
      } catch (...) {
        promise->reject(current_exception());
      }
    });
    return promise;
  }

  Async<void> close() {
    lock_guard lock(gate);
    if (!closing) {
      closing = Promise<void>::create();
      ++generation;
      push([done = closing](Worker& worker) {
        worker.handle.reset();  // fff_destroy joins watch callbacks before returning.
        worker.listeners.clear();
        done->resolve();
      });
    }
    return closing;
  }
};

class Finder final : public HybridFileFinderSpec {
  shared_ptr<Queue> queue_;

  template <typename F>
  auto run(F fn, bool search = false) {
    return queue_->submit([fn = std::move(fn)](Worker& worker) { return fn(worker.handle.get()); }, search);
  }

 public:
  explicit Finder(Handle handle) : HybridObject(TAG), queue_(make_shared<Queue>(std::move(handle))) {}
  ~Finder() override { dispose(); }
  void dispose() override { queue_->close(); }
  Async<void> close() override { return queue_->close(); }
  void cancelSearches() override { ++queue_->generation; }

  Async<SearchResult> fileSearch(const string& q, const optional<SearchOptions>& options) override {
    return run(
        [q, o = options.value_or(SearchOptions{})](void* h) {
          return files(fff_search(h, str(q), nullable(o.currentFile), number(o.maxThreads), number(o.pageIndex),
                                  number(o.pageSize), integer<int32_t>(o.comboBoostMultiplier.value_or(0)),
                                  number(o.minComboCount)));
        },
        true);
  }

  Async<SearchResult> glob(const string& q, const optional<GlobOptions>& options) override {
    return run(
        [q, o = options.value_or(GlobOptions{})](void* h) {
          return files(fff_glob(h, str(q), nullable(o.currentFile), number(o.maxThreads), number(o.pageIndex),
                                number(o.pageSize)));
        },
        true);
  }

  Async<DirSearchResult> directorySearch(const string& q, const optional<DirSearchOptions>& options) override {
    return run(
        [q, o = options.value_or(DirSearchOptions{})](void* h) {
          return directories(fff_search_directories(h, str(q), nullable(o.currentFile), number(o.maxThreads),
                                                    number(o.pageIndex), number(o.pageSize)));
        },
        true);
  }

  Async<MixedSearchResult> mixedSearch(const string& q, const optional<SearchOptions>& options) override {
    return run(
        [q, o = options.value_or(SearchOptions{})](void* h) {
          return mixed(fff_search_mixed(
              h, str(q), nullable(o.currentFile), number(o.maxThreads), number(o.pageIndex), number(o.pageSize),
              integer<int32_t>(o.comboBoostMultiplier.value_or(0)), number(o.minComboCount)));
        },
        true);
  }

  Async<GrepResult> grep(const string& q, const optional<GrepOptions>& options) override {
    return run(
        [q, o = options.value_or(GrepOptions{})](void* h) {
          return matches(
              fff_live_grep_ex(h, str(q), static_cast<uint8_t>(o.mode.value_or(GrepMode::PLAIN)),
                               integer<uint64_t>(o.maxFileSize.value_or(0)), number(o.maxMatchesPerFile),
                               o.smartCase.value_or(true), number(o.cursor), number(o.pageSize),
                               integer<uint64_t>(o.timeBudgetMs.value_or(0)), o.enforceTimeBudget.value_or(false),
                               number(o.beforeContext), number(o.afterContext),
                               static_cast<uint8_t>(o.classifyDefinitions.value_or(DefinitionMode::OFF))));
        },
        true);
  }

  Async<GrepResult> multiGrep(const MultiGrepOptions& o) override {
    return run(
        [o](void* h) {
          if (o.patterns.empty()) throw invalid_argument("multiGrep requires patterns");
          return matches(fff_multi_grep_ex(
              h, str(join(o.patterns)), nullable(o.constraints), integer<uint64_t>(o.maxFileSize.value_or(0)),
              number(o.maxMatchesPerFile), o.smartCase.value_or(true), number(o.cursor), number(o.pageSize),
              integer<uint64_t>(o.timeBudgetMs.value_or(0)), o.enforceTimeBudget.value_or(false),
              number(o.beforeContext), number(o.afterContext),
              static_cast<uint8_t>(o.classifyDefinitions.value_or(DefinitionMode::OFF))));
        },
        true);
  }

  Async<void> scanFiles() override {
    return run([](void* h) { checked(fff_scan_files(h)); });
  }
  Async<bool> isScanning() override { return run(fff_is_scanning); }
  Async<string> getBasePath() override {
    return run([](void* h) { return stringResult(fff_get_base_path(h)); });
  }
  Async<ScanProgress> getScanProgress() override {
    return run([](void* h) {
      auto p = take<FffScanProgress, fff_free_scan_progress>(fff_get_scan_progress(h));
      return ScanProgress(p->scanned_files_count, p->is_scanning, p->is_watcher_ready, p->is_warmup_complete);
    });
  }
  Async<bool> waitForScan(optional<double> timeout) override { return wait(fff_wait_for_scan, timeout); }
  Async<bool> waitForIndexReady(optional<double> timeout) override {
    return wait(fff_wait_for_indexing_complete, timeout);
  }
  Async<bool> waitForWatcher(optional<double> timeout) override { return wait(fff_wait_for_watcher, timeout); }
  Async<bool> wait(FffResult* (*fn)(void*, uint64_t), optional<double> timeout) {
    return run([=](void* h) { return checked(fn(h, integer(timeout.value_or(5000))))->int_value != 0; });
  }
  Async<void> reindex(const string& path) override {
    return run([path](void* h) { checked(fff_restart_index(h, str(path))); });
  }
  Async<double> refreshGitStatus() override {
    return run([](void* h) -> double { return checked(fff_refresh_git_status(h))->int_value; });
  }
  Async<bool> trackQuery(const string& q, const string& path) override {
    return run([q, path](void* h) { return checked(fff_track_query(h, str(q), str(path)))->int_value != 0; });
  }
  Async<optional<string>> getHistoricalQuery(double offset) override {
    return run([offset](void* h) -> optional<string> {
      auto result = checked(fff_get_historical_query(h, integer<uint64_t>(offset)));
      unique_ptr<char, decltype(&fff_free_string)> query(static_cast<char*>(result->handle), fff_free_string);
      if (!query) return {};
      return query.get();
    });
  }

  Async<double> watch(const Callback& callback, const optional<string>& pattern,
                      const optional<WatchOptions>& options) override {
    return queue_->submit([callback, pattern, options](Worker& w) -> double {
      vector<const char*> ignore;
      if (options && options->ignore)
        for (const auto& path : *options->ignore) ignore.push_back(str(path));
      auto h = w.handle.get();
      checked(fff_set_watch_callback(h, Worker::deliver, &w));
      lock_guard lock(w.listenersMutex);
      auto id = checked(fff_watch_args(h, nullable(pattern), ignore.data(), static_cast<uint32_t>(ignore.size())))->int_value;
      w.listeners.emplace(id, callback);
      return id;
    });
  }
  Async<void> unwatch(double id) override {
    return queue_->submit([id](Worker& w) {
      auto key = integer<uint64_t>(id);
      checked(fff_unwatch(w.handle.get(), key));
      lock_guard lock(w.listenersMutex);
      w.listeners.erase(key);
    });
  }
  Async<string> healthCheck(const optional<string>& path) override {
    return run([path](void* h) { return stringResult(fff_health_check(h, nullable(path))); });
  }
  Async<string> listLayers() override {
    return run([](void* h) { return stringResult(fff_layer_list(h)); });
  }
  Async<double> layerFileCount(double layer) override {
    return run([layer](void* h) -> double {
      return checked(fff_layer_file_count(h, integer<uint8_t>(layer)))->int_value;
    });
  }
  Async<double> saveLayer(double layer, const string& path) override {
    return run([layer, path](void* h) -> double {
      return checked(fff_layer_save(h, integer<uint8_t>(layer), str(path)))->int_value;
    });
  }
  Async<double> mapLayer(const string& path) override {
    return run([path](void* h) -> double { return checked(fff_layer_map(h, str(path)))->int_value; });
  }
  Async<double> loadLayer(const string& path) override {
    return run([path](void* h) -> double { return checked(fff_layer_load(h, str(path)))->int_value; });
  }
  Async<double> loadBase(const string& path) override {
    return run([path](void* h) -> double { return checked(fff_base_load(h, str(path)))->int_value; });
  }
};

using Instance = shared_ptr<HybridFileFinderSpec>;
Instance finder(FffResult* raw, bool waitForScan) {
  auto handle = take<void, fff_destroy>(raw);
  if (waitForScan && !checked(fff_wait_for_scan(handle.get(), 120'000))->int_value)
    throw runtime_error("fff initial scan timed out after 120 seconds");
  return make_shared<Finder>(std::move(handle));
}

}  // namespace

Async<Instance> HybridFffFactory::create(const InitOptions& o) {
  return Promise<Instance>::async([o] {
    FffCreateOptions options{};
    options.version = FFF_CREATE_OPTIONS_VERSION;
    options.base_path = str(o.basePath);
    options.frecency_db_path = nullable(o.frecencyDbPath);
    options.history_db_path = nullable(o.historyDbPath);
    options.enable_mmap_cache = !o.disableMmapCache.value_or(false);
    options.enable_content_indexing = !o.disableContentIndexing.value_or(!options.enable_mmap_cache);
    options.watch = !o.disableWatch.value_or(false);
    options.ai_mode = o.aiMode.value_or(false);
    options.cache_budget_max_files = integer<uint64_t>(o.cacheBudgetMaxFiles.value_or(0));
    options.cache_budget_max_bytes = integer<uint64_t>(o.cacheBudgetMaxBytes.value_or(0));
    options.cache_budget_max_file_size = integer<uint64_t>(o.cacheBudgetMaxFileSize.value_or(0));
    options.enable_fs_root_scanning = o.enableFsRootScanning.value_or(false);
    options.enable_home_dir_scanning = o.enableHomeDirScanning.value_or(false);
    options.follow_symlinks = o.followSymlinks.value_or(false);
    return finder(fff_create_instance_with(&options), o.waitForScan.value_or(true));
  });
}

Async<Instance> HybridFffFactory::openMapped(const string& base, const string& path) {
  return Promise<Instance>::async([base, path] { return finder(fff_open_mapped_index(str(base), str(path)), false); });
}

Async<string> HybridFffFactory::healthCheckStatic(const optional<string>& path) {
  return Promise<string>::async([path] { return stringResult(fff_health_check(nullptr, nullable(path))); });
}

}  // namespace margelo::nitro::fff
