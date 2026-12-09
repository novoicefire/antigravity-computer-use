"""pin_allow_cursor 單元測試，驗證置頂游標篩選與 Z-order 插入層級計算。"""

import importlib.util
from pathlib import Path
import sys
import unittest


MODULE_PATH = (
    Path(__file__).resolve().parent.parent
    / "sidecars"
    / "control-panel"
    / "lib"
    / "pin_allow_cursor.py"
)
SPEC = importlib.util.spec_from_file_location("pin_allow_cursor", MODULE_PATH)
pin_mod = importlib.util.module_from_spec(SPEC)
assert SPEC and SPEC.loader
SPEC.loader.exec_module(pin_mod)


class PinAllowCursorTests(unittest.TestCase):
    def test_choose_insert_after_guards_against_topmost_previous(self):
        non_topmost_prev = 0x12345
        self.assertEqual(
            pin_mod.choose_insert_after(target_topmost=False, prev_hwnd=non_topmost_prev, prev_topmost=False).value or 0,
            non_topmost_prev,
        )
        # 若目標視窗位於非置頂最上層（上一個視窗為 WS_EX_TOPMOST），絕不能拿 topmost HWND 當 insert_after
        self.assertEqual(
            pin_mod.choose_insert_after(target_topmost=False, prev_hwnd=0x99999, prev_topmost=True).value or 0,
            pin_mod.HWND_NOTOPMOST.value or 0,
        )
        self.assertEqual(
            pin_mod.choose_insert_after(target_topmost=False, prev_hwnd=0, prev_topmost=False).value or 0,
            pin_mod.HWND_NOTOPMOST.value or 0,
        )
        self.assertEqual(
            pin_mod.choose_insert_after(target_topmost=True, prev_hwnd=0, prev_topmost=False).value or 0,
            pin_mod.HWND_TOP.value or 0,
        )

    def test_should_pin_overlay_checks_bounds_and_topmost_or_foreground(self):
        dialog = (1000, 300, 420, 220)
        fullscreen_overlay = (0, 0, 1920, 1080)
        inside_overlay = (1100, 380, 32, 32)
        outside_overlay = (10, 10, 32, 32)

        self.assertTrue(
            pin_mod.should_pin_overlay(
                fullscreen_overlay,
                dialog,
                overlay_topmost=True,
                overlay_z=None,
                foreground_z=10,
            )
        )
        self.assertTrue(
            pin_mod.should_pin_overlay(
                inside_overlay,
                dialog,
                overlay_topmost=False,
                overlay_z=3,
                foreground_z=8,
            )
        )
        self.assertFalse(
            pin_mod.should_pin_overlay(
                inside_overlay,
                dialog,
                overlay_topmost=False,
                overlay_z=12,
                foreground_z=8,
            )
        )
        self.assertFalse(
            pin_mod.should_pin_overlay(
                outside_overlay,
                dialog,
                overlay_topmost=True,
                overlay_z=0,
                foreground_z=8,
            )
        )

    def test_minimized_fallback_rect_rejected_and_own_session_always_pinned(self):
        self.assertFalse(pin_mod.is_usable_rect((-31989, -32000, 292, 39)))
        self.assertFalse(pin_mod.is_usable_rect((0, 0, 5, 5)))
        self.assertTrue(pin_mod.is_usable_rect((-1200, 100, 800, 600)))
        self.assertTrue(
            pin_mod.should_pin_overlay(
                (10, 10, 32, 32),
                None,
                overlay_topmost=True,
                overlay_z=0,
                foreground_z=8,
                own_session=True,
            )
        )
        self.assertTrue(
            pin_mod.should_pin_overlay(
                (10, 10, 32, 32),
                (-31989, -32000, 292, 39),
                overlay_topmost=False,
                overlay_z=2,
                foreground_z=8,
                own_session=True,
            )
        )
        self.assertFalse(
            pin_mod.should_pin_overlay(
                (10, 10, 32, 32),
                None,
                overlay_topmost=False,
                overlay_z=12,
                foreground_z=8,
                own_session=True,
            )
        )


if __name__ == "__main__":
    unittest.main()
