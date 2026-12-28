#pragma once
#include <windows.h>

#include <d2d1.h>
#include <richedit.h>
#include <textserv.h>

#include <algorithm>
#include <utility>

namespace spark {
/** The least a text service needs to exist. */
struct TextHost : ITextHost {
  CHARFORMATW character{sizeof(CHARFORMATW)};
  PARAFORMAT paragraph{sizeof(PARAFORMAT)};
  HRESULT __stdcall QueryInterface(REFIID, void **object) override { *object = nullptr; return E_NOINTERFACE; }
  ULONG __stdcall AddRef() override { return 1; }
  ULONG __stdcall Release() override { return 1; }
  HDC TxGetDC() override { return GetDC(nullptr); }
  INT TxReleaseDC(HDC context) override { return ReleaseDC(nullptr, context); }
  BOOL TxShowScrollBar(INT, BOOL) override { return FALSE; }
  BOOL TxEnableScrollBar(INT, INT) override { return FALSE; }
  BOOL TxSetScrollRange(INT, LONG, INT, BOOL) override { return FALSE; }
  BOOL TxSetScrollPos(INT, INT, BOOL) override { return FALSE; }
  void TxInvalidateRect(LPCRECT, BOOL) override {}
  void TxViewChange(BOOL) override {}
  BOOL TxCreateCaret(HBITMAP, INT, INT) override { return FALSE; }
  BOOL TxShowCaret(BOOL) override { return FALSE; }
  BOOL TxSetCaretPos(INT, INT) override { return FALSE; }
  BOOL TxSetTimer(UINT, UINT) override { return FALSE; }
  void TxKillTimer(UINT) override {}
  void TxScrollWindowEx(INT, INT, LPCRECT, LPCRECT, HRGN, LPRECT, UINT) override {}
  void TxSetCapture(BOOL) override {}
  void TxSetFocus() override {}
  void TxSetCursor(HCURSOR, BOOL) override {}
  BOOL TxScreenToClient(LPPOINT) override { return FALSE; }
  BOOL TxClientToScreen(LPPOINT) override { return FALSE; }
  HRESULT TxActivate(LONG *) override { return S_OK; }
  HRESULT TxDeactivate(LONG) override { return S_OK; }
  HRESULT TxGetClientRect(LPRECT rect) override { *rect = {0, 0, 100, 100}; return S_OK; }
  HRESULT TxGetViewInset(LPRECT rect) override { *rect = {}; return S_OK; }
  HRESULT TxGetCharFormat(CHARFORMATW const **format) override { *format = &character; return S_OK; }
  HRESULT TxGetParaFormat(PARAFORMAT const **format) override { *format = &paragraph; return S_OK; }
  COLORREF TxGetSysColor(int index) override { return GetSysColor(index); }
  HRESULT TxGetBackStyle(TXTBACKSTYLE *style) override { *style = TXTBACK_TRANSPARENT; return S_OK; }
  HRESULT TxGetMaxLength(DWORD *length) override { *length = INFINITE; return S_OK; }
  HRESULT TxGetScrollBars(DWORD *bars) override { *bars = 0; return S_OK; }
  HRESULT TxGetPasswordChar(TCHAR *) override { return S_FALSE; }
  HRESULT TxGetAcceleratorPos(LONG *position) override { *position = -1; return S_OK; }
  HRESULT TxGetExtent(LPSIZEL) override { return E_NOTIMPL; }
  HRESULT OnTxCharFormatChange(CHARFORMATW const *) override { return S_OK; }
  HRESULT OnTxParaFormatChange(PARAFORMAT const *) override { return S_OK; }
  HRESULT TxGetPropertyBits(DWORD, DWORD *bits) override { *bits = 0; return S_OK; }
  HRESULT TxNotify(DWORD, void *) override { return S_OK; }
  HIMC TxImmGetContext() override { return nullptr; }
  void TxImmReleaseContext(HIMC) override {}
  HRESULT TxGetSelectionBarWidth(LONG *width) override { *width = 0; return S_OK; }
};

/** Repairs the text services React Native Windows 0.83 draws its fields with. All fields share the table this changes. */
class TextFields {
 public:
  static void Fix() {
    static bool done = false;
    if (std::exchange(done, true)) return;
    TextHost host;
    if (const auto services = Create(host)) {
      const auto words = reinterpret_cast<ITextHost **>(services);
      for (int word = 1; word < 32 && !hostWord; word++) if (words[word] == &host) hostWord = word;
      const auto table = *reinterpret_cast<void ***>(services);
      Replace(table[3], send, &Send);
      Replace(table[7], cursor, &Cursor);
      Replace(table[9], activate, &Activate);
      Replace(table[14], set, &Set);
      Replace(table[17], measure, &Measure);
      Replace(table[19], change, &Change);
      Replace(table[22], draw, &Draw);
      services->Release();
    }
  }

  /** The caller releases it. */
  static ITextServices2 *Create(ITextHost &host) {
    const auto library = LoadLibraryExW(L"msftedit.dll", nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32);
    if (!library) return nullptr;
    const auto create = reinterpret_cast<PCreateTextServices>(GetProcAddress(library, "CreateTextServices"));
    const auto id = reinterpret_cast<IID const *>(GetProcAddress(library, "IID_ITextServices2"));
    IUnknown *unknown = nullptr;
    ITextServices2 *services = nullptr;
    if (!create || !id || FAILED(create(nullptr, &host, &unknown))) return nullptr;
    unknown->QueryInterface(*id, reinterpret_cast<void **>(&services));
    unknown->Release();
    return services;
  }

 private:
  /** The scripts before these are in every font Windows' own apps use. */
  static constexpr wchar_t otherScripts = 0x590;
  /** EM_SETDPI, which the Windows SDK does not declare. */
  static constexpr UINT setDpi = WM_USER + 328;
  /**
   * How far a field may be from its window. The text services throw from about 200,000 pixels at 100%, wherever they lay out text
   * or place the caret, and may then never return. A field at the start of a long document gets there when that is scrolled.
   */
  static constexpr LONG reach = 100'000;
  using ClientRect = HRESULT(__stdcall *)(ITextHost *, RECT *);
  using SetCaret = BOOL(__stdcall *)(ITextHost *, INT, INT);
  using ConvertPoint = BOOL(__stdcall *)(ITextHost *, POINT *);
  /** Where the text services keep the host, which describes the field to them. 0 is for not found. */
  static inline int hostWord = 0;
  static inline ClientRect clientRect = nullptr;
  static inline SetCaret setCaret = nullptr;
  static inline ConvertPoint toClient = nullptr;
  static inline ConvertPoint toScreen = nullptr;

  using SetCursorShape = HRESULT(__stdcall *)(ITextServices2 *, DWORD, LONG, void *, DVTARGETDEVICE *, HDC, HDC, RECT const *, INT, INT);
  using ActivateField = HRESULT(__stdcall *)(ITextServices2 *, RECT const *);
  using SetWholeText = HRESULT(__stdcall *)(ITextServices2 *, LPCWSTR);
  static inline SetCursorShape cursor = nullptr;
  static inline ActivateField activate = nullptr;
  static inline SetWholeText set = nullptr;
  using SendText = HRESULT(__stdcall *)(ITextServices2 *, UINT, WPARAM, LPARAM, LRESULT *);
  using ChangeBits = HRESULT(__stdcall *)(ITextServices2 *, DWORD, DWORD);
  using MeasureText = HRESULT(__stdcall *)(ITextServices2 *, DWORD, HDC, HDC, DVTARGETDEVICE *, DWORD, SIZEL const *, LONG *, LONG *);
  using DrawText = HRESULT(__stdcall *)(ITextServices2 *, ID2D1RenderTarget *, RECTL const *, RECT *, LONG);
  static inline SendText send = nullptr;
  static inline ChangeBits change = nullptr;
  static inline MeasureText measure = nullptr;
  static inline DrawText draw = nullptr;

  template <typename Method>
  static void Replace(void *&entry, Method &original, Method replacement) {
    DWORD protection;
    if (!VirtualProtect(&entry, sizeof(entry), PAGE_READWRITE, &protection)) return;
    original = reinterpret_cast<Method>(entry);
    entry = reinterpret_cast<void *>(replacement);
    VirtualProtect(&entry, sizeof(entry), protection, &protection);
  }

  /** An error in the text services costs the field a drawing or a key. React Native Windows would end the app, and lose what is not saved. */
  template <typename Work>
  static HRESULT Guarded(Work const &work) noexcept {
    try { return work(); } catch (...) {
      OutputDebugStringW(L"SparkWindowsShell: a text field did not finish\n");
      return S_FALSE;
    }
  }

  /** For the calls whose failure React Native Windows ends the app for too. */
  template <typename Work>
  static HRESULT Settled(Work const &work) noexcept {
    const auto done = Guarded(work);
    return FAILED(done) ? S_FALSE : done;
  }

  /** All fields of React Native Windows share a table here too. */
  static void Watch(ITextHost *host) {
    if (!host || clientRect) return;
    const auto table = *reinterpret_cast<void ***>(host);
    Replace(table[13], setCaret, &Caret);
    Replace(table[20], toClient, &ToClient);
    Replace(table[21], toScreen, &ToScreen);
    Replace(table[24], clientRect, &Client);
  }

  /** How much farther from the window the field is than the text services hear. */
  static POINT Beyond(RECT const &rect) { return {rect.left - std::clamp(rect.left, -reach, reach), rect.top - std::clamp(rect.top, -reach, reach)}; }
  static POINT Beyond(ITextHost *host) {
    RECT rect{};
    clientRect(host, &rect);
    return Beyond(rect);
  }
  static HRESULT __stdcall Client(ITextHost *self, RECT *rect) {
    const auto done = clientRect(self, rect);
    const auto beyond = Beyond(*rect);
    OffsetRect(rect, -beyond.x, -beyond.y);
    return done;
  }
  static BOOL __stdcall Caret(ITextHost *self, INT x, INT y) {
    // This place is for a caret that is not in view.
    if (x == -32000 && y == -32000) return setCaret(self, x, y);
    const auto beyond = Beyond(self);
    return setCaret(self, x + beyond.x, y + beyond.y);
  }
  static BOOL __stdcall ToClient(ITextHost *self, POINT *point) {
    if (!toClient(self, point)) return FALSE;
    const auto beyond = Beyond(self);
    *point = {point->x - beyond.x, point->y - beyond.y};
    return TRUE;
  }
  static BOOL __stdcall ToScreen(ITextHost *self, POINT *point) {
    const auto beyond = Beyond(self);
    POINT moved{point->x + beyond.x, point->y + beyond.y};
    if (!toScreen(self, &moved)) return FALSE;
    *point = moved;
    return TRUE;
  }

  static HRESULT __stdcall Cursor(ITextServices2 *self, DWORD aspect, LONG index, void *reserved, DVTARGETDEVICE *device, HDC context, HDC target, RECT const *bounds, INT x, INT y) {
    return Guarded([&] { return cursor(self, aspect, index, reserved, device, context, target, bounds, x, y); });
  }
  static HRESULT __stdcall Activate(ITextServices2 *self, RECT const *bounds) {
    if (!bounds) return Settled([&] { return activate(self, bounds); });
    RECT within = *bounds;
    const auto beyond = Beyond(within);
    OffsetRect(&within, -beyond.x, -beyond.y);
    return Settled([&] { return activate(self, &within); });
  }
  static HRESULT __stdcall Set(ITextServices2 *self, LPCWSTR text) { return Guarded([&] { return set(self, text); }); }
  static HRESULT __stdcall Send(ITextServices2 *self, UINT message, WPARAM wParam, LPARAM lParam, LRESULT *result) {
    if (result) *result = 0;
    return Guarded([&] { return Message(self, message, wParam, lParam, result); });
  }

  /**
   * Turning the spelling checker off clears every option, and with it the fonts for scripts the field's own font does not have.
   * A field starts at the scale the user signed in with, and React Native Windows only tells it about scales other than 100%.
   * Choosing plain text is the first thing it does with a field, so that starts it at 100%.
   */
  static HRESULT Message(ITextServices2 *self, UINT message, WPARAM wParam, LPARAM lParam, LRESULT *result) {
    if (message == EM_SETTEXTMODE) {
      if (hostWord) Watch(reinterpret_cast<ITextHost **>(self)[hostWord]);
      send(self, setDpi, USER_DEFAULT_SCREEN_DPI, USER_DEFAULT_SCREEN_DPI, nullptr);
    }
    if (message == EM_SETLANGOPTIONS) lParam |= IMF_AUTOFONT | IMF_AUTOFONTSIZEADJUST | IMF_DUALFONT;
    if (message == WM_CHAR && wParam >= otherScripts && Type(self, static_cast<wchar_t>(wParam), result)) return S_OK;
    return send(self, message, wParam, lParam, result);
  }

  /** A typed character gets the field's own font even when that does not have it. An inserted one gets a font that does. */
  static bool Type(ITextServices2 *self, wchar_t character, LRESULT *result) {
    // Half of an emoji or a rare character, which its other half follows.
    static wchar_t first = 0;
    LRESULT options = 0;
    send(self, EM_GETOPTIONS, 0, 0, &options);
    if (options & ECO_READONLY) return false;
    if (result) *result = 0;
    const auto before = std::exchange(first, IS_HIGH_SURROGATE(character) ? character : wchar_t{0});
    if (first) return true;
    const wchar_t pair[]{before, character, 0};
    send(self, EM_REPLACESEL, TRUE, reinterpret_cast<LPARAM>(IS_LOW_SURROGATE(character) && before ? pair : pair + 1), result);
    return true;
  }

  /** A new character format also gives the field's own font to characters it does not have. Setting the text again finds theirs. */
  static HRESULT __stdcall Change(ITextServices2 *self, DWORD mask, DWORD bits) {
    const auto done = Settled([&] { return change(self, mask, bits); });
    BSTR text = nullptr;
    if (!(mask & bits & TXTBIT_CHARFORMATCHANGE) || FAILED(self->TxGetText(&text)) || !text) return done;
    if (std::any_of(text, text + SysStringLen(text), [](wchar_t character) { return character >= otherScripts; })) {
      LRESULT length = 0, events = 0, ignored = 0;
      // Rich text ends in a paragraph mark that is not part of what was typed.
      GETTEXTLENGTHEX counted{GTL_NUMCHARS | GTL_PRECISE, 1200};
      self->TxSendMessage(EM_GETTEXTLENGTHEX, reinterpret_cast<WPARAM>(&counted), 0, &length);
      if (length >= 0 && length < static_cast<LRESULT>(SysStringLen(text))) text[length] = 0;
      CHARRANGE selection{};
      SETTEXTEX options{ST_KEEPUNDO, 1200};
      self->TxSendMessage(EM_SETEVENTMASK, 0, 0, &events);
      self->TxSendMessage(EM_EXGETSEL, 0, reinterpret_cast<LPARAM>(&selection), &ignored);
      self->TxSendMessage(EM_SETTEXTEX, reinterpret_cast<WPARAM>(&options), reinterpret_cast<LPARAM>(text), &ignored);
      self->TxSendMessage(EM_EXSETSEL, 0, reinterpret_cast<LPARAM>(&selection), &ignored);
      self->TxSendMessage(EM_SETEVENTMASK, 0, events, &ignored);
    }
    SysFreeString(text);
    return done;
  }

  /**
   * A field centers its text by the height reported here, and asks with a limit too large for a LONG. On x64 the conversion
   * gives the smallest LONG, which works. On ARM64 it gives the largest, and the answer is always 0, so the text sits too low.
   */
  static HRESULT __stdcall Measure(ITextServices2 *self, DWORD aspect, HDC context, HDC target, DVTARGETDEVICE *device, DWORD mode, SIZEL const *extent, LONG *width, LONG *height) {
    SIZEL limit = *extent;
    if (limit.cy == MAXLONG) limit.cy = MINLONG;
    return Guarded([&] { return measure(self, aspect, context, target, device, mode, &limit, width, height); });
  }

  /**
   * A field with padding asks to be drawn larger than the size it gives its text services. They then lay the text out again
   * for each size in turn and scroll back to the start, which hides what is typed past the end of the field.
   */
  static HRESULT __stdcall Draw(ITextServices2 *self, ID2D1RenderTarget *target, RECTL const *bounds, RECT *update, LONG view) {
    if (!bounds) return Settled([&] { return draw(self, target, bounds, update, view); });
    RECTL area = *bounds;
    LONG width = 0, height = 0;
    self->TxGetHScroll(nullptr, nullptr, nullptr, &width, nullptr);
    self->TxGetVScroll(nullptr, nullptr, nullptr, &height, nullptr);
    if (width > 0) area.right = (std::min)(area.right, area.left + width);
    if (height > 0) area.bottom = (std::min)(area.bottom, area.top + height);
    return Settled([&] { return draw(self, target, &area, update, view); });
  }
};
}  // namespace spark
