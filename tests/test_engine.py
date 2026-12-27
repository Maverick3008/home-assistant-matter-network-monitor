import sys
import unittest
from pathlib import Path

sys.path.insert(
    0,
    str(
        Path(__file__).resolve().parents[1] / "custom_components/matter_network_monitor"
    ),
)
from engine import analyze, match_action, notification_batches, summarize, trend


class Analysis(unittest.TestCase):
    def setUp(self):
        self.h = {}
        self.d = {
            "1": {"online": True, "name": "Kontakt", "area": "Flur", "floor": "EG"},
            "2": {"online": True, "name": "Dose", "area": "Küche"},
        }
        self.e = {
            "source": "1",
            "target": "2",
            "network": "thread",
            "strength": "strong",
            "source_to_target": {"strength": "strong", "rssi": -52},
            "target_to_source": {"strength": "weak", "rssi": -88},
        }
        self.g = {
            "collected_at": 1,
            "nodes": [
                {"id": "1", "role": "sleepy_end_device"},
                {"id": "2", "role": "router"},
            ],
            "connections": [self.e],
        }

    def at(self, t, **opts):
        return analyze(self.d, self.g, self.h, t, 0, {"grace": 0} | opts)

    def test_reported_parent(self):
        self.d["1"]["_thread"] = {4: 300, 63: 1234567}
        self.d["2"]["_thread"] = {4: 300, 7: [{"0": 1234567, "13": True}]}
        result = self.at(1)
        self.assertNotIn("1234567", str(result))
        row = result["rows"]["1"]
        self.assertTrue(row["peer_reported"])
        self.assertEqual(row["peer_id"], "2")
        self.d["2"]["_thread"][4] = 301
        self.assertIsNone(self.at(2)["rows"]["1"]["peer_id"])

    def test_conflicting_parents(self):
        self.d["1"]["_thread"] = {63: 123}
        for key in ("2", "3"):
            self.d[key] = {"online": True, "_thread": {7: [{0: 123, 13: True}]}}
        self.g["nodes"].append({"id": "3", "role": "router"})
        self.assertIsNone(self.at(1)["rows"]["1"]["peer"])

    def test_asymmetric(self):
        self.assertEqual(summarize(self.e), (1, -88))

    def test_no_self_link_warning_for_router_child(self):
        self.assertIsNone(self.at(1)["rows"]["2"]["quality"])

    def test_no_repeated_weak_snapshot(self):
        self.at(0)
        self.assertFalse(self.at(1900)["events"])
        self.g["collected_at"] = 2
        r = self.at(2000)
        self.assertEqual(r["weak"], 1)
        self.assertIn("Küche", r["tips"][0])
        self.assertFalse(self.at(2100)["events"])

    def test_silent_weak_still_reports_outage(self):
        opts = {"muted": {"1": "weak"}}
        self.at(0, **opts)
        self.g["collected_at"] = 2
        report = self.at(2000, **opts)
        self.assertEqual(report["weak"], 1)
        self.assertTrue(report["tips"])
        self.assertFalse(report["events"])
        self.assertFalse(self.at(2001)["events"])
        self.d["1"]["online"] = False
        self.at(2010, **opts)
        self.assertIn("Offline", self.at(2400, **opts)["events"][0])
        self.d["1"]["online"] = True
        self.assertIn("Wieder online", self.at(2500, **opts)["events"][0])

    def test_all_silent_only_for_selected_node(self):
        opts = {"muted": {"1": "all"}, "repeats": 1}
        for device in self.d.values():
            device["online"] = False
        self.at(1, **opts)
        result = self.at(302, **opts)
        self.assertEqual(result["offline"], 2)
        self.assertEqual(len(result["events"]), 2)
        self.assertTrue(all("Dose" in msg for msg in result["events"]))
        self.d["1"]["online"] = True
        self.assertFalse(self.at(310, **opts)["events"])

    def test_actions_are_per_alert(self):
        result = {
            "events": ["Weak A", "Offline", "Weak B"],
            "weak_alerts": {0: "1", 2: "2"},
        }
        history = {"1": {}, "2": {}}
        batches = notification_batches(result, history, iter(["a", "b"]).__next__)
        self.assertEqual(batches[0], ("Offline", []))
        a = batches[1][1][0]["action"]
        b = batches[2][1][1]["action"]
        self.assertEqual(match_action(a, history), ("1", "weak"))
        self.assertEqual(match_action(b, history), ("2", "all"))
        del history["1"]["action_token"]
        for invalid in [a, None, "MNM_all_", "MNM_on_b", "other", 12]:
            self.assertIsNone(match_action(invalid, history))

    def test_weak_event_is_actionable(self):
        self.at(0)
        self.g["collected_at"] = 2
        result = self.at(2000)
        self.assertEqual(result["weak_alerts"], {0: "1"})
        self.assertEqual(len(notification_batches(result, self.h, lambda: "x")), 1)

    def test_grace(self):
        self.d["1"]["online"] = False
        self.at(0, grace=10)
        self.assertFalse(self.at(400, grace=10)["events"])
        self.assertTrue(self.at(600, grace=10)["events"])

    def test_recovery(self):
        self.d["1"]["online"] = False
        self.at(0)
        self.assertEqual(len(self.at(300)["events"]), 1)
        self.assertFalse(self.at(400)["events"])
        self.d["1"]["online"] = True
        self.assertIn("Wieder online", self.at(500)["events"][0])
        self.assertFalse(self.at(700)["events"])

    def test_flap(self):
        self.d["1"]["online"] = False
        self.at(0)
        self.d["1"]["online"] = True
        self.assertEqual(self.at(150)["rows"]["1"]["failures"], 0)

    def test_no_graph(self):
        self.g = {}
        self.assertIsNone(self.at(0)["health"])
        self.d["1"]["online"] = False
        self.at(10)
        self.assertTrue(self.at(311)["events"])

    def test_multiple(self):
        for d in self.d.values():
            d["online"] = False
        self.at(0)
        self.assertIn("Mehrere", self.at(301)["tips"][0])

    def test_border(self):
        self.g["nodes"].append({"id": "b", "kind": "border_router"})
        self.at(0)
        self.g["nodes"].pop()
        self.at(1)
        self.assertTrue(self.at(305)["events"])
        self.assertFalse(self.at(310)["events"])

    def test_indirect(self):
        self.e["via_route_table"] = True
        self.assertEqual(self.at(0)["rows"]["1"]["neighbors"], 0)

    def test_unknown(self):
        self.e.update(source_to_target=None, target_to_source=None, strength="unknown")
        self.assertIsNone(self.at(0)["rows"]["1"]["quality"])

    def test_strong_alternative(self):
        self.g["nodes"].append({"id": "b", "kind": "border_router"})
        self.g["connections"].append(
            {"source": "1", "target": "b", "strength": "strong", "network": "thread"}
        )
        self.assertEqual(self.at(0)["rows"]["1"]["quality"], 3)
        self.assertIsNone(self.at(0)["rows"]["1"]["peer"])

    def test_repeated_outages(self):
        for t in range(0, 4000, 1000):
            self.d["1"]["online"] = False
            self.at(t)
            r = self.at(t + 300)
            self.d["1"]["online"] = True
            self.at(t + 500)
        self.assertTrue(r["rows"]["1"]["unstable"])
        self.assertFalse(self.at(90000)["rows"]["1"]["unstable"])

    def test_trend(self):
        trend(self.h, 0, 50)
        self.assertEqual(trend(self.h, 30, 90)[-1], 50)
        self.assertEqual(trend(self.h, 7200, 75)[-3:], [50, None, 75])
        self.assertEqual(len(self.h["_trend"]), 2)
        trend(self.h, 730 * 3600, 88)
        self.assertEqual(len(self.h["_trend"]), 1)

    def test_wifi_excluded(self):
        self.e["network"] = "wifi"
        self.assertIsNone(self.at(1)["rows"]["1"]["quality"])

    def test_removed_node(self):
        self.at(1)
        del self.d["1"]
        self.assertEqual(self.at(2)["total"], 1)
        self.assertNotIn("1", self.h)

    def test_errors(self):
        from engine import diagnostics

        self.assertEqual(
            diagnostics([{"8": 7}, {"8": 255, "9": 3}]),
            {"frame_error": 7, "message_error": 3},
        )
        self.assertIsNone(diagnostics(None)["frame_error"])

    def test_no_recovery_when_disabled(self):
        self.d["1"]["online"] = False
        self.at(0)
        self.at(301)
        self.d["1"]["online"] = True
        self.assertFalse(self.at(302, recovery=False)["events"])


class Extras(unittest.TestCase):
    def test_mobile(self):
        from engine import recipients

        self.assertEqual(recipients("mobile_app_phone"), ["mobile_app_phone"])
        self.assertEqual(
            recipients(
                ["mobile_app_phone", "mobile_app_phone", "all", "mobile_app_pad"]
            ),
            ["mobile_app_phone", "mobile_app_pad"],
        )
        for value in (None, "", []):
            self.assertEqual(recipients(value), [])

    def test_power(self):
        from engine import battery

        for raw, expected in [
            (0, 0),
            (75, 37),
            (200, 100),
            (255, None),
            (-1, None),
            (None, None),
            (False, None),
        ]:
            self.assertEqual(battery({"0/47/12": raw}, True)["battery"], expected)
        self.assertIsNone(battery({"0/47/12": 42}, False)["battery"])
        self.assertFalse(battery({"1/47/12": 42}, True, True)["has_battery"])
        self.assertFalse(battery({}, True)["has_battery"])
