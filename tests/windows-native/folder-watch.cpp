#include "TemporaryFolder.h"
#include "Test.h"
#include <FolderWatch.h>
#include <atomic>
#include <memory>

using namespace winrt;
using namespace winrt::SparkFileSystem;

template <class Check> static bool Eventually(Check check) {
  for (const auto end = GetTickCount64() + 6000; GetTickCount64() < end; Sleep(10)) if (check()) return true;
  return false;
}

int main() {
  TemporaryFolder folder;
  std::atomic<int> changes = 0;
  /** Lets what is already on its way arrive. */
  const auto settle = [&] { Sleep(200); return changes.exchange(0); };
  const auto root = folder.path / L"Projekt \u97F3", file = root / L"a" / L"b" / L"file.txt";
  fs::create_directories(file.parent_path());
  const auto count = [&] { ++changes; };
  auto watch = std::make_unique<FolderWatch>(root, count);
  EXPECT(settle() == 0);

  EXPECT(Save(file, "one") && Eventually([&] { return changes > 0; }));
  settle();
  EXPECT(Save(file, "three") && Eventually([&] { return changes > 0; }));
  settle();
  EXPECT(!Rename(file, root / L"moved.txt") && Eventually([&] { return changes > 0; }));
  settle();

  // Neither attributes nor anything beside the folder is a change.
  SetFileAttributesW((root / L"moved.txt").c_str(), FILE_ATTRIBUTE_HIDDEN);
  SetFileAttributesW((root / L"moved.txt").c_str(), FILE_ATTRIBUTE_NORMAL);
  Save(folder.path / L"beside.txt", "x");
  fs::create_directories(folder.path / L"beside" / L"below");
  EXPECT(settle() == 0);

  // Many changes together are told a few times, and none after them is lost.
  std::vector<std::thread> writers;
  const auto started = GetTickCount64();
  for (int thread = 0; thread < 8; ++thread) writers.emplace_back([&, thread] {
    for (int i = 0; i < 500; ++i) Save(root / (std::wstring(80, L'n') + std::to_wstring(thread * 1000 + i)), "x");
  });
  for (auto &writer : writers) writer.join();
  const auto told = settle();
  EXPECT(told > 0 && told <= static_cast<int>((GetTickCount64() - started) / 50 + 1));
  EXPECT(Save(root / L"after", "x") && Eventually([&] { return changes > 0; }));
  settle();

  // A folder that is renamed, removed or made again.
  EXPECT(!Rename(root, folder.path / L"renamed"));
  Save(folder.path / L"renamed" / L"elsewhere", "x");
  EXPECT(Eventually([&] { return changes > 0; }));
  settle();
  Save(folder.path / L"renamed" / L"elsewhere", "y");
  EXPECT(settle() == 0);
  fs::create_directories(root);
  EXPECT(Eventually([&] { return changes > 0; }));
  settle();
  EXPECT(Save(root / L"again", "x") && Eventually([&] { return changes > 0; }));
  settle();
  std::error_code error;
  EXPECT(fs::remove_all(root, error) == 2 && Eventually([&] { return changes > 0; }));
  settle();

  // A folder that is not there yet, and no change after the watch has ended.
  watch = std::make_unique<FolderWatch>(root / L"later", count);
  EXPECT(settle() == 0);
  fs::create_directories(root / L"later");
  EXPECT(Eventually([&] { return changes > 0; }));
  watch.reset();
  settle();
  Save(root / L"later" / L"file", "x");
  EXPECT(settle() == 0);

  // A change right after the constructor returns is seen, every time.
  for (int i = 0; i < 20; ++i) {
    const auto place = folder.path / (L"ready-" + std::to_wstring(i));
    fs::create_directory(place);
    changes = 0;
    FolderWatch ready(place, count);
    Save(place / L"now", "x");
    EXPECT(Eventually([&] { return changes > 0; }));
  }

  auto deep = Extended(root);
  while (deep.native().size() < 400) deep /= std::wstring(50, L'd');
  fs::create_directories(deep);
  changes = 0;
  {
    FolderWatch below(root, count), at(deep, count);
    Save(deep / L"file", "x");
    EXPECT(Eventually([&] { return changes > 1; }));
  }

  // A server that never answers holds up neither the start for long nor the end. These addresses are kept free for examples.
  const auto start = GetTickCount64();
  { FolderWatch dead(L"\\\\198.51.100." + std::to_wstring(1 + GetTickCount64() / 100 % 250) + L"\\share", count); }
  const auto took = GetTickCount64() - start;
  std::printf("The server that never answers took %llu ms\n", took);
  EXPECT(took < 4000);
  return spark::Finish();
}
