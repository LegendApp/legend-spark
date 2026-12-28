#include "FixedVersion.h"
#include "Test.h"

#include <algorithm>

using namespace spark;

int main() {
  auto version = LoadedVersion(L"kernel32.dll");
  EXPECT(std::count(version.begin(), version.end(), L'.') == 2);
  EXPECT(LoadedVersion(L"not-loaded.dll").empty());
  // Without React Native Windows 0.83.2 nothing is changed, and the reason says which version there is.
  EXPECT(WhyNotFixed().find(L"0.83.2. This app has another version.") != std::wstring::npos);
  return Finish();
}
