#pragma once
// Each *.cpp here is one program that fails with a nonzero exit.
#include <cstdio>

namespace spark {
inline int failures = 0, checks = 0;
inline void Expect(bool condition, char const *text, char const *file, int line) {
  ++checks;
  if (condition) return;
  ++failures;
  std::printf("%s:%d: %s\n", file, line, text);
}
#define EXPECT(...) ::spark::Expect(static_cast<bool>(__VA_ARGS__), #__VA_ARGS__, __FILE__, __LINE__)

inline int Finish() {
  std::printf("%d of %d checks passed\n", checks - failures, checks);
  return failures ? 1 : 0;
}
}  // namespace spark
