#pragma once
// Finds the program behind a command name. Nothing here needs React Native.
#include <windows.h>
#include <winrt/base.h>
#include <algorithm>
#include <filesystem>
#include <fstream>
#include <iterator>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

namespace winrt::SparkProcesses {
/** What to start for a command: a program, and the script to pass it first when the command is one. */
struct CommandProgram { std::filesystem::path program; std::filesystem::path script; };

inline bool HasExtension(std::filesystem::path const &path, std::initializer_list<wchar_t const *> extensions) {
  const auto extension = path.extension().native();
  return std::any_of(extensions.begin(), extensions.end(), [&](auto item) { return !_wcsicmp(extension.c_str(), item); });
}
inline bool IsFile(std::filesystem::path const &path) {
  const auto attributes = GetFileAttributesW(path.c_str());
  return attributes != INVALID_FILE_ATTRIBUTES && !(attributes & FILE_ATTRIBUTE_DIRECTORY);
}

/** The folders of PATH, without relative ones, which would depend on the app's working folder. */
inline std::vector<std::filesystem::path> SearchFolders() {
  std::wstring paths(GetEnvironmentVariableW(L"PATH", nullptr, 0), L'\0');
  paths.resize(paths.empty() ? 0 : GetEnvironmentVariableW(L"PATH", paths.data(), static_cast<DWORD>(paths.size())));
  std::vector<std::filesystem::path> folders;
  for (size_t start = 0; start < paths.size();) {
    const auto end = (std::min)(paths.find(L';', start), paths.size());
    auto folder = paths.substr(start, end - start);
    if (folder.size() >= 2 && folder.front() == L'"' && folder.back() == L'"') folder = folder.substr(1, folder.size() - 2);
    if (std::filesystem::path(folder).is_absolute()) folders.push_back(std::move(folder));
    start = end + 1;
  }
  return folders;
}
inline std::filesystem::path FindProgram(std::wstring const &name, std::vector<std::filesystem::path> const &folders) {
  for (auto const &folder : folders) for (auto const extension : {L"", L".exe", L".com"}) {
    const auto path = folder / (name + extension);
    if (HasExtension(path, {L".exe", L".com"}) && IsFile(path)) return path;
  }
  return {};
}

/** The program that a `.cmd` file of npm, pnpm or Yarn starts, relative to the file. Its folder is `%~dp0` or `%dp0%` there. */
inline std::string_view ShimProgram(std::string_view shim) {
  // The line ends in: "%dp0%\folder\program" %*
  for (auto at = shim.rfind("%*"); at != std::string_view::npos && at; at = shim.rfind("%*", at - 1)) {
    const auto end = shim.find_last_not_of(" \t", at - 1);
    if (end == at - 1 || end == std::string_view::npos || shim[end] != '"' || !end) continue;
    const auto start = shim.rfind('"', end - 1);
    if (start == std::string_view::npos) continue;
    auto program = shim.substr(start + 1, end - start - 1);
    if (!program.starts_with("%~dp0") && !program.starts_with("%dp0%")) continue;
    program.remove_prefix(5);
    if (program.starts_with('\\')) program.remove_prefix(1);
    if (!program.empty() && program.find('%') == std::string_view::npos) return program;
  }
  return {};
}
/**
 * npm installs commands as `.cmd` files. Running one starts the command prompt, which would take parts of an argument for
 * commands. So this reads which program the file starts, and that one is started directly.
 */
inline std::optional<CommandProgram> ProgramOf(std::filesystem::path const &shim, std::vector<std::filesystem::path> const &folders) {
  if (!HasExtension(shim, {L".cmd"})) return std::nullopt;
  std::ifstream file(shim, std::ios::binary);
  std::string text((std::istreambuf_iterator<char>(file)), std::istreambuf_iterator<char>());
  const auto relative = ShimProgram(text);
  if (relative.empty()) return std::nullopt;
  const auto path = (shim.parent_path() / to_hstring(relative).c_str()).lexically_normal();
  if (!IsFile(path)) return std::nullopt;
  if (HasExtension(path, {L".exe"})) return CommandProgram{path, {}};
  if (!HasExtension(path, {L".js", L".cjs", L".mjs"})) return std::nullopt;
  const auto own = shim.parent_path() / L"node.exe", node = IsFile(own) ? own : FindProgram(L"node", folders);
  return node.empty() ? std::nullopt : std::optional(CommandProgram{node, path});
}

/** The path of a command's program, or of the `.cmd` file that a package manager installed for it. Empty when there is none. */
inline std::filesystem::path ResolveCommand(std::wstring const &name) {
  if (name.empty() || name.find_first_of(L"/\\:") != std::wstring::npos) throw hresult_invalid_argument(L"Expected a command name");
  const auto folders = SearchFolders();
  if (const auto program = FindProgram(name, folders); !program.empty()) return program;
  for (auto const &folder : folders) {
    const auto shim = folder / (HasExtension(name, {L".cmd"}) ? name : name + L".cmd");
    if (IsFile(shim) && ProgramOf(shim, folders)) return shim;
  }
  return {};
}
}
