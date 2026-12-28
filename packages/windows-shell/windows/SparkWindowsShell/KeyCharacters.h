#pragma once
// What a key types on a keyboard layout. Needs only Windows, so that it is tested by itself.
#include <windows.h>

#include <algorithm>
#include <initializer_list>
#include <iterator>
#include <string>
#include <string_view>
#include <utility>

namespace spark::keys {
/** What the key types while the others are held. Empty for a key without a character, and for an accent that waits for its letter. */
inline std::wstring Typed(UINT key, UINT scanCode, std::initializer_list<int> held, HKL layout) {
  BYTE state[256]{};
  for (const auto modifier : held) state[modifier] = 0x80;
  wchar_t text[8]{};
  // The flag leaves a dead key waiting in the user's own text alone.
  const auto length = ToUnicodeEx(key, scanCode, state, text, static_cast<int>(std::size(text)), 1 << 2, layout);
  return length > 0 ? std::wstring(text, length) : std::wstring{};
}

/** The codes React Native Windows has for keys that type a sign. They name the key and not its place, so they follow the layout. */
constexpr std::pair<std::string_view, UINT> signs[]{
    {"Backquote", VK_OEM_3}, {"Backslash", VK_OEM_5}, {"BracketLeft", VK_OEM_4}, {"BracketRight", VK_OEM_6}, {"Comma", VK_OEM_COMMA}, {"Equal", VK_OEM_PLUS},
    {"Minus", VK_OEM_MINUS}, {"Period", VK_OEM_PERIOD}, {"Quote", VK_OEM_7}, {"Semicolon", VK_OEM_1}, {"Slash", VK_OEM_2},
    {"NumpadAdd", VK_ADD}, {"NumpadDecimal", VK_DECIMAL}, {"NumpadDivide", VK_DIVIDE}, {"NumpadMultiply", VK_MULTIPLY}, {"NumpadSubtract", VK_SUBTRACT}};
/** 0 for a code that names no sign or digit. */
inline UINT KeyWithCode(std::string_view code) {
  if (code.size() == 6 && code.starts_with("Digit")) return static_cast<UINT>(code[5]);
  const auto found = std::find_if(std::begin(signs), std::end(signs), [&](auto const &sign) { return sign.first == code; });
  return found == std::end(signs) ? 0 : found->second;
}
/** The key right of a German left Shift, the French "!" and what an input method keeps to itself have no code. */
inline bool HasNoCode(UINT key) {
  return key >= VK_OEM_1 && std::none_of(std::begin(signs), std::end(signs), [&](auto const &sign) { return sign.second == key; });
}
/** What the key types by itself and with Shift. */
inline std::pair<std::wstring, std::wstring> Characters(UINT key, HKL layout) {
  const auto scanCode = MapVirtualKeyExW(key, MAPVK_VK_TO_VSC, layout);
  return {Typed(key, scanCode, {}, layout), Typed(key, scanCode, {VK_SHIFT}, layout)};
}
}  // namespace spark::keys
