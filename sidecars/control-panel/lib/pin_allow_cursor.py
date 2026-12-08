"""把跑到前景上的「允許」虛擬游標壓回對話框那一層。

游標視窗通常蓋住整片螢幕，不能用視窗中心點判斷。
只有蓋住對話框、而且目前浮在前景視窗上面的那層才會被往下移。
已經在前景底下的游標不動。對話框結束時，只隱藏這次新出現的那層。
"""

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
SWP_NOSIZE = 0x0001
SWP_NOMOVE = 0x0002
SWP_NOACTIVATE = 0x0010
SWP_NOOWNERZORDER = 0x0200
HWND_TOP = wintypes.HWND(0)
HWND_NOTOPMOST = wintypes.HWND(-2 & 0xFFFFFFFFFFFFFFFF)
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
user32.ShowWindow.argtypes = [wintypes.HWND, c_int]

state = {"hwnd": 0, "stop": False}
claimed = set()
preexisting = set()
lock = threading.Lock()


def read_commands():
    for line in sys.stdin:
        text = line.strip()
        if text.lower() == "stop":
            with lock:
                state["stop"] = True
            return
        try:
            hwnd = int(text)
        except ValueError:
            continue
        if hwnd > 0:
            with lock:
                state["hwnd"] = hwnd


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


def z_index(hwnd):
    current = user32.GetTopWindow(None)
    target = int(hwnd)
    index = 0
    while current and index < 300:
        if int(current) == target:
            return index
        current = user32.GetWindow(current, GW_HWNDNEXT)
        index += 1
    return None


def above_foreground(hwnd):
    if user32.GetWindowLongW(wintypes.HWND(hwnd), GWL_EXSTYLE) & WS_EX_TOPMOST:
        return True
    foreground = user32.GetForegroundWindow()
    if not foreground:
        return False
    overlay_z = z_index(hwnd)
    front_z = z_index(foreground)
    if overlay_z is None or front_z is None:
        return False
    return overlay_z < front_z


def hide_new_claimed():
    for hwnd in list(claimed):
        if hwnd in preexisting:
            continue
        if user32.IsWindow(wintypes.HWND(hwnd)):
            user32.ShowWindow(wintypes.HWND(hwnd), 0)
    claimed.clear()


def pin_above_dialog(dialog_hwnd, selected):
    ours = set(selected)
    previous = user32.GetWindow(wintypes.HWND(dialog_hwnd), GW_HWNDPREV)
    while previous and int(previous) in ours:
        previous = user32.GetWindow(wintypes.HWND(previous), GW_HWNDPREV)
    flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER
    for hwnd in selected:
        if user32.GetWindowLongW(wintypes.HWND(hwnd), GWL_EXSTYLE) & WS_EX_TOPMOST:
            user32.SetWindowPos(wintypes.HWND(hwnd), HWND_NOTOPMOST, 0, 0, 0, 0, flags)
    previous = user32.GetWindow(wintypes.HWND(dialog_hwnd), GW_HWNDPREV)
    while previous and int(previous) in ours:
        previous = user32.GetWindow(wintypes.HWND(previous), GW_HWNDPREV)
    insert_after = wintypes.HWND(int(previous)) if previous else HWND_TOP
    for hwnd in selected:
        user32.SetWindowPos(wintypes.HWND(hwnd), insert_after, 0, 0, 0, 0, flags)
        claimed.add(hwnd)


def pin_inside(dialog_hwnd):
    dialog = window_rect(dialog_hwnd)
    if not dialog:
        return
    selected = []
    for hwnd in find_overlays():
        if not user32.IsWindowVisible(wintypes.HWND(hwnd)):
            continue
        rect = window_rect(hwnd)
        if not rect:
            continue
        if not (covers_dialog(rect, dialog) or center_inside(rect, dialog)):
            continue
        if above_foreground(hwnd):
            selected.append(hwnd)
    if selected:
        pin_above_dialog(dialog_hwnd, selected)


def main():
    for hwnd in find_overlays():
        if user32.IsWindowVisible(wintypes.HWND(hwnd)):
            preexisting.add(hwnd)
    print("ready", flush=True)
    threading.Thread(target=read_commands, daemon=True).start()
    while True:
        with lock:
            if state["stop"]:
                break
            hwnd = state["hwnd"]
        if hwnd and not user32.IsWindow(wintypes.HWND(hwnd)):
            break
        if hwnd:
            pin_inside(hwnd)
        time.sleep(0.016)
    hide_new_claimed()


if __name__ == "__main__":
    main()
