// M4K parent host: ONE native top-level window that owns the video.
// The mpv window is reparented INTO this window as a child (bottom), and
// the Electron controls overlay is OWNED by this window (Windows keeps an
// owned window above its owner at all times). Result: video can never
// cover controls, never be dragged separately, and fullscreen controls
// are structurally above the picture — the reference player's
// single-window behaviour, without replacing the Electron UI.
// Protocol: prints "HWND <decimal>" on stdout, exits when stdin closes.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <cstdio>
#include <dwmapi.h>

static LRESULT CALLBACK WndProc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
  switch (msg) {
    case WM_ERASEBKGND: {
      RECT rc; GetClientRect(hwnd, &rc);
      HBRUSH b = CreateSolidBrush(RGB(0, 0, 0));
      FillRect((HDC)wp, &rc, b); DeleteObject(b);
      return 1;
    }
    case WM_SIZE: {
      // Single-window glue, native + synchronous: every child (mpv video)
      // fills the host client rect in the SAME message that resized the
      // host. No Electron timer/cache can leave video detached small.
      int w = LOWORD(lp), h = HIWORD(lp);
      for (HWND child = GetWindow(hwnd, GW_CHILD); child; child = GetWindow(child, GW_HWNDNEXT)) {
        SetWindowPos(child, nullptr, 0, 0, w, h,
          SWP_NOACTIVATE | SWP_NOZORDER | SWP_NOOWNERZORDER);
      }
      return 0;
    }
    case WM_NCHITTEST: return HTTRANSPARENT; // never take mouse; overlay owns input
    case WM_MOUSEACTIVATE: return MA_NOACTIVATE;
    case WM_DESTROY: PostQuitMessage(0); return 0;
  }
  return DefWindowProcW(hwnd, msg, wp, lp);
}

int WINAPI WinMain(HINSTANCE inst, HINSTANCE, LPSTR, int) {
  SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
  WNDCLASSW wc = {};
  wc.lpfnWndProc = WndProc;
  wc.hInstance = inst;
  wc.lpszClassName = L"M4KParentHost";
  wc.hIcon = LoadIconW(inst, MAKEINTRESOURCEW(1));
  wc.hCursor = LoadCursorW(nullptr, MAKEINTRESOURCEW(32512));
  RegisterClassW(&wc);
  // Hidden at birth: shown by Electron only when the first frame is ready,
  // so no black rectangle ever covers the welcome UI at startup.
  HWND hwnd = CreateWindowExW(WS_EX_APPWINDOW | WS_EX_NOACTIVATE | WS_EX_TRANSPARENT, wc.lpszClassName, L"M4K",
      WS_POPUP | WS_CLIPCHILDREN | WS_CLIPSIBLINGS,
      0, 0, 1280, 720, nullptr, nullptr, inst, nullptr);
  if (!hwnd) return 1;
  // Native DWM shadow + rounded corners (Win11): soft outer depth that
  // follows the rounded frame — not CSS, not square, not gone.
  {
    int corner = 2; // DWMWCP_ROUND
    DwmSetWindowAttribute(hwnd, 33, &corner, sizeof(corner)); // DWMWA_WINDOW_CORNER_PREFERENCE
    MARGINS m = {1, 1, 1, 1};
    DwmExtendFrameIntoClientArea(hwnd, &m); // frame extension => DWM drop shadow
  }
  printf("HWND %llu\n", (unsigned long long)(uintptr_t)hwnd);
  fflush(stdout);
  // Exit when Electron goes away (stdin EOF) so no orphan host remains.
  CreateThread(nullptr, 0, [](LPVOID) -> DWORD { char buf[64]; while (fgets(buf, sizeof buf, stdin)) {} ExitProcess(0); }, nullptr, 0, nullptr);
  MSG msg;
  while (GetMessageW(&msg, nullptr, 0, 0) > 0) { TranslateMessage(&msg); DispatchMessageW(&msg); }
  return 0;
}
