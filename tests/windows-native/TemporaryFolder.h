#pragma once
#include <Entries.h>
#include <fstream>

namespace winrt::SparkFileSystem {
struct TemporaryFolder {
  fs::path path = fs::canonical(fs::temp_directory_path()) / (L"spark-test-" + std::to_wstring(GetCurrentProcessId()));
  TemporaryFolder() { fs::create_directories(path); }
  ~TemporaryFolder() { std::error_code ignored; fs::remove_all(Extended(path), ignored); }
};
inline bool Save(fs::path const &path, std::string_view text) {
  std::ofstream file(path, std::ios::binary | std::ios::trunc);
  file << text;
  return static_cast<bool>(file.flush());
}
}
