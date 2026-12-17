"""Local demo and tests. No credentials, network, files outside this directory or external tables."""
from collections import Counter
from contextlib import closing
from pathlib import Path
import sqlite3
import sys
import unittest

ROOT = Path(__file__).resolve().parent
SUMMARY = (ROOT / "query.sql").read_text(encoding="utf-8")
DETAIL = (ROOT / "backlog.sql").read_text(encoding="utf-8")
START = "2026-12-07 00:00:00"
CUTOFF = "2026-12-14 00:00:00"
BEFORE = "2026-12-13 23:59:59"
EARLY = "2026-12-06 23:59:59"
DUE = "2026-12-07 01:00:00"
LATE = "2026-12-07 01:00:01"


def run(sql=SUMMARY, records=None):
    params = []
    if records is not None:
        left, _, rest = sql.partition("-- BEGIN SAMPLE")
        _, _, right = rest.partition("-- END SAMPLE")
        sql = left + "VALUES " + ", ".join("(?,?,?,?,?,?)" for _ in records) + right
        params = [v for ticket in records for v in ticket]
    with closing(sqlite3.connect(":memory:")) as db:
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA query_only = ON")
        return [dict(row) for row in db.execute(sql, params)]


def demo():
    print("客服周会 · 2026-12-07 至 12-13 · 北京时间 · 虚构数据")
    print("数量单位为单，首响达标率只看本周新收且时限已到的工单。")
    rows = run()
    for r in rows:
        rate = r["新单首响达标率_pct"]
        pct = "暂无到期样本" if rate is None else f"{rate:g}%"
        print(f"\n{r['业务线']}  |  超时未首响 {r['超时未首响_单']}  |  新单首响达标 {pct}"
              f"（{r['新单首响达标_单']}/{r['新单已到期_单']}）")
        print(f"  期初 {r['期初未结案_单']} + 新收 {r['本周新收_单']} "
              f"- 结案 {r['本周结案_单']} = 期末未结 {r['期末未结案_单']}")
    def volume(col):
        return sum(r[col] for r in rows)

    num, den = volume("新单首响达标_单"), volume("新单已到期_单")
    rate = f"{100*num/den:.1f}%" if den else "暂无到期样本"
    print(f"\n全部业务线  |  未结 {volume('期末未结案_单')}  |  超时未首响 "
          f"{volume('超时未首响_单')}  |  新单首响达标 {rate}（{num}/{den}）")
    print(f"  期初 {volume('期初未结案_单')} + 新收 {volume('本周新收_单')} "
          f"- 结案 {volume('本周结案_单')} = 期末未结 {volume('期末未结案_单')}")
    print("\n优先复核")
    for r in run(DETAIL):
        if r["复核建议"] == "先补首响":
            print(f"  {r['工单号']}  {r['业务线']} · {r['来源']}，首响时限 {r['首响时限']}")
    print("\n这是历史截面，跟进前请先查最新工单状态。")


class WeeklyReview(unittest.TestCase):
    def test_known_answers(self):
        summary = run()
        cols = ["业务线", "超时未首响_单", "期末未结案_单", "新单首响达标率_pct",
                "新单首响达标_单", "新单已到期_单", "本周新收_单", "本周结案_单", "期初未结案_单"]
        self.assertEqual([tuple(r[c] for c in cols) for r in summary], [
            ("售后退换", 2, 3, 100, 2, 2, 3, 3, 3),
            ("订阅计费", 1, 2, 50, 2, 4, 4, 3, 1),
            ("门店咨询", 0, 1, None, 0, 0, 2, 1, 0),
        ])

    def test_every_aggregate_reconciles(self):
        backlog = run(DETAIL)
        open_count = Counter(r["业务线"] for r in backlog)
        urgent = Counter(r["业务线"] for r in backlog if r["复核建议"] == "先补首响")
        self.assertEqual([r["工单号"] for r in backlog[:3]], ["R001", "R002", "D005"])
        for r in run():
            self.assertEqual(open_count[r["业务线"]], r["期末未结案_单"])
            self.assertEqual(urgent[r["业务线"]], r["超时未首响_单"])
            self.assertEqual(r["期初未结案_单"] + r["本周新收_单"] - r["本周结案_单"], r["期末未结案_单"])
            self.assertEqual(r["新单已到期_单"] + r["新单未到期_单"] + r["新单缺时限_单"], r["本周新收_单"])

    def test_no_future_leakage(self):
        r = next(r for r in run(DETAIL) if r["工单号"] == "R002")
        self.assertEqual(r["来源"], "往周遗留")
        self.assertIsNone(r["首次回复"])
        self.assertEqual(r["复核建议"], "先补首响")

    def test_creation_and_closure_boundaries(self):
        records = [
            ("A", "组", EARLY, DUE, None, EARLY),
            ("B", "组", EARLY, DUE, None, START),
            ("C", "组", START, DUE, None, BEFORE),
            ("D", "组", BEFORE, CUTOFF, None, CUTOFF),
            ("E", "组", CUTOFF, CUTOFF, None, None),
        ]
        row, = run(records=records)
        self.assertEqual([row[k] for k in ("期初未结案_单", "本周新收_单", "本周结案_单", "期末未结案_单")], [1, 2, 2, 1])
        self.assertEqual(row["新单已到期_单"], 1)
        self.assertEqual(row["新单首响达标率_pct"], 0)
        self.assertEqual(row["超时未首响_单"], 0)
        self.assertEqual([r["工单号"] for r in run(DETAIL, records)], ["D"])

    def test_due_inclusive_and_reply_cutoff_exclusive(self):
        rows = [("A", "组", START, DUE, DUE, None),
                ("B", "组", START, DUE, LATE, None),
                ("C", "组", START, DUE, CUTOFF, None)]
        row, = run(records=rows)
        self.assertEqual(row["新单首响达标率_pct"], 33.3)
        self.assertEqual(row["新单已到期_单"], 3)
        self.assertEqual(row["超时未首响_单"], 1)

    def test_nulls_and_zero_denominator(self):
        records = [("A", None, START, None, None, None),
                   ("B", "  ", START, CUTOFF, DUE, None)]
        row, = run(records=records)
        self.assertEqual(row["业务线"], "未分配")
        self.assertIsNone(row["新单首响达标率_pct"])
        self.assertEqual(row["新单缺时限_单"], 1)
        self.assertEqual(row["新单未到期_单"], 1)
        self.assertEqual(row["超时未首响_单"], 0)
        self.assertEqual(run(DETAIL, records)[0]["复核建议"], "补查时限")

    def test_no_activity_and_no_open_tickets(self):
        rows = [("A", "组", EARLY, EARLY, None, EARLY)]
        self.assertEqual(run(records=rows), [])
        self.assertEqual(run(DETAIL, rows), [])

    def test_shared_snapshot(self):
        self.assertEqual(SUMMARY.split("WITH\n")[1].split("\nSELECT team")[0],
                         DETAIL.split("WITH\n")[1].split("\nSELECT team")[0])


if __name__ == "__main__":
    if sys.argv[1:] == ["--demo"]:
        demo()
    else:
        unittest.main()
