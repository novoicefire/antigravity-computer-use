# -*- coding: utf-8 -*-
"""多 AI 工作階段（Per-Session）光暈池、游標歸屬過濾、併發排隊閘道與代理整合單元測試。"""

from __future__ import annotations

import json
import os
import sys
import unittest
from unittest import mock

BIN_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "bin"))
if BIN_DIR not in sys.path:
    sys.path.insert(0, BIN_DIR)

import cua_multi_session_overlay as ms_mod
import cua_window_glow_proxy as proxy_mod


class TestCursorSessionFilteringAndOwnership(unittest.TestCase):
    def test_parse_cursor_overlay_session(self) -> None:
        self.assertEqual(ms_mod.parse_cursor_overlay_session("Cua.AgentCursorOverlay.agy-a"), "agy-a")
        self.assertEqual(ms_mod.parse_cursor_overlay_session("Cua.ProxyCursorOverlay.worker-2"), "worker-2")
        self.assertEqual(ms_mod.parse_cursor_overlay_session("Cua.AgentCursorOverlay"), "")
        self.assertEqual(ms_mod.parse_cursor_overlay_session("Cua.ProxyCursorOverlay"), "")
        self.assertIsNone(ms_mod.parse_cursor_overlay_session("Notepad"))
        self.assertIsNone(ms_mod.parse_cursor_overlay_session(""))

    def test_select_session_cursor_overlays_isolates_sessions_and_ignores_allow(self) -> None:
        overlays = [
            (101, "Cua.AgentCursorOverlay.agy-cursor"),
            (102, "Cua.AgentCursorOverlay.agy-a"),
            (103, "Cua.AgentCursorOverlay.agy-b"),
            (104, "Cua.ProxyCursorOverlay.agy-a"),
            (105, "Cua.AgentCursorOverlay.agy-chrome-allow"),
            (106, "Cua.AgentCursorOverlay"),
        ]
        self.assertEqual(ms_mod.select_session_cursor_overlays(overlays, "agy-a"), [102, 104])
        self.assertEqual(ms_mod.select_session_cursor_overlays(overlays, "agy-b"), [103])
        self.assertEqual(
            ms_mod.select_session_cursor_overlays(overlays, "agy-cursor", allow_unlabeled=False),
            [101],
        )
        self.assertEqual(
            ms_mod.select_session_cursor_overlays(overlays, "agy-cursor", allow_unlabeled=True),
            [101, 106],
        )
        # 允許點擊的專屬工作階段與預覽工作階段絕不被接管
        self.assertEqual(ms_mod.select_session_cursor_overlays(overlays, "agy-chrome-allow"), [])
        self.assertEqual(ms_mod.select_session_cursor_overlays(overlays, "__preview__"), [])

    def test_should_show_session_badge_policy(self) -> None:
        self.assertFalse(ms_mod.should_show_session_badge("agy-cursor"))
        self.assertFalse(ms_mod.should_show_session_badge(""))
        self.assertFalse(ms_mod.should_show_session_badge(None))
        self.assertFalse(ms_mod.should_show_session_badge("agy-chrome-allow"))
        self.assertFalse(ms_mod.should_show_session_badge("__preview__"))
        self.assertTrue(ms_mod.should_show_session_badge("agy-a"))
        self.assertTrue(ms_mod.should_show_session_badge("worker-1"))

    def test_resolve_dwm_border_owners_supports_parallel_windows_and_arbitrates_same_window(self) -> None:
        slots = [
            ("agy-a", 1001, (10, 20, 30), 100.0),
            ("agy-b", 2002, (40, 50, 60), 101.0),
            ("agy-c", 1001, (70, 80, 90), 105.0),
        ]
        owners = ms_mod.resolve_dwm_border_owners(slots)
        self.assertEqual(owners[1001], ("agy-c", (70, 80, 90)))
        self.assertEqual(owners[2002], ("agy-b", (40, 50, 60)))
        self.assertEqual(len(owners), 2)


class TestTargetConcurrencyGate(unittest.TestCase):
    def test_parallel_different_windows_and_different_chrome_tabs(self) -> None:
        now = [100.0]
        gate = ms_mod.TargetConcurrencyGate(timeout_sec=10.0, clock=lambda: now[0])

        k_win1 = gate.compute_target_lock_key("click", {"window_id": 111}, 111)
        k_win2 = gate.compute_target_lock_key("type_text", {"window_id": 222}, 222)
        k_tab1 = gate.compute_target_lock_key("browser_click", {"tab_id": "t1"}, 999)
        k_tab2 = gate.compute_target_lock_key("browser_cdp", {"tab_id": "t2", "method": "Runtime.evaluate"}, 999)
        k_hover = gate.compute_target_lock_key("hover", {"window_id": 333}, 333)
        k_read = gate.compute_target_lock_key("get_window_state", {"window_id": 111}, 111)

        self.assertEqual(k_win1, "hwnd:111")
        self.assertEqual(k_win2, "hwnd:222")
        self.assertEqual(k_tab1, "tab:t1")
        self.assertEqual(k_tab2, "tab:t2")
        self.assertEqual(k_hover, "hwnd:333")
        self.assertIsNone(k_read)

        # 四個不同目標應全部立刻取得鎖並並行
        self.assertTrue(gate.acquire_or_enqueue(k_win1, "r1", "agy-a", lambda: None))
        self.assertTrue(gate.acquire_or_enqueue(k_win2, "r2", "agy-b", lambda: None))
        self.assertTrue(gate.acquire_or_enqueue(k_tab1, "r3", "agy-c", lambda: None))
        self.assertTrue(gate.acquire_or_enqueue(k_tab2, "r4", "agy-d", lambda: None))
        self.assertEqual(gate.snapshot_stats(), {"active": 4, "queued": 0})

    def test_same_target_serializes_fifo_and_releases_on_completion(self) -> None:
        now = [200.0]
        gate = ms_mod.TargetConcurrencyGate(timeout_sec=10.0, clock=lambda: now[0])
        dispatched: list[str] = []

        self.assertTrue(gate.acquire_or_enqueue("hwnd:555", "r1", "agy-a", lambda: dispatched.append("r1")))
        self.assertFalse(gate.acquire_or_enqueue("hwnd:555", "r2", "agy-b", lambda: dispatched.append("r2")))
        self.assertFalse(gate.acquire_or_enqueue("hwnd:555", "r3", "agy-c", lambda: dispatched.append("r3")))
        self.assertEqual(dispatched, [])
        self.assertEqual(gate.snapshot_stats(), {"active": 1, "queued": 2})

        gate.release("r1")
        self.assertEqual(dispatched, ["r2"])
        self.assertEqual(gate.snapshot_stats(), {"active": 1, "queued": 1})

        gate.release("r2")
        self.assertEqual(dispatched, ["r2", "r3"])
        self.assertEqual(gate.snapshot_stats(), {"active": 1, "queued": 0})

        gate.release("r3")
        self.assertEqual(gate.snapshot_stats(), {"active": 0, "queued": 0})

    def test_timeout_eviction_and_release_session(self) -> None:
        now = [500.0]
        gate = ms_mod.TargetConcurrencyGate(timeout_sec=10.0, clock=lambda: now[0])
        dispatched: list[str] = []

        self.assertTrue(gate.acquire_or_enqueue("tab:same", "r1", "agy-a", lambda: None))
        self.assertFalse(gate.acquire_or_enqueue("tab:same", "r2", "agy-b", lambda: dispatched.append("r2")))

        # 超過 10 秒自動推進下一位等待者，防止死鎖
        now[0] = 511.0
        self.assertEqual(gate.reap_expired(), 1)
        self.assertEqual(dispatched, ["r2"])

        # end_session 釋放該 session 持有的鎖並推進下一個等待者
        self.assertFalse(gate.acquire_or_enqueue("tab:same", "r3", "agy-c", lambda: dispatched.append("r3")))
        self.assertEqual(gate.release_session("agy-b"), 1)
        self.assertEqual(dispatched, ["r2", "r3"])


class TestProxyMultiSessionIntegration(unittest.TestCase):
    def _make_proxy(self) -> proxy_mod.CuaMcpGlowProxy:
        with mock.patch.object(proxy_mod, "WindowGlowOverlay") as mock_overlay, mock.patch.object(
            proxy_mod, "ProxyVirtualCursorOverlay"
        ) as mock_cursor:
            mock_overlay.return_value = mock.MagicMock()
            mock_cursor.return_value = mock.MagicMock()
            p = proxy_mod.CuaMcpGlowProxy("cua-driver.exe", ["mcp"])
        p._initialized = True
        return p

    def test_augment_cua_mcp_args_adapts_088_and_older_drivers(self) -> None:
        help_088 = "Options:\n  --legacy-mcp\n  --idle-hide-ms <MS>\n  --no-overlay\n"
        self.assertEqual(
            proxy_mod.CuaMcpGlowProxy._augment_cua_mcp_args(
                "cua-driver.exe", ["mcp", "--grant", "existing-profile"], help_text=help_088
            ),
            ["mcp", "--legacy-mcp", "--grant", "existing-profile", "--idle-hide-ms", "1500"],
        )
        # 舊版驅動程式無此參數時保持原樣
        self.assertEqual(
            proxy_mod.CuaMcpGlowProxy._augment_cua_mcp_args(
                "cua-driver.exe", ["mcp", "--grant", "existing-profile"], help_text="Options:\n  --grant <GRANT>\n"
            ),
            ["mcp", "--grant", "existing-profile"],
        )
        # --pid 模式不自動插入 --legacy-mcp
        self.assertEqual(
            proxy_mod.CuaMcpGlowProxy._augment_cua_mcp_args(
                "cua-driver.exe", ["mcp", "--pid", "1234"], help_text=help_088
            ),
            ["mcp", "--pid", "1234"],
        )

    def test_cursor_configuration_uses_unified_088_tool_and_legacy_fallback(self) -> None:
        # 1. cua-driver 0.88+：單次呼叫統一 set_agent_cursor
        p = self._make_proxy()
        p._upstream_tools = {"set_agent_cursor", "click", "browser_cdp"}
        calls: list[tuple[str, dict]] = []
        p._internal_call_tool = lambda name, args, timeout=4.0: calls.append((name, dict(args))) or {"result": {"isError": False}}

        p._ensure_session_cursor_configured("agy-cursor")
        p._ensure_session_cursor_configured("agy-a")
        p._ensure_session_cursor_configured("agy-chrome-allow")

        self.assertEqual(
            calls,
            [
                ("set_agent_cursor", {"session": "agy-cursor", "enabled": True, "badge": {"show_session_label": False}}),
                ("set_agent_cursor", {"session": "agy-a", "enabled": True, "badge": {"show_session_label": True}}),
            ],
        )

        # 2. 舊版 cua-driver (< 0.88)：自動回退至舊三工具並套用相同 badge 策略
        p_old = self._make_proxy()
        p_old._upstream_tools = {"set_agent_cursor_enabled", "set_agent_cursor_motion", "set_agent_cursor_badge"}
        old_calls: list[tuple[str, dict]] = []
        p_old._internal_call_tool = lambda name, args, timeout=4.0: old_calls.append((name, dict(args))) or {}

        p_old._ensure_session_cursor_configured("agy-cursor")
        p_old._ensure_session_cursor_configured("agy-a")
        badge_calls = [args for name, args in old_calls if name == "set_agent_cursor_badge"]
        self.assertEqual(
            badge_calls,
            [
                {"session": "agy-cursor", "show_session_label": False},
                {"session": "agy-a", "show_session_label": True},
            ],
        )

    def test_concurrent_sessions_preserve_default_and_serialize_same_window(self) -> None:
        p = self._make_proxy()
        # 預先標記避免背景執行緒觸發額外內部設定呼叫
        p._configured_cursor_sessions["agy-a"] = (None, True)
        p._configured_cursor_sessions["agy-b"] = (None, True)
        sent_upstream: list[dict] = []
        sent_client: list[dict] = []
        p._send_to_upstream = lambda raw: sent_upstream.append(json.loads(raw.decode("utf-8")))
        p._send_to_client = lambda obj: sent_client.append(obj)
        p._write_raw_to_client = lambda raw: sent_client.append(json.loads(raw.decode("utf-8")))

        def _req(req_id: int, tool: str, args: dict) -> bytes:
            return (
                json.dumps(
                    {
                        "jsonrpc": "2.0",
                        "id": req_id,
                        "method": "tools/call",
                        "params": {"name": tool, "arguments": args},
                    }
                )
                + "\n"
            ).encode("utf-8")

        # 兩個不同 session 同時操作不同視窗 -> 兩筆應立即送往上游
        p._handle_client_line(_req(1, "click", {"window_id": 100, "pid": 1, "session": "agy-a"}))
        p._handle_client_line(_req(2, "click", {"window_id": 200, "pid": 2, "session": "agy-b"}))
        self.assertEqual([m["id"] for m in sent_upstream], [1, 2])
        # active_session 維持預設，不被覆寫
        self.assertEqual(p.active_session, "agy-cursor")

        # 第三個呼叫與 id=1 搶同一個視窗 100 -> 應暫緩排隊
        p._handle_client_line(_req(3, "type_text", {"window_id": 100, "pid": 1, "session": "agy-b"}))
        self.assertEqual([m["id"] for m in sent_upstream], [1, 2])

        # id=1 回應完成後，排隊中的 id=3 應自動送往上游
        resp1 = (json.dumps({"jsonrpc": "2.0", "id": 1, "result": {"content": []}}) + "\n").encode("utf-8")
        p._handle_server_line(resp1)
        self.assertEqual([m["id"] for m in sent_upstream], [1, 2, 3])

        # end_session 應釋放對應 session 視覺資源與設定快取
        p._handle_client_line(_req(4, "end_session", {"session": "agy-a"}))
        p.overlay.release_session.assert_called_with("agy-a")
        p.cursor_overlay.release_session.assert_called_with("agy-a")
        self.assertNotIn("agy-a", p._configured_cursor_sessions)


if __name__ == "__main__":
    unittest.main()
