#pragma once

#include "HybridFileFinderSpec.hpp"
extern "C" {
#include "fff.h"
}

namespace margelo::nitro::fff {

inline auto checked(FffResult* raw) {
  std::unique_ptr<FffResult, decltype(&fff_free_result)> result(raw, fff_free_result);
  if (!result || !result->success)
    throw std::runtime_error(result && result->error ? result->error : "fff returned no result");
  return result;
}

template <typename T, void (*release)(T*)>
auto take(FffResult* raw) {
  auto ptr = static_cast<T*>(checked(raw)->handle);
  if (!ptr) throw std::runtime_error("fff returned no payload");
  return std::unique_ptr<T, decltype(release)>(ptr, release);
}

SearchResult files(FffResult*);
DirSearchResult directories(FffResult*);
MixedSearchResult mixed(FffResult*);
GrepResult matches(FffResult*);

}  // namespace margelo::nitro::fff
