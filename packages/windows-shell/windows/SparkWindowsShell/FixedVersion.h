#pragma once
#include <windows.h>

#include <format>
#include <string>
#include <string_view>
#include <vector>

#pragma comment(lib, "Version.lib")

namespace spark {
/** `HeldPointer`, `TextFields` and `TextLayouts` change function tables that they only know in this version of React Native Windows. */
constexpr std::wstring_view fixedVersion = L"0.83.2";

/** The version of a library this program has loaded, such as "0.83.2". Empty when it is not loaded or has no version. */
inline std::wstring LoadedVersion(wchar_t const *library) {
  const auto module = GetModuleHandleW(library);
  std::wstring path(32768, L'\0');
  if (!module || !GetModuleFileNameW(module, path.data(), static_cast<DWORD>(path.size()))) return {};
  std::vector<BYTE> data(GetFileVersionInfoSizeW(path.c_str(), nullptr));
  VS_FIXEDFILEINFO *info = nullptr;
  UINT length = 0;
  if (data.empty() || !GetFileVersionInfoW(path.c_str(), 0, static_cast<DWORD>(data.size()), data.data()) || !VerQueryValueW(data.data(), L"\\", reinterpret_cast<void **>(&info), &length)) return {};
  return std::format(L"{}.{}.{}", HIWORD(info->dwFileVersionMS), LOWORD(info->dwFileVersionMS), HIWORD(info->dwFileVersionLS));
}

/** Why those three are left out, or an empty text when they are used. A 32-bit program calls these functions in another way. */
inline std::wstring const &WhyNotFixed() {
  static const auto reason = [] {
    const auto version = LoadedVersion(L"Microsoft.ReactNative.dll");
    if (version == fixedVersion && sizeof(void *) == 8) return std::wstring{};
    const auto text = std::format(L"Spark left out its run-time fixes for text fields, for Chinese and Japanese fonts, and for dragging outside a window. They are for 64-bit apps with React Native Windows {}. This app has {}.", fixedVersion, version.empty() ? L"another version" : version);
    OutputDebugStringW((text + L"\n").c_str());
    return text;
  }();
  return reason;
}
}  // namespace spark
