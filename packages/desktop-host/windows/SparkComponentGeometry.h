#pragma once
#include <unknwn.h>
#include <cstdint>
#include <windef.h>
#include <algorithm>
#include <string>
#include <winrt/base.h>
// Private ABI for the pinned RNW adapter. Do not alter RNW's existing interfaces.
struct __declspec(uuid("29DAD809-CE78-4F6F-89B4-5DC3BC7AC136")) ISparkComponentGeometry : IUnknown {
  virtual RECT __stdcall SparkClientRect() noexcept = 0;
  virtual int64_t __stdcall SparkHitTest(float x, float y, float *localX, float *localY) noexcept = 0;
};
// File URLs as JavaScript and Windows.Foundation.Uri write them, escaped as UTF-8. UrlCreateFromPathW and PathCreateFromUrlW
// use the machine's ANSI code page instead, which breaks every name outside ASCII.
namespace SparkFileUrl {
inline std::wstring FromPath(std::wstring path) {
  if (path.starts_with(L"\\\\?\\UNC\\")) path = L"\\\\" + path.substr(8); else if (path.starts_with(L"\\\\?\\")) path = path.substr(4);
  std::replace(path.begin(), path.end(), L'\\', L'/');
  std::wstring url = path.starts_with(L"//") ? L"file:" : L"file:///";
  for (unsigned char c : winrt::to_string(path)) {
    if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || (c && std::string_view("-._~/:!&'()*+,;=@$").find(static_cast<char>(c)) != std::string_view::npos)) url += static_cast<wchar_t>(c);
    else { url += L'%'; url += L"0123456789ABCDEF"[c >> 4]; url += L"0123456789ABCDEF"[c & 15]; }
  }
  return url;
}
/** The path with backslashes. Text that is no file URL comes back as it is. */
inline std::wstring ToPath(std::wstring_view url) {
  if (!url.starts_with(L"file:")) return std::wstring(url);
  auto text = winrt::to_string(url.substr(5)); std::string path;
  auto digit = [](char c) { return c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : c >= 'A' && c <= 'F' ? c - 'A' + 10 : -1; };
  for (size_t i = 0; i < text.size(); ++i) {
    if (text[i] == '%' && i + 2 < text.size() && digit(text[i + 1]) >= 0 && digit(text[i + 2]) >= 0) { path += static_cast<char>(digit(text[i + 1]) * 16 + digit(text[i + 2])); i += 2; }
    else path += text[i];
  }
  if (path.starts_with("//localhost/") && path.size() > 13 && path[13] == ':') path.erase(0, 11); else if (path.starts_with("///")) path.erase(0, 2);
  if (path.size() > 2 && path[0] == '/' && path[2] == ':') path.erase(0, 1);
  std::wstring result(winrt::to_hstring(path)); std::replace(result.begin(), result.end(), L'/', L'\\');
  return result;
}
}
