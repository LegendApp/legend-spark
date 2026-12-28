#pragma once
// What the Mac's lstat and folder listings say about files. Nothing here needs React Native.
#include <windows.h>
#include <winioctl.h>
#include <winrt/base.h>
#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <string>
#include <string_view>
#include <vector>

namespace winrt::SparkFileSystem {
namespace fs = std::filesystem;

/** Lifts the 260 character limit, whatever the app's manifest and Windows allow. Windows leaves such a path as it is, so "." and ".." go first. */
inline fs::path Extended(fs::path const &path) {
  const auto &text = path.native();
  if (text.starts_with(L"\\\\?\\")) return path;
  const auto normal = path.lexically_normal().native();
  return normal.starts_with(L"\\\\") ? L"\\\\?\\UNC\\" + normal.substr(2) : L"\\\\?\\" + normal;
}
/** The ordinary form of a path, for people and for the shell. */
inline fs::path Plain(fs::path const &path) {
  const auto &text = path.native();
  if (text.starts_with(L"\\\\?\\UNC\\")) return L"\\\\" + text.substr(8);
  return text.starts_with(L"\\\\?\\") ? fs::path(text.substr(4)) : path;
}
/** The shell takes no "\\?\", so a longer path is given in its short form, where the drive has one. */
inline fs::path ShellPath(fs::path const &path) {
  const auto plain = Plain(path);
  if (plain.native().size() < MAX_PATH) return plain;
  std::wstring value(32768, L'\0');
  value.resize(GetShortPathNameW(Extended(path).c_str(), value.data(), static_cast<DWORD>(value.size())));
  return value.empty() ? plain : Plain(value);
}

enum class EntryKind { File, Folder, Link };
struct Entry { std::wstring name; EntryKind kind; };
struct EntryInfo {
  EntryKind kind = EntryKind::File;
  uint64_t size = 0;
  /** Milliseconds since 1970, with fractions. */
  double modified = 0;
  /** Names the file itself and stays the same when it is renamed. Only files have one, and only on drives that offer it. */
  std::string identity;
};

inline double Milliseconds(FILETIME const &time) {
  return static_cast<double>((static_cast<uint64_t>(time.dwHighDateTime) << 32) | time.dwLowDateTime) / 10000.0 - 11644473600000.0;
}
inline file_handle OpenEntry(fs::path const &path, DWORD flags = 0) {
  return file_handle(CreateFileW(path.c_str(), FILE_READ_ATTRIBUTES, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS | flags, nullptr));
}

/** The drive's serial number and the file's number on it. */
inline std::string Identity(HANDLE file, BY_HANDLE_FILE_INFORMATION const &info) {
  char text[80];
  FILE_ID_INFO id{};
  if (GetFileInformationByHandleEx(file, FileIdInfo, &id, sizeof(id))) {
    uint64_t parts[2];
    static_assert(sizeof(parts) == sizeof(id.FileId));
    memcpy(parts, &id.FileId, sizeof(parts));
    // All zeros and all ones both mean that the drive has no numbers.
    if ((!parts[0] && !parts[1]) || (!~parts[0] && !~parts[1])) return {};
    sprintf_s(text, "%llx:%016llx%016llx", id.VolumeSerialNumber, parts[1], parts[0]);
    return text;
  }
  const auto index = (static_cast<uint64_t>(info.nFileIndexHigh) << 32) | info.nFileIndexLow;
  if (!index || !~index) return {};
  // USB sticks and some network drives use a number again for another file, so the time it was made has to match too.
  sprintf_s(text, "%lx:%llx:%lx%08lx", info.dwVolumeSerialNumber, index, info.ftCreationTime.dwHighDateTime, info.ftCreationTime.dwLowDateTime);
  return text;
}

/** Whether a folder is a drive mounted there. Windows marks it like a junction, but nothing else leads to its files. */
inline bool IsMountedDrive(fs::path const &path) {
  const auto folder = OpenEntry(path, FILE_FLAG_OPEN_REPARSE_POINT);
  // The tag, two lengths and four offsets of 2 bytes come before the target.
  constexpr DWORD header = 16;
  alignas(8) std::byte buffer[MAXIMUM_REPARSE_DATA_BUFFER_SIZE];
  DWORD size = 0;
  if (!folder || !DeviceIoControl(folder.get(), FSCTL_GET_REPARSE_POINT, nullptr, 0, buffer, sizeof(buffer), &size, nullptr) || size < header) return false;
  USHORT offset = 0, length = 0;
  memcpy(&offset, buffer + 8, sizeof(offset));
  memcpy(&length, buffer + 10, sizeof(length));
  if (header + offset + length > size) return false;
  return std::wstring_view(reinterpret_cast<wchar_t const *>(buffer + header + offset), length / sizeof(wchar_t)).starts_with(L"\\??\\Volume{");
}
/** Junctions count as links, so nothing that walks folders goes around in circles. Cloud files are ordinary files. */
inline EntryKind KindOf(DWORD attributes, DWORD tag, fs::path const &path) {
  if (attributes & FILE_ATTRIBUTE_REPARSE_POINT) {
    constexpr DWORD linuxLink = 0xA000001D;
    if (tag == IO_REPARSE_TAG_SYMLINK || tag == linuxLink || (tag == IO_REPARSE_TAG_MOUNT_POINT && !IsMountedDrive(path))) return EntryKind::Link;
  }
  return attributes & FILE_ATTRIBUTE_DIRECTORY ? EntryKind::Folder : EntryKind::File;
}

/** Describes a link itself, also one whose target is gone. */
inline EntryInfo Describe(fs::path const &path) {
  EntryInfo result;
  const auto fill = [&](auto const &data, DWORD tag) {
    result.kind = KindOf(data.dwFileAttributes, tag, path);
    result.size = result.kind == EntryKind::File ? (static_cast<uint64_t>(data.nFileSizeHigh) << 32) | data.nFileSizeLow : 0;
    result.modified = Milliseconds(data.ftLastWriteTime);
  };
  if (const auto file = OpenEntry(path, FILE_FLAG_OPEN_REPARSE_POINT)) {
    BY_HANDLE_FILE_INFORMATION data{};
    FILE_ATTRIBUTE_TAG_INFO tag{};
    if (!GetFileInformationByHandle(file.get(), &data)) throw_last_error();
    GetFileInformationByHandleEx(file.get(), FileAttributeTagInfo, &tag, sizeof(tag));
    fill(data, tag.ReparseTag);
    if (result.kind == EntryKind::File) result.identity = Identity(file.get(), data);
    return result;
  }
  const auto error = GetLastError();
  // Its folder still describes a file that cannot be opened, such as pagefile.sys.
  WIN32_FIND_DATAW data{};
  const auto search = (error == ERROR_SHARING_VIOLATION || error == ERROR_ACCESS_DENIED) && Plain(path).native().find_first_of(L"*?") == std::wstring::npos
    ? FindFirstFileW(path.c_str(), &data) : INVALID_HANDLE_VALUE;
  if (search == INVALID_HANDLE_VALUE) throw_hresult(HRESULT_FROM_WIN32(error));
  FindClose(search);
  fill(data, data.dwReserved0);
  return result;
}

/** Everything in a folder with its kind, from one listing. */
inline std::vector<Entry> ListEntries(fs::path const &folder) {
  std::vector<Entry> entries;
  WIN32_FIND_DATAW data{};
  const auto search = FindFirstFileExW((Extended(folder) / L"*").c_str(), FindExInfoBasic, &data, FindExSearchNameMatch, nullptr, FIND_FIRST_EX_LARGE_FETCH);
  if (search == INVALID_HANDLE_VALUE) {
    const auto error = GetLastError();
    // An empty drive has no entries at all, not even its own.
    if (error != ERROR_FILE_NOT_FOUND || Describe(folder).kind != EntryKind::Folder) throw_hresult(HRESULT_FROM_WIN32(error));
    return entries;
  }
  try {
    do {
      const std::wstring_view name = data.cFileName;
      if (name != L"." && name != L"..") entries.push_back({std::wstring(name), KindOf(data.dwFileAttributes, data.dwReserved0, folder / name)});
    } while (FindNextFileW(search, &data));
  } catch (...) { FindClose(search); throw; }
  const auto error = GetLastError();
  FindClose(search);
  if (error != ERROR_NO_MORE_FILES) throw_hresult(HRESULT_FROM_WIN32(error));
  return entries;
}

/** The real location of a path whose last parts may not exist yet, with links followed. */
inline fs::path Resolved(fs::path const &path) {
  const auto plain = Plain(path);
  fs::path missing;
  for (auto current = plain;; current = current.parent_path()) {
    if (const auto file = OpenEntry(Extended(current))) {
      std::wstring real(32768, L'\0');
      real.resize(GetFinalPathNameByHandleW(file.get(), real.data(), static_cast<DWORD>(real.size()), FILE_NAME_NORMALIZED));
      if (real.empty()) return plain;
      return missing.empty() ? Plain(real) : Plain(real) / missing;
    }
    if (current == current.parent_path()) return plain;
    missing = missing.empty() ? current.filename() : current.filename() / missing;
  }
}

/** Renames a file or folder. A virus scanner or a reader can hold one for a moment, so this tries for a third of a second. Returns a Windows error, or zero. */
inline DWORD Rename(fs::path const &from, fs::path const &to, DWORD flags = 0) {
  for (int attempt = 0;; ++attempt) {
    if (MoveFileExW(from.c_str(), to.c_str(), flags | MOVEFILE_WRITE_THROUGH)) return 0;
    const auto error = GetLastError();
    if (attempt == 6 || (error != ERROR_SHARING_VIOLATION && error != ERROR_ACCESS_DENIED && error != ERROR_LOCK_VIOLATION)) return error;
    Sleep(5u << attempt);
  }
}
}
