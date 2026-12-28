#pragma once
#include "KeyCharacters.h"
#include "KeyMatch.h"
#include "ShellCommon.h"

#include <atomic>

namespace winrt::SparkWindowsShell {
namespace keys = spark::keys;

/** Marks the keys `SendEdit` presses, which are for the focused control and never a command. */
constexpr ULONG_PTR ownInput = 0x5357;

/**
 * Sees every key before the control that has the keyboard. The keys that are commands go to JavaScript instead of the
 * control. JavaScript declares them ahead, because it cannot answer in time.
 */
class Keyboard {
 public:
  static Keyboard &Get() {
    static Keyboard keyboard;
    return keyboard;
  }
  void Start() {
    owners_.clear();
    accessKeys_.clear();
    focus_.clear();
    monitoring_ = altAlone_ = false;
    thread_ = GetCurrentThreadId();
    if (!hook_) hook_ = SetWindowsHookExW(WH_GETMESSAGE, Hook, nullptr, GetCurrentThreadId());
    if (!hook_) throw_last_error();
  }
  void Monitor(bool enabled) { monitoring_ = enabled; }
  void SetRules(std::string const &owner, Json::JsonArray const &values, bool capture) {
    if (!values.Size() && !capture) { owners_.erase(owner); return; }
    Owner next{{}, {}, capture};
    for (auto const &value : values) {
      const auto item = value.GetObject();
      keys::Rule rule{std::wstring(item.GetNamedString(L"key")), static_cast<uint32_t>(item.GetNamedNumber(L"modifiers")), spark::json::Flag(item, L"allowExtraModifiers")};
      const auto windowIds = spark::json::Texts(item, L"windowIds");
      rule.inEveryWindow = !windowIds;
      rule.windowIds = windowIds.value_or(std::vector<std::string>{});
      rule.excludedWindowIds = spark::json::Texts(item, L"excludedWindowIds").value_or(std::vector<std::string>{});
      if (spark::json::Flag(item, L"beforeText")) next.beforeText.push_back(rule);
      next.rules.push_back(std::move(rule));
    }
    owners_.insert_or_assign(owner, std::move(next));
  }
  void SetAccessKeys(std::string const &windowId, std::wstring letters) { accessKeys_.insert_or_assign(windowId, std::move(letters)); }
  void SetFocus(std::string const &windowId, std::string const &name) { focus_.insert_or_assign(windowId, keys::FocusNamed(name)); }
  /** Clicks on the content are no messages of the window, so `HeldPointer` tells of those. */
  void Clicked() {
    altAlone_ = false;
    clicked_ = true;
    keyTime_ = 0;
  }
  /** Whether what gets the focus now gets it because of a key. The mouse gives the focus before its press is known here. */
  bool MovesFocus() const {
    const auto held = [](int button) { return GetAsyncKeyState(button) < 0; };
    return GetTickCount64() - keyTime_ < 1000 && !held(VK_LBUTTON) && !held(VK_RBUTTON) && !held(VK_MBUTTON);
  }
  /** A native menu has the keyboard to itself. */
  void Suspend(bool suspended) { suspended_ = suspended; }

  static uint32_t PressedModifiers() {
    // The JavaScript thread asks, and only the async state is the same on every thread.
    const auto down = [](int key) { return GetAsyncKeyState(key) < 0; };
    return (down(VK_SHIFT) ? keys::shift : 0) | (down(VK_CONTROL) ? keys::control : 0) | (down(VK_MENU) ? keys::alt : 0) | (down(VK_LWIN) || down(VK_RWIN) ? keys::win : 0);
  }

  /** For the JavaScript thread. A key without a code is the last such key, as JavaScript hears of a key right after it is here. */
  std::pair<std::wstring, std::wstring> CharactersOf(std::string const &code) const {
    const auto key = keys::KeyWithCode(code);
    return keys::Characters(key ? key : keyWithoutCode_.load(), GetKeyboardLayout(thread_));
  }

  static void SendEdit(std::string const &command) {
    static const std::map<std::string, WORD> letters{{"undo", 'Z'}, {"redo", 'Y'}, {"cut", 'X'}, {"copy", 'C'}, {"paste", 'V'}, {"selectAll", 'A'}};
    const auto letter = letters.at(command);
    INPUT input[4]{};
    const std::pair<WORD, DWORD> presses[]{{VK_CONTROL, 0}, {letter, 0}, {letter, KEYEVENTF_KEYUP}, {VK_CONTROL, KEYEVENTF_KEYUP}};
    for (size_t index = 0; index < std::size(input); ++index) {
      input[index].type = INPUT_KEYBOARD;
      input[index].ki.wVk = presses[index].first;
      input[index].ki.wScan = static_cast<WORD>(MapVirtualKeyW(presses[index].first, MAPVK_VK_TO_VSC));
      input[index].ki.dwFlags = presses[index].second;
      input[index].ki.dwExtraInfo = ownInput;
    }
    if (SendInput(static_cast<UINT>(std::size(input)), input, sizeof(INPUT)) != std::size(input)) throw_last_error();
  }

 private:
  struct Owner {
    std::vector<keys::Rule> rules;
    /** Those that also win over what has the keyboard, unless that is a dialog. */
    std::vector<keys::Rule> beforeText;
    bool capture;
  };
  HHOOK hook_ = nullptr;
  std::map<std::string, Owner> owners_;
  std::map<std::string, std::wstring> accessKeys_;
  std::map<std::string, keys::Focus> focus_;
  bool monitoring_ = false, suspended_ = false, altAlone_ = false;
  /** The pointer chose what has the keyboard, so Space and Enter are still the app's. */
  bool clicked_ = false;
  ULONGLONG keyTime_ = 0;
  std::atomic<DWORD> thread_ = 0;
  std::atomic<UINT> keyWithoutCode_ = 0;

  static LRESULT CALLBACK Hook(int code, WPARAM remove, LPARAM param) {
    auto &message = *reinterpret_cast<MSG *>(param);
    if (code >= 0 && remove == PM_REMOVE && Get().Take(message)) message.message = WM_NULL;
    return CallNextHookEx(nullptr, code, remove, param);
  }

  bool Take(MSG &message) noexcept try {
    switch (message.message) {
      case WM_LBUTTONDOWN: case WM_RBUTTONDOWN: case WM_MBUTTONDOWN: case WM_NCLBUTTONDOWN: case WM_POINTERDOWN:
        Clicked();
        return false;
      case WM_KEYDOWN: case WM_SYSKEYDOWN: case WM_KEYUP: case WM_SYSKEYUP: break;
      default: return false;
    }
    if (static_cast<ULONG_PTR>(GetMessageExtraInfo()) == ownInput) return false;
    const bool down = message.message == WM_KEYDOWN || message.message == WM_SYSKEYDOWN, repeated = down && (message.lParam & (1 << 30));
    if (down) keyTime_ = GetTickCount64();
    const auto key = static_cast<UINT>(message.wParam);
    if (keys::HasNoCode(key)) keyWithoutCode_ = key;
    if (suspended_) return false;
    const auto window = GetAncestor(message.hwnd, GA_ROOT);
    const auto windowId = WindowIdOf(window);
    if (windowId.empty() || !IsWindowEnabled(window)) return false;
    const auto modifiers = Modifiers();

    if (!down) {
      const bool openMenu = key == VK_MENU && altAlone_;
      altAlone_ = false;
      Emit("up", key, modifiers, nullptr, false, false, windowId);
      if (openMenu && accessKeys_.contains(windowId)) return OpenMenu(windowId, {});
      return false;
    }
    altAlone_ = key == VK_MENU && modifiers == keys::alt && (altAlone_ || !repeated);
    const bool modifierKey = IsModifier(key), typesText = !modifierKey && TypesTextWithAltGr(key, message.lParam);
    const bool captured = std::any_of(owners_.begin(), owners_.end(), [](auto const &entry) { return entry.second.capture; });
    if (captured) {
      Emit("down", key, modifiers, nullptr, repeated, true, windowId, true);
      // A modifier by itself stays with the control, so that its release is balanced.
      return !modifierKey;
    }
    const auto stroke = modifierKey ? keys::Stroke{} : StrokeOf(key, message.lParam, modifiers);
    const auto focus = focus_.find(windowId);
    const bool stays = focus != focus_.end() && keys::StaysWith(focus->second, stroke, clicked_);
    if (!modifierKey && !typesText && !(stays && focus->second == keys::Focus::dialog)) {
      for (auto const &[owner, value] : owners_) {
        if (const auto match = keys::Find(stays ? value.beforeText : value.rules, stroke, windowId)) {
          Emit("down", key, match->modifiers, &match->key, repeated, true, windowId);
          return true;
        }
      }
      if (const auto letters = accessKeys_.find(windowId); letters != accessKeys_.end() && !repeated && !stays) {
        if (key == VK_F10 && !modifiers) return OpenMenu(windowId, {});
        if (modifiers == keys::alt && stroke.key.size() == 1 && letters->second.find(static_cast<wchar_t>(std::towupper(stroke.key[0]))) != std::wstring::npos) return OpenMenu(windowId, stroke.key);
      }
    }
    // Windows makes the Menu key of this for native views. React Native gets no system keys, which F10 is, so its views need the key itself.
    if (key == VK_F10 && modifiers == keys::shift) {
      PostMessageW(message.hwnd, WM_KEYDOWN, VK_APPS, 1 | (static_cast<LPARAM>(MapVirtualKeyW(VK_APPS, MAPVK_VK_TO_VSC)) << 16) | (1 << 24));
      return false;
    }
    // Alt+Enter is one as well. An editor may use it, but no field or button does.
    if (key == VK_RETURN && modifiers == keys::alt && (focus == focus_.end() || focus->second == keys::Focus::other)) message.message = WM_KEYDOWN;
    if (key == VK_TAB || (key >= VK_LEFT && key <= VK_DOWN)) clicked_ = false;
    Emit("down", key, modifiers, nullptr, repeated, false, windowId);
    return false;
  } catch (...) { return false; }

  static bool OpenMenu(std::string const &windowId, std::wstring const &letter) {
    Get().clicked_ = false;
    Shell::Get().Emit(L"sparkWindowsMenuKey", {{"windowId", windowId}, {"letter", to_string(letter)}});
    return true;
  }

  static bool IsModifier(UINT key) { return key == VK_SHIFT || key == VK_CONTROL || key == VK_MENU || key == VK_LWIN || key == VK_RWIN || key == VK_CAPITAL; }
  static uint32_t Modifiers() {
    const auto down = [](int key) { return GetKeyState(key) < 0; };
    return (down(VK_SHIFT) ? keys::shift : 0) | (down(VK_CONTROL) ? keys::control : 0) | (down(VK_MENU) ? keys::alt : 0) | (down(VK_LWIN) || down(VK_RWIN) ? keys::win : 0) |
           (GetKeyState(VK_CAPITAL) & 1 ? keys::capsLock : 0);
  }

  static std::wstring Typed(UINT key, LPARAM lParam, std::initializer_list<int> held) { return keys::Typed(key, (lParam >> 16) & 0xff, held, GetKeyboardLayout(0)); }
  /** AltGr arrives as Ctrl+Alt. On many layouts it types characters such as "@", which are never commands. */
  static bool TypesTextWithAltGr(UINT key, LPARAM lParam) {
    if (GetKeyState(VK_RMENU) >= 0 || GetKeyState(VK_CONTROL) >= 0) return false;
    const auto text = Typed(key, lParam, {VK_CONTROL, VK_MENU});
    return !text.empty() && text[0] >= L' ';
  }

  /** The characters AppKit has for keys without one, which `accelerators.ts` uses too. */
  static std::wstring Named(UINT key) {
    if (key >= VK_F1 && key <= VK_F20) return {static_cast<wchar_t>(0xf704 + key - VK_F1)};
    switch (key) {
      case VK_RETURN: return L"\r";
      case VK_ESCAPE: return L"\x1b";
      case VK_TAB: return L"\t";
      case VK_SPACE: return L" ";
      case VK_BACK: return L"\x7f";
      case VK_DELETE: return L"\uf728";
      case VK_UP: return L"\uf700";
      case VK_DOWN: return L"\uf701";
      case VK_LEFT: return L"\uf702";
      case VK_RIGHT: return L"\uf703";
      case VK_HOME: return L"\uf729";
      case VK_END: return L"\uf72b";
      case VK_PRIOR: return L"\uf72c";
      case VK_NEXT: return L"\uf72d";
      case VK_MEDIA_PLAY_PAUSE: return L"MediaPlayPause";
      case VK_MEDIA_NEXT_TRACK: return L"MediaNext";
      case VK_MEDIA_PREV_TRACK: return L"MediaPrevious";
      default: return {};
    }
  }
  static keys::Stroke StrokeOf(UINT key, LPARAM lParam, uint32_t modifiers) {
    if (const auto name = Named(key); !name.empty()) return {name, name, name, modifiers};
    const auto plain = Typed(key, lParam, {}), shifted = Typed(key, lParam, {VK_SHIFT});
    const bool latin = (key >= 'A' && key <= 'Z') || (key >= '0' && key <= '9');
    return {latin ? std::wstring{static_cast<wchar_t>(std::towlower(static_cast<wint_t>(key)))} : plain, plain, shifted, modifiers};
  }

  /** `matched` is the shortcut's own spelling of the key. A key recorded for a new shortcut has no Shift in its character. */
  void Emit(char const *type, UINT key, uint32_t modifiers, std::wstring const *matched, bool repeated, bool consumed, std::string const &windowId, bool captured = false) const {
    if (!monitoring_) return;
    std::wstring character;
    if (matched) character = *matched;
    else if (!IsModifier(key)) {
      const auto stroke = StrokeOf(key, static_cast<LPARAM>(MapVirtualKeyW(key, MAPVK_VK_TO_VSC)) << 16, modifiers);
      character = captured ? stroke.key : modifiers & keys::shift ? stroke.shifted : stroke.plain;
    }
    Shell::Get().Emit(L"sparkWindowsKey", {{"type", type}, {"key", to_string(character)}, {"keyCode", MacKeyCode(key)}, {"modifiers", static_cast<int64_t>(modifiers)}, {"repeated", repeated}, {"consumed", consumed}, {"captured", captured}, {"windowId", windowId}});
  }

  /** Shared code compares key codes with the Mac's. -1 is a key the Mac has no code for. */
  static int MacKeyCode(UINT key) {
    static const std::map<UINT, int> codes{
        {'A', 0}, {'S', 1}, {'D', 2}, {'F', 3}, {'H', 4}, {'G', 5}, {'Z', 6}, {'X', 7}, {'C', 8}, {'V', 9}, {'B', 11}, {'Q', 12}, {'W', 13}, {'E', 14}, {'R', 15}, {'Y', 16}, {'T', 17},
        {'1', 18}, {'2', 19}, {'3', 20}, {'4', 21}, {'6', 22}, {'5', 23}, {VK_OEM_PLUS, 24}, {'9', 25}, {'7', 26}, {VK_OEM_MINUS, 27}, {'8', 28}, {'0', 29}, {VK_OEM_6, 30}, {'O', 31}, {'U', 32},
        {VK_OEM_4, 33}, {'I', 34}, {'P', 35}, {VK_RETURN, 36}, {'L', 37}, {'J', 38}, {VK_OEM_7, 39}, {'K', 40}, {VK_OEM_1, 41}, {VK_OEM_5, 42}, {VK_OEM_COMMA, 43}, {VK_OEM_2, 44}, {'N', 45}, {'M', 46},
        {VK_OEM_PERIOD, 47}, {VK_TAB, 48}, {VK_SPACE, 49}, {VK_OEM_3, 50}, {VK_BACK, 51}, {VK_ESCAPE, 53}, {VK_LWIN, 55}, {VK_RWIN, 54}, {VK_SHIFT, 56}, {VK_CAPITAL, 57}, {VK_MENU, 58}, {VK_CONTROL, 59},
        {VK_F17, 64}, {VK_DECIMAL, 65}, {VK_MULTIPLY, 67}, {VK_ADD, 69}, {VK_DIVIDE, 75}, {VK_SUBTRACT, 78}, {VK_F18, 79}, {VK_F19, 80}, {VK_NUMPAD0, 82}, {VK_NUMPAD1, 83}, {VK_NUMPAD2, 84}, {VK_NUMPAD3, 85},
        {VK_NUMPAD4, 86}, {VK_NUMPAD5, 87}, {VK_NUMPAD6, 88}, {VK_NUMPAD7, 89}, {VK_F20, 90}, {VK_NUMPAD8, 91}, {VK_NUMPAD9, 92}, {VK_F5, 96}, {VK_F6, 97}, {VK_F7, 98}, {VK_F3, 99}, {VK_F8, 100}, {VK_F9, 101},
        {VK_F11, 103}, {VK_F13, 105}, {VK_F16, 106}, {VK_F14, 107}, {VK_F10, 109}, {VK_F12, 111}, {VK_F15, 113}, {VK_INSERT, 114}, {VK_HOME, 115}, {VK_PRIOR, 116}, {VK_DELETE, 117}, {VK_F4, 118}, {VK_END, 119},
        {VK_F2, 120}, {VK_NEXT, 121}, {VK_F1, 122}, {VK_LEFT, 123}, {VK_RIGHT, 124}, {VK_DOWN, 125}, {VK_UP, 126}, {VK_MEDIA_PLAY_PAUSE, 10001}, {VK_MEDIA_NEXT_TRACK, 10002}, {VK_MEDIA_PREV_TRACK, 10003}};
    const auto found = codes.find(key);
    return found == codes.end() ? -1 : found->second;
  }
};
}  // namespace winrt::SparkWindowsShell
