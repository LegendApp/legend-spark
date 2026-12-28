#include "TemporaryFolder.h"
#include "Test.h"
#include <Trash.h>
#include <optional>

#pragma comment(lib, "Ole32.lib")
#pragma comment(lib, "Shell32.lib")

using namespace winrt;
using namespace winrt::SparkFileSystem;

template <class Work> static DWORD Failure(Work work) {
  try { work(); return 0; } catch (hresult_error const &error) { return HRESULT_CODE(error.code()); }
}

int main() {
  TemporaryFolder folder;
  const auto at = [&](std::wstring const &name) { return folder.path / name; };

  EXPECT(Extended(L"C:\\a\\..\\b") == L"\\\\?\\C:\\b" && Extended(L"\\\\server\\share\\a") == L"\\\\?\\UNC\\server\\share\\a" && Extended(L"\\\\?\\C:\\a") == L"\\\\?\\C:\\a");
  EXPECT(Plain(L"\\\\?\\C:\\b") == L"C:\\b" && Plain(L"\\\\?\\UNC\\server\\share") == L"\\\\server\\share" && Plain(L"C:\\b") == L"C:\\b");

  const auto note = at(L"n\u00F6te \u97F3.md");
  EXPECT(Save(note, "one"));
  const auto first = Describe(note);
  EXPECT(first.kind == EntryKind::File && first.size == 3 && !first.identity.empty());
  FILETIME now{};
  GetSystemTimePreciseAsFileTime(&now);
  EXPECT(std::abs(Milliseconds(now) - first.modified) < 60000);

  // The same file after an edit, a rename, a change of case and a move.
  EXPECT(Save(at(L"other.md"), "one") && Describe(at(L"other.md")).identity != first.identity);
  { std::fstream file(note, std::ios::in | std::ios::out | std::ios::binary); file << "edited"; }
  EXPECT(Describe(note).identity == first.identity && Describe(note).size == 6);
  EXPECT(!Rename(note, at(L"renamed.md")) && Describe(at(L"renamed.md")).identity == first.identity);
  EXPECT(!Rename(at(L"renamed.md"), at(L"Renamed.md")) && Describe(at(L"renamed.md")).identity == first.identity);
  fs::create_directory(at(L"inner"));
  EXPECT(!Rename(at(L"Renamed.md"), at(L"inner\\note.md")) && Describe(at(L"inner\\note.md")).identity == first.identity);

  // Another file with the old name is another file, whether it was made new or replaced.
  EXPECT(Save(note, "one") && Describe(note).identity != first.identity);
  const auto before = Describe(note).identity;
  EXPECT(Save(at(L"next"), "two") && !Rename(at(L"next"), note, MOVEFILE_REPLACE_EXISTING) && Describe(note).identity != before);
  EXPECT(Rename(at(L"other.md"), note) == ERROR_ALREADY_EXISTS && fs::remove(at(L"other.md")));

  // Folders and links.
  EXPECT(Describe(at(L"inner")).kind == EntryKind::Folder && Describe(at(L"inner")).identity.empty());
  EXPECT(_wsystem((L"cmd /d /c mklink /J \"" + at(L"junction").native() + L"\" \"" + at(L"inner").native() + L"\" >nul").c_str()) == 0);
  EXPECT(Describe(at(L"junction")).kind == EntryKind::Link && Describe(at(L"junction")).identity.empty());
  EXPECT(Describe(at(L"junction\\note.md")).identity == first.identity);
  EXPECT(Resolved(at(L"junction\\new\\file")) == at(L"inner\\new\\file") && Resolved(at(L"junction")) == at(L"inner"));
  // Needs developer mode, which the machine may not have.
  const bool links = CreateSymbolicLinkW(at(L"link.md").c_str(), at(L"gone.md").c_str(), SYMBOLIC_LINK_FLAG_ALLOW_UNPRIVILEGED_CREATE);
  if (links) EXPECT(Describe(at(L"link.md")).kind == EntryKind::Link && Describe(at(L"link.md")).identity.empty());
  EXPECT(Describe(L"C:\\").kind == EntryKind::Folder);

  // A file that another program locks is still described, and a rename waits until it is free.
  {
    file_handle locked(CreateFileW(note.c_str(), GENERIC_READ | GENERIC_WRITE, 0, nullptr, OPEN_EXISTING, 0, nullptr));
    EXPECT(locked && Describe(note).size == 3);
    EXPECT(Rename(note, at(L"free")) == ERROR_SHARING_VIOLATION);
    std::thread later([&] { Sleep(60); locked.close(); });
    EXPECT(!Rename(note, at(L"free")) && !Rename(at(L"free"), note));
    later.join();
  }
  EXPECT(Failure([&] { Describe(at(L"missing")); }) == ERROR_FILE_NOT_FOUND && Failure([&] { Describe(at(L"missing\\file")); }) == ERROR_PATH_NOT_FOUND);
  if (GetFileAttributesW(L"C:\\pagefile.sys") != INVALID_FILE_ATTRIBUTES || GetLastError() == ERROR_SHARING_VIOLATION) EXPECT(Describe(L"C:\\pagefile.sys").kind == EntryKind::File);

  const auto entries = ListEntries(folder.path);
  const auto kind = [&](std::wstring const &name) -> std::optional<EntryKind> {
    for (auto const &entry : entries) if (entry.name == name) return entry.kind;
    return std::nullopt;
  };
  EXPECT(entries.size() == (links ? 4u : 3u) && kind(note.filename()) == EntryKind::File && kind(L"inner") == EntryKind::Folder && kind(L"junction") == EntryKind::Link);
  EXPECT(Failure([&] { ListEntries(at(L"missing")); }) == ERROR_PATH_NOT_FOUND && Failure([&] { ListEntries(note); }) == ERROR_DIRECTORY);
  fs::create_directory(at(L"empty"));
  EXPECT(ListEntries(at(L"empty")).empty());

  // Longer than 260 characters: what the module asks of the C++ library, and the Recycle Bin.
  auto deep = Extended(folder.path / L"deep");
  while (deep.native().size() < 400) deep /= std::wstring(50, L'd');
  EXPECT(fs::create_directories(deep) && fs::is_directory(deep));
  EXPECT(Save(deep / L"deep.md", "deep") && Describe(deep / L"deep.md").size == 4 && ListEntries(deep).size() == 1);
  EXPECT(Resolved(deep / L"deep.md") == Plain(deep / L"deep.md"));
  fs::copy(Extended(at(L"deep")), Extended(at(L"copy")), fs::copy_options::recursive | fs::copy_options::copy_symlinks);
  EXPECT(Describe(Extended(at(L"copy")) / fs::relative(deep, Extended(at(L"deep"))) / L"deep.md").size == 4);
  EXPECT(fs::remove_all(Extended(at(L"copy"))) > 1 && !fs::exists(at(L"copy")));
  const auto recycled = Failure([&] { Trash(ShellPath(deep / L"deep.md")); });
  std::printf("Recycled a path of %zu characters: %lu\n", deep.native().size() + 8, recycled);
  EXPECT(recycled == 0 && ListEntries(deep).empty());
  EXPECT(fs::remove_all(Extended(at(L"junction"))) == 1 && fs::exists(at(L"inner\\note.md")));
  return spark::Finish();
}
