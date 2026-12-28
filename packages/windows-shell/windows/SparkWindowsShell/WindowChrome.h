#pragma once
#include "FillClient.h"
#include "ShellCommon.h"

#include <mutex>

namespace winrt::SparkWindowsShell {
/**
 * Extends an app's content into its title bar and keeps the system's caption buttons, so snap layouts, the system menu and
 * dragging stay Windows' own.
 */
class WindowChrome {
 public:
  /** `options` is `TitleBarOptions` in `src/native/shell.ts`. Returns its `WindowState`. */
  static std::string Configure(std::string const &id, Json::JsonObject const &options) {
    const auto hwnd = Require(id);
    const auto window = AppWindowOf(hwnd);
    if (const auto chrome = options.GetNamedString(L"chrome", L""); !chrome.empty()) {
      const std::scoped_lock lock(mutex_);
      chromes_[id] = to_string(chrome);
    }
    // First, because content that reaches into the title bar uncovers it, and without Mica clear is black.
    SetBackdrop(hwnd, options.GetNamedString(L"backdrop", L"none"), options.GetNamedBoolean(L"dark", false));
    if (!GetPropW(hwnd, extendedProperty)) {
      SetPropW(hwnd, extendedProperty, reinterpret_cast<HANDLE>(1));
      SetWindowSubclass(hwnd, Procedure, subclassId, 0);
      // The app's menus are in the title bar from now on.
      if (GetMenu(hwnd)) SetMenu(hwnd, nullptr);
      window.TitleBar().ExtendsContentIntoTitleBar(true);
      spark::FillClient(hwnd);
      ShowBackdrop(hwnd, true);  // A title bar without a frame of its own takes the frame that Mica needs with it.
    }
    auto bar = window.TitleBar();
    bar.PreferredHeightOption(options.GetNamedNumber(L"height", 48) > 32 ? Windowing::TitleBarHeightOption::Tall : Windowing::TitleBarHeightOption::Standard);
    const Windows::UI::Color clear{0, 0, 0, 0};
    const auto foreground = ParseColor(options.GetNamedString(L"foreground", L"")), inactive = ParseColor(options.GetNamedString(L"inactiveForeground", L""));
    const auto hover = ParseColor(options.GetNamedString(L"hover", L"")), pressed = ParseColor(options.GetNamedString(L"pressed", L""));
    bar.BackgroundColor(clear);
    bar.InactiveBackgroundColor(clear);
    bar.ButtonBackgroundColor(clear);
    bar.ButtonInactiveBackgroundColor(clear);
    bar.ButtonForegroundColor(foreground);
    bar.ButtonInactiveForegroundColor(inactive);
    bar.ButtonHoverForegroundColor(ParseColor(options.GetNamedString(L"hoverForeground", L""), foreground));
    bar.ButtonHoverBackgroundColor(hover);
    bar.ButtonPressedForegroundColor(ParseColor(options.GetNamedString(L"hoverForeground", L""), foreground));
    bar.ButtonPressedBackgroundColor(pressed);

    const auto scale = ScaleOf(hwnd);
    std::vector<Windows::Graphics::RectInt32> interactive;
    if (options.HasKey(L"passthrough")) for (auto const &rect : options.GetNamedArray(L"passthrough")) interactive.push_back(PhysicalRect(rect.GetObject(), scale));
    auto input = Microsoft::UI::Input::InputNonClientPointerSource::GetForWindowId(window.Id());
    if (interactive.empty()) input.ClearRegionRects(Microsoft::UI::Input::NonClientRegionKind::Passthrough);
    else input.SetRegionRects(Microsoft::UI::Input::NonClientRegionKind::Passthrough, interactive);
    return Describe(hwnd);
  }

  /**
   * The `chrome` that `Configure` got last for this window, or what `desktop.config.json` says about the main window. Empty for
   * a window with the system's title bar. For any thread.
   */
  static std::string ChromeOf(std::string const &id) {
    {
      const std::scoped_lock lock(mutex_);
      if (const auto found = chromes_.find(id); found != chromes_.end()) return found->second;
    }
    if (id != "main") return {};
    std::wstring config(GetEnvironmentVariableW(L"SPARK_WINDOW_CONFIG", nullptr, 0), L'\0');
    config.resize(GetEnvironmentVariableW(L"SPARK_WINDOW_CONFIG", config.data(), static_cast<DWORD>(config.size())));
    Json::JsonObject window;
    if (!Json::JsonObject::TryParse(config, window) || !window.HasKey(L"windows")) return {};
    const auto chrome = window.GetNamedObject(L"windows");
    if (window.HasKey(L"backgroundColor")) chrome.SetNamedValue(L"backgroundColor", window.GetNamedValue(L"backgroundColor"));
    return to_string(chrome.Stringify());
  }

  static HWND Require(std::string const &id) {
    const auto hwnd = FindShellWindow(id);
    if (!hwnd) throw hresult_error(HRESULT_FROM_WIN32(ERROR_NOT_FOUND), L"Window not found");
    return hwnd;
  }

 private:
  static constexpr wchar_t extendedProperty[] = L"Spark.TitleBar";
  static constexpr wchar_t clearProperty[] = L"Spark.Clear";
  /** Twice the kind of backdrop, plus one when dark. */
  static constexpr wchar_t backdropProperty[] = L"Spark.Backdrop";
  static constexpr UINT_PTR subclassId = 0x5357;
  // Below 0xC000, where the numbers that Windows hands out to programs start.
  static constexpr UINT frameChanged = WM_APP + 0x3357, closeChosen = WM_APP + 0x3358;
  static constexpr DWORD backdropAttribute = 38;  // DWMWA_SYSTEMBACKDROP_TYPE
  static inline std::mutex mutex_;
  static inline std::map<std::string, std::string> chromes_;

  static std::string Describe(HWND hwnd) {
    const auto window = AppWindowOf(hwnd);
    const auto bar = window.TitleBar();
    const auto scale = ScaleOf(hwnd);
    const bool fullscreen = window.Presenter().Kind() == Windowing::AppWindowPresenterKind::FullScreen;
    Json::JsonObject result;
    const auto number = [&](wchar_t const *name, double value) { result.SetNamedValue(name, Json::JsonValue::CreateNumberValue(value)); };
    const auto boolean = [&](wchar_t const *name, bool value) { result.SetNamedValue(name, Json::JsonValue::CreateBooleanValue(value)); };
    number(L"left", fullscreen ? 0 : bar.LeftInset() / scale);
    number(L"right", fullscreen ? 0 : bar.RightInset() / scale);
    number(L"height", fullscreen ? 0 : bar.Height() / scale);
    number(L"scale", scale);
    WINDOWPLACEMENT placement{sizeof(placement)};
    // A minimized window that will come back maximized counts, so that it is remembered as one.
    boolean(L"maximized", IsZoomed(hwnd) || (IsIconic(hwnd) && GetWindowPlacement(hwnd, &placement) && (placement.flags & WPF_RESTORETOMAXIMIZED)));
    result.SetNamedValue(L"title", Json::JsonValue::CreateStringValue(window.Title()));
    boolean(L"fullscreen", fullscreen);
    boolean(L"active", GetForegroundWindow() == hwnd);
    return to_string(result.Stringify());
  }

  static void SetBackdrop(HWND hwnd, hstring const &kind, bool dark) {
    const int type = kind == L"mica" ? 2 : 1;  // DWMSBT_MAINWINDOW : DWMSBT_NONE
    const bool changes = GetPropW(hwnd, clearProperty) && HasMica(hwnd) != (type == 2);
    SetPropW(hwnd, backdropProperty, reinterpret_cast<HANDLE>(static_cast<INT_PTR>(type * 2 + dark)));
    // At once, because what is behind the content shows until React draws the window's color, and without Mica clear is black.
    if (changes) RedrawWindow(hwnd, nullptr, nullptr, RDW_INVALIDATE | RDW_ERASE | RDW_ERASENOW);
    // Mica shows where the window draws nothing. `Procedure` clears what is behind the content.
    const bool clears = type == 2 && !GetPropW(hwnd, clearProperty);
    if (clears) SetPropW(hwnd, clearProperty, reinterpret_cast<HANDLE>(1));
    ShowBackdrop(hwnd, clears);
  }
  static bool HasMica(HWND hwnd) { return reinterpret_cast<INT_PTR>(GetPropW(hwnd, backdropProperty)) / 2 == 2; }
  static void ShowBackdrop(HWND hwnd, bool extend) {
    const auto backdrop = static_cast<int>(reinterpret_cast<INT_PTR>(GetPropW(hwnd, backdropProperty)));
    if (!backdrop) return;
    const int type = backdrop / 2;
    const BOOL dark = backdrop % 2;
    if (extend && GetPropW(hwnd, clearProperty)) {
      const MARGINS everywhere{-1, -1, -1, -1};
      DwmExtendFrameIntoClientArea(hwnd, &everywhere);
      InvalidateRect(hwnd, nullptr, TRUE);
    }
    DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, &dark, sizeof(dark));
    DwmSetWindowAttribute(hwnd, backdropAttribute, &type, sizeof(type));
  }

  static void Changed(HWND hwnd) {
    const auto id = WindowIdOf(hwnd);
    if (!id.empty()) Shell::Get().Emit(L"sparkWindowsFrame", {{"windowId", id}, {"state", Describe(hwnd)}});
  }

  static LRESULT CALLBACK Procedure(HWND hwnd, UINT message, WPARAM wParam, LPARAM lParam, UINT_PTR, DWORD_PTR) {
    if (message == WM_ERASEBKGND && HasMica(hwnd)) {
      RECT client;
      GetClientRect(hwnd, &client);
      // Inside an extended frame, black without alpha is clear.
      FillRect(reinterpret_cast<HDC>(wParam), &client, static_cast<HBRUSH>(GetStockObject(BLACK_BRUSH)));
      return 1;
    }
    // Alt+F4 arrives inside the content's key event, which must end before its window is gone.
    if (message == WM_SYSCOMMAND && (wParam & 0xfff0) == SC_CLOSE) { PostMessageW(hwnd, closeChosen, wParam, lParam); return 0; }
    if (message == closeChosen) message = WM_SYSCOMMAND;
    // Before the host's own procedure removes the window's ID.
    if (message == WM_DESTROY) { const std::scoped_lock lock(mutex_); chromes_.erase(WindowIdOf(hwnd)); }
    const auto result = DefSubclassProc(hwnd, message, wParam, lParam);
    switch (message) {
      case WM_NCDESTROY: RemoveWindowSubclass(hwnd, Procedure, subclassId); break;
      // Full screen removes the frame after it sets the size, and only then says that it is full screen.
      case WM_WINDOWPOSCHANGED: if (reinterpret_cast<WINDOWPOS const *>(lParam)->flags & SWP_FRAMECHANGED) PostMessageW(hwnd, frameChanged, 0, 0); break;
      case frameChanged: try { spark::FillClient(hwnd); Changed(hwnd); } catch (...) {} break;
      case WM_SIZE:
      case WM_ACTIVATE:
      case WM_DPICHANGED: try { Changed(hwnd); } catch (...) {} break;
      // Windows' window manager started again, as after a graphics driver update, and forgot the window's frame and backdrop.
      case WM_DWMCOMPOSITIONCHANGED: ShowBackdrop(hwnd, true); break;
      case WM_SYSCOLORCHANGE: Shell::Get().Emit(L"sparkWindowsTheme", {}); break;
      case WM_SETTINGCHANGE: if (wParam == SPI_SETHIGHCONTRAST || wParam == SPI_SETCLIENTAREAANIMATION) Shell::Get().Emit(L"sparkWindowsTheme", {}); break;
    }
    return result;
  }
};
}  // namespace winrt::SparkWindowsShell
