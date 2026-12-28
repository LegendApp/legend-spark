#pragma once
#include "NativeModules.h"

#include "ShellJson.h"

#include <commctrl.h>
#include <dwmapi.h>
#include <windowsx.h>

#include <functional>
#include <map>
#include <memory>
#include <optional>
#include <string>
#include <vector>

#include <winrt/Microsoft.ReactNative.Composition.h>
#include <winrt/Microsoft.UI.Composition.h>
#include <winrt/Microsoft.UI.Content.h>
#include <winrt/Microsoft.UI.Input.h>
#include <winrt/Microsoft.UI.Windowing.h>
#include <winrt/Microsoft.UI.interop.h>
#include <winrt/Microsoft.UI.h>
#include <winrt/Windows.Graphics.h>
#include <winrt/Windows.UI.ViewManagement.h>

#pragma comment(lib, "Comctl32.lib")
#pragma comment(lib, "Dwmapi.lib")
#pragma comment(lib, "Gdi32.lib")
#pragma comment(lib, "User32.lib")

namespace winrt::SparkWindowsShell {
namespace React = Microsoft::ReactNative;
namespace Composition = Microsoft::ReactNative::Composition;
namespace Json = Windows::Data::Json;
namespace Windowing = Microsoft::UI::Windowing;

/** Everything here runs on the UI thread, which owns the windows. */
struct Shell {
  React::ReactContext context;
  static Shell &Get() {
    static Shell shell;
    return shell;
  }
  void Emit(std::wstring_view name, React::JSValueObject &&event) const {
    if (context) context.EmitJSEvent(L"RCTDeviceEventEmitter", std::wstring(name), std::move(event));
  }
};

constexpr wchar_t windowProperty[] = L"Spark.Window.";

/** Spark marks each of its windows with a property that has the window's ID in its name. */
inline HWND FindShellWindow(std::string const &id) {
  struct Search { std::wstring name; HWND found; } search{windowProperty + std::wstring(to_hstring(id)), nullptr};
  EnumThreadWindows(GetCurrentThreadId(), [](HWND hwnd, LPARAM param) -> BOOL {
    auto &target = *reinterpret_cast<Search *>(param);
    if (!GetPropW(hwnd, target.name.c_str())) return TRUE;
    target.found = hwnd;
    return FALSE;
  }, reinterpret_cast<LPARAM>(&search));
  return search.found;
}

inline std::string WindowIdOf(HWND hwnd) {
  std::string id;
  // A popup reports the window that owns it.
  for (HWND root = GetAncestor(hwnd, GA_ROOT); root; root = GetWindow(root, GW_OWNER)) {
    EnumPropsExW(root, [](HWND, LPWSTR name, HANDLE, ULONG_PTR param) -> BOOL {
      constexpr size_t length = std::size(windowProperty) - 1;
      if (IS_INTRESOURCE(name) || wcsncmp(name, windowProperty, length) != 0) return TRUE;
      *reinterpret_cast<std::string *>(param) = to_string(name + length);
      return FALSE;
    }, reinterpret_cast<LPARAM>(&id));
    if (!id.empty()) break;
  }
  return id;
}

/** The window with this ID if the user can see and use it, or for no ID the front window that they can. For any thread. */
inline std::string FindUsableWindow(std::string const &wanted) {
  struct Search { std::string const &wanted; std::string found; } search{wanted, {}};
  // From the front to the back.
  EnumWindows([](HWND hwnd, LPARAM param) -> BOOL {
    auto &target = *reinterpret_cast<Search *>(param);
    DWORD process;
    GetWindowThreadProcessId(hwnd, &process);
    if (process != GetCurrentProcessId() || !IsWindowVisible(hwnd) || IsIconic(hwnd) || !IsWindowEnabled(hwnd)) return TRUE;
    // A palette or an overlay is no place for a dialog that did not ask for it.
    if (target.wanted.empty() && (GetWindowLongPtrW(hwnd, GWL_EXSTYLE) & (WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE))) return TRUE;
    const auto id = WindowIdOf(hwnd);
    if (id.empty() || (!target.wanted.empty() && id != target.wanted)) return TRUE;
    target.found = id;
    return FALSE;
  }, reinterpret_cast<LPARAM>(&search));
  return search.found;
}

/** The host notes each window's `appearance` option on it. This one is for any thread. */
inline std::string WindowAppearanceOf(std::string const &id) {
  struct Search { std::wstring name; INT_PTR theme; } search{windowProperty + std::wstring(to_hstring(id)), 0};
  EnumWindows([](HWND hwnd, LPARAM param) -> BOOL {
    auto &target = *reinterpret_cast<Search *>(param);
    DWORD process;
    GetWindowThreadProcessId(hwnd, &process);
    if (process != GetCurrentProcessId() || !GetPropW(hwnd, target.name.c_str())) return TRUE;
    target.theme = reinterpret_cast<INT_PTR>(GetPropW(hwnd, L"Spark.WindowTheme"));
    return FALSE;
  }, reinterpret_cast<LPARAM>(&search));
  return search.theme == 1 ? "light" : search.theme == 2 ? "dark" : "";
}

inline Windowing::AppWindow AppWindowOf(HWND hwnd) { return Windowing::AppWindow::GetFromWindowId(Microsoft::UI::GetWindowIdFromWindow(hwnd)); }
inline double ScaleOf(HWND hwnd) { return GetDpiForWindow(hwnd) / static_cast<double>(USER_DEFAULT_SCREEN_DPI); }

inline Windows::UI::Color ParseColor(hstring const &value, Windows::UI::Color fallback = {}) {
  std::wstring_view text(value);
  if ((text.size() != 7 && text.size() != 9) || text[0] != L'#') return fallback;
  auto rgba = static_cast<uint32_t>(wcstoul(text.data() + 1, nullptr, 16));
  if (text.size() == 7) rgba = (rgba << 8) | 0xff;
  return {static_cast<uint8_t>(rgba), static_cast<uint8_t>(rgba >> 24), static_cast<uint8_t>(rgba >> 16), static_cast<uint8_t>(rgba >> 8)};
}
inline std::string FormatColor(uint8_t r, uint8_t g, uint8_t b) {
  char text[8];
  sprintf_s(text, "#%02x%02x%02x", r, g, b);
  return text;
}
inline Windows::Graphics::RectInt32 PhysicalRect(Json::JsonObject const &rect, double scale) {
  const auto edge = [&](double value) { return static_cast<int32_t>(std::lround(value * scale)); };
  const auto x = rect.GetNamedNumber(L"x"), y = rect.GetNamedNumber(L"y");
  const auto left = edge(x), top = edge(y);
  return {left, top, edge(x + rect.GetNamedNumber(L"width")) - left, edge(y + rect.GetNamedNumber(L"height")) - top};
}
}  // namespace winrt::SparkWindowsShell
