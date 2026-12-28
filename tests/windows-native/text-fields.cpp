#include "TextFields.h"
#include "Test.h"

#include <string>

#pragma comment(lib, "d2d1.lib")
#pragma comment(lib, "gdi32.lib")
#pragma comment(lib, "user32.lib")

using namespace spark;

/** A field of 218 by 30 points with a padding of 12 and 5, as React Native Windows describes it to its text services. */
struct Field : TextHost {
  /** Where the field is in its window, and its caret. */
  POINT origin{}, caret{};
  bool fails = false;
  HRESULT TxGetClientRect(LPRECT rect) override {
    if (fails) throw 1;
    *rect = {origin.x + 12, origin.y + 5, origin.x + 218, origin.y + 30};
    return S_OK;
  }
  BOOL TxCreateCaret(HBITMAP, INT, INT) override { return TRUE; }
  BOOL TxShowCaret(BOOL) override { return TRUE; }
  BOOL TxSetCaretPos(INT x, INT y) override { caret = {x - origin.x, y - origin.y}; return TRUE; }
  BOOL TxClientToScreen(LPPOINT) override { return TRUE; }
  BOOL TxScreenToClient(LPPOINT) override { return TRUE; }
  HRESULT TxGetScrollBars(DWORD *bars) override { *bars = WS_HSCROLL | ES_AUTOHSCROLL; return S_OK; }
  HRESULT TxGetPropertyBits(DWORD mask, DWORD *bits) override { *bits = mask & (TXTBIT_RICHTEXT | TXTBIT_WORDWRAP | TXTBIT_D2DDWRITE | TXTBIT_D2DSIMPLETYPOGRAPHY); return S_OK; }
};

int main() {
  TextFields::Fix();
  Field field;
  const auto services = TextFields::Create(field);
  EXPECT(services);
  LRESULT result;
  RECT client{0, 0, 218, 30};
  services->OnTxInPlaceActivate(&client);
  services->OnTxUIActivate();
  services->TxSendMessage(WM_SETFOCUS, 0, 0, &result);
  for (const wchar_t letter : std::wstring(L"the quick brown fox jumps over the lazy dog again and again")) services->TxSendMessage(WM_CHAR, letter, 1, &result);

  // A limit too large for a LONG, as each processor converts it.
  const auto context = CreateCompatibleDC(nullptr);
  for (const LONG limit : {LONG{MAXLONG}, static_cast<LONG>(MINLONG)}) {
    SIZEL extent{5768, limit};
    LONG width = 0, height = 0;
    services->TxGetNaturalSize(DVASPECT_CONTENT, context, nullptr, nullptr, TXTNS_FITTOCONTENT, &extent, &width, &height);
    EXPECT(height > 0);
  }

  // What was typed last stays in view when the field is drawn again.
  BITMAPINFO info{{sizeof(BITMAPINFOHEADER), 300, -60, 1, 32, BI_RGB}};
  void *pixels = nullptr;
  SelectObject(context, CreateDIBSection(context, &info, DIB_RGB_COLORS, &pixels, nullptr, 0));
  ID2D1Factory *factory = nullptr;
  ID2D1DCRenderTarget *target = nullptr;
  D2D1CreateFactory(D2D1_FACTORY_TYPE_SINGLE_THREADED, &factory);
  const auto properties = D2D1::RenderTargetProperties(D2D1_RENDER_TARGET_TYPE_DEFAULT, D2D1::PixelFormat(DXGI_FORMAT_B8G8R8A8_UNORM, D2D1_ALPHA_MODE_IGNORE));
  factory->CreateDCRenderTarget(&properties, &target);
  const auto scrolled = [&] { LONG position = 0; services->TxGetHScroll(nullptr, nullptr, &position, nullptr, nullptr); return position; };
  EXPECT(scrolled() > 0);
  for (int drawn = 0; drawn < 3; drawn++) {
    const RECT surface{0, 0, 300, 60};
    RECT atlas{20, 10, 238, 40};
    const RECTL bounds{32, 15, 250, 45};
    target->BindDC(context, &surface);
    target->BeginDraw();
    services->OnTxInPlaceActivate(&atlas);
    services->TxDrawD2D(target, &bounds, nullptr, TXTVIEW_ACTIVE);
    target->EndDraw();
    EXPECT(scrolled() > 0);
  }

  // Japanese keeps a font that has it, also after React Native Windows turns the spelling checker off and sets the field's font.
  services->TxSendMessage(EM_SETTEXTMODE, TM_PLAINTEXT, 0, &result);
  services->TxSendMessage(EM_SETLANGOPTIONS, 0, 0, &result);
  wcscpy_s(field.character.szFaceName, L"Segoe UI Variable Text");
  field.character.dwMask = CFM_FACE;
  services->TxSetText(L"gamma \u65e5\u672c.md");
  services->OnTxPropertyBitsChange(TXTBIT_CHARFORMATCHANGE, TXTBIT_CHARFORMATCHANGE);
  const auto fontAt = [&](LONG position) {
    CHARFORMAT2W format{};
    format.cbSize = sizeof(format);
    services->TxSendMessage(EM_SETSEL, position, position + 1, &result);
    services->TxSendMessage(EM_GETCHARFORMAT, SCF_SELECTION, reinterpret_cast<LPARAM>(&format), &result);
    return std::wstring(format.szFaceName);
  };
  EXPECT(fontAt(1) == field.character.szFaceName && fontAt(7) != field.character.szFaceName);
  GETTEXTLENGTHEX counted{GTL_NUMCHARS | GTL_PRECISE, 1200};
  services->TxSendMessage(EM_GETTEXTLENGTHEX, reinterpret_cast<WPARAM>(&counted), 0, &result);
  BSTR text = nullptr;
  services->TxGetText(&text);
  EXPECT(result == 11 && std::wstring(text, 11) == L"gamma \u65e5\u672c.md");

  // So does Japanese as it is typed, and an emoji arrives in two halves.
  services->TxSetText(L"");
  for (const wchar_t letter : std::wstring(L"a\u65e5b\U0001f600")) services->TxSendMessage(WM_CHAR, letter, 1, &result);
  SysFreeString(text);
  services->TxGetText(&text);
  EXPECT(std::wstring(text, 5) == L"a\u65e5b\U0001f600");
  EXPECT(fontAt(0) == field.character.szFaceName && fontAt(1) != field.character.szFaceName);

  // A new field is at 100%, whatever the scale the user signed in with.
  const auto heightAt = [&](LPARAM dpi, bool started) {
    const auto fresh = TextFields::Create(field);
    fresh->TxSendMessage(WM_USER + 328, dpi, dpi, &result);
    if (started) fresh->TxSendMessage(EM_SETTEXTMODE, TM_PLAINTEXT, 0, &result);
    fresh->TxSetText(L"a");
    SIZEL extent{5768, static_cast<LONG>(MINLONG)};
    LONG width = 0, height = 0;
    fresh->TxGetNaturalSize(DVASPECT_CONTENT, context, nullptr, nullptr, TXTNS_FITTOCONTENT, &extent, &width, &height);
    fresh->Release();
    return height;
  };
  EXPECT(heightAt(192, false) > heightAt(96, false));
  EXPECT(heightAt(192, true) == heightAt(96, false));

  // A field far outside the window, as the title of a long document that is scrolled, draws, types and undoes as one in it.
  const auto redraw = [&](ITextServices2 *fresh) {
    const RECT surface{0, 0, 300, 60};
    RECT atlas{20, 10, 238, 40};
    const RECTL bounds{32, 15, 250, 45};
    target->BindDC(context, &surface);
    target->BeginDraw();
    const bool drawn = SUCCEEDED(fresh->OnTxInPlaceActivate(&atlas)) && fresh->TxDrawD2D(target, &bounds, nullptr, TXTVIEW_ACTIVE) == S_OK;
    target->EndDraw();
    return drawn;
  };
  struct Seen { POINT caret, returned; std::wstring text; };
  const auto typeAt = [&](LPARAM dpi, POINT origin) {
    Field title;
    const auto fresh = TextFields::Create(title);
    fresh->TxSendMessage(EM_SETTEXTMODE, TM_PLAINTEXT, 0, &result);
    fresh->TxSendMessage(WM_USER + 328, dpi, dpi, &result);
    fresh->TxSetText(L"Title");
    fresh->TxSendMessage(WM_SETFOCUS, 0, 0, &result);
    EXPECT(redraw(fresh));
    title.origin = origin;
    const RECT client{origin.x, origin.y, origin.x + 218, origin.y + 30};
    EXPECT(redraw(fresh) && fresh->OnTxInPlaceActivate(&client) == S_OK);
    fresh->TxSendMessage(EM_SETSEL, 5, 5, &result);
    for (const wchar_t letter : std::wstring(L"abc")) EXPECT(fresh->TxSendMessage(WM_CHAR, letter, 1, &result) == S_OK);
    EXPECT(fresh->OnTxPropertyBitsChange(TXTBIT_CHARFORMATCHANGE, TXTBIT_CHARFORMATCHANGE) == S_OK && redraw(fresh));
    Seen seen{title.caret, {}, {}};
    BSTR typed = nullptr;
    fresh->TxGetText(&typed);
    seen.text = std::wstring(typed, 8);
    SysFreeString(typed);
    title.origin = {};
    title.caret = {};
    EXPECT(redraw(fresh));
    fresh->TxSendMessage(EM_SETSEL, 2, 2, &result);
    seen.returned = title.caret;
    fresh->TxSendMessage(EM_UNDO, 0, 0, &result);
    fresh->TxGetText(&typed);
    EXPECT(std::wstring(typed, 5) == L"Title" && SysStringLen(typed) < 8);
    SysFreeString(typed);
    fresh->Release();
    return seen;
  };
  for (const LPARAM dpi : {96, 192}) {
    const auto expected = typeAt(dpi, {});
    EXPECT(expected.text == L"Titleabc" && expected.caret.x > expected.returned.x && expected.returned.x > 0);
    for (const POINT origin : {POINT{0, -600'000}, POINT{0, 600'000}, POINT{-600'000, 0}, POINT{0, -90'000}, POINT{0, -50'000'000}}) {
      const auto seen = typeAt(dpi, origin);
      EXPECT(seen.text == expected.text);
      EXPECT(seen.caret.x == expected.caret.x && seen.caret.y == expected.caret.y);
      EXPECT(seen.returned.x == expected.returned.x && seen.returned.y == expected.returned.y);
    }
  }

  // An error does not leave the field.
  Field broken;
  const auto failing = TextFields::Create(broken);
  failing->TxSetText(L"Title");
  broken.fails = true;
  EXPECT(SUCCEEDED(failing->OnTxInPlaceActivate(&client)));
  EXPECT(SUCCEEDED(failing->TxSetText(L"Other")));
  return Finish();
}
