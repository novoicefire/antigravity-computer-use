"""把跑到前景上的「允許」虛擬游標壓回對話框那一層。

游標視窗通常蓋住整片螢幕，不能用視窗中心點判斷。
只有蓋住對話框、而且目前浮在前景視窗上面的那層才會被往下移。
已經在前景底下的游標不動。對話框結束時，只隱藏這次新出現的那層。
"""

import ctypes
import sys
import threading
import time
from ctypes import wintypes, windll, byref, c_int, c_uint, c_void_p, Structure, POINTER

user32 = windll.user32

try:
    user32.SetProcessDpiAwarenessContext(c_void_p(-4))
except Exception:
    try:
        windll.shcore.SetProcessDpiAwareness(2)
    except Exception:
        pass

WS_EX_TOPMOST = 0x00000008
GWL_EXSTYLE = -20
GW_HWNDPREV = 3
GW_HWNDNEXT = 2
GW_OWNER = 4
GA_ROOTOWNER = 3
SW_HIDE = 0
SWP_NOSIZE = 0x0001
SWP_NOMOVE = 0x0002
SWP_NOACTIVATE = 0x0010
SWP_NOOWNERZORDER = 0x0200
HWND_TOP = wintypes.HWND(0)
HWND_BOTTOM = wintypes.HWND(1)
HWND_NOTOPMOST = wintypes.HWND(-2 & 0xFFFFFFFFFFFFFFFF)
SETTLE_SECONDS = 4.0
Z_SCAN_LIMIT = 2000
MINIMIZED_COORD_THRESHOLD = -30000
ALLOW_SESSION_TAG = "agy-chrome-allow"
CURSOR_CLASSES = ("Cua.AgentCursorOverlay", "Cua.ProxyCursorOverlay")


class RECT(Structure):
    _fields_ = [
        ("left", wintypes.LONG),
        ("top", wintypes.LONG),
        ("right", wintypes.LONG),
        ("bottom", wintypes.LONG),
    ]


user32.FindWindowExW.argtypes = [wintypes.HWND, wintypes.HWND, wintypes.LPCWSTR, wintypes.LPCWSTR]
user32.FindWindowExW.restype = wintypes.HWND
user32.GetWindow.argtypes = [wintypes.HWND, c_uint]
user32.GetWindow.restype = wintypes.HWND
user32.GetTopWindow.argtypes = [wintypes.HWND]
user32.GetTopWindow.restype = wintypes.HWND
user32.GetForegroundWindow.restype = wintypes.HWND
user32.GetWindowRect.argtypes = [wintypes.HWND, POINTER(RECT)]
user32.GetWindowLongW.argtypes = [wintypes.HWND, c_int]
user32.GetWindowLongW.restype = c_int
user32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, c_int, c_int, c_int, c_int, c_uint]
user32.IsWindow.argtypes = [wintypes.HWND]
user32.IsWindowVisible.argtypes = [wintypes.HWND]
user32.IsIconic.argtypes = [wintypes.HWND]
user32.IsIconic.restype = wintypes.BOOL
user32.ShowWindow.argtypes = [wintypes.HWND, c_int]
user32.GetAncestor.argtypes = [wintypes.HWND, c_uint]
user32.GetAncestor.restype = wintypes.HWND
user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, POINTER(wintypes.DWORD)]
user32.GetWindowThreadProcessId.restype = wintypes.DWORD
user32.GetClassNameW.argtypes = [wintypes.HWND, wintypes.LPWSTR, c_int]
user32.GetClassNameW.restype = c_int
user32.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, c_int]
user32.GetWindowTextW.restype = c_int

state = {
    "hwnd": 0,
    "fallback_hwnd": 0,
    "last_rect": None,
    "stop": False,
    "settle_until": None,
}
claimed = set()
preexisting = set()
lock = threading.Lock()


def is_usable_rect(rect):
    if not rect:
        return False
    x, y, w, h = rect
    return w > 10 and h > 10 and x > MINIMIZED_COORD_THRESHOLD and y > MINIMIZED_COORD_THRESHOLD


def is_usable_window(hwnd):
    if not hwnd:
        return False
    handle = wintypes.HWND(hwnd)
    if not user32.IsWindow(handle) or not user32.IsWindowVisible(handle) or user32.IsIconic(handle):
        return False
    return is_usable_rect(window_rect(hwnd))


def window_title(hwnd):
    buf = ctypes.create_unicode_buffer(256)
    user32.GetWindowTextW(wintypes.HWND(hwnd), buf, 256)
    return buf.value


def is_allow_overlay(hwnd):
    return ALLOW_SESSION_TAG in window_title(hwnd).lower()


def resolve_fallback_hwnd(hwnd):
    if not hwnd:
        return 0
    handle = wintypes.HWND(hwnd)
    for candidate in (
        user32.GetWindow(handle, GW_OWNER),
        user32.GetAncestor(handle, GA_ROOTOWNER),
    ):
        if candidate and int(candidate) != hwnd and is_usable_window(int(candidate)):
            return int(candidate)
    pid = wintypes.DWORD(0)
    user32.GetWindowThreadProcessId(handle, byref(pid))
    if not pid.value:
        return 0
    current = user32.FindWindowExW(None, None, "Chrome_WidgetWin_1", None)
    while current:
        cid = int(current)
        if cid != hwnd and is_usable_window(cid):
            cpid = wintypes.DWORD(0)
            user32.GetWindowThreadProcessId(current, byref(cpid))
            if cpid.value == pid.value:
                return cid
        current = user32.FindWindowExW(None, current, "Chrome_WidgetWin_1", None)
    return 0


def read_commands():
    for line in sys.stdin:
        text = line.strip()
        cmd = text.lower()
        if cmd == "stop":
            with lock:
                state["stop"] = True
            return
        if cmd == "settle":
            with lock:
                state["settle_until"] = time.monotonic() + SETTLE_SECONDS
            return
        try:
            hwnd = int(text)
        except ValueError:
            continue
        if hwnd > 0:
            fb = resolve_fallback_hwnd(hwnd)
            rect = window_rect(hwnd)
            with lock:
                state["hwnd"] = hwnd
                if fb:
                    state["fallback_hwnd"] = fb
                if is_usable_rect(rect):
                    state["last_rect"] = rect


def window_rect(hwnd):
    rect = RECT()
    if not user32.GetWindowRect(wintypes.HWND(hwnd), byref(rect)):
        return None
    width = rect.right - rect.left
    height = rect.bottom - rect.top
    if width < 0 or height < 0:
        return None
    return rect.left, rect.top, width, height


def center_inside(overlay, dialog):
    left, top, width, height = dialog
    x, y, w, h = overlay
    cx = x + w / 2
    cy = y + h / 2
    return left <= cx < left + width and top <= cy < top + height


def covers_dialog(overlay, dialog):
    left, top, width, height = dialog
    x, y, w, h = overlay
    cx = left + width / 2
    cy = top + height / 2
    return x <= cx < x + w and y <= cy < y + h


def find_overlays():
    found = []
    for class_name in CURSOR_CLASSES:
        current = user32.FindWindowExW(None, None, class_name, None)
        while current:
            found.append(int(current))
            current = user32.FindWindowExW(None, wintypes.HWND(current), class_name, None)
    return found


def is_topmost(hwnd):
    if not hwnd:
        return False
    return bool(user32.GetWindowLongW(wintypes.HWND(hwnd), GWL_EXSTYLE) & WS_EX_TOPMOST)


def z_index(hwnd, limit=Z_SCAN_LIMIT):
    current = user32.GetTopWindow(None)
    target = int(hwnd)
    index = 0
    while current and index < limit:
        if int(current) == target:
            return index
        current = user32.GetWindow(current, GW_HWNDNEXT)
        index += 1
    return None


def foreground_non_topmost_z():
    foreground = user32.GetForegroundWindow()
    if foreground and user32.IsWindowVisible(foreground) and not is_topmost(foreground):
        return z_index(foreground)
    current = user32.GetTopWindow(None)
    index = 0
    cursor_set = set(CURSOR_CLASSES)
    buf = ctypes.create_unicode_buffer(64)
    while current and index < Z_SCAN_LIMIT:
        if user32.IsWindowVisible(current) and not is_topmost(current):
            user32.GetClassNameW(current, buf, 64)
            if buf.value not in cursor_set:
                return index
        current = user32.GetWindow(current, GW_HWNDNEXT)
        index += 1
    return None


def should_pin_overlay(
    overlay_rect,
    dialog_rect,
    *,
    overlay_topmost,
    overlay_z,
    foreground_z,
    own_session=False,
):
    if not own_session:
        if not overlay_rect or not dialog_rect:
            return False
        if not (covers_dialog(overlay_rect, dialog_rect) or center_inside(overlay_rect, dialog_rect)):
            return False
    if overlay_topmost:
        return True
    if overlay_z is None or foreground_z is None:
        return False
    return overlay_z < foreground_z


def choose_insert_after(*, target_topmost, prev_hwnd, prev_topmost):
    if prev_hwnd and bool(target_topmost) == bool(prev_topmost):
        return wintypes.HWND(int(prev_hwnd))
    if not target_topmost:
        return HWND_NOTOPMOST
    return HWND_TOP


def above_foreground(hwnd):
    if is_topmost(hwnd):
        return True
    overlay_z = z_index(hwnd)
    front_z = foreground_non_topmost_z()
    if overlay_z is None or front_z is None:
        return False
    return overlay_z < front_z


def demote_or_hide_overlays(hwnds):
    flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER
    for hwnd in hwnds:
        if not user32.IsWindow(wintypes.HWND(hwnd)):
            continue
        if hwnd not in preexisting:
            user32.ShowWindow(wintypes.HWND(hwnd), SW_HIDE)
        elif is_topmost(hwnd):
            user32.SetWindowPos(wintypes.HWND(hwnd), HWND_NOTOPMOST, 0, 0, 0, 0, flags)
            user32.SetWindowPos(wintypes.HWND(hwnd), HWND_BOTTOM, 0, 0, 0, 0, flags)


def hide_new_claimed():
    demote_or_hide_overlays(list(claimed))
    claimed.clear()


def pin_above_dialog(dialog_hwnd, selected):
    ours = set(selected)
    target_topmost = is_topmost(dialog_hwnd)
    flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER
    if not target_topmost:
        for hwnd in selected:
            if is_topmost(hwnd):
                user32.SetWindowPos(wintypes.HWND(hwnd), HWND_NOTOPMOST, 0, 0, 0, 0, flags)
    previous = user32.GetWindow(wintypes.HWND(dialog_hwnd), GW_HWNDPREV)
    while previous and int(previous) in ours:
        previous = user32.GetWindow(wintypes.HWND(previous), GW_HWNDPREV)
    prev_hwnd = int(previous) if previous else 0
    insert_after = choose_insert_after(
        target_topmost=target_topmost,
        prev_hwnd=prev_hwnd,
        prev_topmost=is_topmost(prev_hwnd),
    )
    for hwnd in selected:
        user32.SetWindowPos(wintypes.HWND(hwnd), insert_after, 0, 0, 0, 0, flags)
        claimed.add(hwnd)


def pin_inside(dialog_hwnd, rect_hint=None):
    dialog_alive = is_usable_window(dialog_hwnd)
    dialog = window_rect(dialog_hwnd) if dialog_alive else rect_hint
    front_z = foreground_non_topmost_z()
    selected = []
    any_matching_visible = False
    for hwnd in find_overlays():
        if not user32.IsWindowVisible(wintypes.HWND(hwnd)):
            continue
        own_session = is_allow_overlay(hwnd)
        if not own_session and not dialog:
            continue
        rect = window_rect(hwnd)
        if not rect and not own_session:
            continue
        if own_session or (dialog and (covers_dialog(rect, dialog) or center_inside(rect, dialog))):
            any_matching_visible = True
        if should_pin_overlay(
            rect,
            dialog,
            overlay_topmost=is_topmost(hwnd),
            overlay_z=z_index(hwnd),
            foreground_z=front_z,
            own_session=own_session,
        ):
            selected.append(hwnd)
    if selected:
        if dialog_alive:
            pin_above_dialog(dialog_hwnd, selected)
        else:
            demote_or_hide_overlays(selected)
            claimed.update(selected)
    return any_matching_visible


def main():
    for hwnd in find_overlays():
        if user32.IsWindowVisible(wintypes.HWND(hwnd)) and not is_allow_overlay(hwnd):
            preexisting.add(hwnd)
    print("ready", flush=True)
    threading.Thread(target=read_commands, daemon=True).start()
    clear_frames = 0
    while True:
        now = time.monotonic()
        with lock:
            if state["stop"]:
                break
            hwnd = state["hwnd"]
            fallback = state["fallback_hwnd"]
            settle_until = state["settle_until"]
            last_rect = state["last_rect"]
        if settle_until is not None and now >= settle_until:
            break
        dialog_alive = is_usable_window(hwnd)
        fallback_alive = is_usable_window(fallback)
        target_hwnd = hwnd if dialog_alive else (fallback if fallback_alive else 0)
        if target_hwnd:
            rect_now = window_rect(target_hwnd)
            if dialog_alive and is_usable_rect(rect_now):
                with lock:
                    state["last_rect"] = rect_now
                last_rect = rect_now
            any_visible = pin_inside(target_hwnd, rect_hint=last_rect)
        elif hwnd:
            if settle_until is None:
                settle_until = now + 1.5
                with lock:
                    if state["settle_until"] is None:
                        state["settle_until"] = settle_until
            any_visible = pin_inside(0, rect_hint=last_rect)
        else:
            any_visible = False

        if settle_until is not None and not dialog_alive:
            if any_visible:
                clear_frames = 0
            else:
                clear_frames += 1
                if clear_frames >= 25:
                    break
        time.sleep(0.016)
    hide_new_claimed()


if __name__ == "__main__":
    main()
