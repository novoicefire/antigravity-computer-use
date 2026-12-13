# -*- coding: utf-8 -*-
# 檔案用途：cua_window_glow_proxy.py 的隔離自動化測試套件（相容 pytest 與 Python 內建 unittest）
# 說明：所有測試皆透過獨立暫存目錄與 Mock 隔離執行，絕不讀寫真實本機 Chrome、ui_prefs.json 或 ~/.gemini/config/rules/。

from __future__ import annotations

import importlib.util
import json
import os
import tempfile
import time
import unittest
from unittest import mock


PLUGIN_ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
PROXY_PATH = os.path.join(PLUGIN_ROOT, "bin", "cua_window_glow_proxy.py")


def _load_proxy_module():
    spec = importlib.util.spec_from_file_location("cua_window_glow_proxy", PROXY_PATH)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


proxy_mod = _load_proxy_module()


class IsolatedProxyTestCase(unittest.TestCase):
    """建立完全隔離的 CuaMcpGlowProxy 測試基底類別（使用暫存目錄，不觸碰真實本機設定或 Chrome）。"""

    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        self._env_patch = mock.patch.dict(
            os.environ,
            {
                "LOCALAPPDATA": self._tmpdir.name,
                "CUA_PLUGIN_DATA_DIR": os.path.join(self._tmpdir.name, "plugin_data"),
                "CUA_AUTO_UPDATE": "false",
            },
            clear=False,
        )
        self._env_patch.start()
        proxy_mod._SHARED_SETTINGS_CACHE.update({"mtime": -1.0, "data": {}, "path": ""})
        proxy_mod._RUNTIME_STATE_CACHE.update({"mtime": -1.0, "data": {}, "path": ""})
        proxy_mod._LAST_PREVIEW_NONCE = ""

        # 避免測試啟動背景 Win32 視窗執行緒
        self._overlay_patch = mock.patch.object(proxy_mod, "WindowGlowOverlay")
        self._overlay_patch.start()

        self.proxy = proxy_mod.CuaMcpGlowProxy("cua-driver.exe", ["mcp"])
        self.proxy._rules_dir = os.path.join(self._tmpdir.name, "rules")
        self.proxy._prefs_path = os.path.join(self._tmpdir.name, "antigravity-computer-use", "ui_prefs.json")
        self.proxy._bindings_cache_path = os.path.join(
            self._tmpdir.name, "antigravity-computer-use", "tab_bindings_cache.json"
        )
        self.sent_messages: list[dict] = []
        self.proxy._send_to_client = lambda obj: self.sent_messages.append(obj)

    def tearDown(self) -> None:
        self._overlay_patch.stop()
        self._env_patch.stop()
        self._tmpdir.cleanup()


class TestMcpToolAnnotationsAndResources(IsolatedProxyTestCase):
    """驗證 v2.0 統一 Sidecar 面板契約：MCP 不再重複註冊 Chrome Tabs 虛擬工具與 UI 資源。"""

    def test_virtual_mcp_app_tools_and_resources_retired(self) -> None:
        self.assertEqual(self.proxy._virtual_tools_descriptors(), [])

        self.proxy._handle_resources_list(req_id=10)
        self.assertEqual(len(self.sent_messages), 1)
        msg = self.sent_messages.pop()
        self.assertEqual(msg["jsonrpc"], "2.0")
        self.assertEqual(msg["id"], 10)
        self.assertEqual(msg["result"]["resources"], [])


class TestSharedSettingsHotReloadAndFallback(IsolatedProxyTestCase):
    """驗證 settings.json 即時熱載入、光暈測試預覽信號與零汙染 rules/ 降級切換邏輯。"""

    def _write_plugin_json(self, filename: str, payload: dict) -> str:
        data_dir = proxy_mod.get_shared_plugin_data_dir()
        os.makedirs(data_dir, exist_ok=True)
        path = os.path.join(data_dir, filename)
        with open(path, "w", encoding="utf-8") as f:
            json.dump(payload, f)
        return path

    def test_settings_json_hot_reloads_color_hold_and_flags(self) -> None:
        self._write_plugin_json(
            "settings.json",
            {
                "glowEnabled": False,
                "glowColor": "#34D399",
                "glowHoldSec": 6.5,
                "excludeFromCapture": True,
                "autoUpdateEnabled": False,
            },
        )
        self.assertFalse(proxy_mod.is_glow_enabled())
        self.assertEqual(proxy_mod.resolve_cua_cursor_color("agy-cursor"), (0x34, 0xD3, 0x99))
        self.assertEqual(proxy_mod.get_glow_hold_sec(), 6.5)
        self.assertTrue(proxy_mod.is_exclude_from_capture())
        self.assertEqual(proxy_mod.run_safe_auto_update(self._tmpdir.name, force=True)["status"], "disabled")

    def test_unknown_and_manually_edited_rules_survive_cleanup(self):
        from pathlib import Path
        root = Path(self.proxy._rules_dir)
        root.mkdir()
        note = root / "chrome-tab-my-notes.md"
        note.write_text("mine")
        self.proxy._sync_chrome_tab_rules([{"title":"Demo","url":"https://example.invalid","viewing":True}])
        current = root / "chrome-tab-current.md"
        current.write_text(current.read_text(encoding="utf8")+"edited", encoding="utf8")
        self.proxy._cleanup_legacy_chrome_tab_rules()
        self.assertTrue(note.exists())
        self.assertTrue(current.exists())
        self.assertEqual(len(list(root.iterdir())), 2)

    def test_rescue_requires_unique_identity(self):
        import cua_cdp_rescue as rescue
        manager = object.__new__(rescue.CdpHeuristicRescueManager)
        pages = [dict(type="page", targetId=k, title="same", url="https://example.invalid") for k in "AB"]
        with mock.patch.object(rescue, "discover_devtools_endpoint", return_value=("mock",1,"mock")), \
             mock.patch.object(rescue, "MinimalCdpClient") as factory:
            factory.return_value.call.return_value = {"targetInfos":pages, "sessionId":"fake"}
            info = {"title":"same","url":"https://example.invalid"}
            with self.assertRaisesRegex(RuntimeError,"ambiguous"):
                manager._connect_and_attach_tab(info)
            for order in (pages, list(reversed(pages))):
                factory.return_value.call.return_value["targetInfos"] = order
                self.assertEqual(manager._connect_and_attach_tab(dict(info, cdpTargetId="B"))[2]["targetId"],"B")

    def test_reordered_duplicates_keep_exact_ids(self):
        def pages(order):
            return [dict(tab_id=k, target_id="x", title="demo", url="https://example.invalid/") for k in order]
        first, second = pages("ab"), pages("ba")
        self.proxy._assign_stable_ids_for_window(1, first)
        self.proxy._assign_stable_ids_for_window(1, second)
        self.assertEqual(first[0]["stable_id"], second[1]["stable_id"])

    def test_legacy_rules_sync_disabled_and_cleaned_when_sidecar_cdp_active(self) -> None:
        os.makedirs(self.proxy._rules_dir, exist_ok=True)
        stale_file = os.path.join(self.proxy._rules_dir, "chrome-tab-1-old.md")
        proxy_mod.sync_owned_rules(self.proxy._rules_dir, {"chrome-tab-1-old.md": "stale"})

        self._write_plugin_json("settings.json", {"mentionMenuEnabled": True, "legacyRulesFallback": True})
        self._write_plugin_json(
            "sidecar-runtime.json",
            {"cdpConnected": True, "updatedAt": int(time.time() * 1000)},
        )

        self.assertFalse(proxy_mod.should_sync_legacy_chrome_tab_rules())
        synced = self.proxy._sync_chrome_tab_rules([{"title": "GitHub", "url": "https://github.com"}])
        self.assertEqual(synced, 0)
        self.assertFalse(os.path.exists(stale_file))

    def test_legacy_rules_sync_falls_back_when_cdp_disconnected(self) -> None:
        self._write_plugin_json("settings.json", {"mentionMenuEnabled": True, "legacyRulesFallback": True})
        self._write_plugin_json(
            "sidecar-runtime.json",
            {"cdpConnected": False, "updatedAt": int(time.time() * 1000)},
        )
        self.assertTrue(proxy_mod.should_sync_legacy_chrome_tab_rules())
        synced = self.proxy._sync_chrome_tab_rules(
            [{"title": "GitHub", "url": "https://github.com", "target_id": "t1", "tab_id": "b1", "viewing": True}]
        )
        self.assertEqual(synced, 2)
        self.assertTrue(os.path.isfile(os.path.join(self.proxy._rules_dir, "chrome-tab-current.md")))

    def test_glow_preview_signal_consumed_once(self) -> None:
        self._write_plugin_json(
            "glow-preview-trigger.json",
            {"nonce": "n-1", "requestedAt": int(time.time() * 1000), "color": "#F59E0B", "holdSec": 2.0},
        )
        sig1 = proxy_mod.consume_glow_preview_signal()
        self.assertIsNotNone(sig1)
        self.assertEqual(sig1["color"], "#F59E0B")
        self.assertIsNone(proxy_mod.consume_glow_preview_signal())


class TestVirtualToolHandlers(IsolatedProxyTestCase):
    """測試 4 個虛擬 MCP 工具的呼叫行為、回傳結構與設定隔離持久化。"""

    def _sample_payload(self) -> dict:
        return {
            "tabs": [
                {
                    "stable_id": "stab-1",
                    "tab_id": "tab-101",
                    "target_id": "bt-101",
                    "pid": 1234,
                    "window_id": 5555,
                    "window_index": 1,
                    "title": "GitHub",
                    "url": "https://github.com/novoicefire/antigravity-computer-use",
                    "viewing": True,
                    "window_active": True,
                    "active": True,
                    "rule_name": "chrome-tab-1-github",
                }
            ],
            "window_count": 1,
            "synced_rules_count": 2,
            "updated_at": "12:00:00",
            "error": "",
        }

    def test_open_chrome_tabs_picker_response_shape(self) -> None:
        with mock.patch.object(self.proxy, "_sync_all_chrome_tabs", return_value=self._sample_payload()) as m_sync:
            self.proxy._handle_virtual_tool_call(req_id=1, tool_name="open_chrome_tabs_picker", args={})

        m_sync.assert_called_once_with(include_favicons=True)
        self.assertEqual(len(self.sent_messages), 1)
        res = self.sent_messages[0]["result"]
        self.assertIn("content", res)
        self.assertEqual(res["content"][0]["type"], "text")
        self.assertIn("[目前瀏覽中]", res["content"][0]["text"])
        sc = res["structuredContent"]
        self.assertEqual(len(sc["tabs"]), 1)
        self.assertEqual(sc["prefs"], {"live_refresh": True})

    def test_refresh_chrome_tabs_app_response_shape(self) -> None:
        with mock.patch.object(self.proxy, "_sync_all_chrome_tabs", return_value=self._sample_payload()) as m_sync:
            self.proxy._handle_virtual_tool_call(req_id=2, tool_name="refresh_chrome_tabs_app", args={})

        m_sync.assert_called_once_with(include_favicons=True)
        self.assertEqual(len(self.sent_messages), 1)
        sc = self.sent_messages[0]["result"]["structuredContent"]
        self.assertEqual(sc["window_count"], 1)
        self.assertEqual(sc["tabs"][0]["tab_id"], "tab-101")

    def test_poll_chrome_tabs_app_cold_start_fetches_favicons(self) -> None:
        self.proxy._cached_tabs_payload = None
        with mock.patch.object(self.proxy, "_sync_all_chrome_tabs", return_value=self._sample_payload()) as m_sync:
            self.proxy._handle_virtual_tool_call(req_id=30, tool_name="poll_chrome_tabs_app", args={})

        m_sync.assert_called_once_with(include_favicons=True)
        self.assertEqual(len(self.sent_messages), 1)
        sc = self.sent_messages[0]["result"]["structuredContent"]
        self.assertEqual(len(sc["tabs"]), 1)
        self.assertEqual(sc["prefs"], {"live_refresh": True})

    def test_poll_chrome_tabs_app_warm_cache_fast_path(self) -> None:
        self.proxy._cached_tabs_payload = self._sample_payload()
        self.proxy._last_full_sync_mono = time.monotonic()

        with mock.patch.object(
            self.proxy, "_apply_live_viewing_markers", return_value=(False, False)
        ) as m_view, mock.patch.object(
            self.proxy, "_trigger_async_full_sync"
        ) as m_async:
            self.proxy._handle_virtual_tool_call(req_id=3, tool_name="poll_chrome_tabs_app", args={})

        m_view.assert_called_once()
        m_async.assert_not_called()
        self.assertEqual(len(self.sent_messages), 1)
        sc = self.sent_messages[0]["result"]["structuredContent"]
        self.assertEqual(len(sc["tabs"]), 1)
        self.assertEqual(sc["prefs"], {"live_refresh": True})

    def test_set_chrome_tabs_prefs_app_persists_to_isolated_temp_file(self) -> None:
        self.proxy._handle_virtual_tool_call(
            req_id=4,
            tool_name="set_chrome_tabs_prefs_app",
            args={"live_refresh": False},
        )
        self.assertEqual(len(self.sent_messages), 1)
        sc = self.sent_messages[0]["result"]["structuredContent"]
        self.assertEqual(sc["prefs"], {"live_refresh": False})
        self.assertTrue(os.path.isfile(self.proxy._prefs_path))
        with open(self.proxy._prefs_path, "r", encoding="utf-8") as f:
            disk_data = json.load(f)
        self.assertEqual(disk_data, {"live_refresh": False})
        self.assertEqual(self.proxy._load_ui_prefs(), {"live_refresh": False})


class TestCoreProxyLogic(IsolatedProxyTestCase):
    """核心純邏輯回歸測試（標題匹配、stable_id 跨刷新保留、過期 ID 自動映射、色盤與自動更新防呆）。"""

    def test_browser_title_normalization_and_matching(self) -> None:
        self.assertEqual(
            proxy_mod.titles_match_browser_tab(
                "(94) Demo Video - YouTube - Google Chrome - Profile 1",
                "(94) Demo Video - YouTube",
            ),
            100,
        )
        self.assertGreaterEqual(
            proxy_mod.titles_match_browser_tab(
                "Google Gemini - 個人資料 1 - Google Chrome",
                "Google Gemini",
            ),
            85,
        )
        self.assertEqual(
            proxy_mod.titles_match_browser_tab(
                "Facebook - 高記憶體用量 - 1.5 GB - Google Chrome",
                "Facebook - 高記憶體用量 - 1.5 GB",
            ),
            100,
        )
        self.assertEqual(
            proxy_mod.titles_match_browser_tab("GitHub - Google Chrome", "YouTube"),
            0,
        )

    def test_stable_id_preserved_and_stale_ids_remapped(self) -> None:
        gen1 = [
            {"tab_id": "tab-A1", "target_id": "bt-1", "window_id": 100, "title": "Google", "url": "https://www.google.com/"},
            {"tab_id": "tab-B1", "target_id": "bt-1", "window_id": 100, "title": "Inbox (10)", "url": "https://mail.google.com/"},
        ]
        self.proxy._assign_stable_ids_for_window(100, gen1)
        self.assertEqual([t["stable_id"] for t in gen1], ["stab-1", "stab-2"])

        # 模擬刷新：新 UUID、順序互換、未讀數變動
        gen2 = [
            {"tab_id": "tab-B2", "target_id": "bt-2", "window_id": 100, "title": "Inbox (11)", "url": "https://mail.google.com/"},
            {"tab_id": "tab-A2", "target_id": "bt-2", "window_id": 100, "title": "Google", "url": "https://www.google.com/"},
        ]
        self.proxy._assign_stable_ids_for_window(100, gen2)
        self.assertEqual([t["stable_id"] for t in gen2], ["stab-2", "stab-1"])

        args = {"session": "agy-cursor", "target_id": "bt-1", "tab_id": "tab-B1"}
        changed = self.proxy._remap_stale_browser_ids_in_args(args)
        self.assertTrue(changed)
        self.assertEqual(args["target_id"], "bt-2")
        self.assertEqual(args["tab_id"], "tab-B2")

    def test_cursor_color_resolution(self) -> None:
        data = os.path.join(self._tmpdir.name, "plugin_data")
        os.makedirs(data, exist_ok=True)
        with mock.patch.dict(os.environ, {"CUA_GLOW_COLOR": "auto", "CUA_CURSOR_COLOR": ""}, clear=False):
            self.assertEqual(proxy_mod.resolve_cua_cursor_color("agy-cursor"), (0x4C, 0xCC, 0xE0))
            self.assertEqual(proxy_mod.resolve_agent_cursor_color(), (0x4C, 0xCC, 0xE0))
            self.assertEqual(proxy_mod.resolve_cua_cursor_color("default"), (0x5E, 0xC0, 0xE8))
            with open(os.path.join(data, "accent.json"), "w", encoding="utf-8") as handle:
                json.dump({"color": "#336699"}, handle)
            proxy_mod._ACCENT_CACHE["mtime"] = -1.0
            self.assertEqual(proxy_mod.resolve_agent_cursor_color(), (0x33, 0x66, 0x99))
            self.assertEqual(proxy_mod.resolve_cua_cursor_color("agy-cursor"), (0x33, 0x66, 0x99))
            self.assertEqual(
                proxy_mod.resolve_cua_cursor_color("agy-chrome-allow"),
                proxy_mod._session_palette_color("agy-chrome-allow"),
            )
            with open(os.path.join(data, "settings.json"), "w", encoding="utf-8") as handle:
                json.dump({"cursorColor": "#112233", "glowColor": "auto"}, handle)
            proxy_mod._SHARED_SETTINGS_CACHE["mtime"] = -1.0
            self.assertEqual(proxy_mod.resolve_agent_cursor_color(), (0x11, 0x22, 0x33))
        with mock.patch.dict(os.environ, {"CUA_GLOW_COLOR": "#A855F7", "CUA_CURSOR_COLOR": ""}, clear=False):
            self.assertEqual(proxy_mod.resolve_cua_cursor_color("agy-cursor"), (0xA8, 0x55, 0xF7))
            self.assertEqual(proxy_mod.resolve_agent_cursor_color(), (0x11, 0x22, 0x33))

    def test_code_reload_waits_for_runtime_files_only(self) -> None:
        self.assertFalse(proxy_mod.update_needs_process_restart(["README.md", "CHANGELOG.md"]))
        self.assertTrue(proxy_mod.update_needs_process_restart(["sidecars/control-panel/lib/chrome-allow-locales.json"]))
        self.assertTrue(proxy_mod.update_needs_process_restart(["bin/cua_window_glow_proxy.py"]))
        self.assertTrue(proxy_mod.update_needs_process_restart(["mcp_config.json"]))
        with mock.patch.object(proxy_mod, "read_sidecar_runtime_state", return_value={
            "pid": 123, "instanceId": "a"*36, "updatedAt": time.time()*1000, "pluginRoot": "some-other-copy"
        }):
            self.assertFalse(proxy_mod.request_sidecar_restart(self._tmpdir.name))
        self.assertFalse(proxy_mod.allow_click_is_active())

    def test_update_interval_and_explicit_defaults(self):
        with mock.patch.dict(os.environ, {"CUA_AUTO_UPDATE_INTERVAL_HOURS":"1","CUA_EXCLUDE_FROM_CAPTURE":"true"}):
            self.assertEqual(proxy_mod.update_interval_seconds({"autoUpdateIntervalHours":6}),3600)
            self.assertEqual(proxy_mod.update_interval_seconds({"autoUpdateIntervalHours":6,"explicitInterval":True}),21600)
            self.assertEqual(proxy_mod.update_interval_seconds({"autoUpdateIntervalHours":0}),0)
            self.assertTrue(proxy_mod.is_exclude_from_capture())

    def test_auto_update_guardrails_in_isolated_dir(self) -> None:
        with mock.patch.dict(os.environ, {"CUA_AUTO_UPDATE": "false"}, clear=False):
            self.assertEqual(proxy_mod.run_safe_auto_update(self._tmpdir.name, force=True)["status"], "disabled")
        with mock.patch.dict(os.environ, {"CUA_AUTO_UPDATE": "true"}, clear=False):
            self.assertEqual(proxy_mod.run_safe_auto_update(self._tmpdir.name, force=True)["status"], "not_git")

class TestWindowGlowGeometry(unittest.TestCase):
    def test_glow_corner_sdf_leaves_interior_transparent(self) -> None:
        overlay_cls = proxy_mod.WindowGlowOverlay
        outer_g, core_t, inner_g, corner_r, total_pad = overlay_cls._scaled_metrics(96)
        corner_box = total_pad + corner_r
        rgb = (0x4C, 0xCC, 0xE0)

        # 外側邊角 (0, 0) 位於外光暈範圍之外，應完全透明
        d_outer = overlay_cls._corner_d_from_outer(0, 0, outer_g, corner_r)
        self.assertLess(d_outer, 0.0)
        self.assertEqual(overlay_cls._premul_pixel_bytes(d_outer, rgb, outer_g, core_t, inner_g), b"\x00\x00\x00\x00")

        # 視窗邊緣接縫 (corner_box - 1, outer_g) 應正好落在外框亮芯 (d_from_outer == outer_g, alpha == 255)
        d_edge = overlay_cls._corner_d_from_outer(corner_box - 1, outer_g, outer_g, corner_r)
        self.assertAlmostEqual(d_edge, float(outer_g), places=6)
        edge_px = overlay_cls._premul_pixel_bytes(d_edge, rgb, outer_g, core_t, inner_g)
        self.assertEqual(edge_px[3], 255)

        # 內角區域不可出現實心方塊：必須超出 total_pad 且完全透明
        for cx, cy in [(total_pad, total_pad), (corner_box - 1, corner_box - 1)]:
            d_in = overlay_cls._corner_d_from_outer(cx, cy, outer_g, corner_r)
            self.assertGreaterEqual(d_in, float(total_pad))
            self.assertEqual(overlay_cls._premul_pixel_bytes(d_in, rgb, outer_g, core_t, inner_g), b"\x00\x00\x00\x00")


if __name__ == "__main__":
    unittest.main()
