#pragma once
#include "HeldPointer.h"
#include "TabStops.h"

namespace winrt::SparkWindowsShell {
/** Colors for the `PlatformColor` names in shared code, which are AppKit's. */
struct PlatformColors : implements<PlatformColors, Composition::ICustomResourceLoader> {
  PlatformColors(Json::JsonObject const &colors, bool dark) {
    for (auto const &[name, value] : colors) colors_.emplace(name, ParseColor(value.GetString()));
    // Spark's own controls ask for the window's theme with this name. Red is dark.
    colors_.emplace(L"SparkWindowTheme", Windows::UI::Color{255, static_cast<uint8_t>(dark ? 255 : 0), 0, 0});
  }
  void GetResource(hstring const &name, Composition::ResourceType, Composition::CustomResourceResult const &result) {
    if (const auto found = colors_.find(name); found != colors_.end()) result.Resource(box_value(found->second));
  }
  // New colors arrive as a new theme.
  event_token ResourcesChanged(Windows::Foundation::EventHandler<Windows::Foundation::IInspectable> const &) { return {}; }
  void ResourcesChanged(event_token const &) noexcept {}

 private:
  std::map<hstring, Windows::UI::Color> colors_;
};

/** A plain view whose content uses a window's own light, dark or contrast colors. */
struct WindowThemeProps : implements<WindowThemeProps, React::IComponentProps> {
  std::string colors = "{}", windowId;
  bool dark = false;
  void SetProp(uint32_t, hstring const &name, React::IJSValueReader const &reader) noexcept {
    if (name == L"colors") React::ReadValue(reader, colors);
    else if (name == L"dark") React::ReadValue(reader, dark);
    else if (name == L"windowId") React::ReadValue(reader, windowId);
  }
};
struct WindowThemeState : implements<WindowThemeState, Windows::Foundation::IInspectable> {
  Composition::Theme theme{nullptr};
  std::string windowId;
  BOOL dark = FALSE;
  /** The host only knows Windows' setting and the window's `appearance`, not the app's `Appearance.setColorScheme`. It leaves a window with this property alone. */
  void ShowTitleBar() const {
    const auto hwnd = FindShellWindow(windowId);
    if (!hwnd) return;
    SetPropW(hwnd, L"Spark.DrawnTheme", reinterpret_cast<HANDLE>(1));
    DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, &dark, sizeof(dark));
  }
};
/**
 * Views only point to their theme. The one with the keyboard still uses it after its window is gone, so a theme is never
 * released. Windows with the same colors share one.
 */
inline Composition::Theme ThemeFor(React::IReactContext const &context, std::string const &colors, bool dark) {
  static std::map<std::pair<std::string, bool>, Composition::Theme> themes;
  const auto [found, added] = themes.try_emplace({colors, dark}, nullptr);
  if (added) found->second = Composition::Theme(context, make<PlatformColors>(spark::json::Object(colors), dark));
  return found->second;
}

inline void RegisterWindowTheme(React::IReactPackageBuilder const &package) {
  package.as<React::IReactPackageBuilderFabric>().AddViewComponent(L"SparkWindowThemeView", [](React::IReactViewComponentBuilder const &builder) {
    // WinUI menus need its application object, which React Native creates when a component asks for it.
    builder.XamlSupport(true);
    builder.SetCreateProps([](React::ViewProps const &, React::IComponentProps const &previous) {
      const auto props = make_self<WindowThemeProps>();
      if (previous) {
        const auto old = get_self<WindowThemeProps>(previous);
        props->colors = old->colors;
        props->dark = old->dark;
        props->windowId = old->windowId;
      }
      return props.as<React::IComponentProps>();
    });
    builder.as<Composition::IReactCompositionViewComponentBuilder>().SetViewComponentViewInitializer([](Composition::ViewComponentView const &view) {
      const auto state = make_self<WindowThemeState>();
      view.UserData(state.as<Windows::Foundation::IInspectable>());
      // The window hands its own theme down whenever it changes, and this one replaces it again.
      view.ThemeChanged([state](Windows::Foundation::IInspectable const &sender, auto const &) {
        const auto changed = sender.as<Composition::ComponentView>();
        if (!state->theme) return;
        // JavaScript reads the window's `appearance` again. The theme object can be the same with another appearance.
        Shell::Get().Emit(L"sparkWindowsTheme", {});
        if (changed.Theme() == state->theme) return;
        changed.Theme(state->theme);
        state->ShowTitleBar();
      });
      // After a click React Native draws no focus rectangle until Tab, not even around what the arrow keys reach.
      view.GettingFocus([entered = false](auto const &, React::GettingFocusEventArgs const &args) mutable {
        const auto next = args.NewFocusedComponent();
        if (entered || !next || args.Direction() != React::FocusNavigationDirection::None || !Keyboard::Get().MovesFocus()) return;
        entered = true;
        next.TryFocus(React::FocusState::Keyboard);
        entered = false;
      });
      view.LosingFocus([](Windows::Foundation::IInspectable const &sender, React::LosingFocusEventArgs const &args) {
        const auto next = args.NewFocusedComponent();
        if (!next || !ByTab(args) || !IsText(next)) return;
        if (const auto stop = NextStop(sender.as<React::ComponentView>(), next, TabsForward(args))) args.TrySetNewFocusedComponent(stop);
      });
    });
    builder.SetUpdatePropsHandler([](React::ComponentView const &view, React::IComponentProps const &next, React::IComponentProps const &) {
      const auto props = get_self<WindowThemeProps>(next);
      const auto state = get_self<WindowThemeState>(view.UserData());
      const auto theme = ThemeFor(view.ReactContext(), props->colors, props->dark);
      if (theme == state->theme) return;
      state->theme = theme;
      state->windowId = props->windowId;
      state->dark = props->dark;
      state->ShowTitleBar();
      HeldPointer::SetView(props->windowId, view.as<Composition::ComponentView>());
      view.as<Composition::ComponentView>().Theme(theme);
    });
  });
}
}  // namespace winrt::SparkWindowsShell
