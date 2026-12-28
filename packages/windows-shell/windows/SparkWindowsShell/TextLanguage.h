#pragma once
#include <windows.h>

#include <algorithm>
#include <string>
#include <string_view>
#include <vector>

#include <winrt/Windows.Foundation.Collections.h>
#include <winrt/Windows.System.UserProfile.h>

namespace spark {
/** The languages whose characters share codes but not shapes, as DirectWrite and WinUI name them. */
namespace languages {
inline constexpr std::wstring_view japanese = L"ja-JP", simplified = L"zh-CN", traditional = L"zh-TW", korean = L"ko-KR";
}

/** Those of the user's languages in Windows' settings that are one of these, most preferred first. */
inline std::vector<std::wstring_view> const &UserTextLanguages() {
  static const auto found = [] {
    std::vector<std::wstring_view> result;
    try {
      for (auto const &tag : winrt::Windows::System::UserProfile::GlobalizationPreferences::Languages()) {
        const std::wstring_view name = tag;
        const auto has = [&](std::wstring_view part) { return name.find(part) != name.npos; };
        if (name.starts_with(L"ja")) result.push_back(languages::japanese);
        else if (name.starts_with(L"ko")) result.push_back(languages::korean);
        else if (name.starts_with(L"zh")) result.push_back(has(L"Hant") || has(L"TW") || has(L"HK") || has(L"MO") ? languages::traditional : languages::simplified);
      }
    } catch (...) {}
    return result;
  }();
  return found;
}

/**
 * The language to draw a text in, so that Japanese, Chinese and Korean get their own fonts and shapes. Empty for text that
 * needs none of them. Kana, Hangul and Bopomofo tell. Chinese characters alone go to the first of the user's languages that
 * has all of them, and otherwise to a language whose own standard has them. Pass a whole document when a part cannot tell.
 */
inline std::wstring_view TextLanguage(std::wstring_view text, std::vector<std::wstring_view> const &user = UserTextLanguages()) {
  std::wstring shared;
  bool hangul = false, bopomofo = false;
  for (const wchar_t character : text) {
    if (character < 0x1100) continue;
    if ((character >= 0x3041 && character <= 0x30ff && character != 0x30fb) || (character >= 0xff66 && character <= 0xff9f)) return languages::japanese;
    hangul |= (character >= 0xac00 && character <= 0xd7a3) || (character >= 0x1100 && character <= 0x11ff) || (character >= 0x3131 && character <= 0x318e);
    bopomofo |= character >= 0x3105 && character <= 0x312f;
    if (character >= 0x4e00 && character <= 0x9fff && shared.size() < 4096) shared += character;
  }
  if (hangul) return languages::korean;
  if (bopomofo) return languages::traditional;
  if (shared.empty()) return {};
  const auto writes = [&](std::wstring_view language) {
    // JIS X 0208, GB 2312, Big5 and KS X 1001, each the everyday characters of one language.
    const UINT page = language == languages::japanese ? 932 : language == languages::simplified ? 20936 : language == languages::traditional ? 950 : 949;
    BOOL missing = FALSE;
    return WideCharToMultiByte(page, WC_NO_BEST_FIT_CHARS, shared.data(), static_cast<int>(shared.size()), nullptr, 0, nullptr, &missing) && !missing;
  };
  if (const auto own = std::find_if(user.begin(), user.end(), writes); own != user.end()) return *own;
  // Windows takes the Japanese font by itself, which lacks many Chinese characters.
  for (const auto language : {languages::japanese, languages::simplified, languages::traditional}) if (writes(language)) return language;
  return languages::simplified;
}
}  // namespace spark
