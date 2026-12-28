#pragma once
#include "AppIcon.h"
#include "FixedVersion.h"
#include "HeldPointer.h"
#include "NativeMenu.h"
#include "SystemTheme.h"
#include "TextFields.h"
#include "TextLayouts.h"

namespace winrt::SparkWindowsShell {
/** `src/native/NativeSparkWindowsShell.ts` describes each method. */
REACT_MODULE(SparkWindowsShell)
struct SparkWindowsShell {
  React::ReactContext context;

  REACT_INIT(Initialize)
  void Initialize(React::ReactContext const &value) noexcept {
    context = value;
    context.UIDispatcher().Post([context = value] {
      try {
        // A reload keeps the windows and starts the rest again.
        Shell::Get().context = context;
        NativeMenu::CloseCurrent();
        Keyboard::Get().Start();
        if (spark::WhyNotFixed().empty()) {
          spark::TextFields::Fix();
          spark::TextLayouts::Fix();
        }
        static SystemTheme theme;
        theme.Start();
      } catch (...) { OutputDebugStringW(L"SparkWindowsShell did not start\n"); }
    });
  }

  REACT_SYNC_METHOD(getMissingFixes)
  std::string getMissingFixes() noexcept { return to_string(spark::WhyNotFixed()); }

  REACT_SYNC_METHOD(getTheme)
  std::string getTheme() noexcept { return SystemTheme::Describe(); }

  REACT_SYNC_METHOD(getWindowAppearance)
  std::string getWindowAppearance(std::string windowId) noexcept { return WindowAppearanceOf(windowId); }

  REACT_SYNC_METHOD(getWindowChrome)
  std::string getWindowChrome(std::string windowId) noexcept { return WindowChrome::ChromeOf(windowId); }

  REACT_SYNC_METHOD(findUsableWindow)
  std::string findUsableWindow(std::string windowId) noexcept { return FindUsableWindow(windowId); }

  REACT_SYNC_METHOD(getModifiers)
  int getModifiers() noexcept { return static_cast<int>(Keyboard::PressedModifiers()); }

  REACT_SYNC_METHOD(getKeyCharacters)
  std::string getKeyCharacters(std::string code) noexcept {
    const auto [plain, shifted] = Keyboard::Get().CharactersOf(code);
    Json::JsonArray characters;
    for (auto const &character : {plain, shifted}) characters.Append(Json::JsonValue::CreateStringValue(character));
    return to_string(characters.Stringify());
  }

  REACT_METHOD(getAppIcon)
  void getAppIcon(double size, React::ReactPromise<std::string> promise) noexcept {
    OnWindows(promise, [=] { promise.Resolve(AppIcon(static_cast<int>(size))); });
  }

  REACT_METHOD(configureTitleBar)
  void configureTitleBar(std::string windowId, std::string options, React::ReactPromise<std::string> promise) noexcept {
    OnWindows(promise, [=] { promise.Resolve(WindowChrome::Configure(windowId, spark::json::Object(options))); });
  }
  REACT_METHOD(edit)
  void edit(std::string command, React::ReactPromise<void> promise) noexcept {
    OnWindows(promise, [=] { Keyboard::SendEdit(command); promise.Resolve(); });
  }
  REACT_METHOD(monitorKeyboard)
  void monitorKeyboard(bool enabled, React::ReactPromise<void> promise) noexcept {
    OnWindows(promise, [=] { Keyboard::Get().Monitor(enabled); promise.Resolve(); });
  }
  REACT_METHOD(setKeyRules)
  void setKeyRules(std::string owner, std::string rules, bool capture, React::ReactPromise<void> promise) noexcept {
    OnWindows(promise, [=] { Keyboard::Get().SetRules(owner, spark::json::Array(rules), capture); promise.Resolve(); });
  }
  REACT_METHOD(setKeyFocus)
  void setKeyFocus(std::string windowId, std::string focus) noexcept {
    context.UIDispatcher().Post([=] { Keyboard::Get().SetFocus(windowId, focus); });
  }
  REACT_METHOD(setAccessKeys)
  void setAccessKeys(std::string windowId, std::string letters, React::ReactPromise<void> promise) noexcept {
    OnWindows(promise, [=] { Keyboard::Get().SetAccessKeys(windowId, std::wstring(to_hstring(letters))); promise.Resolve(); });
  }
  REACT_METHOD(showMenu)
  void showMenu(std::string request, React::ReactPromise<std::string> promise) noexcept {
    OnWindows(promise, [=] { NativeMenu::Show(spark::json::Object(request), [promise](std::string const &result) { promise.Resolve(result); }); });
  }

  REACT_METHOD(addListener)
  void addListener(std::string) noexcept {}
  REACT_METHOD(removeListeners)
  void removeListeners(double) noexcept {}

 private:
  /** Windows, menus and the keyboard belong to the UI thread. */
  template <typename Promise, typename Work>
  void OnWindows(Promise const &promise, Work work) noexcept {
    context.UIDispatcher().Post([promise, work = std::move(work)] {
      try { work(); }
      catch (hresult_error const &error) {
        const auto code = error.code() == HRESULT_FROM_WIN32(ERROR_NOT_FOUND) ? "E_NOT_FOUND" : error.code() == HRESULT_FROM_WIN32(ERROR_BUSY) ? "E_BUSY" : "E_NATIVE";
        promise.Reject(React::ReactError{code, to_string(error.message())});
      }
      catch (std::exception const &error) { promise.Reject(React::ReactError{"E_NATIVE", error.what()}); }
    });
  }
};
}  // namespace winrt::SparkWindowsShell
