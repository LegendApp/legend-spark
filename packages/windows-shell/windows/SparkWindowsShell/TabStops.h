#pragma once
#include "ShellCommon.h"

namespace winrt::SparkWindowsShell {
/** Text that can be selected takes the keyboard from the mouse only, as in Windows. React Native Windows stops at it with Tab. */
inline bool IsText(React::ComponentView const &view) { return static_cast<bool>(view.try_as<Composition::ParagraphComponentView>()); }

/** What Tab reaches after or before `from`, going around inside `scope`. The scope itself is no stop. */
inline React::ComponentView NextStop(React::ComponentView const &scope, React::ComponentView from, bool forward) {
  const auto end = [forward](React::ComponentView const &view) { return forward ? Composition::FocusManager::FindFirstFocusableElement(view) : Composition::FocusManager::FindLastFocusableElement(view); };
  // The nearest stop among `parent`'s children past `child`, or from the start of them without one.
  const auto among = [&](React::ComponentView const &parent, React::ComponentView const &child) -> React::ComponentView {
    const auto children = parent.Children();
    bool past = !child;
    for (uint32_t index = 0, count = children.Size(); index < count; ++index) {
      const auto next = children.GetAt(forward ? index : count - 1 - index);
      if (!past) { past = next.Tag() == child.Tag(); continue; }
      if (const auto stop = end(next)) return stop;
    }
    return nullptr;
  };
  bool around = false;
  // Each turn passes one piece of text, so a scope with nothing else ends.
  for (int turn = 0; turn < 1000; ++turn) {
    React::ComponentView stop = nullptr;
    if (from && forward) stop = among(from, nullptr);
    while (from && !stop && from.Tag() != scope.Tag()) {
      const auto parent = from.Parent();
      if (!parent) break;
      stop = among(parent, from);
      from = parent;
      if (!stop && !forward && from.Tag() != scope.Tag() && Composition::FocusManager::FindFirstFocusableElement(from) == from) stop = from;
    }
    if (!stop) {
      if (std::exchange(around, true)) return nullptr;
      stop = among(scope, nullptr);
    }
    if (!stop || !IsText(stop)) return stop;
    from = stop;
  }
  return nullptr;
}

/** Whether Tab, or Shift+Tab, moves the focus. React Native calls it `First` or `Last` where it starts over at the window's other end. */
inline bool TabsForward(React::LosingFocusEventArgs const &args) { return args.Direction() == React::FocusNavigationDirection::Next || args.Direction() == React::FocusNavigationDirection::First; }
inline bool ByTab(React::LosingFocusEventArgs const &args) {
  return TabsForward(args) || args.Direction() == React::FocusNavigationDirection::Previous || args.Direction() == React::FocusNavigationDirection::Last;
}

/** A view without properties of its own. React Native Windows crashes on a component that has none at all. */
struct TabScopeProps : implements<TabScopeProps, React::IComponentProps> {
  void SetProp(uint32_t, hstring const &, React::IJSValueReader const &) noexcept {}
};

/** A dialog: Tab goes around inside it. It takes the keyboard itself only until then. */
inline void RegisterTabScope(React::IReactPackageBuilder const &package) {
  package.as<React::IReactPackageBuilderFabric>().AddViewComponent(L"SparkTabScope", [](React::IReactViewComponentBuilder const &builder) {
    builder.SetCreateProps([](React::ViewProps const &, React::IComponentProps const &) { return make<TabScopeProps>(); });
    builder.as<Composition::IReactCompositionViewComponentBuilder>().SetViewComponentViewInitializer([](Composition::ViewComponentView const &view) {
      view.LosingFocus([](Windows::Foundation::IInspectable const &sender, React::LosingFocusEventArgs const &args) {
        if (!ByTab(args)) return;
        const auto scope = sender.as<React::ComponentView>();
        const auto next = args.NewFocusedComponent();
        auto parent = next ? next.Parent() : nullptr;
        while (parent && parent.Tag() != scope.Tag()) parent = parent.Parent();
        if (parent && !IsText(next)) return;
        const auto stop = NextStop(scope, parent ? next : nullptr, TabsForward(args));
        if (stop) args.TrySetNewFocusedComponent(stop);
        else args.TryCancel();
      });
    });
  });
}
}  // namespace winrt::SparkWindowsShell
