#pragma once
#include "NativeMenu.h"
#include "PointerInterfaces.h"

#include <intrin.h>

#include <winrt/Microsoft.UI.Dispatching.h>

namespace winrt::SparkWindowsShell {
namespace Lifted = Microsoft::UI::Input;

/**
 * Follows the mouse outside the window while a button is held. React Native Windows hears nothing from there, so a drag stops
 * at the window's edge, and after a release outside, it goes on without a button and React Native ignores the next click.
 * This gives React Native's own handlers the moves and the release they miss.
 */
class HeldPointer {
 public:
  static void Fix() {
    static bool done = false;
    if (std::exchange(done, true)) return;
    const auto factory = get_activation_factory<Lifted::InputPointerSource, Lifted::IInputPointerSourceStatics>();
    Replace(factory, 0, getForIsland, &GetForIsland);
  }
  /** `view` surrounds everything in the window. It takes the pointer when nothing under it wants it. */
  static void SetView(std::string const &windowId, Composition::ComponentView const &view) { Views().insert_or_assign(windowId, make_weak(view)); }

 private:
  using Handler = Windows::Foundation::TypedEventHandler<Lifted::InputPointerSource, Lifted::PointerEventArgs>;
  using Kind = Lifted::PointerUpdateKind;
  using GetSource = int32_t(__stdcall *)(void *, void *, void **) noexcept;
  using AddHandler = int32_t(__stdcall *)(void *, void *, event_token *) noexcept;
  static inline GetSource getForIsland = nullptr;
  static inline AddHandler addMoved = nullptr, addReleased = nullptr;

  static std::map<std::string, weak_ref<Composition::ComponentView>> &Views() {
    static std::map<std::string, weak_ref<Composition::ComponentView>> views;
    return views;
  }

  /** The point that was pressed, at another place. */
  struct Properties : implements<Properties, Lifted::IPointerPointProperties> {
    Properties(Lifted::PointerPointProperties const &pressed, Kind kind) : pressed_(pressed), kind_(kind) {}
    Windows::Foundation::Rect ContactRect() const { return pressed_.ContactRect(); }
    bool IsBarrelButtonPressed() const { return false; }
    bool IsCanceled() const { return false; }
    bool IsEraser() const { return false; }
    bool IsHorizontalMouseWheel() const { return false; }
    bool IsInRange() const { return true; }
    bool IsInverted() const { return false; }
    bool IsLeftButtonPressed() const { return kind_ == Kind::Other && pressed_.IsLeftButtonPressed(); }
    bool IsMiddleButtonPressed() const { return kind_ == Kind::Other && pressed_.IsMiddleButtonPressed(); }
    bool IsPrimary() const { return pressed_.IsPrimary(); }
    bool IsRightButtonPressed() const { return kind_ == Kind::Other && pressed_.IsRightButtonPressed(); }
    bool IsXButton1Pressed() const { return kind_ == Kind::Other && pressed_.IsXButton1Pressed(); }
    bool IsXButton2Pressed() const { return kind_ == Kind::Other && pressed_.IsXButton2Pressed(); }
    int32_t MouseWheelDelta() const { return 0; }
    float Orientation() const { return 0; }
    Kind PointerUpdateKind() const { return kind_; }
    float Pressure() const { return pressed_.Pressure(); }
    bool TouchConfidence() const { return true; }
    float Twist() const { return 0; }
    float XTilt() const { return 0; }
    float YTilt() const { return 0; }

   private:
    Lifted::PointerPointProperties pressed_;
    Kind kind_;
  };
  struct Point : implements<Point, Lifted::IPointerPoint> {
    Point(Lifted::PointerPoint const &pressed, Windows::Foundation::Point position, Kind kind) : pressed_(pressed), position_(position), kind_(kind) {}
    uint32_t FrameId() const { return pressed_.FrameId(); }
    bool IsInContact() const { return kind_ == Kind::Other; }
    Lifted::PointerDeviceType PointerDeviceType() const { ++reads; return pressed_.PointerDeviceType(); }
    uint32_t PointerId() const { ++reads; return pressed_.PointerId(); }
    Windows::Foundation::Point Position() const { ++reads; return position_; }
    Lifted::PointerPointProperties Properties() const { ++reads; return make<HeldPointer::Properties>(pressed_.Properties(), kind_).as<Lifted::PointerPointProperties>(); }
    uint64_t Timestamp() const { return GetTickCount64() * 1000; }
    Lifted::PointerPoint Self() { return get_strong().as<Lifted::PointerPoint>(); }
    /** How often anyone asked about this point. */
    mutable int reads = 0;

   private:
    Lifted::PointerPoint pressed_;
    Windows::Foundation::Point position_;
    Kind kind_;
  };
  struct Args : implements<Args, Lifted::IPointerEventArgs> {
    explicit Args(Lifted::PointerPoint const &point) : point_(point) {}
    Lifted::PointerPoint CurrentPoint() const { return point_; }
    bool Handled() const { return handled_; }
    void Handled(bool value) { handled_ = value; }
    Windows::System::VirtualKeyModifiers KeyModifiers() const {
      const auto held = Keyboard::PressedModifiers();
      return static_cast<Windows::System::VirtualKeyModifiers>((held & keys::control ? 1 : 0) | (held & keys::alt ? 2 : 0) | (held & keys::shift ? 4 : 0) | (held & keys::win ? 8 : 0));
    }
    Windows::Foundation::Collections::IVector<Lifted::PointerPoint> Points() const { return single_threaded_vector<Lifted::PointerPoint>({point_}); }

   private:
    Lifted::PointerPoint point_;
    bool handled_ = false;
  };
  struct Pointer : implements<Pointer, Composition::Input::IPointer> {
    explicit Pointer(uint32_t id) : id_(id) {}
    Composition::Input::PointerDeviceType PointerDeviceType() const { return Composition::Input::PointerDeviceType::Mouse; }
    uint32_t PointerId() const { return id_; }

   private:
    uint32_t id_;
  };

  /** One window's content, with the handlers that React Native has for its pointer. */
  struct Source : std::enable_shared_from_this<Source> {
    explicit Source(void *content) : content_(content) {}
    Handler moved, released;

    void Watch(Lifted::InputPointerSource const &source) {
      source.PointerPressed([self = shared_from_this()](auto const &, Lifted::PointerEventArgs const &args) { self->Pressed(args.CurrentPoint()); });
      source.PointerReleased([self = shared_from_this()](auto const &, Lifted::PointerEventArgs const &args) {
        // Windows sometimes tells of one outside, which React Native ignores. `Tick` sends that one again.
        if (self->Contains(args.CurrentPoint().Position())) self->Stop();
      });
    }

   private:
    /** An island has no weak references. It lives while the pointer is pressed on it, and is held from then until the release. */
    void *content_;
    Microsoft::UI::Content::ContentIsland island_{nullptr};
    Lifted::PointerPoint pressed_{nullptr};
    HWND window_ = nullptr;
    int button_ = 0, late_ = 0;
    POINT last_{};
    Microsoft::UI::Dispatching::DispatcherQueueTimer timer_{nullptr};

    void Pressed(Lifted::PointerPoint const &point) try {
      Keyboard::Get().Clicked();
      NativeMenu::PressedOutside(point.Properties().IsLeftButtonPressed());
      if (pressed_ || point.PointerDeviceType() != Lifted::PointerDeviceType::Mouse) return;
      const auto kind = point.Properties().PointerUpdateKind();
      const bool swapped = GetSystemMetrics(SM_SWAPBUTTON) != 0;
      switch (kind) {
        case Kind::LeftButtonPressed: button_ = swapped ? VK_RBUTTON : VK_LBUTTON; break;
        case Kind::RightButtonPressed: button_ = swapped ? VK_LBUTTON : VK_RBUTTON; break;
        case Kind::MiddleButtonPressed: button_ = VK_MBUTTON; break;
        case Kind::XButton1Pressed: button_ = VK_XBUTTON1; break;
        case Kind::XButton2Pressed: button_ = VK_XBUTTON2; break;
        default: return;
      }
      copy_from_abi(island_, content_);
      pressed_ = point;
      late_ = 0;
      window_ = Microsoft::UI::GetWindowFromWindowId(island_.Environment().AppWindowId());
      GetCursorPos(&last_);
      if (!timer_) {
        timer_ = Microsoft::UI::Dispatching::DispatcherQueue::GetForCurrentThread().CreateTimer();
        timer_.Interval(std::chrono::milliseconds(15));
        timer_.Tick([weak = weak_from_this()](auto const &, auto const &) { if (const auto self = weak.lock()) self->Tick(); });
      }
      timer_.Start();
    } catch (...) {}
    bool Contains(Windows::Foundation::Point position) const {
      if (!island_) return false;
      const auto size = island_.ActualSize();
      return position.X >= 0 && position.Y >= 0 && position.X < size.x && position.Y < size.y;
    }
    void Stop() {
      pressed_ = nullptr;
      island_ = nullptr;
      if (timer_) timer_.Stop();
    }

    void Tick() try {
      if (!IsWindow(window_)) { Stop(); return; }
      // Windows is dragging a file or the window itself.
      if (!pressed_ || GetCapture()) return;
      POINT cursor;
      if (!GetCursorPos(&cursor)) return;
      const bool inside = GetAncestor(WindowFromPoint(cursor), GA_ROOT) == window_;
      if (GetAsyncKeyState(button_) >= 0) {
        // Inside, the real release is only a moment away, except over the title bar.
        if (inside && ++late_ < 4) return;
        Send(released, cursor, static_cast<Kind>(static_cast<int32_t>(pressed_.Properties().PointerUpdateKind()) + 1));
        Stop();
      } else if (!inside && (cursor.x != last_.x || cursor.y != last_.y)) {
        Send(moved, cursor, Kind::Other);
      }
      last_ = cursor;
    } catch (...) { Stop(); }

    void Send(Handler const &handler, POINT cursor, Kind kind) {
      if (!handler) return;
      // What this tells of can open a dialog of Windows, and the press can end before it closes.
      const auto pressed = pressed_;
      const auto position = island_.CoordinateConverter().ConvertScreenToLocal(Windows::Graphics::PointInt32{cursor.x, cursor.y});
      const auto send = [&] {
        const auto point = make_self<Point>(pressed, position, kind);
        handler(nullptr, make<Args>(point.as<Lifted::PointerPoint>()).as<Lifted::PointerEventArgs>());
        return point->reads;
      };
      // React Native reads the ID and the position to find the view, and stops there when nothing outside the window captured the pointer.
      if (send() > (kind == Kind::Other ? 4 : 3)) return;
      const auto found = Views().find(WindowIdOf(window_));
      const auto view = found == Views().end() ? nullptr : found->second.get();
      if (!view) return;
      const auto pointer = make<Pointer>(pressed.PointerId()).as<Composition::Input::Pointer>();
      view.CapturePointer(pointer);
      send();
      view.ReleasePointerCapture(pointer);
    }
  };
  /** They live as long as the handlers they add. */
  static std::map<void *, std::weak_ptr<Source>> &Sources() {
    static std::map<void *, std::weak_ptr<Source>> sources;
    return sources;
  }

  template <typename Interface, typename Method>
  static void Replace(Interface const &object, size_t index, Method &original, Method replacement) {
    // After the methods that every Windows Runtime object has.
    auto &entry = (*static_cast<void ***>(get_abi(object)))[6 + index];
    if (entry == reinterpret_cast<void *>(replacement)) return;
    DWORD protection;
    if (!VirtualProtect(&entry, sizeof(entry), PAGE_READWRITE, &protection)) return;
    original = reinterpret_cast<Method>(entry);
    entry = reinterpret_cast<void *>(replacement);
    VirtualProtect(&entry, sizeof(entry), protection, &protection);
  }

  static std::shared_ptr<Source> Known(void *source) {
    const auto found = Sources().find(source);
    return found == Sources().end() ? nullptr : found->second.lock();
  }
  static int32_t __stdcall GetForIsland(void *self, void *island, void **result) noexcept {
    const auto answer = getForIsland(self, island, result);
    HMODULE caller = nullptr;
    // React Native asks for the same one again for each cursor, and XAML's menus have islands of their own.
    if (answer < 0 || Known(*result) || !GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT, static_cast<LPCWSTR>(_ReturnAddress()), &caller) || caller != GetModuleHandleW(L"Microsoft.ReactNative.dll")) return answer;
    try {
      Lifted::InputPointerSource source{nullptr};
      copy_from_abi(source, *result);
      Replace(source, 9, addMoved, &AddMoved);
      Replace(source, 13, addReleased, &AddReleased);
      const auto added = std::make_shared<Source>(island);
      added->Watch(source);
      Sources().insert_or_assign(*result, added);
    } catch (...) {}
    return answer;
  }
  static int32_t __stdcall AddMoved(void *self, void *handler, event_token *token) noexcept { return Add(addMoved, &Source::moved, self, handler, token); }
  static int32_t __stdcall AddReleased(void *self, void *handler, event_token *token) noexcept { return Add(addReleased, &Source::released, self, handler, token); }
  static int32_t Add(AddHandler original, Handler Source::*kept, void *self, void *handler, event_token *token) noexcept {
    if (const auto source = Known(self)) copy_from_abi((*source).*kept, handler);
    return original(self, handler, token);
  }
};
}  // namespace winrt::SparkWindowsShell
