#pragma once
#include "ShellCommon.h"

namespace winrt::SparkWindowsShell {
/** The user's colors, contrast theme and text size, read from Windows and sent again when they change. */
class SystemTheme {
 public:
  void Start() {
    if (revoker_) return;
    const auto notify = [](auto const &, auto const &) {
      // These arrive on a background thread, before Windows has finished changing the values.
      Shell::Get().context.UIDispatcher().Post([] { Shell::Get().Emit(L"sparkWindowsTheme", {}); });
    };
    revoker_ = settings_.ColorValuesChanged(auto_revoke, notify);
    textRevoker_ = settings_.TextScaleFactorChanged(auto_revoke, notify);
    effectsRevoker_ = settings_.AdvancedEffectsEnabledChanged(auto_revoke, notify);
  }

  static std::string Describe() {
    using Windows::UI::ViewManagement::UIColorType;
    using spark::json::Set, spark::json::SetFlag;
    const Windows::UI::ViewManagement::UISettings settings;
    Json::JsonObject result, accent, system;
    const auto foreground = settings.GetColorValue(UIColorType::Foreground);
    SetFlag(result, L"dark", 5 * foreground.G + 2 * foreground.R + foreground.B > 8 * 128);
    for (auto const &[name, type] : std::initializer_list<std::pair<wchar_t const *, UIColorType>>{
             {L"base", UIColorType::Accent}, {L"light1", UIColorType::AccentLight1}, {L"light2", UIColorType::AccentLight2}, {L"light3", UIColorType::AccentLight3},
             {L"dark1", UIColorType::AccentDark1}, {L"dark2", UIColorType::AccentDark2}, {L"dark3", UIColorType::AccentDark3}}) {
      const auto value = settings.GetColorValue(type);
      Set(accent, name, FormatColor(value.R, value.G, value.B));
    }
    result.Insert(L"accent", accent);

    HIGHCONTRASTW contrast{sizeof(contrast)};
    SystemParametersInfoW(SPI_GETHIGHCONTRAST, sizeof(contrast), &contrast, 0);
    SetFlag(result, L"highContrast", contrast.dwFlags & HCF_HIGHCONTRASTON);
    for (auto const &[name, index] : std::initializer_list<std::pair<wchar_t const *, int>>{
             {L"window", COLOR_WINDOW}, {L"windowText", COLOR_WINDOWTEXT}, {L"button", COLOR_BTNFACE}, {L"buttonText", COLOR_BTNTEXT}, {L"highlight", COLOR_HIGHLIGHT},
             {L"highlightText", COLOR_HIGHLIGHTTEXT}, {L"hotlight", COLOR_HOTLIGHT}, {L"grayText", COLOR_GRAYTEXT}}) {
      const auto value = GetSysColor(index);
      Set(system, name, FormatColor(GetRValue(value), GetGValue(value), GetBValue(value)));
    }
    result.Insert(L"system", system);
    BOOL animations = TRUE;
    SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION, 0, &animations, 0);
    SetFlag(result, L"animations", animations);
    SetFlag(result, L"transparency", settings.AdvancedEffectsEnabled());
    Set(result, L"textScale", settings.TextScaleFactor());
    return spark::json::Print(result);
  }

 private:
  Windows::UI::ViewManagement::UISettings settings_;
  Windows::UI::ViewManagement::UISettings::ColorValuesChanged_revoker revoker_;
  Windows::UI::ViewManagement::UISettings::TextScaleFactorChanged_revoker textRevoker_;
  Windows::UI::ViewManagement::UISettings::AdvancedEffectsEnabledChanged_revoker effectsRevoker_;
};
}  // namespace winrt::SparkWindowsShell
