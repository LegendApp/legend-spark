#pragma once
// Watches everything below one folder. Nothing here needs React Native.
#include "Entries.h"
#include <functional>
#include <thread>

namespace winrt::SparkFileSystem {
/** Says once that something changed when changes come together. The folder may come later, go away and come back, as with the Mac's recursive watch. */
class FolderWatch {
 public:
  /** Changes made after this returns are seen, unless a server takes longer than two seconds to answer. */
  FolderWatch(fs::path const &path, std::function<void()> changed) : path_(path), changed_(std::move(changed)) {
    if (!stop_ || !ready_) throw_last_error();
    thread_ = std::thread([this] { Run(); });
    WaitForSingleObject(ready_.get(), 2000);
  }
  ~FolderWatch() {
    SetEvent(stop_.get());
    // A server that does not answer would hold this up for many seconds.
    while (WaitForSingleObject(thread_.native_handle(), 50) == WAIT_TIMEOUT) CancelSynchronousIo(thread_.native_handle());
    thread_.join();
  }
  FolderWatch(FolderWatch const &) = delete;
  FolderWatch &operator=(FolderWatch const &) = delete;

 private:
  // The first change after a pause is told at once, as on the Mac.
  static constexpr ULONGLONG Latency = 50;
  // How often to look for a folder that is missing.
  static constexpr ULONGLONG Retry = 1000, NetworkRetry = 5000;

  /** Where the folder with this name is now, or nothing when there is none. */
  std::wstring Location() const {
    const auto info = OpenEntry(path_);
    std::wstring value(32768, L'\0');
    value.resize(info ? GetFinalPathNameByHandleW(info.get(), value.data(), static_cast<DWORD>(value.size()), FILE_NAME_NORMALIZED) : 0);
    return value;
  }
  bool OnNetwork() const {
    const auto plain = Plain(path_).native();
    return plain.starts_with(L"\\\\") || GetDriveTypeW(plain.substr(0, 3).c_str()) == DRIVE_REMOTE;
  }

  /** Reads names and contents. A changed attribute, permission or access time is no change. */
  bool Read() {
    overlapped_.hEvent = signal_.get();
    return ReadDirectoryChangesW(folder_.get(), buffer_.data(), static_cast<DWORD>(buffer_.size() * sizeof(DWORD)), TRUE,
      FILE_NOTIFY_CHANGE_FILE_NAME | FILE_NOTIFY_CHANGE_DIR_NAME | FILE_NOTIFY_CHANGE_SIZE | FILE_NOTIFY_CHANGE_LAST_WRITE, nullptr, &overlapped_, nullptr);
  }
  bool Open() {
    folder_.attach(CreateFileW(path_.c_str(), FILE_LIST_DIRECTORY, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OVERLAPPED, nullptr));
    if (folder_ && Read()) { location_ = Location(); return true; }
    folder_.close();
    return false;
  }
  void Close() {
    if (!folder_) return;
    // Windows may write to the buffer until it says that it stopped.
    DWORD bytes = 0;
    if (CancelIoEx(folder_.get(), &overlapped_)) GetOverlappedResult(folder_.get(), &overlapped_, &bytes, TRUE);
    folder_.close();
  }
  /** A folder's own time changes with every file in it, which has its own record. */
  bool Matters(DWORD bytes) const {
    // Windows drops everything when changes come faster than they are read.
    if (!bytes) return true;
    for (auto cursor = reinterpret_cast<std::byte const *>(buffer_.data());;) {
      const auto record = reinterpret_cast<FILE_NOTIFY_INFORMATION const *>(cursor);
      if (record->Action != FILE_ACTION_MODIFIED) return true;
      const auto attributes = GetFileAttributesW((Extended(path_) / std::wstring_view(record->FileName, record->FileNameLength / sizeof(wchar_t))).c_str());
      if (attributes == INVALID_FILE_ATTRIBUTES || !(attributes & FILE_ATTRIBUTE_DIRECTORY)) return true;
      if (!record->NextEntryOffset) return false;
      cursor += record->NextEntryOffset;
    }
  }

  void Run() {
    const auto retry = OnNetwork() ? NetworkRetry : Retry;
    auto watching = Open();
    SetEvent(ready_.get());
    ULONGLONG told = 0, look = GetTickCount64() + retry;
    auto pending = false;
    for (;;) {
      const auto now = GetTickCount64();
      const auto due = (std::min)(pending ? told + Latency : MAXULONGLONG, watching ? MAXULONGLONG : look);
      HANDLE handles[]{stop_.get(), signal_.get()};
      const auto result = WaitForMultipleObjects(watching ? 2 : 1, handles, FALSE, due == MAXULONGLONG ? INFINITE : due <= now ? 0 : static_cast<DWORD>(due - now));
      if (result == WAIT_OBJECT_0) break;
      if (result == WAIT_OBJECT_0 + 1) {
        DWORD bytes = 0;
        const auto read = GetOverlappedResult(folder_.get(), &overlapped_, &bytes, FALSE) || GetLastError() == ERROR_NOTIFY_ENUM_DIR;
        // This follows a folder that is renamed, but its old name is what was asked for.
        const auto here = read && Location() == location_;
        pending = pending || !here || Matters(bytes);
        watching = here && Read();
        if (!watching) { folder_.close(); look = 0; }
      } else if (!watching && look <= GetTickCount64()) {
        watching = Open();
        pending = pending || watching;
        look = GetTickCount64() + retry;
      }
      if (pending && GetTickCount64() >= told + Latency) {
        pending = false;
        told = GetTickCount64();
        changed_();
      }
    }
    Close();
  }

  fs::path const path_;
  std::function<void()> const changed_;
  handle const stop_{CreateEventW(nullptr, TRUE, FALSE, nullptr)}, ready_{CreateEventW(nullptr, TRUE, FALSE, nullptr)}, signal_{CreateEventW(nullptr, FALSE, FALSE, nullptr)};
  file_handle folder_;
  OVERLAPPED overlapped_{};
  std::wstring location_;
  // Aligned for the records Windows writes. Network drives allow no more than 64 KB.
  std::vector<DWORD> buffer_ = std::vector<DWORD>(16384);
  std::thread thread_;
};
}
