#include "KeyMatch.h"
#include "Test.h"

using namespace spark;
using namespace spark::keys;

int main() {
  const auto stroke = [](std::wstring key, std::wstring shifted, uint32_t modifiers) { return Stroke{key, key, shifted, modifiers}; };
  const auto find = [](std::vector<Rule> rules, Stroke const &pressed, std::string const &window = "main") { return Find(rules, pressed, window); };

  EXPECT(find({{L"s", control}}, stroke(L"s", L"S", control)));
  EXPECT(find({{L"S", control}}, stroke(L"s", L"S", control | capsLock)));
  EXPECT(!find({{L"s", control}}, stroke(L"s", L"S", control | shift)));
  EXPECT(find({{L"s", control, true}}, stroke(L"s", L"S", control | shift)));
  EXPECT(!find({{L"s", control}}, stroke(L"s", L"S", 0)));

  // The rule's own spelling comes back, because JavaScript compares it with the shortcut again.
  const auto help = find({{L"?", control}}, stroke(L"/", L"?", control | shift));
  EXPECT(help && help->key == L"?" && help->modifiers == control);
  EXPECT(find({{L"/", control | shift}}, stroke(L"/", L"?", control | shift)));
  EXPECT(find({{L"+", control}}, stroke(L"=", L"+", control | shift)) && find({{L"+", control}}, stroke(L"=", L"+", control)));
  const auto equals = find({{L"+", control}, {L"=", control}}, stroke(L"=", L"+", control));
  EXPECT(equals && equals->key == L"=");

  // A Russian and a French keyboard keep the commands on their usual keys.
  EXPECT(find({{L"s", control}}, Stroke{L"s", L"\u044b", L"\u042b", control}));
  EXPECT(find({{L"1", control}}, Stroke{L"1", L"&", L"1", control}));

  Rule scoped{L"d", control};
  scoped.inEveryWindow = false;
  scoped.windowIds = {"editor"};
  EXPECT(find({scoped}, stroke(L"d", L"D", control), "editor") && !find({scoped}, stroke(L"d", L"D", control)));
  Rule excluded{L"d", control};
  excluded.excludedWindowIds = {"main"};
  EXPECT(!find({excluded}, stroke(L"d", L"D", control)) && find({excluded}, stroke(L"d", L"D", control), "editor"));

  const auto stays = [&](char const *focus, std::wstring key, uint32_t modifiers = 0) { return StaysWith(FocusNamed(focus), stroke(key, key, modifiers)); };
  // Typing and moving in a line stay with a field. A search popup's list still gets Up, Down, Enter and Escape.
  for (const auto key : {L"l", L" ", L"/", L"\x7f", L"\uf728", L"\uf702", L"\uf703", L"\uf729", L"\uf72b"}) EXPECT(stays("text", key) && stays("text", key, shift | capsLock) && !stays("text", key, alt));
  for (const auto key : {L"\r", L"\x1b", L"\t", L"\uf700", L"\uf701", L"\uf704"}) EXPECT(!stays("text", key));
  EXPECT(stays("text", L"c", control) && !stays("text", L"f", control) && !stays("text", L"z", control | shift) && !stays("text", L"\uf702", control));
  EXPECT(stays("paragraphs", L"\r") && stays("paragraphs", L"\uf700", shift) && !stays("paragraphs", L"\r", control) && !stays("paragraphs", L"\x1b"));
  EXPECT(stays("button", L" ") && stays("button", L"\r") && !stays("button", L" ", control) && !stays("button", L"l"));
  EXPECT(!StaysWith(Focus::button, stroke(L" ", L" ", 0), true) && StaysWith(Focus::text, stroke(L" ", L" ", 0), true));
  EXPECT(stays("choices", L"\uf701") && stays("choices", L"\r") && !stays("choices", L"\x1b") && !StaysWith(Focus::choices, stroke(L"\uf701", L"\uf701", 0), true));
  EXPECT(stays("slider", L"\uf702") && StaysWith(Focus::slider, stroke(L"\uf703", L"\uf703", 0), true) && !stays("slider", L" ") && stays("dialog", L"w", control) && !stays("", L"l"));
  return Finish();
}
