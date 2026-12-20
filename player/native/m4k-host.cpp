// M4K native window host (Windows x64, mingw-w64).
//
// ONE parent window owns everything, so the video and the controls can
// never separate (the v2.2/v2.3 two-top-level-window gluing failed twice
// on Rabby's PC):
//
//   M4K parent (WS_POPUP, DWM glass so the 18px shadow margin is clear)
//   ├── mpv video child   (WS_CHILD, inset by the shadow margin,
//   │                      rounded-corner region; mpv renders via --wid)
//   └── WebView2 overlay  (WS_CHILD, full client, transparent background;
//                          the exact v2.2 HTML skin, unchanged)
//
// WM_SIZE lays out both children in the host process — the OS moves them
// with the parent. There is no sync poll and no offset to drift.
//
// Electron stays the logic brain (mpv IPC, settings, dialogs, thumbnails)
// and talks to this host over stdin/stdout JSON lines. Renderer messages
// are forwarded verbatim; window actions come back the same way.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <windowsx.h>
#include <dwmapi.h>
#include <shellapi.h>
#include <objbase.h>
#include <wrl.h>
#include <string>
#include <vector>
#include <mutex>
#include <thread>
#include <iostream>
#include <sstream>
#include <algorithm>
#include <cmath>
#include "WebView2.h"

using Microsoft::WRL::ComPtr;
static HRESULT OnEnvCreated(HRESULT, ICoreWebView2Environment*);
static HRESULT OnControllerCreated(HRESULT, ICoreWebView2Controller*);
static HRESULT OnWebMessage(ICoreWebView2*, ICoreWebView2WebMessageReceivedEventArgs*);
static HRESULT OnNavCompleted(ICoreWebView2*, ICoreWebView2NavigationCompletedEventArgs*);
// Minimal COM callback adapters (mingw WRL has no Callback<> helper).
#define M4K_HANDLER(Name, Iface, Sig, Call)                                     \
  struct Name : Iface {                                                          \
    volatile LONG ref_ = 1;                                                      \
    STDMETHODIMP QueryInterface(REFIID, void** ppv) override {                   \
      if (!ppv) return E_POINTER;                                                \
      *ppv = static_cast<Iface*>(this); AddRef(); return S_OK;                   \
    }                                                                            \
    STDMETHODIMP_(ULONG) AddRef() override { return InterlockedIncrement(&ref_); } \
    STDMETHODIMP_(ULONG) Release() override {                                    \
      LONG r = InterlockedDecrement(&ref_); if (!r) delete this; return r;       \
    }                                                                            \
    STDMETHODIMP Invoke Sig override { return Call; }                            \
  }
M4K_HANDLER(EnvHandler, ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler,
  (HRESULT r, ICoreWebView2Environment* e), OnEnvCreated(r, e));
M4K_HANDLER(CtrlHandler, ICoreWebView2CreateCoreWebView2ControllerCompletedHandler,
  (HRESULT r, ICoreWebView2Controller* c), OnControllerCreated(r, c));
M4K_HANDLER(MsgHandler, ICoreWebView2WebMessageReceivedEventHandler,
  (ICoreWebView2* s, ICoreWebView2WebMessageReceivedEventArgs* a), OnWebMessage(s, a));
M4K_HANDLER(NavHandler, ICoreWebView2NavigationCompletedEventHandler,
  (ICoreWebView2* s, ICoreWebView2NavigationCompletedEventArgs* a), OnNavCompleted(s, a));

static HWND g_parent = nullptr;
static HWND g_video = nullptr;
static ComPtr<ICoreWebView2Controller> g_controller;
static ComPtr<ICoreWebView2> g_webview;
static std::wstring g_appRoot, g_userData;
static UINT g_dpi = 96;
static bool g_fullscreen = false, g_maximized = false, g_pip = false, g_topmost = false;
static RECT g_savedBounds = {}, g_pipSaved = {};
static bool g_webReady = false;
static std::vector<std::wstring> g_pendingScripts;
static std::mutex g_outMutex;
static const UINT WM_HOST_CMD = WM_APP + 1;
static const int SHADOW_MARGIN_DIP = 18;  // v2.2 skin, unchanged
static const int CORNER_RADIUS_DIP = 14;  // v2.2 skin, unchanged

static double scale() { return g_dpi / 96.0; }
static int dip(int v) { return (int)std::lround(v * scale()); }
static bool square() { return g_fullscreen || g_maximized; }

// ---------- JSON line output ----------
static std::string jsonEscape(const std::string& s) {
  std::string o;
  for (unsigned char c : s) {
    switch (c) {
      case '"': o += "\\\""; break;
      case '\\': o += "\\\\"; break;
      case '\n': o += "\\n"; break;
      case '\r': o += "\\r"; break;
      case '\t': o += "\\t"; break;
      default:
        if (c < 0x20) { char b[8]; snprintf(b, sizeof b, "\\u%04x", c); o += b; }
        else o += (char)c;
    }
  }
  return o;
}
static std::string wideToUtf8(const std::wstring& w) {
  if (w.empty()) return "";
  int n = WideCharToMultiByte(CP_UTF8, 0, w.data(), (int)w.size(), nullptr, 0, nullptr, nullptr);
  std::string s(n, 0);
  WideCharToMultiByte(CP_UTF8, 0, w.data(), (int)w.size(), s.data(), n, nullptr, nullptr);
  return s;
}
static std::wstring utf8ToWide(const std::string& s) {
  if (s.empty()) return L"";
  int n = MultiByteToWideChar(CP_UTF8, 0, s.data(), (int)s.size(), nullptr, 0);
  std::wstring w(n, 0);
  MultiByteToWideChar(CP_UTF8, 0, s.data(), (int)s.size(), w.data(), n);
  return w;
}
static void emit(const std::string& line) {
  std::lock_guard<std::mutex> lock(g_outMutex);
  std::cout << line << "\n" << std::flush;
}
static void emitLog(const std::string& msg) {
  emit("{\"type\":\"log\",\"msg\":\"" + jsonEscape(msg) + "\"}");
}
static void emitState(const char* why) {
  RECT r = {}; GetWindowRect(g_parent, &r);
  std::ostringstream o;
  o << "{\"type\":\"window-state\",\"why\":\"" << why << "\""
    << ",\"fullscreen\":" << (g_fullscreen ? "true" : "false")
    << ",\"maximized\":" << (g_maximized ? "true" : "false")
    << ",\"pip\":" << (g_pip ? "true" : "false")
    << ",\"alwaysOnTop\":" << (g_topmost ? "true" : "false")
    << ",\"rounded\":" << (square() ? "false" : "true")
    << ",\"dpi\":" << g_dpi
    << ",\"bounds\":{\"x\":" << r.left << ",\"y\":" << r.top
    << ",\"width\":" << (r.right - r.left) << ",\"height\":" << (r.bottom - r.top) << "}}";
  emit(o.str());
}

// ---------- minimal JSON field extraction (commands are ours) ----------
static bool jsonString(const std::string& s, const char* key, std::string& out) {
  std::string pat = std::string("\"") + key + "\"";
  size_t p = s.find(pat);
  if (p == std::string::npos) return false;
  p = s.find(':', p + pat.size());
  if (p == std::string::npos) return false;
  p++;
  while (p < s.size() && (s[p] == ' ' || s[p] == '\t')) p++;
  if (p >= s.size() || s[p] != '"') return false;
  p++; out.clear();
  while (p < s.size()) {
    char c = s[p++];
    if (c == '"') return true;
    if (c == '\\' && p < s.size()) {
      char e = s[p++];
      switch (e) {
        case 'n': out += '\n'; break;
        case 'r': out += '\r'; break;
        case 't': out += '\t'; break;
        case 'b': out += '\b'; break;
        case 'f': out += '\f'; break;
        case '/': out += '/'; break;
        case '\\': out += '\\'; break;
        case '"': out += '"'; break;
        case 'u': {
          if (p + 4 > s.size()) return false;
          unsigned cp = (unsigned)strtoul(s.substr(p, 4).c_str(), nullptr, 16); p += 4;
          if (cp >= 0xD800 && cp <= 0xDBFF && p + 6 <= s.size() && s[p] == '\\' && s[p + 1] == 'u') {
            unsigned lo = (unsigned)strtoul(s.substr(p + 2, 4).c_str(), nullptr, 16); p += 6;
            cp = 0x10000 + ((cp - 0xD800) << 10) + (lo - 0xDC00);
          }
          out += wideToUtf8(std::wstring(1, (wchar_t)0)); // placeholder replaced below
          out.pop_back();
          wchar_t buf[2] = {0, 0};
          if (cp < 0x10000) buf[0] = (wchar_t)cp;
          else { cp -= 0x10000; buf[0] = (wchar_t)(0xD800 + (cp >> 10)); buf[1] = (wchar_t)(0xDC00 + (cp & 0x3FF)); }
          out += wideToUtf8(buf);
          break;
        }
        default: out += e; break;
      }
    } else out += c;
  }
  return false;
}
static bool jsonNumber(const std::string& s, const char* key, double& out) {
  std::string pat = std::string("\"") + key + "\"";
  size_t p = s.find(pat);
  if (p == std::string::npos) return false;
  p = s.find(':', p + pat.size());
  if (p == std::string::npos) return false;
  out = strtod(s.c_str() + p + 1, nullptr);
  return true;
}
static bool jsonBool(const std::string& s, const char* key) {
  std::string pat = std::string("\"") + key + "\"";
  size_t p = s.find(pat);
  if (p == std::string::npos) return false;
  p = s.find(':', p + pat.size());
  if (p == std::string::npos) return false;
  return s.compare(p + 1, 5, " true") == 0 || s.compare(p + 1, 4, "true") == 0;
}

// ---------- layout: the glue. Children are positioned relative to the
// parent client area inside WM_SIZE; separation is impossible. ----------
static HWND webviewChild() {
  for (HWND c = GetWindow(g_parent, GW_CHILD); c; c = GetWindow(c, GW_HWNDNEXT))
    if (c != g_video) return c;
  return nullptr;
}
static void layout() {
  if (!g_parent) return;
  RECT rc; GetClientRect(g_parent, &rc);
  int w = rc.right - rc.left, h = rc.bottom - rc.top;
  int m = square() ? 0 : dip(SHADOW_MARGIN_DIP);
  int vw = std::max(50, w - 2 * m), vh = std::max(50, h - 2 * m);
  if (g_video) {
    MoveWindow(g_video, m, m, vw, vh, TRUE);
    if (square()) SetWindowRgn(g_video, nullptr, TRUE);
    else {
      int r = dip(CORNER_RADIUS_DIP);
      HRGN rgn = CreateRoundRectRgn(0, 0, vw + 1, vh + 1, r * 2, r * 2);
      if (rgn) SetWindowRgn(g_video, rgn, TRUE); // region ownership passes to the window
    }
  }
  if (g_controller) {
    RECT b = {0, 0, w, h};
    g_controller->put_Bounds(b);
    HWND wc = webviewChild();
    if (wc) SetWindowPos(wc, HWND_TOP, 0, 0, 0, 0,
      SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
  }
}

static RECT workArea() {
  MONITORINFO mi = {sizeof(mi)};
  HMONITOR mon = MonitorFromWindow(g_parent, MONITOR_DEFAULTTONEAREST);
  GetMonitorInfoW(mon, &mi);
  return mi.rcWork;
}
static RECT monitorRect() {
  MONITORINFO mi = {sizeof(mi)};
  HMONITOR mon = MonitorFromWindow(g_parent, MONITOR_DEFAULTTONEAREST);
  GetMonitorInfoW(mon, &mi);
  return mi.rcMonitor;
}
static void setTopmost(bool on) {
  g_topmost = on;
  SetWindowPos(g_parent, on ? HWND_TOPMOST : HWND_NOTOPMOST, 0, 0, 0, 0,
    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
}
static void windowAction(const std::string& action) {
  RECT r; GetWindowRect(g_parent, &r);
  if (action == "minimize") ShowWindow(g_parent, SW_MINIMIZE);
  else if (action == "show") { ShowWindow(g_parent, SW_RESTORE); SetForegroundWindow(g_parent); }
  else if (action == "close") PostMessageW(g_parent, WM_CLOSE, 0, 0);
  else if (action == "always-on-top") setTopmost(!g_topmost);
  else if (action == "maximize") {
    if (!g_maximized && !g_fullscreen) {
      g_savedBounds = r; RECT wa = workArea();
      g_maximized = true;
      SetWindowPos(g_parent, nullptr, wa.left, wa.top, wa.right - wa.left, wa.bottom - wa.top, SWP_NOZORDER);
    } else if (g_maximized) {
      g_maximized = false;
      SetWindowPos(g_parent, nullptr, g_savedBounds.left, g_savedBounds.top,
        g_savedBounds.right - g_savedBounds.left, g_savedBounds.bottom - g_savedBounds.top, SWP_NOZORDER);
    }
    layout();
  } else if (action == "fullscreen") {
    if (!g_fullscreen) {
      if (!g_maximized) g_savedBounds = r;
      g_fullscreen = true; RECT mr = monitorRect();
      SetWindowPos(g_parent, HWND_TOPMOST, mr.left, mr.top, mr.right - mr.left, mr.bottom - mr.top, 0);
    } else {
      g_fullscreen = false;
      SetWindowPos(g_parent, g_topmost ? HWND_TOPMOST : HWND_NOTOPMOST,
        g_savedBounds.left, g_savedBounds.top,
        g_savedBounds.right - g_savedBounds.left, g_savedBounds.bottom - g_savedBounds.top, 0);
    }
    layout();
  } else if (action == "pip") {
    if (!g_pip) {
      g_pipSaved = r; RECT wa = workArea();
      int w = dip(480), h = dip(270);
      g_pip = true; setTopmost(true);
      SetWindowPos(g_parent, HWND_TOPMOST, wa.right - w - dip(20), wa.bottom - h - dip(20), w, h, 0);
    } else {
      g_pip = false; setTopmost(false);
      SetWindowPos(g_parent, HWND_NOTOPMOST, g_pipSaved.left, g_pipSaved.top,
        g_pipSaved.right - g_pipSaved.left, g_pipSaved.bottom - g_pipSaved.top, 0);
    }
    layout();
  }
  emitState(action.c_str());
}

static void runScript(const std::wstring& js) {
  if (g_webReady && g_webview) g_webview->ExecuteScript(js.c_str(), nullptr);
  else g_pendingScripts.push_back(js);
}

// ---------- commands from Electron (stdin JSON lines) ----------
static void handleCommand(const std::string& line) {
  std::string type;
  if (!jsonString(line, "type", type)) return;
  if (type == "window") {
    std::string action; jsonString(line, "action", action);
    windowAction(action);
  } else if (type == "move-drag") {
    if (g_fullscreen || g_maximized) return;
    double dx = 0, dy = 0; jsonNumber(line, "dx", dx); jsonNumber(line, "dy", dy);
    RECT r; GetWindowRect(g_parent, &r);
    SetWindowPos(g_parent, nullptr, r.left + (int)std::lround(dx * scale()),
      r.top + (int)std::lround(dy * scale()), 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
  } else if (type == "resize-drag") {
    if (g_fullscreen || g_maximized) return;
    double dx = 0, dy = 0; std::string edge;
    jsonNumber(line, "dx", dx); jsonNumber(line, "dy", dy); jsonString(line, "edge", edge);
    int idx = (int)std::lround(dx * scale()), idy = (int)std::lround(dy * scale());
    RECT r; GetWindowRect(g_parent, &r);
    int x = r.left, y = r.top, w = r.right - r.left, h = r.bottom - r.top;
    int minW = dip(480), minH = dip(300);
    if (edge.find('e') != std::string::npos) w = std::max(minW, w + idx);
    if (edge.find('s') != std::string::npos) h = std::max(minH, h + idy);
    if (edge.find('w') != std::string::npos) { int nw = std::max(minW, w - idx); x += w - nw; w = nw; }
    if (edge.find('n') != std::string::npos) { int nh = std::max(minH, h - idy); y += h - nh; h = nh; }
    SetWindowPos(g_parent, nullptr, x, y, w, h, SWP_NOZORDER | SWP_NOACTIVATE);
  } else if (type == "to-renderer") {
    std::string channel, dataJson;
    jsonString(line, "channel", channel); jsonString(line, "dataJson", dataJson);
    if (dataJson.empty()) dataJson = "null";
    runScript(L"window.__m4kHostDispatch&&window.__m4kHostDispatch(\"" +
      utf8ToWide(jsonEscape(channel)) + L"\"," + utf8ToWide(dataJson) + L")");
  } else if (type == "invoke-result") {
    double id = 0; std::string resultJson;
    jsonNumber(line, "id", id); jsonString(line, "resultJson", resultJson);
    if (resultJson.empty()) resultJson = "null";
    std::ostringstream js;
    js << "window.__m4kHostResolve&&window.__m4kHostResolve(" << (long long)id << ","
       << resultJson << ")";
    runScript(utf8ToWide(js.str()));
  } else if (type == "quit") {
    DestroyWindow(g_parent);
  }
  // "ignore-mouse": the shadow margin is part of the overlay child; clicks
  // there land on the overlay instead of passing through (minor, noted).
}

// ---------- renderer shim: same window.m4k API as the Electron preload ----------
static const wchar_t* SHIM_JS = LR"JS(
(() => {
  const listeners = {};
  const pending = new Map();
  let nextId = 1;
  const send = (o) => window.chrome.webview.postMessage(JSON.stringify(o));
  const invoke = (channel, args) => new Promise((resolve) => {
    const id = nextId++; pending.set(id, resolve);
    send({ kind: 'invoke', id, channel, args });
  });
  window.__m4kHostResolve = (id, result) => {
    const r = pending.get(id); if (r) { pending.delete(id); r(result); }
  };
  window.__m4kHostDispatch = (channel, data) => {
    for (const fn of (listeners[channel] || [])) { try { fn(data); } catch (e) {} }
  };
  window.m4k = {
    command: (...args) => send({ kind: 'send', channel: 'mpv-command', args: [args] }),
    set: (name, value) => send({ kind: 'send', channel: 'mpv-set', args: [{ name, value }] }),
    get: (name) => invoke('mpv-get', [name]),
    saveSettings: (s) => send({ kind: 'send', channel: 'settings-save', args: [s] }),
    openDialog: () => invoke('open-dialog', []),
    openFile: (f) => send({ kind: 'send', channel: 'open-file', args: [f] }),
    playSibling: (dir) => send({ kind: 'send', channel: 'play-sibling', args: [dir] }),
    folderFiles: () => invoke('folder-files', []),
    thumbnail: (t) => invoke('thumbnail', [t]),
    clipboard: (t) => send({ kind: 'send', channel: 'clipboard', args: [t] }),
    screenshot: () => invoke('screenshot', []),
    addFontDialog: () => invoke('add-font-dialog', []),
    addFontFiles: (files) => invoke('add-font-files', [files]),
    removeFont: (file) => invoke('remove-font', [file]),
    loadSubDialog: () => invoke('load-sub-dialog', []),
    loadSubFile: (f) => invoke('load-sub-file', [f]),
    setIgnoreMouse: (ignore) => send({ kind: 'send', channel: 'ignore-mouse', args: [!!ignore] }),
    userShaders: () => invoke('user-shaders', []),
    defaultPlayerStatus: () => invoke('default-player-status', []),
    makeDefaultPlayer: () => invoke('make-default-player', []),
    removeDefaultPlayer: () => invoke('remove-default-player', []),
    openUserShaderDir: () => send({ kind: 'send', channel: 'open-user-shader-dir', args: [] }),
    window: (action) => send({ kind: 'send', channel: 'window', args: [action] }),
    moveDrag: (dx, dy) => send({ kind: 'send', channel: 'window-move-drag', args: [{ dx, dy }] }),
    resizeDrag: (dx, dy, edge) => send({ kind: 'send', channel: 'window-resize-drag', args: [{ dx, dy, edge }] }),
    on: (channel, fn) => { (listeners[channel] = listeners[channel] || []).push(fn); }
  };
})();
)JS";

static HRESULT OnWebMessage(ICoreWebView2*, ICoreWebView2WebMessageReceivedEventArgs* args) {
  LPWSTR msg = nullptr;
  if (SUCCEEDED(args->TryGetWebMessageAsString(&msg)) && msg) {
    emit("{\"type\":\"renderer\",\"payload\":" + wideToUtf8(msg) + "}");
    CoTaskMemFree(msg);
  }
  return S_OK;
}
static HRESULT OnNavCompleted(ICoreWebView2*, ICoreWebView2NavigationCompletedEventArgs* args) {
  BOOL ok = FALSE; args->get_IsSuccess(&ok);
  g_webReady = true;
  for (auto& js : g_pendingScripts) g_webview->ExecuteScript(js.c_str(), nullptr);
  g_pendingScripts.clear();
  layout();
  emit(std::string("{\"type\":\"overlay-ready\",\"ok\":") + (ok ? "true" : "false") + "}");
  emitState("overlay-ready");
  return S_OK;
}
static HRESULT OnControllerCreated(HRESULT result, ICoreWebView2Controller* controller) {
  if (FAILED(result) || !controller) {
    emit("{\"type\":\"error\",\"stage\":\"controller\",\"hr\":" + std::to_string((long)result) + "}");
    return S_OK;
  }
  g_controller = controller;
  g_controller->get_CoreWebView2(&g_webview);
  // Transparent overlay: the video child shows through everywhere the
  // HTML skin does not paint (exactly the v2.2 look).
  ComPtr<ICoreWebView2Controller2> c2;
  if (SUCCEEDED(g_controller->QueryInterface(IID_ICoreWebView2Controller2, (void**)c2.GetAddressOf()))) {
    COREWEBVIEW2_COLOR clear = {0, 0, 0, 0};
    c2->put_DefaultBackgroundColor(clear);
  }
  ComPtr<ICoreWebView2Controller4> c4;
  if (SUCCEEDED(g_controller->QueryInterface(IID_ICoreWebView2Controller4, (void**)c4.GetAddressOf()))) c4->put_AllowExternalDrop(FALSE);
  ComPtr<ICoreWebView2Settings> settings;
  if (g_webview && SUCCEEDED(g_webview->get_Settings(&settings))) {
    settings->put_AreDefaultContextMenusEnabled(FALSE);
    settings->put_AreDevToolsEnabled(FALSE);
    settings->put_IsStatusBarEnabled(FALSE);
    settings->put_IsZoomControlEnabled(FALSE);
  }
  EventRegistrationToken tok;
  ComPtr<ICoreWebView2WebMessageReceivedEventHandler> msgH(new MsgHandler());
  g_webview->add_WebMessageReceived(msgH.Get(), &tok);
  ComPtr<ICoreWebView2NavigationCompletedEventHandler> navH(new NavHandler());
  g_webview->add_NavigationCompleted(navH.Get(), &tok);
  ComPtr<ICoreWebView2_3> wv3;
  if (SUCCEEDED(g_webview->QueryInterface(IID_ICoreWebView2_3, (void**)wv3.GetAddressOf())))
    wv3->SetVirtualHostNameToFolderMapping(L"m4k.local", g_appRoot.c_str(),
      COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND_ALLOW);
  g_webview->AddScriptToExecuteOnDocumentCreated(SHIM_JS, nullptr);
  layout();
  g_webview->Navigate(L"https://m4k.local/src/renderer/index.html");
  return S_OK;
}
static HRESULT OnEnvCreated(HRESULT result, ICoreWebView2Environment* env) {
  if (FAILED(result) || !env) {
    emit("{\"type\":\"error\",\"stage\":\"environment\",\"hr\":" + std::to_string((long)result) + "}");
    return S_OK;
  }
  ComPtr<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler> h(new CtrlHandler());
  env->CreateCoreWebView2Controller(g_parent, h.Get());
  return S_OK;
}
static void createWebView() {
  ComPtr<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler> h(new EnvHandler());
  HRESULT hr = CreateCoreWebView2EnvironmentWithOptions(nullptr,
    g_userData.empty() ? nullptr : g_userData.c_str(), nullptr, h.Get());
  if (FAILED(hr))
    emit("{\"type\":\"error\",\"stage\":\"environment-call\",\"hr\":" + std::to_string((long)hr) + "}");
}

static LRESULT CALLBACK parentProc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
  switch (msg) {
    case WM_SIZE:
      layout();
      if (wp == SIZE_MINIMIZED) emitState("minimized");
      else if (wp == SIZE_RESTORED) emitState("restored");
      return 0;
    case WM_MOVE:
      return 0; // children move with the parent — nothing to sync
    case WM_DPICHANGED: {
      g_dpi = HIWORD(wp);
      RECT* sug = (RECT*)lp;
      SetWindowPos(hwnd, nullptr, sug->left, sug->top,
        sug->right - sug->left, sug->bottom - sug->top, SWP_NOZORDER | SWP_NOACTIVATE);
      layout(); emitState("dpi-changed");
      return 0;
    }
    case WM_GETMINMAXINFO: {
      MINMAXINFO* mmi = (MINMAXINFO*)lp;
      mmi->ptMinTrackSize.x = dip(480);
      mmi->ptMinTrackSize.y = dip(300);
      return 0;
    }
    case WM_ERASEBKGND: {
      // Black = transparent through the DWM glass sheet (shadow margin).
      RECT rc; GetClientRect(hwnd, &rc);
      FillRect((HDC)wp, &rc, (HBRUSH)GetStockObject(BLACK_BRUSH));
      return 1;
    }
    case WM_DROPFILES: {
      HDROP drop = (HDROP)wp;
      UINT count = DragQueryFileW(drop, 0xFFFFFFFF, nullptr, 0);
      std::string out = "{\"type\":\"drop-files\",\"files\":[";
      for (UINT i = 0; i < count; i++) {
        wchar_t buf[MAX_PATH];
        DragQueryFileW(drop, i, buf, MAX_PATH);
        if (i) out += ",";
        out += "\"" + jsonEscape(wideToUtf8(buf)) + "\"";
      }
      out += "]}";
      DragFinish(drop);
      emit(out);
      return 0;
    }
    case WM_HOST_CMD: {
      std::string* line = (std::string*)lp;
      handleCommand(*line);
      delete line;
      return 0;
    }
    case WM_CLOSE:
      emit("{\"type\":\"close-request\"}");
      return 0; // Electron quits and tells us to quit; if it is gone, stdin EOF ends us
    case WM_DESTROY:
      emit("{\"type\":\"closed\"}");
      PostQuitMessage(0);
      return 0;
  }
  return DefWindowProcW(hwnd, msg, wp, lp);
}
static LRESULT CALLBACK videoProc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
  if (msg == WM_ERASEBKGND) {
    RECT rc; GetClientRect(hwnd, &rc);
    FillRect((HDC)wp, &rc, (HBRUSH)GetStockObject(BLACK_BRUSH));
    return 1;
  }
  if (msg == WM_DROPFILES) return SendMessageW(g_parent, msg, wp, lp);
  return DefWindowProcW(hwnd, msg, wp, lp);
}

int WINAPI wWinMain(HINSTANCE inst, HINSTANCE, PWSTR, int) {
  SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
  CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
  int argc = 0;
  LPWSTR* argv = CommandLineToArgvW(GetCommandLineW(), &argc);
  int widthDip = 1280, heightDip = 760;
  for (int i = 1; i + 1 < argc; i++) {
    std::wstring a = argv[i];
    if (a == L"--app-root") g_appRoot = argv[++i];
    else if (a == L"--user-data") g_userData = argv[++i];
    else if (a == L"--width") widthDip = _wtoi(argv[++i]);
    else if (a == L"--height") heightDip = _wtoi(argv[++i]);
  }

  WNDCLASSW pc = {};
  pc.lpfnWndProc = parentProc;
  pc.hInstance = inst;
  pc.lpszClassName = L"M4KHostParent";
  pc.hCursor = LoadCursorW(nullptr, IDC_ARROW);
  pc.hbrBackground = (HBRUSH)GetStockObject(BLACK_BRUSH);
  RegisterClassW(&pc);
  WNDCLASSW vc = {};
  vc.lpfnWndProc = videoProc;
  vc.hInstance = inst;
  vc.lpszClassName = L"M4KVideoChild";
  vc.hCursor = LoadCursorW(nullptr, IDC_ARROW);
  vc.hbrBackground = (HBRUSH)GetStockObject(BLACK_BRUSH);
  RegisterClassW(&vc);

  // Center on the primary work area at the requested DIP size.
  HDC screen = GetDC(nullptr);
  g_dpi = GetDeviceCaps(screen, LOGPIXELSX);
  ReleaseDC(nullptr, screen);
  RECT wa = {}; SystemParametersInfoW(SPI_GETWORKAREA, 0, &wa, 0);
  int w = dip(widthDip), h = dip(heightDip);
  int x = wa.left + std::max(0L, (wa.right - wa.left - w) / 2);
  int y = wa.top + std::max(0L, (wa.bottom - wa.top - h) / 2);

  g_parent = CreateWindowExW(WS_EX_APPWINDOW, L"M4KHostParent", L"M4K",
    WS_POPUP | WS_CLIPCHILDREN | WS_MINIMIZEBOX,
    x, y, w, h, nullptr, nullptr, inst, nullptr);
  if (!g_parent) { emit("{\"type\":\"error\",\"stage\":\"parent-window\"}"); return 1; }
  // DWM glass sheet: parent client area is alpha-composited, so the
  // transparent shadow margin + CSS shadow look exactly like v2.2.
  MARGINS margins = {-1, -1, -1, -1};
  DwmExtendFrameIntoClientArea(g_parent, &margins);
  DragAcceptFiles(g_parent, TRUE);

  int m = dip(SHADOW_MARGIN_DIP);
  g_video = CreateWindowExW(0, L"M4KVideoChild", L"",
    WS_CHILD | WS_VISIBLE | WS_CLIPCHILDREN | WS_CLIPSIBLINGS,
    m, m, std::max(50, w - 2 * m), std::max(50, h - 2 * m),
    g_parent, nullptr, inst, nullptr);
  DragAcceptFiles(g_video, TRUE);
  layout();
  ShowWindow(g_parent, SW_SHOW);
  SetForegroundWindow(g_parent);

  std::ostringstream ready;
  ready << "{\"type\":\"ready\",\"parentHwnd\":" << (uintptr_t)g_parent
        << ",\"videoHwnd\":" << (uintptr_t)g_video << ",\"dpi\":" << g_dpi << "}";
  emit(ready.str());
  emitState("ready");

  createWebView();

  // stdin command thread -> parent window message queue (UI thread owns COM).
  std::thread([] {
    std::string line;
    while (std::getline(std::cin, line)) {
      if (!line.empty() && line.back() == '\r') line.pop_back();
      if (line.empty()) continue;
      PostMessageW(g_parent, WM_HOST_CMD, 0, (LPARAM)new std::string(line));
    }
    // Electron went away: do not linger as an orphan window.
    if (g_parent) PostMessageW(g_parent, WM_DESTROY, 0, 0);
  }).detach();

  MSG msg;
  while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
    TranslateMessage(&msg);
    DispatchMessageW(&msg);
  }
  return 0;
}
