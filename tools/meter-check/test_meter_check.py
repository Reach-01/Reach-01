import io
import json
import subprocess
import sys
import unittest
from pathlib import Path

from meter_check import evaluate, markdown

HERE = Path(__file__).resolve().parent
AS_OF = "2026-01-08T08:00:00+08:00"
HEADER = "device_id,received_at,kwh\n"


def check(rows="", ids="A", minutes=15):
    return evaluate(io.StringIO("device_id\n" + ids), io.StringIO(HEADER + rows), AS_OF, minutes)


class MeterTests(unittest.TestCase):
    def test_example_report(self):
        with (HERE / "examples/devices.csv").open(encoding="utf8") as roster, \
             (HERE / "examples/events.csv").open(encoding="utf8") as events:
            r = evaluate(roster, events, AS_OF)
        self.assertEqual([r[k] for k in ("total", "reporting", "readable", "review")], [6, 4, 3, 4])
        self.assertEqual(r["counts"], dict(healthy=2, degraded=1, no_value=1, stale=1, unseen=1))
        self.assertEqual(r["invalid_in_window"], 2)
        self.assertEqual(markdown(r).strip(), (HERE / "examples/report.md").read_text(encoding="utf8").strip())

    def test_endpoints_timezone_and_zero(self):
        rows = "A,2026-01-07T23:45:00Z,0\nB,2026-01-08T08:00:00+08:00,0.00"
        r = check(rows, "A\nB")
        self.assertEqual(r["counts"]["healthy"], 2)
        self.assertEqual(r["devices"][0]["last_good"], "2026-01-08T07:45:00+08:00")

    def test_older_data_not_used_to_fill_empty_value(self):
        r = check("A,2026-01-08T07:44:59+08:00,15\nA,2026-01-08T07:59:00+08:00,")
        self.assertEqual(r["devices"][0]["status"], "no_value")
        self.assertEqual(r["readable"], 0)
        self.assertEqual(r["reporting"], 1)

    def test_future_and_unknown_do_not_inflate_coverage(self):
        r = check("A,2026-01-08T08:00:01+08:00,4\nB,2026-01-08T08:00:00+08:00,5")
        self.assertEqual((r["future_events"], r["unknown_events"]), (1, 1))
        self.assertEqual(r["counts"]["unseen"], 1)

    def test_out_of_order_and_mixed_tie(self):
        lines = ["A,2026-01-08T07:50:00+08:00,2", "A,2026-01-08T07:55:00+08:00,3",
                 "A,2026-01-08T07:55:00+08:00,NA"]
        forward = check("\n".join(lines))
        self.assertEqual(forward, check("\n".join(reversed(lines))))
        self.assertEqual(forward["counts"]["degraded"], 1)
        self.assertEqual(forward["readable"], 1)

    def test_invalid_samples_and_recovery(self):
        for x in ("", "NaN", "inf", "1e2", "-8", "12 kWh", "  "):
            with self.subTest(x=x):
                row = f"A,2026-01-08T07:59:00+08:00,{x}"
                self.assertEqual(check(row)["counts"]["no_value"], 1)
                self.assertEqual(check(row + "\nA,2026-01-08T08:00:00+08:00,5")["review"], 0)

    def test_strict_identifiers_and_schema(self):
        for ids in ("", "A\n A ", "A|B", "<tag>"):
            with self.assertRaises(ValueError):
                check(ids=ids)
        self.assertEqual(check(ids="01\n1")["total"], 2)
        with self.assertRaises(ValueError):
            check("A,2026-01-08T08:00:00+08:00,4,extra")
        with self.assertRaises(ValueError):
            evaluate(io.StringIO("device_id\nA"), io.StringIO("kwh,kwh"), AS_OF)

    def test_bad_timestamps_and_window(self):
        for stamp in ("2026-01-08T08:00:00", "2026-02-30T08:00:00Z", "2026-01-08T08:00:00+01:60"):
            with self.assertRaisesRegex(ValueError, "第 2 行"):
                check(f"A,{stamp},5")
        for value in (0, -1, 525601):
            with self.assertRaises(ValueError):
                check(minutes=value)

    def test_cli_json(self):
        data = subprocess.check_output(
            [sys.executable, "-B", "meter_check.py", "examples/devices.csv", "examples/events.csv",
             "--as-of", AS_OF, "--format", "json"], cwd=HERE
        )
        self.assertEqual(json.loads(data)["counts"]["stale"], 1)


if __name__ == "__main__":
    unittest.main()
