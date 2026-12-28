// React Native draws its text and pictures on a graphics device that it creates once. Windows can take a device away, for
// example when a driver updates or the graphics processor resets. React Native never replaces it, and its next picture
// then ends the app. This context gives it a device that Windows cannot take away: Windows' own software one. Windows
// still shows the result with the graphics processor, and recovers from the loss itself.
#include <d2d1_1.h>
#include <d3d11.h>
#include <CompositionSwitcher.Experimental.interop.h>
#include <winrt/Microsoft.Graphics.DirectX.h>
#include <winrt/Microsoft.ReactNative.Composition.Experimental.h>
#include <winrt/Microsoft.UI.Composition.Interop.h>
#include <winrt/Windows.Graphics.DirectX.h>
#pragma comment(lib, "d3d11.lib")

namespace SparkDrawing {
namespace Native = winrt::Microsoft::ReactNative::Composition::Experimental;
namespace Interop = ::Microsoft::ReactNative::Composition::Experimental;
namespace UI = winrt::Microsoft::UI::Composition;

// React Native asks its context, brushes and surfaces for these. They are only in its CompositionHelpers.h, which it does not publish.
struct __declspec(uuid("B7B3E027-6A87-4946-B397-247AAB8634C6")) ICompositor : ::IUnknown {
  virtual UI::Compositor InnerCompositor() const noexcept = 0;
};
struct __declspec(uuid("831CA206-B777-4660-88BC-19EB78045E40")) IInnerBrush : ::IUnknown {
  virtual UI::CompositionBrush InnerBrush() const noexcept = 0;
};
struct __declspec(uuid("4ADDC62F-51D0-4C71-8BE4-3256E628D07A")) IInnerSurface : ::IUnknown {
  virtual UI::ICompositionSurface Inner() const noexcept = 0;
};

struct Brush : winrt::implements<Brush, Native::IDrawingSurfaceBrush, Native::IBrush, IInnerBrush, Interop::ICompositionDrawingSurfaceInterop, IInnerSurface> {
  Brush(UI::Compositor const &compositor, UI::CompositionDrawingSurface const &surface)
      : brush(compositor.CreateSurfaceBrush(surface)), surface(surface), drawing(surface.as<UI::ICompositionDrawingSurfaceInterop>()) {}

  HRESULT BeginDraw(ID2D1DeviceContext **context, float xDpi, float yDpi, POINT *offset) noexcept override {
    const auto result = drawing->BeginDraw(nullptr, __uuidof(ID2D1DeviceContext), reinterpret_cast<void **>(context), offset);
    if (SUCCEEDED(result)) (*context)->SetDpi(xDpi, yDpi);
    return result;
  }
  HRESULT EndDraw() noexcept override { return drawing->EndDraw(); }
  UI::ICompositionSurface Inner() const noexcept override { return surface; }
  UI::CompositionBrush InnerBrush() const noexcept override { return brush; }
  void HorizontalAlignmentRatio(float ratio) { brush.HorizontalAlignmentRatio(ratio); }
  void VerticalAlignmentRatio(float ratio) { brush.VerticalAlignmentRatio(ratio); }
  void Stretch(Native::CompositionStretch stretch) { brush.Stretch(static_cast<UI::CompositionStretch>(stretch)); }

 private:
  UI::CompositionSurfaceBrush brush;
  UI::CompositionDrawingSurface surface;
  winrt::com_ptr<UI::ICompositionDrawingSurfaceInterop> drawing;
};

struct Context : winrt::implements<Context, Native::ICompositionContext, ICompositor, Interop::ICompositionContextInterop> {
  Context(Native::ICompositionContext const &inner) : inner(inner), compositor(Native::MicrosoftCompositionContextHelper::InnerCompositor(inner)) {
    winrt::com_ptr<ID3D11Device> device;
    winrt::check_hresult(D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_WARP, nullptr, D3D11_CREATE_DEVICE_BGRA_SUPPORT, nullptr, 0, D3D11_SDK_VERSION, device.put(), nullptr, nullptr));
    // The shapes that React Native makes with its factory only draw on a device of the same factory.
    winrt::com_ptr<ID2D1Factory1> factory;
    D2DFactory(factory.put());
    winrt::com_ptr<ID2D1Device> drawingDevice;
    winrt::check_hresult(factory->CreateDevice(device.as<IDXGIDevice>().get(), drawingDevice.put()));
    winrt::check_hresult(compositor.as<UI::ICompositorInterop>()->CreateGraphicsDevice(drawingDevice.get(), &graphics));
  }

  Native::IDrawingSurfaceBrush CreateDrawingSurfaceBrush(winrt::Windows::Foundation::Size size, winrt::Windows::Graphics::DirectX::DirectXPixelFormat format, winrt::Windows::Graphics::DirectX::DirectXAlphaMode alpha) {
    return winrt::make<Brush>(compositor, graphics.CreateDrawingSurface(size, static_cast<winrt::Microsoft::Graphics::DirectX::DirectXPixelFormat>(format), static_cast<winrt::Microsoft::Graphics::DirectX::DirectXAlphaMode>(alpha)));
  }
  UI::Compositor InnerCompositor() const noexcept override { return compositor; }
  void D2DFactory(ID2D1Factory1 **factory) noexcept override { inner.as<Interop::ICompositionContextInterop>()->D2DFactory(factory); }

  Native::ISpriteVisual CreateSpriteVisual() { return inner.CreateSpriteVisual(); }
  Native::IScrollVisual CreateScrollerVisual() { return inner.CreateScrollerVisual(); }
  Native::IRoundedRectangleVisual CreateRoundedRectangleVisual() { return inner.CreateRoundedRectangleVisual(); }
  Native::IActivityVisual CreateActivityVisual() { return inner.CreateActivityVisual(); }
  Native::ICaretVisual CreateCaretVisual() { return inner.CreateCaretVisual(); }
  Native::IFocusVisual CreateFocusVisual() { return inner.CreateFocusVisual(); }
  Native::IDropShadow CreateDropShadow() { return inner.CreateDropShadow(); }
  Native::IBrush CreateColorBrush(winrt::Windows::UI::Color color) { return inner.CreateColorBrush(color); }

 private:
  Native::ICompositionContext inner;
  UI::Compositor compositor;
  UI::CompositionGraphicsDevice graphics{nullptr};
};

// React Native puts its context here when it creates the app's window, and reads it when it starts.
static void Install(winrt::Microsoft::ReactNative::ReactInstanceSettings const &settings) {
  const winrt::Microsoft::ReactNative::ReactPropertyBag properties(settings.Properties());
  const winrt::Microsoft::ReactNative::ReactPropertyId<Native::ICompositionContext> id{L"ReactNative.Composition", L"CompositionContext"};
  properties.Set(id, winrt::make<Context>(properties.Get(id)));
}
}
