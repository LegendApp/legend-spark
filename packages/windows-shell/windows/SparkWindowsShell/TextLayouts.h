#pragma once
#include "TextLanguage.h"

#include <dwrite.h>

#include <utility>

#pragma comment(lib, "dwrite.lib")

namespace spark {
/**
 * Draws Japanese, Chinese and Korean in their own fonts. React Native Windows names no language when it lays out text, and
 * DirectWrite then takes the Japanese font for every Chinese character. All of the process's text shares the table this changes.
 */
class TextLayouts {
 public:
  static void Fix() {
    static bool done = false;
    if (std::exchange(done, true)) return;
    IDWriteFactory *factory = nullptr;
    if (FAILED(DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED, __uuidof(IDWriteFactory), reinterpret_cast<IUnknown **>(&factory)))) return;
    auto &entry = (*reinterpret_cast<void ***>(factory))[18];
    DWORD protection;
    if (VirtualProtect(&entry, sizeof(entry), PAGE_READWRITE, &protection)) {
      create = reinterpret_cast<CreateLayout>(entry);
      entry = reinterpret_cast<void *>(&Create);
      VirtualProtect(&entry, sizeof(entry), protection, &protection);
    }
    factory->Release();
  }

 private:
  using CreateLayout = HRESULT(__stdcall *)(IDWriteFactory *, WCHAR const *, UINT32, IDWriteTextFormat *, FLOAT, FLOAT, IDWriteTextLayout **);
  static inline CreateLayout create = nullptr;

  static HRESULT __stdcall Create(IDWriteFactory *self, WCHAR const *text, UINT32 length, IDWriteTextFormat *format, FLOAT width, FLOAT height, IDWriteTextLayout **layout) {
    const auto result = create(self, text, length, format, width, height, layout);
    if (FAILED(result) || !text) return result;
    // The names are literals, so they end in a zero.
    if (const auto language = TextLanguage({text, length}); !language.empty()) (*layout)->SetLocaleName(language.data(), {0, length});
    return result;
  }
};
}  // namespace spark
