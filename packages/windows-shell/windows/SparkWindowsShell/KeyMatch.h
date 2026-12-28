#pragma once
// Which declared shortcut a key press is. No Windows calls, so that it is tested by itself.
#include <algorithm>
#include <cstdint>
#include <cwctype>
#include <iterator>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

namespace spark::keys {
// The bits `src/core/modifiers.ts` has.
constexpr uint32_t capsLock = 1 << 16, shift = 1 << 17, control = 1 << 18, alt = 1 << 19, win = 1 << 20;

struct Rule {
  std::wstring key;
  uint32_t modifiers = 0;
  bool allowExtraModifiers = false;
  std::vector<std::string> windowIds{}, excludedWindowIds{};
  bool inEveryWindow = true;
};
/** The characters one key can stand for. All three are the same for a key with a name, such as an arrow. */
struct Stroke {
  /** The letter or digit the key has on every layout, or the same as `plain`. */
  std::wstring key;
  std::wstring plain, shifted;
  uint32_t modifiers = 0;
};
struct Match {
  std::wstring key;
  uint32_t modifiers;
};

inline bool Same(std::wstring const &left, std::wstring const &right) {
  return left.size() == right.size() && std::equal(left.begin(), left.end(), right.begin(), [](wchar_t a, wchar_t b) { return std::towlower(a) == std::towlower(b); });
}
inline bool InScope(Rule const &rule, std::string const &windowId) {
  const auto has = [&](std::vector<std::string> const &ids) { return std::find(ids.begin(), ids.end(), windowId) != ids.end(); };
  return (rule.inEveryWindow || has(rule.windowIds)) && !has(rule.excludedWindowIds);
}

/** The first rule that names the key as it is, and otherwise the first that names the character it types with Shift. */
inline std::optional<Match> Find(std::vector<Rule> const &rules, Stroke const &stroke, std::string const &windowId) {
  const auto accepts = [](Rule const &rule, uint32_t modifiers) {
    if (!(rule.modifiers & capsLock)) modifiers &= ~capsLock;
    return rule.allowExtraModifiers ? (modifiers & rule.modifiers) == rule.modifiers : modifiers == rule.modifiers;
  };
  for (auto const &rule : rules)
    if (InScope(rule, windowId) && (Same(rule.key, stroke.key) || Same(rule.key, stroke.plain)) && accepts(rule, stroke.modifiers)) return Match{rule.key, stroke.modifiers};
  for (auto const &rule : rules) {
    if (!InScope(rule, windowId)) continue;
    // "Ctrl+?" needs Shift to type its character, and "Ctrl++" is also the key without Shift.
    const auto unshifted = stroke.modifiers & ~shift;
    if ((stroke.modifiers & shift) && !(rule.modifiers & shift) && !Same(stroke.plain, stroke.shifted) && Same(rule.key, stroke.shifted) && accepts(rule, unshifted)) return Match{rule.key, unshifted};
    if (rule.key == L"+" && stroke.plain == L"=" && accepts(rule, stroke.modifiers)) return Match{rule.key, stroke.modifiers};
  }
  return std::nullopt;
}

/** What has the keyboard, for the keys it needs more than any command does. `src/core/keyFocus.ts` says which it is. */
enum class Focus { other, text, paragraphs, button, choices, slider, dialog };
inline Focus FocusNamed(std::string const &name) {
  constexpr std::string_view names[]{"other", "text", "paragraphs", "button", "choices", "slider", "dialog"};
  const auto found = std::find(std::begin(names), std::end(names), name);
  return found == std::end(names) ? Focus::other : static_cast<Focus>(found - std::begin(names));
}
inline bool StaysWith(Focus focus, Stroke const &stroke, bool clicked = false) {
  const auto held = stroke.modifiers & ~capsLock;
  const auto one = [&](std::wstring_view keys) { return stroke.key.size() == 1 && keys.find(stroke.key[0]) != keys.npos; };
  constexpr std::wstring_view press = L" \r", vertical = L"\uf700\uf701", horizontal = L"\uf702\uf703\uf729\uf72b";
  switch (focus) {
    case Focus::dialog: return true;
    case Focus::button: return !held && !clicked && one(press);
    case Focus::choices: return !held && !clicked && (one(press) || one(vertical) || one(horizontal));
    case Focus::slider: return !held && (one(vertical) || one(horizontal));
    case Focus::text: case Focus::paragraphs: {
      if (held == control) return one(L"acvxyz");
      if (held & ~shift) return false;
      if (focus == Focus::paragraphs && (one(vertical) || one(L"\r\uf72c\uf72d"))) return true;
      // Keys without a character have one from here up in AppKit.
      const bool types = stroke.plain.size() == 1 && stroke.plain[0] >= L' ' && (stroke.plain[0] < 0xf700 || stroke.plain[0] > 0xf8ff);
      return types || one(horizontal) || one(L"\x7f\uf728");
    }
    default: return false;
  }
}
}  // namespace spark::keys
