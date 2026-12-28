#pragma once
#include "Keyboard.h"
#include "WindowChrome.h"

#include "TextLanguage.h"

#include <format>

#include <winrt/Microsoft.UI.Dispatching.h>
#include <winrt/Microsoft.UI.Xaml.h>
#include <winrt/Microsoft.UI.Xaml.Automation.Peers.h>
#include <winrt/Microsoft.UI.Xaml.Automation.Provider.h>
#include <winrt/Microsoft.UI.Xaml.Controls.h>
#include <winrt/Microsoft.UI.Xaml.Controls.Primitives.h>
#include <winrt/Microsoft.UI.Xaml.Hosting.h>
#include <winrt/Microsoft.UI.Xaml.Input.h>
#include <winrt/Microsoft.UI.Xaml.Media.h>
#include <winrt/Windows.System.h>

namespace winrt::SparkWindowsShell {
namespace Xaml = Microsoft::UI::Xaml;

/** The unseen spot in a window that its menus hang from. */
struct MenuAnchor {
  Xaml::Hosting::DesktopWindowXamlSource source{nullptr};
  Xaml::Controls::Grid content{nullptr};
};

/**
 * Shows a WinUI menu at a point in a window. It draws in its own popup window, so it can reach outside the app's. One menu
 * is open at a time.
 */
class NativeMenu : public std::enable_shared_from_this<NativeMenu> {
 public:
  using Done = std::function<void(std::string const &)>;

  static void Show(Json::JsonObject const &request, Done done) {
    if (!IsWindowEnabled(WindowChrome::Require(to_string(request.GetNamedString(L"windowId"))))) throw hresult_error(HRESULT_FROM_WIN32(ERROR_BUSY), L"The menu's window waits for a dialog");
    if (std::exchange(pressed_, {}) == PlaceOf(request) && !spark::json::Flag(request, L"keyboard")) { done(R"({"canceled":true})"); return; }
    const auto menu = std::make_shared<NativeMenu>();
    menu->focused_ = current_ ? current_->focused_ : GetFocus();
    menu->done_ = std::move(done);
    if (!current_) { menu->Open(request); return; }
    // WinUI drops a menu that opens while another one is still closing.
    if (const auto skipped = std::exchange(current_->next_, menu)) skipped->Finish();
    menu->request_ = request;
    current_->Close();
  }
  static void CloseCurrent() { if (current_) current_->Close(); }
  /**
   * WinUI closes a menu only when its spot in the window loses the keyboard, which a press on empty space leaves there.
   * With the main button on the control that opened the menu, the press ends in another `Show`, but is to close it.
   */
  static void PressedOutside(bool mainButton) {
    pressed_ = mainButton && current_ ? current_->place_ : L"";
    CloseCurrent();
  }

 private:
  /** Where the menu was that the last press closed. */
  inline static std::wstring pressed_;
  inline static std::shared_ptr<NativeMenu> current_;
  inline static std::map<HWND, MenuAnchor> anchors_;
  static constexpr UINT_PTR subclassId = 0x5358;

  Done done_;
  Xaml::Controls::MenuFlyout flyout_{nullptr};
  Xaml::Controls::Control presenter_{nullptr};
  HWND focused_ = nullptr;
  bool shown_ = false, closing_ = false;
  /** The menu that opens once this one is gone, and what it was asked for. */
  std::shared_ptr<NativeMenu> next_;
  Json::JsonObject request_{nullptr};
  std::wstring place_;
  std::string result_ = R"({"canceled":true})";

  static LRESULT CALLBACK Procedure(HWND window, UINT message, WPARAM wParam, LPARAM lParam, UINT_PTR, DWORD_PTR) {
    if (message == WM_DESTROY) {
      RemoveWindowSubclass(window, Procedure, subclassId);
      if (const auto closing = anchors_.extract(window)) try { closing.mapped().source.Close(); } catch (...) {}
    }
    return DefSubclassProc(window, message, wParam, lParam);
  }
  static MenuAnchor &AnchorFor(HWND hwnd) {
    if (const auto found = anchors_.find(hwnd); found != anchors_.end()) return found->second;
    MenuAnchor anchor;
    anchor.source = Xaml::Hosting::DesktopWindowXamlSource();
    anchor.source.Initialize(Microsoft::UI::GetWindowIdFromWindow(hwnd));
    anchor.content = Xaml::Controls::Grid();
    anchor.source.Content(anchor.content);
    anchor.source.SiteBridge().Hide();
    SetWindowSubclass(hwnd, Procedure, subclassId, 0);
    return anchors_.emplace(hwnd, std::move(anchor)).first->second;
  }

  static std::wstring PlaceOf(Json::JsonObject const &request) {
    return std::format(L"{} {} {}", request.GetNamedString(L"windowId"), request.GetNamedNumber(L"x"), request.GetNamedNumber(L"y"));
  }

  void Open(Json::JsonObject const &request) {
    place_ = PlaceOf(request);
    const auto hwnd = WindowChrome::Require(to_string(request.GetNamedString(L"windowId")));
    auto &anchor = AnchorFor(hwnd);
    const auto scale = ScaleOf(hwnd);
    const auto pixels = [&](wchar_t const *name) { return static_cast<int32_t>(std::lround(request.GetNamedNumber(name) * scale)); };
    const bool keyboard = spark::json::Flag(request, L"keyboard"), menuBar = spark::json::Flag(request, L"menuBar");

    flyout_ = Xaml::Controls::MenuFlyout();
    flyout_.ShouldConstrainToRootBounds(false);
    AddItems(flyout_.Items(), request.GetNamedArray(L"items"));
    if (const auto minWidth = spark::json::Number(request, L"minWidth"); minWidth && flyout_.Items().Size()) flyout_.Items().GetAt(0).MinWidth(*minWidth);
    flyout_.Opened([weak = weak_from_this(), keyboard, menuBar, first = !anchor.content.IsLoaded()](auto const &, auto const &) { if (const auto self = weak.lock()) self->Opened(keyboard, menuBar, first); });
    flyout_.Closed([weak = weak_from_this()](auto const &, auto const &) { if (const auto self = weak.lock()) self->Finish(); });

    anchor.content.RequestedTheme(spark::json::Flag(request, L"dark") ? Xaml::ElementTheme::Dark : Xaml::ElementTheme::Light);
    anchor.source.SiteBridge().MoveAndResize({pixels(L"x"), pixels(L"y"), 1, 1});
    anchor.source.SiteBridge().Show();
    current_ = shared_from_this();
    Keyboard::Get().Suspend(true);
    try {
      Xaml::Controls::Primitives::FlyoutShowOptions options;
      options.Placement(Xaml::Controls::Primitives::FlyoutPlacementMode::BottomEdgeAlignedLeft);
      options.Position(Windows::Foundation::Point{0, 0});
      const auto show = [flyout = flyout_, options, spot = Microsoft::UI::GetWindowFromWindowId(anchor.source.SiteBridge().WindowId())](Xaml::Controls::Grid const &content) {
        SetFocus(spot);
        flyout.ShowAt(content, options);
      };
      // The first menu of a window waits until WinUI has set up its spot.
      if (anchor.content.IsLoaded()) show(anchor.content);
      else {
        anchor.content.Loaded([weak = weak_from_this(), show, content = make_weak(anchor.content)](auto const &, auto const &) {
          const auto self = weak.lock();
          const auto target = content.get();
          if (self && target && current_ == self && !self->shown_) { self->shown_ = true; show(target); }
        });
      }
    } catch (...) { Finish(); throw; }
  }
  void AddItems(Windows::Foundation::Collections::IVector<Xaml::Controls::MenuFlyoutItemBase> const &target, Json::JsonArray const &items) {
    for (auto const &value : items) {
      const auto entry = value.GetObject();
      const auto type = entry.GetNamedString(L"type"), label = entry.GetNamedString(L"label", L"");
      const auto icon = spark::json::Text(entry, L"icon");
      if (type == L"separator") { target.Append(Xaml::Controls::MenuFlyoutSeparator()); continue; }
      Xaml::Controls::MenuFlyoutItemBase added{nullptr};
      if (type == L"submenu") {
        Xaml::Controls::MenuFlyoutSubItem submenu;
        submenu.Text(label);
        if (icon) submenu.Icon(MakeIcon(*icon));
        AddItems(submenu.Items(), entry.GetNamedArray(L"items"));
        added = submenu;
      } else {
        Xaml::Controls::MenuFlyoutItem item{nullptr};
        const bool checked = spark::json::Flag(entry, L"checked"), mixed = spark::json::Text(entry, L"checked").has_value();
        if (type == L"radio") {
          Xaml::Controls::RadioMenuFlyoutItem radio;
          // Only the app decides what is chosen, so the items are not a group to WinUI.
          radio.GroupName(entry.GetNamedString(L"key"));
          radio.IsChecked(checked);
          item = radio;
        } else if (type == L"checkbox") {
          Xaml::Controls::ToggleMenuFlyoutItem toggle;
          toggle.IsChecked(checked);
          item = toggle;
        } else item = Xaml::Controls::MenuFlyoutItem();
        item.Text(label);
        if (mixed) item.Icon(MakeIcon("\xee\x9c\xb8"));  // U+E738, a dash
        else if (icon) item.Icon(MakeIcon(*icon));
        if (const auto shortcut = spark::json::Text(entry, L"shortcut")) item.KeyboardAcceleratorTextOverride(to_hstring(*shortcut));
        Json::JsonObject chosen;
        chosen.Insert(L"key", Json::JsonValue::CreateStringValue(entry.GetNamedString(L"key")));
        item.Click([weak = weak_from_this(), result = to_string(chosen.Stringify())](auto const &, auto const &) { if (const auto self = weak.lock()) self->result_ = result; });
        added = item;
      }
      if (const auto language = spark::TextLanguage(label); !language.empty()) added.Language(language);
      added.IsEnabled(spark::json::Flag(entry, L"enabled", true));
      // WinUI's own padding for a mouse. It cannot tell what opened a menu from outside its content, and leaves room for a finger.
      added.Padding({11, 4, 11, 5});
      if (const auto letter = spark::json::Text(entry, L"accessKey"); letter && !letter->empty()) added.Tag(box_value(to_hstring(*letter)));
      // These keys choose among the items beside the selected one, whichever submenu it is in.
      added.KeyDown([weak = weak_from_this()](auto const &sender, Xaml::Input::KeyRoutedEventArgs const &args) {
        const auto self = weak.lock();
        const auto items = self && self->flyout_ ? Beside(self->flyout_.Items(), sender) : nullptr;
        if (items && (GoToEnd(items, args.Key()) || ChooseByLetter(items, args.Key()))) args.Handled(true);
      });
      target.Append(added);
    }
  }
  static Xaml::Controls::IconElement MakeIcon(std::string const &character) {
    Xaml::Controls::FontIcon icon;
    icon.FontFamily(Xaml::Media::FontFamily(L"Segoe Fluent Icons"));
    icon.Glyph(to_hstring(character));
    return icon;
  }

  using Items = Windows::Foundation::Collections::IVector<Xaml::Controls::MenuFlyoutItemBase>;
  /** The list an item is in. An item that kept its list would keep itself, so it is looked up. */
  static Items Beside(Items const &items, Windows::Foundation::IInspectable const &wanted) {
    for (auto const &item : items) {
      if (item == wanted) return items;
      if (const auto submenu = item.try_as<Xaml::Controls::MenuFlyoutSubItem>()) if (const auto found = Beside(submenu.Items(), wanted)) return found;
    }
    return nullptr;
  }
  static bool Selectable(Xaml::Controls::MenuFlyoutItemBase const &item) { return item.IsEnabled() && !item.try_as<Xaml::Controls::MenuFlyoutSeparator>(); }
  static bool GoToEnd(Items const &items, Windows::System::VirtualKey key) {
    const bool last = key == Windows::System::VirtualKey::End;
    if (!last && key != Windows::System::VirtualKey::Home) return false;
    for (uint32_t index = 0; index < items.Size(); ++index) {
      if (const auto item = items.GetAt(last ? items.Size() - 1 - index : index); Selectable(item)) return item.Focus(Xaml::FocusState::Keyboard);
    }
    return false;
  }
  static bool ChooseByLetter(Items const &items, Windows::System::VirtualKey key) {
    const auto code = static_cast<int>(key);
    if (!(code >= 'A' && code <= 'Z') && !(code >= '0' && code <= '9')) return false;
    for (auto const &item : items) {
      const auto letter = unbox_value_or<hstring>(item.Tag(), L"");
      if (!item.IsEnabled() || letter.size() != 1 || std::towupper(letter[0]) != static_cast<wint_t>(code)) continue;
      item.Focus(Xaml::FocusState::Keyboard);
      // WinUI's own way to choose a menu item, which clicks it or opens its submenu.
      const auto peer = Xaml::Automation::Peers::FrameworkElementAutomationPeer::CreatePeerForElement(item);
      if (const auto invoke = peer.GetPattern(Xaml::Automation::Peers::PatternInterface::Invoke).try_as<Xaml::Automation::Provider::IInvokeProvider>()) invoke.Invoke();
      else if (const auto toggle = peer.GetPattern(Xaml::Automation::Peers::PatternInterface::Toggle).try_as<Xaml::Automation::Provider::IToggleProvider>()) toggle.Toggle();
      else if (const auto expand = peer.GetPattern(Xaml::Automation::Peers::PatternInterface::ExpandCollapse).try_as<Xaml::Automation::Provider::IExpandCollapseProvider>()) expand.Expand();
      return true;
    }
    return false;
  }

  void Opened(bool keyboard, bool menuBar, bool first) {
    Prepare(keyboard, menuBar);
    // WinUI finishes the first menu of a window only once it is open, and then goes to the first item by itself.
    if (first) flyout_.DispatcherQueue().TryEnqueue(Microsoft::UI::Dispatching::DispatcherQueuePriority::Low, [weak = weak_from_this(), keyboard, menuBar] { if (const auto self = weak.lock()) self->Prepare(keyboard, menuBar); });
  }
  void Prepare(bool keyboard, bool menuBar) {
    if (!flyout_ || !flyout_.IsOpen() || !flyout_.Items().Size()) return;
    const bool watched = static_cast<bool>(presenter_);
    for (auto element = flyout_.Items().GetAt(0).as<Xaml::DependencyObject>(); element && !presenter_; element = Xaml::Media::VisualTreeHelper::GetParent(element))
      presenter_ = element.try_as<Xaml::Controls::MenuFlyoutPresenter>();
    if (presenter_ && !watched) {
      // The menu's own keys come first. What it leaves goes to the menu beside it, or to a letter while no item is selected.
      presenter_.KeyDown([weak = weak_from_this(), menuBar](auto const &, Xaml::Input::KeyRoutedEventArgs const &args) {
        const auto self = weak.lock();
        if (!self || !self->flyout_ || args.Handled()) return;
        const auto key = args.Key();
        const bool left = key == Windows::System::VirtualKey::Left, right = key == Windows::System::VirtualKey::Right;
        if (menuBar && (left || (right && !args.OriginalSource().try_as<Xaml::Controls::MenuFlyoutSubItem>()))) {
          self->result_ = left ? R"({"navigate":"left"})" : R"({"navigate":"right"})";
          args.Handled(true);
          self->Close();
        } else if (GoToEnd(self->flyout_.Items(), key) || ChooseByLetter(self->flyout_.Items(), key)) args.Handled(true);
      });
    }
    SelectFirst(keyboard);
  }
  /** A list of choices starts at the chosen one, as in a combo box. */
  void SelectFirst(bool keyboard) {
    Xaml::Controls::MenuFlyoutItemBase first{nullptr};
    for (auto const &item : flyout_.Items()) {
      const auto choice = item.try_as<Xaml::Controls::RadioMenuFlyoutItem>();
      if (!first && Selectable(item)) first = item;
      if (!choice) break;
      if (choice.IsChecked()) { choice.Focus(keyboard ? Xaml::FocusState::Keyboard : Xaml::FocusState::Pointer); return; }
    }
    if (keyboard && first) first.Focus(Xaml::FocusState::Keyboard);
  }

  void Close() {
    if (std::exchange(closing_, true)) return;
    const auto self = shared_from_this();
    if (flyout_ && flyout_.IsOpen()) flyout_.Hide();
    // A menu that never opened has no Closed event.
    else Finish();
  }
  void Finish() {
    if (!done_) return;
    const auto self = shared_from_this();
    if (current_ == self) {
      current_ = nullptr;
      Keyboard::Get().Suspend(false);
      for (auto const &[hwnd, anchor] : anchors_) anchor.source.SiteBridge().Hide();
      // The control that had the keyboard gets it back before the command runs, because Paste and the like act on it.
      if (!next_ && IsWindow(focused_) && GetAncestor(focused_, GA_ROOT) == GetActiveWindow()) SetFocus(focused_);
    }
    presenter_ = nullptr;
    flyout_ = nullptr;
    std::exchange(done_, nullptr)(result_);
    if (const auto next = std::exchange(next_, nullptr)) try { next->Open(next->request_); } catch (...) { next->Finish(); }
  }
};
}  // namespace winrt::SparkWindowsShell
