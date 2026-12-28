#include "FillClient.h"
#include "Test.h"

#include <vector>

#pragma comment(lib, "user32.lib")

/** The limits of the window, and the heights its content was told. */
static POINT smallest{}, largest{20000, 20000};
static std::vector<int> heights;

static LRESULT CALLBACK Procedure(HWND hwnd, UINT message, WPARAM wParam, LPARAM lParam) {
  if (message == WM_GETMINMAXINFO) {
    const auto limits = reinterpret_cast<MINMAXINFO *>(lParam);
    limits->ptMinTrackSize = smallest;
    limits->ptMaxTrackSize = largest;
    return 0;
  }
  // The whole window is content, as with a title bar that the app draws.
  if (message == WM_NCCALCSIZE) return 0;
  if (message == WM_SIZE) heights.push_back(HIWORD(lParam));
  return DefWindowProcW(hwnd, message, wParam, lParam);
}

int main() {
  WNDCLASSW type{};
  type.lpfnWndProc = Procedure;
  type.hInstance = GetModuleHandleW(nullptr);
  type.lpszClassName = L"SparkFillClientTest";
  RegisterClassW(&type);

  const POINT limits[][2]{{{100, 100}, {20000, 20000}}, {{640, 460}, {20000, 20000}}, {{100, 100}, {640, 460}}, {{640, 460}, {640, 460}}};
  for (auto const &[least, most] : limits) {
    smallest = least;
    largest = most;
    const auto hwnd = CreateWindowExW(0, type.lpszClassName, L"", WS_OVERLAPPEDWINDOW, 50, 60, 640, 460, nullptr, nullptr, type.hInstance, nullptr);
    RECT before, after;
    GetWindowRect(hwnd, &before);
    EXPECT(before.right - before.left == 640 && before.bottom - before.top == 460);
    // However often a window opens or leaves full screen, its content is told its size again and the window stays as it was.
    for (int turn = 0; turn < 3; turn++) {
      heights.clear();
      spark::FillClient(hwnd);
      EXPECT((heights == std::vector<int>{459, 460}));
      GetWindowRect(hwnd, &after);
      EXPECT(EqualRect(&before, &after));
    }
    DestroyWindow(hwnd);
  }
  return spark::Finish();
}
