// M4K window geometry — pure math, unit-tested (test/run-tests.js).
// Electron bounds are DIP; Win32 SetWindowPos/GetWindowRect are physical px.
'use strict';

// DIP rect -> physical rect at a given display scale factor.
// (main.js prefers screen.dipToScreenRect, which also handles display
// origins; this is the fallback and the tested reference math.)
function dipRectToPhysical(bounds, scaleFactor) {
  const sf = scaleFactor || 1;
  return {
    x: Math.round(bounds.x * sf),
    y: Math.round(bounds.y * sf),
    width: Math.round(bounds.width * sf),
    height: Math.round(bounds.height * sf)
  };
}

// Inset a physical rect by a DIP margin (the transparent shadow ring).
function insetRect(rect, marginDip, scaleFactor) {
  const m = Math.round((marginDip || 0) * (scaleFactor || 1));
  if (!m) return { ...rect };
  return {
    x: rect.x + m,
    y: rect.y + m,
    width: Math.max(50, rect.width - 2 * m),
    height: Math.max(50, rect.height - 2 * m)
  };
}

// Desired mpv video rect (physical px) for an overlay DIP bounds.
// square=true (fullscreen/maximized/fallback) => video fills overlay exactly.
function desiredVideoRect(overlayDipBounds, scaleFactor, marginDip, square) {
  const phys = dipRectToPhysical(overlayDipBounds, scaleFactor);
  return square ? phys : insetRect(phys, marginDip, scaleFactor);
}

// Signed offset of actual vs desired (physical px).
function rectOffset(actual, desired) {
  if (!actual || !desired) return null;
  return {
    dx: actual.x - desired.x,
    dy: actual.y - desired.y,
    dw: actual.width - desired.width,
    dh: actual.height - desired.height
  };
}

// Snap decision: ANY position separation >2px always snaps (never deadbanded
// away — that was the v2.2 separated-window bug). Size jitter <=2px is
// tolerated only when position already matches.
function needsSnap(actual, desired) {
  const o = rectOffset(actual, desired);
  if (!o) return true;
  return Math.abs(o.dx) > 2 || Math.abs(o.dy) > 2 ||
         Math.abs(o.dw) > 2 || Math.abs(o.dh) > 2;
}

// True-fullscreen video rect: the FULL display bounds in physical px —
// no shadow margin, no inset (taskbar covered, square corners).
function fullscreenVideoRect(displayDipBounds, scaleFactor) {
  return dipRectToPhysical(displayDipBounds, scaleFactor);
}

// Overlay window aspect (incl. shadow margin) that makes the VIDEO area
// match the video's own aspect, so windowed playback has no letterbox bars.
function overlayAspectForVideo(videoW, videoH, marginDip, refWidthDip) {
  if (!videoW || !videoH) return null;
  const m = marginDip || 0, refW = refWidthDip || 1280;
  const videoAreaW = Math.max(50, refW - 2 * m);
  const videoAreaH = videoAreaW * videoH / videoW;
  return refW / (videoAreaH + 2 * m);
}

// Fit overlay DIP bounds so the VIDEO AREA (bounds minus shadow margin on
// every side) matches the video's own aspect — no black letterbox band at
// the top/bottom of the frame (Rabby v2.5: window aspect != video aspect,
// mpv keepaspect centred the picture with black above and below).
// Keeps width, adjusts height; if that overflows the work area, shrinks
// width instead. Position is clamped inside the work area. Returns null
// when the video size is unknown.
function fitBoundsToVideo(bounds, videoW, videoH, marginDip, workArea) {
  if (!bounds || !videoW || !videoH) return null;
  const m = marginDip || 0;
  const aspect = videoW / videoH;
  let width = Math.round(bounds.width);
  let height = Math.round((width - 2 * m) / aspect + 2 * m);
  if (workArea) {
    if (height > workArea.height) {
      height = Math.round(workArea.height);
      width = Math.round((height - 2 * m) * aspect + 2 * m);
    }
    if (width > workArea.width) {
      width = Math.round(workArea.width);
      height = Math.round((width - 2 * m) / aspect + 2 * m);
    }
  }
  let x = Math.round(bounds.x + (bounds.width - width) / 2);
  let y = Math.round(bounds.y + (bounds.height - height) / 2);
  if (workArea) {
    x = Math.max(workArea.x, Math.min(x, workArea.x + workArea.width - width));
    y = Math.max(workArea.y, Math.min(y, workArea.y + workArea.height - height));
  }
  return { x, y, width, height };
}
// How far the video area's aspect is from the video's (0 = perfect fit).
function aspectMismatch(bounds, videoW, videoH, marginDip) {
  if (!bounds || !videoW || !videoH) return null;
  const m = marginDip || 0;
  const areaW = bounds.width - 2 * m, areaH = bounds.height - 2 * m;
  if (areaW <= 0 || areaH <= 0) return null;
  return Math.abs(areaW / areaH - videoW / videoH) / (videoW / videoH);
}

module.exports = { dipRectToPhysical, insetRect, desiredVideoRect, fullscreenVideoRect,
  overlayAspectForVideo, rectOffset, needsSnap, fitBoundsToVideo, aspectMismatch };
