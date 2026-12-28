#pragma once
#include "ShellCommon.h"

#include <winrt/Microsoft.ReactNative.Composition.Input.h>

/**
 * C++/WinRT leaves these out for pointer events, because only their own libraries normally make them. `HeldPointer` makes some too.
 */
namespace winrt::impl {
#define SPARK_GETTER(Type, Name) \
  int32_t __stdcall get_##Name(Type *value) noexcept final try { *value = static_cast<Type>(this->shim().Name()); return 0; } catch (...) { return to_hresult(); }
#define SPARK_OBJECT(Call) \
  noexcept final try { *value = detach_abi(this->shim().Call); return 0; } catch (...) { return to_hresult(); }

template <typename D>
struct produce<D, Microsoft::UI::Input::IPointerPointProperties> : produce_base<D, Microsoft::UI::Input::IPointerPointProperties> {
  SPARK_GETTER(Windows::Foundation::Rect, ContactRect)
  SPARK_GETTER(bool, IsBarrelButtonPressed)
  SPARK_GETTER(bool, IsCanceled)
  SPARK_GETTER(bool, IsEraser)
  SPARK_GETTER(bool, IsHorizontalMouseWheel)
  SPARK_GETTER(bool, IsInRange)
  SPARK_GETTER(bool, IsInverted)
  SPARK_GETTER(bool, IsLeftButtonPressed)
  SPARK_GETTER(bool, IsMiddleButtonPressed)
  SPARK_GETTER(bool, IsPrimary)
  SPARK_GETTER(bool, IsRightButtonPressed)
  SPARK_GETTER(bool, IsXButton1Pressed)
  SPARK_GETTER(bool, IsXButton2Pressed)
  SPARK_GETTER(int32_t, MouseWheelDelta)
  SPARK_GETTER(float, Orientation)
  SPARK_GETTER(int32_t, PointerUpdateKind)
  SPARK_GETTER(float, Pressure)
  SPARK_GETTER(bool, TouchConfidence)
  SPARK_GETTER(float, Twist)
  SPARK_GETTER(float, XTilt)
  SPARK_GETTER(float, YTilt)
};
template <typename D>
struct produce<D, Microsoft::UI::Input::IPointerPoint> : produce_base<D, Microsoft::UI::Input::IPointerPoint> {
  SPARK_GETTER(uint32_t, FrameId)
  SPARK_GETTER(bool, IsInContact)
  SPARK_GETTER(int32_t, PointerDeviceType)
  SPARK_GETTER(uint32_t, PointerId)
  SPARK_GETTER(Windows::Foundation::Point, Position)
  SPARK_GETTER(uint64_t, Timestamp)
  int32_t __stdcall get_Properties(void **value) SPARK_OBJECT(Properties())
  int32_t __stdcall GetTransformedPoint(void *, void **value) SPARK_OBJECT(Self())
};
template <typename D>
struct produce<D, Microsoft::UI::Input::IPointerEventArgs> : produce_base<D, Microsoft::UI::Input::IPointerEventArgs> {
  SPARK_GETTER(bool, Handled)
  SPARK_GETTER(uint32_t, KeyModifiers)
  int32_t __stdcall put_Handled(bool value) noexcept final { this->shim().Handled(value); return 0; }
  int32_t __stdcall get_CurrentPoint(void **value) SPARK_OBJECT(CurrentPoint())
  int32_t __stdcall GetIntermediatePoints(void **value) SPARK_OBJECT(Points())
  int32_t __stdcall GetIntermediateTransformedPoints(void *, void **value) SPARK_OBJECT(Points())
};
template <typename D>
struct produce<D, Microsoft::ReactNative::Composition::Input::IPointer> : produce_base<D, Microsoft::ReactNative::Composition::Input::IPointer> {
  SPARK_GETTER(int32_t, PointerDeviceType)
  SPARK_GETTER(uint32_t, PointerId)
};
#undef SPARK_OBJECT
#undef SPARK_GETTER
}  // namespace winrt::impl
