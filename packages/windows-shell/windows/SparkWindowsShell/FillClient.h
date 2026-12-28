#pragma once
#include <windows.h>

#include <initializer_list>

namespace spark {
/**
 * Fits a window's content into a frame that changed. The content keeps its size until the window's own size changes, so this
 * makes the window a pixel shorter for a moment. The window's limits are not asked, because at its smallest size they would
 * refuse that.
 */
inline void FillClient(HWND hwnd) {
  RECT frame;
  if (IsZoomed(hwnd) || IsIconic(hwnd) || !GetWindowRect(hwnd, &frame)) return;
  for (const int less : {1, 0}) SetWindowPos(hwnd, nullptr, 0, 0, frame.right - frame.left, frame.bottom - frame.top - less, SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOSENDCHANGING);
}
}  // namespace spark
