#include "pch.h"

#include "ReactPackageProvider.h"
#if __has_include("ReactPackageProvider.g.cpp")
#include "ReactPackageProvider.g.cpp"
#endif

#include "SparkWindowsShell.h"
#include "WindowTheme.h"

using namespace winrt::Microsoft::ReactNative;

namespace winrt::SparkWindowsShell::implementation
{

void ReactPackageProvider::CreatePackage(IReactPackageBuilder const &packageBuilder) noexcept
{
  AddAttributedModules(packageBuilder, true);
  // Before the first window has its content.
  if (spark::WhyNotFixed().empty()) HeldPointer::Fix();
  RegisterWindowTheme(packageBuilder);
  RegisterTabScope(packageBuilder);
}

} // namespace winrt::SparkWindowsShell::implementation
