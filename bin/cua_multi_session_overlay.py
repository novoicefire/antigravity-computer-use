# -*- coding: utf-8 -*-
# 檔案用途：多 AI 工作階段（Per-Session）視窗圓角霓虹光暈池、游標圖層隔離守衛與同目標併發排隊閘道。
# 架構原則：以單一 Win32 UI 執行緒驅動多組 SessionOverlaySlot，嚴格依視窗標題隔離各 session 游標，避免互搶圖層或誤藏。

from __future__ import annotations

from collections import deque
import ctypes
from ctypes import wintypes
from dataclasses import dataclass, field
import math
import os
import struct
import threading
import time
from typing import Callable


DEFAULT_SESSION_NAME = "agy-cursor"
PREVIEW_SESSION_NAME = "__preview__"
IGNORED_CURSOR_SESSIONS = frozenset({"agy-chrome-allow"})
MAX_CONCURRENT_SESSIONS = 8
SLOT_EVICT_IDLE_SEC = 60.0
DEFAULT_LOCK_TIMEOUT_SEC = 10.0

CURSOR_OVERLAY_PREFIXES = (
    "Cua.AgentCursorOverlay.",
    "Cua.ProxyCursorOverlay.",
)
CURSOR_OVERLAY_CLASSES = (
    "Cua.AgentCursorOverlay",
    "Cua.ProxyCursorOverlay",
)
GLOW_WINDOW_CLASS = "Cua.TargetWindowGlowBorder"
GLOW_HOST_CLASS = "Cua.GlowManagerHost"

# 預設視覺幾何常數（與 cua_window_glow_proxy.py 保持一致）
BASE_OUTER_GLOW = 14
BASE_CORE_THICKNESS = 4
BASE_INNER_GLOW = 34
BASE_CORNER_RADIUS = 10
IDLE_HOLD_SEC = 3.5
FADE_OUT_SEC = 0.65
PENDING_REVEAL_MAX_SEC = 20.0

# Win32 視窗常數
WS_POPUP = 0x80000000
WS_EX_LAYERED = 0x00080000
WS_EX_TRANSPARENT = 0x00000020
WS_EX_TOPMOST = 0x00000008
WS_EX_TOOLWINDOW = 0x00000080
WS_EX_NOACTIVATE = 0x08000000

GWL_EXSTYLE = -20
GW_HWNDPREV = 3

SWP_NOSIZE = 0x0001
SWP_NOMOVE = 0x0002
SWP_NOACTIVATE = 0x0010
SWP_NOOWNERZORDER = 0x0200

HWND_TOP = wintypes.HWND(0)
HWND_NOTOPMOST = wintypes.HWND(-2 & 0xFFFFFFFFFFFFFFFF)

ULW_ALPHA = 0x00000002
AC_SRC_OVER = 0x00
AC_SRC_ALPHA = 0x01
DIB_RGB_COLORS = 0

DWMWA_EXTENDED_FRAME_BOUNDS = 9
DWMWA_BORDER_COLOR = 34
DWMWA_COLOR_DEFAULT = 0xFFFFFFFF
WDA_EXCLUDEFROMCAPTURE = 0x00000011

WM_DESTROY = 0x0002
WM_TIMER = 0x0113


class POINT(ctypes.Structure):
    _fields_ = [("x", ctypes.c_long), ("y", ctypes.c_long)]


class SIZE(ctypes.Structure):
    _fields_ = [("cx", ctypes.c_long), ("cy", ctypes.c_long)]


class RECT(ctypes.Structure):
    _fields_ = [
        ("left", ctypes.c_long),
        ("top", ctypes.c_long),
        ("right", ctypes.c_long),
        ("bottom", ctypes.c_long),
    ]


class BLENDFUNCTION(ctypes.Structure):
    _fields_ = [
        ("BlendOp", ctypes.c_ubyte),
        ("BlendFlags", ctypes.c_ubyte),
        ("SourceConstantAlpha", ctypes.c_ubyte),
        ("AlphaFormat", ctypes.c_ubyte),
    ]


class BITMAPINFOHEADER(ctypes.Structure):
    _fields_ = [
        ("biSize", wintypes.DWORD),
        ("biWidth", ctypes.c_long),
        ("biHeight", ctypes.c_long),
        ("biPlanes", wintypes.WORD),
        ("biBitCount", wintypes.WORD),
        ("biCompression", wintypes.DWORD),
        ("biSizeImage", wintypes.DWORD),
        ("biXPelsPerMeter", ctypes.c_long),
        ("biYPelsPerMeter", ctypes.c_long),
        ("biClrUsed", wintypes.DWORD),
        ("biClrImportant", wintypes.DWORD),
    ]


class BITMAPINFO(ctypes.Structure):
    _fields_ = [("bmiHeader", BITMAPINFOHEADER), ("bmiColors", wintypes.DWORD * 3)]


WNDPROC = ctypes.WINFUNCTYPE(
    ctypes.c_ssize_t, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM
)


class WNDCLASSEXW(ctypes.Structure):
    _fields_ = [
        ("cbSize", wintypes.UINT),
        ("style", wintypes.UINT),
        ("lpfnWndProc", WNDPROC),
        ("cbClsExtra", ctypes.c_int),
        ("cbWndExtra", ctypes.c_int),
        ("hInstance", wintypes.HINSTANCE),
        ("hIcon", wintypes.HICON),
        ("hCursor", wintypes.HANDLE),
        ("hbrBackground", wintypes.HBRUSH),
        ("lpszMenuName", wintypes.LPCWSTR),
        ("lpszClassName", wintypes.LPCWSTR),
        ("hIconSm", wintypes.HICON),
    ]


if os.name == "nt":
    user32 = ctypes.windll.user32
    gdi32 = ctypes.windll.gdi32
    kernel32 = ctypes.windll.kernel32
    dwmapi = ctypes.windll.dwmapi

    kernel32.GetModuleHandleW.argtypes = [wintypes.LPCWSTR]
    kernel32.GetModuleHandleW.restype = wintypes.HINSTANCE
    user32.DefWindowProcW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
    user32.DefWindowProcW.restype = ctypes.c_ssize_t
    user32.CreateWindowExW.argtypes = [
        wintypes.DWORD, wintypes.LPCWSTR, wintypes.LPCWSTR, wintypes.DWORD,
        ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int,
        wintypes.HWND, wintypes.HMENU, wintypes.HINSTANCE, wintypes.LPVOID,
    ]
    user32.CreateWindowExW.restype = wintypes.HWND
    user32.DestroyWindow.argtypes = [wintypes.HWND]
    user32.DestroyWindow.restype = wintypes.BOOL
    user32.FindWindowExW.argtypes = [wintypes.HWND, wintypes.HWND, wintypes.LPCWSTR, wintypes.LPCWSTR]
    user32.FindWindowExW.restype = wintypes.HWND
    user32.GetWindow.argtypes = [wintypes.HWND, wintypes.UINT]
    user32.GetWindow.restype = wintypes.HWND
    user32.GetWindowLongW.argtypes = [wintypes.HWND, ctypes.c_int]
    user32.GetWindowLongW.restype = ctypes.c_long
    user32.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
    user32.GetWindowTextW.restype = ctypes.c_int
    user32.GetForegroundWindow.argtypes = []
    user32.GetForegroundWindow.restype = wintypes.HWND
    user32.IsWindow.argtypes = [wintypes.HWND]
    user32.IsWindow.restype = wintypes.BOOL
    user32.IsWindowVisible.argtypes = [wintypes.HWND]
    user32.IsWindowVisible.restype = wintypes.BOOL
    user32.IsIconic.argtypes = [wintypes.HWND]
    user32.IsIconic.restype = wintypes.BOOL
    user32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
    user32.ShowWindow.restype = wintypes.BOOL
    user32.SetWindowPos.argtypes = [
        wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT
    ]
    user32.SetWindowPos.restype = wintypes.BOOL
    user32.GetDC.argtypes = [wintypes.HWND]
    user32.GetDC.restype = wintypes.HDC
    user32.ReleaseDC.argtypes = [wintypes.HWND, wintypes.HDC]
    user32.ReleaseDC.restype = ctypes.c_int
    user32.UpdateLayeredWindow.argtypes = [
        wintypes.HWND, wintypes.HDC, ctypes.POINTER(POINT), ctypes.POINTER(SIZE),
        wintypes.HDC, ctypes.POINTER(POINT), wintypes.COLORREF,
        ctypes.POINTER(BLENDFUNCTION), wintypes.DWORD,
    ]
    user32.UpdateLayeredWindow.restype = wintypes.BOOL
    gdi32.CreateCompatibleDC.argtypes = [wintypes.HDC]
    gdi32.CreateCompatibleDC.restype = wintypes.HDC
    gdi32.CreateDIBSection.argtypes = [
        wintypes.HDC, ctypes.POINTER(BITMAPINFO), wintypes.UINT,
        ctypes.POINTER(ctypes.c_void_p), wintypes.HANDLE, wintypes.DWORD,
    ]
    gdi32.CreateDIBSection.restype = wintypes.HBITMAP
    gdi32.SelectObject.argtypes = [wintypes.HDC, wintypes.HGDIOBJ]
    gdi32.SelectObject.restype = wintypes.HGDIOBJ
    gdi32.DeleteObject.argtypes = [wintypes.HGDIOBJ]
    gdi32.DeleteObject.restype = wintypes.BOOL
    gdi32.DeleteDC.argtypes = [wintypes.HDC]
    gdi32.DeleteDC.restype = wintypes.BOOL
else:  # pragma: no cover
    user32 = gdi32 = kernel32 = dwmapi = None


# ---------------------------------------------------------------------------
# 純函式核心邏輯（跨平台可完整單元測試）
# ---------------------------------------------------------------------------
def normalize_session_name(session_name: str | None) -> str:
    """正規化工作階段名稱；空值回退至預設 agy-cursor。"""
    cleaned = str(session_name or "").strip()
    return cleaned or DEFAULT_SESSION_NAME


def should_show_session_badge(session_name: str | None) -> bool:
    """非預設的命名 session（多 AI 模式）顯示游標標籤；單 AI 預設 agy-cursor 保持簡潔。"""
    sess = normalize_session_name(session_name)
    if sess in (DEFAULT_SESSION_NAME, PREVIEW_SESSION_NAME) or sess in IGNORED_CURSOR_SESSIONS:
        return False
    return True


def parse_cursor_overlay_session(window_title: str) -> str | None:
    """由 Cua 游標覆蓋視窗標題解析所屬 session 名稱。

    - 'Cua.AgentCursorOverlay.agy-a' -> 'agy-a'
    - 'Cua.ProxyCursorOverlay.worker-1' -> 'worker-1'
    - 'Cua.AgentCursorOverlay' / 'Cua.ProxyCursorOverlay' -> ''（舊版無後綴）
    - 其他標題 -> None
    """
    title = str(window_title or "").strip()
    if not title:
        return None
    for prefix in CURSOR_OVERLAY_PREFIXES:
        if title.startswith(prefix):
            return title[len(prefix) :].strip()
    if title in CURSOR_OVERLAY_CLASSES:
        return ""
    return None


def select_session_cursor_overlays(
    overlays: list[tuple[int, str]],
    session_name: str,
    *,
    allow_unlabeled: bool = False,
) -> list[int]:
    """從所有游標覆蓋層視窗中，只挑出屬於指定 session 的 HWND。"""
    target_sess = normalize_session_name(session_name)
    if target_sess in IGNORED_CURSOR_SESSIONS or target_sess == PREVIEW_SESSION_NAME:
        return []
    matched: list[int] = []
    for hwnd, title in overlays:
        parsed = parse_cursor_overlay_session(title)
        if parsed is None:
            continue
        if parsed in IGNORED_CURSOR_SESSIONS:
            continue
        if parsed == target_sess:
            matched.append(int(hwnd))
        elif parsed == "" and allow_unlabeled:
            matched.append(int(hwnd))
    return matched


def resolve_dwm_border_owners(
    active_slots: list[tuple[str, int, tuple[int, int, int], float]],
) -> dict[int, tuple[str, tuple[int, int, int]]]:
    """針對每個目標 HWND 決定唯一的光暈／DWM 邊框持有者（最後活躍的 session 優先）。

    active_slots 元素格式：(session_name, target_hwnd, rgb, last_active_ts)
    """
    best_by_hwnd: dict[int, tuple[str, tuple[int, int, int], float]] = {}
    for sess, hwnd, rgb, ts in active_slots:
        if not hwnd or hwnd <= 0:
            continue
        prev = best_by_hwnd.get(hwnd)
        if prev is None or ts >= prev[2]:
            best_by_hwnd[hwnd] = (sess, rgb, ts)
    return {hwnd: (sess, rgb) for hwnd, (sess, rgb, _ts) in best_by_hwnd.items()}


# ---------------------------------------------------------------------------
# 同目標視窗／同分頁寫入排隊閘道（不同視窗與不同 Chrome 分頁 100% 並行）
# ---------------------------------------------------------------------------
DESKTOP_MUTATING_TOOLS = frozenset({
    "click",
    "double_click",
    "right_click",
    "hover",
    "drag",
    "type_text",
    "press_key",
    "hotkey",
    "set_value",
    "scroll",
    "run_steps",
    "invoke_menu",
    "bring_to_front",
    "set_window_frame",
    "kill_app",
})

BROWSER_MUTATING_TOOLS = frozenset({
    "browser_cdp",
    "browser_click",
    "browser_type",
    "browser_select",
    "browser_dialog",
    "browser_set_input_files",
    "browser_pointer",
    "browser_navigate",
})

MUTATING_TOOLS = DESKTOP_MUTATING_TOOLS | BROWSER_MUTATING_TOOLS


@dataclass
class _ActiveLock:
    lock_key: str
    req_id: object
    session: str
    acquired_mono: float


@dataclass
class _QueuedWaiter:
    lock_key: str
    req_id: object
    session: str
    dispatch_fn: Callable[[], None]
    enqueued_mono: float


class TargetConcurrencyGate:
    """針對相同桌面視窗（hwnd）或相同 Chrome 分頁（tab_id）序列化寫入工具，
    同時讓不同視窗或同 Chrome 視窗內的不同分頁完全並行執行。
    """

    def __init__(
        self,
        timeout_sec: float = DEFAULT_LOCK_TIMEOUT_SEC,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._timeout_sec = max(0.5, float(timeout_sec))
        self._clock = clock
        self._lock = threading.Lock()
        self._active_by_key: dict[str, _ActiveLock] = {}
        self._req_to_key: dict[object, str] = {}
        self._queues: dict[str, deque[_QueuedWaiter]] = {}

    @staticmethod
    def compute_target_lock_key(
        tool_name: str, args: dict | None, resolved_hwnd: int = 0
    ) -> str | None:
        """計算該工具呼叫對應的併發資源鍵；唯讀工具回傳 None（完全不排隊）。"""
        if tool_name not in MUTATING_TOOLS:
            return None
        safe_args = args if isinstance(args, dict) else {}
        if tool_name in BROWSER_MUTATING_TOOLS:
            tab_id = safe_args.get("tab_id")
            if isinstance(tab_id, str) and tab_id.strip():
                return f"tab:{tab_id.strip()}"
            if resolved_hwnd > 0:
                return f"hwnd:{resolved_hwnd}"
            btid = safe_args.get("target_id")
            if isinstance(btid, str) and btid.strip():
                return f"browser:{btid.strip()}"
            return None

        if resolved_hwnd > 0:
            return f"hwnd:{resolved_hwnd}"
        wid = safe_args.get("window_id")
        if isinstance(wid, int) and wid > 0:
            return f"hwnd:{wid}"
        pid = safe_args.get("pid")
        if isinstance(pid, int) and pid > 0:
            return f"pid:{pid}"
        return None

    def _evict_expired_locked(self, now: float) -> list[Callable[[], None]]:
        """清理逾時未釋放的鎖，並推進同鍵的下一位等待者，防止單一請求卡死整個視窗。"""
        ready_callbacks: list[Callable[[], None]] = []
        expired_keys = [
            key
            for key, active in self._active_by_key.items()
            if (now - active.acquired_mono) >= self._timeout_sec
        ]
        for key in expired_keys:
            old = self._active_by_key.pop(key, None)
            if old is not None:
                self._req_to_key.pop(old.req_id, None)
            cb = self._promote_next_locked(key, now)
            if cb is not None:
                ready_callbacks.append(cb)
        return ready_callbacks

    def _promote_next_locked(self, lock_key: str, now: float) -> Callable[[], None] | None:
        q = self._queues.get(lock_key)
        if not q:
            self._queues.pop(lock_key, None)
            return None
        waiter = q.popleft()
        if not q:
            self._queues.pop(lock_key, None)
        self._active_by_key[lock_key] = _ActiveLock(
            lock_key=lock_key,
            req_id=waiter.req_id,
            session=waiter.session,
            acquired_mono=now,
        )
        self._req_to_key[waiter.req_id] = lock_key
        return waiter.dispatch_fn

    def acquire_or_enqueue(
        self,
        lock_key: str,
        req_id: object,
        session: str,
        dispatch_fn: Callable[[], None],
    ) -> bool:
        """嘗試立即取得目標鎖；若已被其他呼叫佔用則排入 FIFO 佇列。

        回傳 True 代表已立即取得鎖（呼叫端應立刻執行）；
        回傳 False 代表已進入排隊（釋放或逾時時會自動呼叫 dispatch_fn）。
        """
        now = self._clock()
        expired_callbacks: list[Callable[[], None]] = []
        acquired = False
        with self._lock:
            expired_callbacks = self._evict_expired_locked(now)
            if lock_key not in self._active_by_key:
                self._active_by_key[lock_key] = _ActiveLock(
                    lock_key=lock_key,
                    req_id=req_id,
                    session=normalize_session_name(session),
                    acquired_mono=now,
                )
                self._req_to_key[req_id] = lock_key
                acquired = True
            else:
                q = self._queues.setdefault(lock_key, deque())
                q.append(
                    _QueuedWaiter(
                        lock_key=lock_key,
                        req_id=req_id,
                        session=normalize_session_name(session),
                        dispatch_fn=dispatch_fn,
                        enqueued_mono=now,
                    )
                )
        for cb in expired_callbacks:
            self._invoke_callback(cb)
        return acquired

    def release(self, req_id: object) -> bool:
        """釋放指定 req_id 持有的鎖，並自動觸發同目標下一個排隊中的呼叫。"""
        now = self._clock()
        callbacks: list[Callable[[], None]] = []
        released = False
        with self._lock:
            callbacks.extend(self._evict_expired_locked(now))
            lock_key = self._req_to_key.pop(req_id, None)
            if lock_key is not None:
                active = self._active_by_key.get(lock_key)
                if active is not None and active.req_id == req_id:
                    self._active_by_key.pop(lock_key, None)
                    released = True
                    cb = self._promote_next_locked(lock_key, now)
                    if cb is not None:
                        callbacks.append(cb)
        for cb in callbacks:
            self._invoke_callback(cb)
        return released

    def release_session(self, session: str) -> int:
        """於 end_session 時釋放該 session 持有的鎖並移除未派發的過時排隊項。"""
        target_sess = normalize_session_name(session)
        now = self._clock()
        callbacks: list[Callable[[], None]] = []
        count = 0
        with self._lock:
            for key, q in list(self._queues.items()):
                kept = deque(w for w in q if w.session != target_sess)
                if kept:
                    self._queues[key] = kept
                else:
                    self._queues.pop(key, None)
            held_keys = [
                key
                for key, active in self._active_by_key.items()
                if active.session == target_sess
            ]
            for key in held_keys:
                active = self._active_by_key.pop(key, None)
                if active is not None:
                    self._req_to_key.pop(active.req_id, None)
                    count += 1
                cb = self._promote_next_locked(key, now)
                if cb is not None:
                    callbacks.append(cb)
        for cb in callbacks:
            self._invoke_callback(cb)
        return count

    def reap_expired(self) -> int:
        """主動掃描並推進已逾時的鎖（可由背景執行緒定期呼叫）。"""
        now = self._clock()
        with self._lock:
            callbacks = self._evict_expired_locked(now)
        for cb in callbacks:
            self._invoke_callback(cb)
        return len(callbacks)

    def snapshot_stats(self) -> dict[str, int]:
        with self._lock:
            return {
                "active": len(self._active_by_key),
                "queued": sum(len(q) for q in self._queues.values()),
            }

    @staticmethod
    def _invoke_callback(cb: Callable[[], None]) -> None:
        try:
            cb()
        except Exception:
            pass


# ---------------------------------------------------------------------------
# Per-Session 視覺狀態槽位與單執行緒多光暈管理器
# ---------------------------------------------------------------------------
@dataclass
class SessionOverlaySlot:
    session_name: str
    target_hwnd: int = 0
    expected_tab_title: str = ""
    is_browser_target: bool = False
    guard_browser_hwnd: int = 0
    guard_browser_tab_title: str = ""
    hold_sec: float = IDLE_HOLD_SEC
    last_active_ts: float = 0.0
    trigger_ts: float = 0.0
    seen_in_foreground: bool = False
    color_rgb: tuple[int, int, int] = (0x4C, 0xCC, 0xE0)
    released: bool = False
    # 以下欄位僅由 UI 執行緒讀寫
    glow_hwnd: int = 0
    last_exclude_capture: bool = False
    last_cache_key: tuple[int, int, tuple[int, int, int], int] = (0, 0, (0, 0, 0), 96)
    dib_hdc: object = None
    dib_bmp: object = None
    dib_old: object = None
    dib_bits: object = field(default_factory=ctypes.c_void_p)


class MultiSessionGlowManager:
    """以單一 60 FPS Win32 UI 執行緒管理多個 session 的圓角霓虹外框、DWM 邊框仲裁與游標 Z-Order 鎖定。"""

    def __init__(
        self,
        *,
        is_glow_enabled: Callable[[], bool],
        is_exclude_from_capture: Callable[[], bool],
        get_glow_hold_sec: Callable[[], float],
        consume_glow_preview_signal: Callable[[], dict | None],
        resolve_cursor_color: Callable[[str | None], tuple[int, int, int]],
        titles_match_browser_tab: Callable[[str, str], int],
        start_ui_thread: bool = True,
    ) -> None:
        self._is_glow_enabled = is_glow_enabled
        self._is_exclude_from_capture = is_exclude_from_capture
        self._get_glow_hold_sec = get_glow_hold_sec
        self._consume_glow_preview_signal = consume_glow_preview_signal
        self._resolve_cursor_color = resolve_cursor_color
        self._titles_match_browser_tab = titles_match_browser_tab

        self._lock = threading.Lock()
        self._slots: dict[str, SessionOverlaySlot] = {}
        self._dwm_colored: dict[int, int] = {}  # hwnd -> colorref（僅 UI 執行緒或 shutdown 寫入）
        self._last_preview_poll_mono: float = 0.0
        self._host_hwnd: int = 0
        self._hinst = None
        self._running = os.name == "nt" and start_ui_thread
        if self._running:
            self._thread = threading.Thread(target=self._ui_thread, daemon=True)
            self._thread.start()

    # -- 公開介面（與既有 WindowGlowOverlay 完全相容） ------------------------
    def highlight_window(
        self,
        hwnd: int,
        session_name: str | None = DEFAULT_SESSION_NAME,
        expected_tab_title: str = "",
        is_navigation: bool = False,
        is_browser: bool = False,
    ) -> None:
        if not hwnd or hwnd <= 0:
            return
        sess = normalize_session_name(session_name)
        if not self._is_glow_enabled():
            with self._lock:
                slot = self._slots.get(sess)
                if slot is not None:
                    slot.target_hwnd = 0
                    slot.expected_tab_title = ""
            return

        clean_expected = expected_tab_title.strip()
        # 安全鐵律：瀏覽器分頁操作卻拿不到分頁標題時，絕不退化為全視窗無差別顯示，且只隱藏該 session 游標。
        if is_browser and not clean_expected:
            self._hide_cursor_overlays_for_session(sess)
            return

        if os.name == "nt" and not user32.IsWindow(wintypes.HWND(hwnd)):
            return

        rgb = self._resolve_cursor_color(sess)
        was_matching = True
        if clean_expected and os.name == "nt":
            was_matching = self._is_expected_tab_active(hwnd, clean_expected)

        now_m = time.monotonic()
        fg = int(user32.GetForegroundWindow() or 0) if os.name == "nt" else 0
        live_hold = self._get_glow_hold_sec()

        with self._lock:
            slot = self._get_or_create_slot_locked(sess, now_m)
            slot.released = False
            slot.target_hwnd = hwnd
            slot.expected_tab_title = clean_expected
            slot.is_browser_target = bool(is_browser or clean_expected)
            if clean_expected:
                slot.guard_browser_hwnd = hwnd
                slot.guard_browser_tab_title = clean_expected
            elif not is_browser and hwnd != slot.guard_browser_hwnd:
                slot.guard_browser_hwnd = 0
                slot.guard_browser_tab_title = ""
            slot.hold_sec = max(live_hold, 9.0) if slot.expected_tab_title else live_hold
            slot.color_rgb = rgb
            slot.last_active_ts = now_m
            slot.trigger_ts = now_m
            slot.seen_in_foreground = (fg == hwnd) and was_matching

    def update_expected_tab_title(
        self,
        hwnd: int,
        new_tab_title: str,
        session_name: str | None = None,
    ) -> None:
        """僅由明確屬於該 tab_id 的回傳更新預期標題；指定 session_name 時只更新該 session。"""
        clean = new_tab_title.strip()
        if not clean or hwnd <= 0:
            return
        target_sess = normalize_session_name(session_name) if session_name else None
        with self._lock:
            for sess, slot in self._slots.items():
                if target_sess is not None and sess != target_sess:
                    continue
                if slot.target_hwnd == hwnd and slot.is_browser_target:
                    slot.expected_tab_title = clean
                if slot.guard_browser_hwnd == hwnd:
                    slot.guard_browser_tab_title = clean

    def release_session(self, session_name: str | None) -> None:
        """於 end_session 時立即清除該 session 的目標與守衛，並排程於 UI 執行緒銷毀外框。"""
        sess = normalize_session_name(session_name)
        with self._lock:
            slot = self._slots.get(sess)
            if slot is not None:
                slot.target_hwnd = 0
                slot.expected_tab_title = ""
                slot.guard_browser_hwnd = 0
                slot.guard_browser_tab_title = ""
                slot.released = True
        if os.name == "nt":
            self._hide_cursor_overlays_for_session(sess)

    def shutdown(self) -> None:
        self._running = False
        if os.name == "nt":
            for hwnd in list(self._dwm_colored.keys()):
                self._restore_dwm_border(hwnd)
            self._dwm_colored.clear()

    def _get_or_create_slot_locked(self, sess: str, now_m: float) -> SessionOverlaySlot:
        slot = self._slots.get(sess)
        if slot is not None:
            return slot
        # 若槽位數達上限，優先標記最久未活躍且無作用中視窗的非預覽槽位以利回收
        if len(self._slots) >= MAX_CONCURRENT_SESSIONS:
            candidates = [
                s for k, s in self._slots.items()
                if k != PREVIEW_SESSION_NAME and not s.released
            ]
            if candidates:
                oldest = min(candidates, key=lambda s: s.last_active_ts)
                oldest.target_hwnd = 0
                oldest.guard_browser_hwnd = 0
                oldest.released = True
        slot = SessionOverlaySlot(
            session_name=sess,
            color_rgb=self._resolve_cursor_color(sess),
            last_active_ts=now_m,
            trigger_ts=now_m,
        )
        self._slots[sess] = slot
        return slot

    # -- Win32 視窗／標題／游標查詢輔助 ---------------------------------------
    @staticmethod
    def _get_window_title(hwnd: int) -> str:
        if os.name != "nt" or not hwnd:
            return ""
        buf = ctypes.create_unicode_buffer(512)
        n = user32.GetWindowTextW(wintypes.HWND(hwnd), buf, 512)
        return buf.value if n > 0 else ""

    def _is_expected_tab_active(self, hwnd: int, expected_tab_title: str) -> bool:
        if not expected_tab_title:
            return True
        live_title = self._get_window_title(hwnd)
        return self._titles_match_browser_tab(live_title, expected_tab_title) > 0

    @staticmethod
    def _set_dwm_border(hwnd: int, colorref: int) -> None:
        if os.name != "nt":
            return
        try:
            val = ctypes.c_uint32(colorref)
            dwmapi.DwmSetWindowAttribute(
                wintypes.HWND(hwnd),
                DWMWA_BORDER_COLOR,
                ctypes.byref(val),
                ctypes.sizeof(val),
            )
        except Exception:
            pass

    def _restore_dwm_border(self, hwnd: int) -> None:
        if os.name == "nt" and hwnd and user32.IsWindow(wintypes.HWND(hwnd)):
            self._set_dwm_border(hwnd, DWMWA_COLOR_DEFAULT)

    @staticmethod
    def _get_target_bounds(hwnd: int) -> tuple[int, int, int, int] | None:
        if os.name != "nt":
            return None
        rect = RECT()
        hr = dwmapi.DwmGetWindowAttribute(
            wintypes.HWND(hwnd),
            DWMWA_EXTENDED_FRAME_BOUNDS,
            ctypes.byref(rect),
            ctypes.sizeof(rect),
        )
        if hr != 0:
            if not user32.GetWindowRect(wintypes.HWND(hwnd), ctypes.byref(rect)):
                return None
        w = rect.right - rect.left
        h = rect.bottom - rect.top
        if w <= 10 or h <= 10:
            return None
        return (rect.left, rect.top, w, h)

    @classmethod
    def _enumerate_cursor_overlays(cls) -> list[tuple[int, str]]:
        if os.name != "nt":
            return []
        found: list[tuple[int, str]] = []
        for cls_name in CURSOR_OVERLAY_CLASSES:
            curr = user32.FindWindowExW(None, None, cls_name, None)
            while curr:
                h_int = int(curr)
                found.append((h_int, cls._get_window_title(h_int)))
                curr = user32.FindWindowExW(None, wintypes.HWND(curr), cls_name, None)
        return found

    def _has_multiple_active_sessions(self) -> bool:
        with self._lock:
            active_real = [
                k for k, s in self._slots.items()
                if k != PREVIEW_SESSION_NAME and not s.released and (s.target_hwnd or s.guard_browser_hwnd)
            ]
            return len(active_real) > 1

    def _hide_cursor_overlays_for_session(
        self, session_name: str, all_overlays: list[tuple[int, str]] | None = None
    ) -> None:
        """只隱藏屬於指定 session 的虛擬游標，絕不干擾其他 AI 的游標。"""
        if os.name != "nt":
            return
        overlays = all_overlays if all_overlays is not None else self._enumerate_cursor_overlays()
        allow_unlabeled = (not self._has_multiple_active_sessions()) and (
            normalize_session_name(session_name) == DEFAULT_SESSION_NAME
        )
        for chwnd in select_session_cursor_overlays(
            overlays, session_name, allow_unlabeled=allow_unlabeled
        ):
            if user32.IsWindowVisible(wintypes.HWND(chwnd)):
                user32.ShowWindow(wintypes.HWND(chwnd), 0)

    @staticmethod
    def _pin_z_order_above_target(
        target_hwnd: int,
        glow_hwnd: int,
        cursor_hwnds: list[int],
        all_our_hwnds: set[int],
    ) -> None:
        """將指定的光暈視窗與屬於該 session 的游標釘在 target_hwnd 的正上方一層。"""
        if os.name != "nt" or not user32.IsWindow(wintypes.HWND(target_hwnd)):
            return
        to_pin: list[int] = []
        if glow_hwnd and user32.IsWindow(wintypes.HWND(glow_hwnd)):
            to_pin.append(glow_hwnd)
        for ch in cursor_hwnds:
            if ch and user32.IsWindow(wintypes.HWND(ch)):
                to_pin.append(ch)
        if not to_pin:
            return

        skip_set = set(all_our_hwnds) | set(to_pin)
        prev_hwnd = user32.GetWindow(wintypes.HWND(target_hwnd), GW_HWNDPREV)
        while prev_hwnd and int(prev_hwnd) in skip_set:
            prev_hwnd = user32.GetWindow(wintypes.HWND(prev_hwnd), GW_HWNDPREV)

        target_ex = user32.GetWindowLongW(wintypes.HWND(target_hwnd), GWL_EXSTYLE)
        target_is_topmost = bool(target_ex & WS_EX_TOPMOST)

        insert_after = HWND_TOP
        if prev_hwnd:
            prev_ex = user32.GetWindowLongW(wintypes.HWND(prev_hwnd), GWL_EXSTYLE)
            prev_is_topmost = bool(prev_ex & WS_EX_TOPMOST)
            if target_is_topmost == prev_is_topmost:
                insert_after = wintypes.HWND(int(prev_hwnd))

        flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER
        if not target_is_topmost:
            for h in to_pin:
                ex = user32.GetWindowLongW(wintypes.HWND(h), GWL_EXSTYLE)
                if ex & WS_EX_TOPMOST:
                    user32.SetWindowPos(wintypes.HWND(h), HWND_NOTOPMOST, 0, 0, 0, 0, flags)

        for h in to_pin:
            user32.SetWindowPos(wintypes.HWND(h), insert_after, 0, 0, 0, 0, flags)

    # -- 圓角雙向霓虹光暈幾何與 DIB 快取（保留原函式簽章以相容現有單元測試） ----
    @staticmethod
    def _scaled_metrics(dpi: int) -> tuple[int, int, int, int, int]:
        scale = max(1.0, min(3.0, float(dpi or 96) / 96.0))
        outer_g = max(10, int(round(BASE_OUTER_GLOW * scale)))
        core_t = max(3, int(round(BASE_CORE_THICKNESS * scale)))
        inner_g = max(24, int(round(BASE_INNER_GLOW * scale)))
        corner_r = max(8, int(round(BASE_CORNER_RADIUS * scale)))
        return (outer_g, core_t, inner_g, corner_r, outer_g + core_t + inner_g)

    @staticmethod
    def _corner_d_from_outer(cx: int, cy: int, outer_g: int, corner_r: int) -> float:
        arc_center = float(outer_g + corner_r)
        ux = arc_center - float(cx)
        uy = arc_center - float(cy)
        sd = math.hypot(max(ux, 0.0), max(uy, 0.0)) + min(max(ux, uy), 0.0) - float(corner_r)
        return float(outer_g) - sd

    @staticmethod
    def _premul_pixel_bytes(
        d_from_outer: float,
        rgb: tuple[int, int, int],
        outer_g: int,
        core_t: int,
        inner_g: int,
    ) -> bytes:
        total_pad = outer_g + core_t + inner_g
        if d_from_outer < 0.0 or d_from_outer >= total_pad:
            return b"\x00\x00\x00\x00"
        nr, ng, nb = rgb
        if d_from_outer < outer_g:
            ratio = (d_from_outer + 1.0) / float(outer_g)
            alpha = int(205 * (ratio ** 1.45))
            r, g, b = nr, ng, nb
        elif d_from_outer < outer_g + core_t:
            alpha = 255
            r = min(255, nr + 95)
            g = min(255, ng + 75)
            b = min(255, nb + 75)
        else:
            inner_offset = d_from_outer - float(outer_g + core_t)
            remain = max(0.0, 1.0 - (inner_offset / float(inner_g)))
            alpha = int(215 * (remain ** 1.45))
            boost = int(35 * (remain ** 3.0))
            r = min(255, nr + boost)
            g = min(255, ng + boost)
            b = min(255, nb + boost)
        pr = (r * alpha) // 255
        pg = (g * alpha) // 255
        pb = (b * alpha) // 255
        return struct.pack("<BBBB", pb, pg, pr, alpha)

    def _ensure_slot_dib(
        self, slot: SessionOverlaySlot, width: int, height: int, rgb: tuple[int, int, int], dpi: int
    ) -> None:
        cache_key = (width, height, rgb, dpi)
        if slot.last_cache_key == cache_key and slot.dib_hdc and slot.dib_bits:
            return
        self._free_slot_dib(slot)

        outer_g, core_t, inner_g, corner_r, total_pad = self._scaled_metrics(dpi)

        screen_dc = user32.GetDC(None)
        slot.dib_hdc = gdi32.CreateCompatibleDC(screen_dc)
        user32.ReleaseDC(None, screen_dc)

        bmi = BITMAPINFO()
        bmi.bmiHeader.biSize = ctypes.sizeof(BITMAPINFOHEADER)
        bmi.bmiHeader.biWidth = width
        bmi.bmiHeader.biHeight = -height
        bmi.bmiHeader.biPlanes = 1
        bmi.bmiHeader.biBitCount = 32
        bmi.bmiHeader.biCompression = DIB_RGB_COLORS

        bits = ctypes.c_void_p()
        slot.dib_bmp = gdi32.CreateDIBSection(
            slot.dib_hdc,
            ctypes.byref(bmi),
            DIB_RGB_COLORS,
            ctypes.byref(bits),
            None,
            0,
        )
        slot.dib_old = gdi32.SelectObject(slot.dib_hdc, slot.dib_bmp)
        slot.dib_bits = bits
        slot.last_cache_key = cache_key

        stride = width * 4
        raw = bytearray(stride * height)
        px_lut = [
            self._premul_pixel_bytes(float(d), rgb, outer_g, core_t, inner_g)
            for d in range(total_pad)
        ]

        corner_box = total_pad + corner_r
        straight_x0 = corner_box
        straight_x1 = max(straight_x0, width - corner_box)
        straight_len = straight_x1 - straight_x0

        if straight_len > 0:
            for d in range(min(total_pad, height // 2)):
                p4 = px_lut[d]
                seg = p4 * straight_len
                top_start = d * stride + straight_x0 * 4
                bot_start = (height - 1 - d) * stride + straight_x0 * 4
                raw[top_start : top_start + straight_len * 4] = seg
                raw[bot_start : bot_start + straight_len * 4] = seg

        mid_y0 = corner_box
        mid_y1 = max(mid_y0, height - corner_box)
        if mid_y1 > mid_y0:
            mid_row = bytearray(stride)
            for d in range(min(total_pad, width // 2)):
                p4 = px_lut[d]
                mid_row[d * 4 : (d + 1) * 4] = p4
                rx = width - 1 - d
                mid_row[rx * 4 : (rx + 1) * 4] = p4
            mid_row_bytes = bytes(mid_row)
            for y in range(mid_y0, mid_y1):
                off = y * stride
                raw[off : off + stride] = mid_row_bytes

        for cy in range(min(corner_box, height // 2)):
            for cx in range(min(corner_box, width // 2)):
                d_from_outer = self._corner_d_from_outer(cx, cy, outer_g, corner_r)
                if 0.0 <= d_from_outer < float(total_pad):
                    p4 = self._premul_pixel_bytes(d_from_outer, rgb, outer_g, core_t, inner_g)
                    tl_off = cy * stride + cx * 4
                    raw[tl_off : tl_off + 4] = p4
                    tr_off = cy * stride + (width - 1 - cx) * 4
                    raw[tr_off : tr_off + 4] = p4
                    bl_off = (height - 1 - cy) * stride + cx * 4
                    raw[bl_off : bl_off + 4] = p4
                    br_off = (height - 1 - cy) * stride + (width - 1 - cx) * 4
                    raw[br_off : br_off + 4] = p4

        c_buf = (ctypes.c_char * len(raw)).from_buffer(raw)
        ctypes.memmove(slot.dib_bits, ctypes.addressof(c_buf), len(raw))

    @staticmethod
    def _free_slot_dib(slot: SessionOverlaySlot) -> None:
        if slot.dib_hdc:
            if slot.dib_old:
                gdi32.SelectObject(slot.dib_hdc, slot.dib_old)
                slot.dib_old = None
            if slot.dib_bmp:
                gdi32.DeleteObject(slot.dib_bmp)
                slot.dib_bmp = None
            gdi32.DeleteDC(slot.dib_hdc)
            slot.dib_hdc = None
        slot.dib_bits = ctypes.c_void_p()
        slot.last_cache_key = (0, 0, (0, 0, 0), 96)

    def _ensure_slot_window(self, slot: SessionOverlaySlot, want_exclude: bool) -> int:
        if slot.glow_hwnd and user32.IsWindow(wintypes.HWND(slot.glow_hwnd)):
            if slot.last_exclude_capture != want_exclude:
                slot.last_exclude_capture = want_exclude
                try:
                    user32.SetWindowDisplayAffinity(
                        wintypes.HWND(slot.glow_hwnd),
                        WDA_EXCLUDEFROMCAPTURE if want_exclude else 0,
                    )
                except Exception:
                    pass
            return slot.glow_hwnd
        ex_style = WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE
        title = f"{GLOW_WINDOW_CLASS}.{slot.session_name}"
        hwnd = user32.CreateWindowExW(
            ex_style,
            GLOW_WINDOW_CLASS,
            title,
            WS_POPUP,
            0, 0, 10, 10,
            None, None, self._hinst, None,
        )
        slot.glow_hwnd = int(hwnd) if hwnd else 0
        slot.last_exclude_capture = want_exclude
        if slot.glow_hwnd and want_exclude:
            try:
                user32.SetWindowDisplayAffinity(wintypes.HWND(slot.glow_hwnd), WDA_EXCLUDEFROMCAPTURE)
            except Exception:
                pass
        return slot.glow_hwnd

    def _destroy_slot_resources(self, slot: SessionOverlaySlot) -> None:
        self._free_slot_dib(slot)
        if slot.glow_hwnd:
            if user32.IsWindow(wintypes.HWND(slot.glow_hwnd)):
                try:
                    user32.DestroyWindow(wintypes.HWND(slot.glow_hwnd))
                except Exception:
                    pass
            slot.glow_hwnd = 0

    def _hide_slot_window(self, slot: SessionOverlaySlot) -> None:
        if slot.glow_hwnd and user32.IsWindowVisible(wintypes.HWND(slot.glow_hwnd)):
            user32.ShowWindow(wintypes.HWND(slot.glow_hwnd), 0)

    def _poll_preview_and_settings(self, now: float) -> tuple[bool, bool]:
        want_exclude = self._is_exclude_from_capture()
        glow_on = self._is_glow_enabled()
        if (now - self._last_preview_poll_mono) >= 0.25:
            self._last_preview_poll_mono = now
            if glow_on:
                preview = self._consume_glow_preview_signal()
                if preview:
                    p_hwnd = int(preview.get("hwnd") or 0) or int(user32.GetForegroundWindow() or 0)
                    if p_hwnd and user32.IsWindow(wintypes.HWND(p_hwnd)):
                        p_color = str(preview.get("color") or "auto").strip()
                        p_rgb = self._resolve_cursor_color(DEFAULT_SESSION_NAME)
                        if p_color and p_color.lower() != "auto":
                            hx = p_color.lstrip("#")
                            if len(hx) == 6:
                                try:
                                    p_rgb = (int(hx[0:2], 16), int(hx[2:4], 16), int(hx[4:6], 16))
                                except ValueError:
                                    pass
                        p_hold = max(0.8, min(6.0, float(preview.get("holdSec") or 2.5)))
                        with self._lock:
                            pslot = self._get_or_create_slot_locked(PREVIEW_SESSION_NAME, now)
                            pslot.released = False
                            pslot.target_hwnd = p_hwnd
                            pslot.expected_tab_title = ""
                            pslot.is_browser_target = False
                            pslot.guard_browser_hwnd = 0
                            pslot.guard_browser_tab_title = ""
                            pslot.color_rgb = p_rgb
                            pslot.hold_sec = p_hold
                            pslot.last_active_ts = now
                            pslot.trigger_ts = now
                            pslot.seen_in_foreground = True
        return glow_on, want_exclude

    def _tick(self) -> None:
        now = time.monotonic()
        glow_on, want_exclude = self._poll_preview_and_settings(now)

        with self._lock:
            slots_snapshot = list(self._slots.items())

        if not glow_on:
            for _sess, slot in slots_snapshot:
                self._hide_slot_window(slot)
            for hwnd in list(self._dwm_colored.keys()):
                self._restore_dwm_border(hwnd)
            self._dwm_colored.clear()
            return

        all_overlays = self._enumerate_cursor_overlays()
        all_our_hwnds: set[int] = {h for h, _ in all_overlays}
        for _sess, slot in slots_snapshot:
            if slot.glow_hwnd:
                all_our_hwnds.add(slot.glow_hwnd)

        fg_now = int(user32.GetForegroundWindow() or 0)
        active_real_count = sum(
            1
            for k, s in slots_snapshot
            if k != PREVIEW_SESSION_NAME and not s.released and (s.target_hwnd or s.guard_browser_hwnd)
        )

        # 第一階段：篩選各槽位是否應顯示、執行 per-session 分頁防漏守衛並決定回收名單
        render_candidates: list[tuple[SessionOverlaySlot, int, tuple[int, int, int], float, float, bool]] = []
        evict_keys: list[str] = []

        for sess, slot in slots_snapshot:
            with self._lock:
                released = slot.released
                target = slot.target_hwnd
                last_ts = slot.last_active_ts
                trig_ts = slot.trigger_ts
                seen_fg = slot.seen_in_foreground
                rgb = slot.color_rgb
                exp_tab_title = slot.expected_tab_title
                hold_sec = slot.hold_sec
                guard_hwnd = slot.guard_browser_hwnd
                guard_title = slot.guard_browser_tab_title

            if released:
                self._destroy_slot_resources(slot)
                evict_keys.append(sess)
                continue

            # Per-Session 60 FPS 跨分頁防漏守衛（僅隱藏該 session 的游標）
            if guard_hwnd and guard_title and user32.IsWindow(wintypes.HWND(guard_hwnd)):
                if not self._is_expected_tab_active(guard_hwnd, guard_title):
                    self._hide_cursor_overlays_for_session(sess, all_overlays)

            if not target:
                self._hide_slot_window(slot)
                if (now - last_ts) >= SLOT_EVICT_IDLE_SEC and not guard_hwnd:
                    self._destroy_slot_resources(slot)
                    evict_keys.append(sess)
                continue

            if (
                not user32.IsWindow(wintypes.HWND(target))
                or not user32.IsWindowVisible(wintypes.HWND(target))
                or user32.IsIconic(wintypes.HWND(target))
            ):
                self._hide_slot_window(slot)
                self._hide_cursor_overlays_for_session(sess, all_overlays)
                continue

            if exp_tab_title and not self._is_expected_tab_active(target, exp_tab_title):
                self._hide_slot_window(slot)
                self._hide_cursor_overlays_for_session(sess, all_overlays)
                continue

            if not seen_fg and fg_now == target and (now - trig_ts) <= PENDING_REVEAL_MAX_SEC:
                with self._lock:
                    slot.seen_in_foreground = True
                    slot.last_active_ts = now
                last_ts = now
                seen_fg = True

            elapsed = now - last_ts
            max_wait = hold_sec + FADE_OUT_SEC if seen_fg else PENDING_REVEAL_MAX_SEC
            if elapsed > max_wait:
                self._hide_slot_window(slot)
                with self._lock:
                    slot.target_hwnd = 0
                    slot.expected_tab_title = ""
                continue

            render_candidates.append((slot, target, rgb, last_ts, elapsed, seen_fg))

        if evict_keys:
            with self._lock:
                for k in evict_keys:
                    s = self._slots.get(k)
                    if s is not None and (s.released or not s.target_hwnd):
                        self._slots.pop(k, None)

        # 第二階段：DWM 邊框與光暈所有權仲裁（相同 HWND 只由最後活躍的 session 繪製邊框）
        dwm_owners = resolve_dwm_border_owners(
            [(slot.session_name, target, rgb, last_ts) for slot, target, rgb, last_ts, _el, _sf in render_candidates]
        )

        # 還原已無任何活躍 session 持有的 DWM 邊框
        for old_hwnd in list(self._dwm_colored.keys()):
            if old_hwnd not in dwm_owners:
                self._restore_dwm_border(old_hwnd)
                self._dwm_colored.pop(old_hwnd, None)

        # 第三階段：逐槽位渲染光暈並鎖定各自 session 的游標 Z-Order
        for slot, target, rgb, _last_ts, elapsed, seen_fg in render_candidates:
            allow_unlabeled = (active_real_count <= 1) and (slot.session_name == DEFAULT_SESSION_NAME)
            sess_cursors = select_session_cursor_overlays(
                all_overlays, slot.session_name, allow_unlabeled=allow_unlabeled
            )

            owner_info = dwm_owners.get(target)
            owns_border = owner_info is not None and owner_info[0] == slot.session_name
            if not owns_border:
                # 同一 HWND 有更新活躍的 session 正在亮框：隱藏本槽位重複邊框，但仍將本 session 游標釘在 target 上方
                self._hide_slot_window(slot)
                self._pin_z_order_above_target(target, 0, sess_cursors, all_our_hwnds)
                continue

            bounds = self._get_target_bounds(target)
            if not bounds:
                self._hide_slot_window(slot)
                continue

            glow_hwnd = self._ensure_slot_window(slot, want_exclude)
            if not glow_hwnd:
                continue
            all_our_hwnds.add(glow_hwnd)

            dpi = 96
            try:
                d_val = user32.GetDpiForWindow(wintypes.HWND(target))
                if d_val and d_val > 0:
                    dpi = int(d_val)
            except Exception:
                pass
            outer_g, _, _, _, _ = self._scaled_metrics(dpi)

            colorref = rgb[0] | (rgb[1] << 8) | (rgb[2] << 16)
            if self._dwm_colored.get(target) != colorref:
                self._set_dwm_border(target, colorref)
                self._dwm_colored[target] = colorref

            tx, ty, tw, th = bounds
            ox = tx - outer_g
            oy = ty - outer_g
            ow = tw + 2 * outer_g
            oh = th + 2 * outer_g

            self._ensure_slot_dib(slot, ow, oh, rgb, dpi)

            effective_elapsed = elapsed if seen_fg else 0.0
            if effective_elapsed <= slot.hold_sec:
                pulse = 0.88 + 0.12 * math.sin(now * 5.5)
                master_alpha = int(255 * pulse)
            else:
                fade_progress = (effective_elapsed - slot.hold_sec) / FADE_OUT_SEC
                master_alpha = max(0, min(255, int(255 * (1.0 - fade_progress))))

            pt_dst = POINT(ox, oy)
            sz = SIZE(ow, oh)
            pt_src = POINT(0, 0)
            blend = BLENDFUNCTION(AC_SRC_OVER, 0, master_alpha, AC_SRC_ALPHA)

            screen_dc = user32.GetDC(None)
            user32.UpdateLayeredWindow(
                wintypes.HWND(glow_hwnd),
                screen_dc,
                ctypes.byref(pt_dst),
                ctypes.byref(sz),
                slot.dib_hdc,
                ctypes.byref(pt_src),
                0,
                ctypes.byref(blend),
                ULW_ALPHA,
            )
            user32.ReleaseDC(None, screen_dc)

            if not user32.IsWindowVisible(wintypes.HWND(glow_hwnd)):
                user32.ShowWindow(wintypes.HWND(glow_hwnd), 4)  # SW_SHOWNOACTIVATE

            self._pin_z_order_above_target(target, glow_hwnd, sess_cursors, all_our_hwnds)

    def _ui_thread(self) -> None:
        try:
            user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
        except Exception:
            pass

        def _host_wnd_proc(hwnd, msg, wparam, lparam):
            if msg == WM_TIMER:
                try:
                    self._tick()
                except Exception:
                    pass
                return 0
            if msg == WM_DESTROY:
                user32.PostQuitMessage(0)
                return 0
            return user32.DefWindowProcW(hwnd, msg, wparam, lparam)

        def _border_wnd_proc(hwnd, msg, wparam, lparam):
            return user32.DefWindowProcW(hwnd, msg, wparam, lparam)

        self._host_wnd_proc_ref = WNDPROC(_host_wnd_proc)
        self._border_wnd_proc_ref = WNDPROC(_border_wnd_proc)
        self._hinst = kernel32.GetModuleHandleW(None)

        wc_host = WNDCLASSEXW()
        wc_host.cbSize = ctypes.sizeof(WNDCLASSEXW)
        wc_host.lpfnWndProc = self._host_wnd_proc_ref
        wc_host.hInstance = self._hinst
        wc_host.lpszClassName = GLOW_HOST_CLASS
        user32.RegisterClassExW(ctypes.byref(wc_host))

        wc_border = WNDCLASSEXW()
        wc_border.cbSize = ctypes.sizeof(WNDCLASSEXW)
        wc_border.lpfnWndProc = self._border_wnd_proc_ref
        wc_border.hInstance = self._hinst
        wc_border.lpszClassName = GLOW_WINDOW_CLASS
        user32.RegisterClassExW(ctypes.byref(wc_border))

        ex_style = WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE
        host = user32.CreateWindowExW(
            ex_style,
            GLOW_HOST_CLASS,
            GLOW_HOST_CLASS,
            WS_POPUP,
            0, 0, 1, 1,
            None, None, self._hinst, None,
        )
        self._host_hwnd = int(host) if host else 0
        if self._host_hwnd:
            user32.SetTimer(wintypes.HWND(self._host_hwnd), 1, 16, None)

        msg = wintypes.MSG()
        while self._running and user32.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
            user32.TranslateMessage(ctypes.byref(msg))
            user32.DispatchMessageW(ctypes.byref(msg))

        with self._lock:
            all_slots = list(self._slots.values())
        for slot in all_slots:
            self._destroy_slot_resources(slot)
        for hwnd in list(self._dwm_colored.keys()):
            self._restore_dwm_border(hwnd)
        self._dwm_colored.clear()
