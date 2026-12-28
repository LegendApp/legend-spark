#include "KeyCharacters.h"
#include "Test.h"

#include <vector>

#pragma comment(lib, "user32.lib")

using namespace spark;
using namespace spark::keys;

/** A layout for this test alone. One the user has already stays. */
struct Layout {
  std::vector<HKL> before = All();
  HKL layout;
  explicit Layout(wchar_t const *id) : layout(LoadKeyboardLayoutW(id, KLF_NOTELLSHELL)) {}
  ~Layout() { if (std::find(before.begin(), before.end(), layout) == before.end()) UnloadKeyboardLayout(layout); }
  static std::vector<HKL> All() {
    std::vector<HKL> found(GetKeyboardLayoutList(0, nullptr));
    GetKeyboardLayoutList(static_cast<int>(found.size()), found.data());
    return found;
  }
  bool Types(std::string_view code, std::wstring const &plain, std::wstring const &shifted) const { return Types(KeyWithCode(code), plain, shifted); }
  bool Types(UINT key, std::wstring const &plain, std::wstring const &shifted) const { return Characters(key, layout) == std::pair{plain, shifted}; }
};

int main() {
  const auto before = Layout::All();
  {
    const Layout us(L"00000409");
    EXPECT(us.Types("Slash", L"/", L"?") && us.Types("Equal", L"=", L"+") && us.Types("Minus", L"-", L"_") && us.Types("Comma", L",", L"<"));
    EXPECT(us.Types("Backquote", L"`", L"~") && us.Types("Quote", L"'", L"\"") && us.Types("BracketLeft", L"[", L"{") && us.Types("Digit1", L"1", L"!"));
    EXPECT(us.Types("NumpadAdd", L"+", L"+") && us.Types("NumpadDivide", L"/", L"/") && us.Types("NumpadDecimal", L".", L"."));
  }
  {
    const Layout german(L"00000407");
    EXPECT(german.Types("Digit7", L"7", L"/") && german.Types("Digit0", L"0", L"=") && german.Types("Minus", L"-", L"_") && german.Types("Slash", L"#", L"'"));
    EXPECT(german.Types("Backquote", L"\u00f6", L"\u00d6") && german.Types("NumpadDecimal", L",", L","));
    // The accent beside Backspace waits for a letter, and the Mac tells of no such key either.
    EXPECT(german.Types("BracketRight", L"", L""));
    EXPECT(HasNoCode(VK_OEM_102) && german.Types(VK_OEM_102, L"<", L">"));
  }
  {
    const Layout french(L"0000040c");
    EXPECT(french.Types("Digit6", L"-", L"6") && french.Types("Digit1", L"&", L"1") && french.Types("Period", L";", L".") && french.Types("Slash", L":", L"/") && french.Types("Equal", L"=", L"+"));
    EXPECT(HasNoCode(VK_OEM_8) && french.Types(VK_OEM_8, L"!", L"\u00a7"));
  }
  {
    const Layout us(L"00000409");
    // What an input method takes has no character.
    EXPECT(HasNoCode(VK_PROCESSKEY) && us.Types(VK_PROCESSKEY, L"", L""));
  }
  EXPECT(!HasNoCode(VK_OEM_2) && !HasNoCode('A') && !HasNoCode(VK_F1) && !HasNoCode(VK_SHIFT) && !KeyWithCode("Unidentified") && !KeyWithCode("KeyA"));
  EXPECT(Layout::All() == before);
  return Finish();
}
