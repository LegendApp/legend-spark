#pragma once
#include "ShellCommon.h"

#include <shlobj_core.h>
#include <wincodec.h>
#include <wincrypt.h>

#pragma comment(lib, "Crypt32.lib")
#pragma comment(lib, "Shell32.lib")
#pragma comment(lib, "Windowscodecs.lib")

namespace winrt::SparkWindowsShell {
/** The app's own icon as a PNG data URI for an image that is `size` pixels, or an empty string. */
inline std::string AppIcon(int size) {
  wchar_t path[MAX_PATH];
  if (!GetModuleFileNameW(nullptr, path, MAX_PATH)) return {};
  HICON icon = nullptr;
  if (SHDefExtractIconW(path, 0, 0, &icon, nullptr, static_cast<UINT>(size)) != S_OK || !icon) return {};
  const auto factory = create_instance<IWICImagingFactory>(CLSID_WICImagingFactory);
  com_ptr<IWICBitmap> bitmap;
  const auto read = factory->CreateBitmapFromHICON(icon, bitmap.put());
  DestroyIcon(icon);
  check_hresult(read);
  com_ptr<IStream> stream;
  check_hresult(CreateStreamOnHGlobal(nullptr, TRUE, stream.put()));
  com_ptr<IWICBitmapEncoder> encoder;
  check_hresult(factory->CreateEncoder(GUID_ContainerFormatPng, nullptr, encoder.put()));
  check_hresult(encoder->Initialize(stream.get(), WICBitmapEncoderNoCache));
  com_ptr<IWICBitmapFrameEncode> frame;
  check_hresult(encoder->CreateNewFrame(frame.put(), nullptr));
  check_hresult(frame->Initialize(nullptr));
  check_hresult(frame->WriteSource(bitmap.get(), nullptr));
  check_hresult(frame->Commit());
  check_hresult(encoder->Commit());

  HGLOBAL memory;
  check_hresult(GetHGlobalFromStream(stream.get(), &memory));
  STATSTG stat{};
  check_hresult(stream->Stat(&stat, STATFLAG_NONAME));
  const auto bytes = static_cast<DWORD>(stat.cbSize.QuadPart);
  const auto data = static_cast<BYTE const *>(GlobalLock(memory));
  DWORD length = 0;
  std::string text;
  if (CryptBinaryToStringA(data, bytes, CRYPT_STRING_BASE64 | CRYPT_STRING_NOCRLF, nullptr, &length)) {
    text.resize(length);
    CryptBinaryToStringA(data, bytes, CRYPT_STRING_BASE64 | CRYPT_STRING_NOCRLF, text.data(), &length);
    text.resize(length);
  }
  GlobalUnlock(memory);
  return text.empty() ? text : "data:image/png;base64," + text;
}
}  // namespace winrt::SparkWindowsShell
