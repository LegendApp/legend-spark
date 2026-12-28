#include "TextLanguage.h"
#include "Test.h"

using namespace spark;

int main() {
  using namespace languages;
  using User = std::vector<std::wstring_view>;
  EXPECT(TextLanguage(L"plain gjpq \u00e9 \u0416", {japanese}).empty() && TextLanguage(L"", {}).empty());
  // The script tells, whatever the user reads.
  EXPECT(TextLanguage(L"\u8a2d\u5b9a\u3092\u958b\u304f", {simplified}) == japanese && TextLanguage(L"\uff76\uff85", {}) == japanese);
  EXPECT(TextLanguage(L"\uc124\uc815 \u8a2d\u5b9a", {japanese}) == korean && TextLanguage(L"\u3105\u3106", {}) == traditional);
  // Characters that several languages write go to the user's own.
  for (const auto language : {japanese, simplified, traditional}) EXPECT(TextLanguage(L"\u5927\u5c0f", User{language}) == language);
  EXPECT(TextLanguage(L"\u5927\u5c0f", {traditional, japanese}) == traditional && TextLanguage(L"\u5927\u5c0f", {}) == japanese);
  // Simplified and traditional characters that Japanese does not have.
  EXPECT(TextLanguage(L"\u8fd9\u4eec\u8bbe\u7f6e", {japanese}) == simplified && TextLanguage(L"\u8fd9\u4eec\u8bbe\u7f6e", {}) == simplified);
  EXPECT(TextLanguage(L"\u4f60\u5011\u7684", {simplified}) == traditional);
  EXPECT(TextLanguage(L"\u8a2d\u5b9a", {simplified, traditional}) == traditional);
  return Finish();
}
