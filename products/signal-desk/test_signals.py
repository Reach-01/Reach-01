"""Run python -B -m unittest -v test_signals from the repository root."""
import unittest
from pathlib import Path

from signals import build, read_rows, read_topics

AS_OF = "2026-12-18"
HERE = Path(__file__).resolve().parent / "examples"


def row(i=1, **patch):
    return dict(dict(published_at=AS_OF, source="虚构甲", title="AI 编程",
                     url=f"https://example.com/post/{i}", engagement="8"), **patch)


def report(records, tags=None):
    return build(records, tags if tags is not None else {"人工智能": ["AI"]}, AS_OF)


class SignalTests(unittest.TestCase):
    def test_sample_numbers_and_order(self):
        data = report(read_rows(HERE / "discussions.csv"), read_topics(HERE / "topics.json"))
        self.assertEqual((data["asOf"], data["start"], data["total"]), (AS_OF, "2026-11-19", 76))
        self.assertEqual(len(data["sources"]), 4)
        self.assertEqual([(x["name"], x["count"], x["recent"], x["previous"], x["change"])
                          for x in data["topics"]], [
            ("AI 编程", 19, 10, 4, 6), ("本地模型", 15, 8, 3, 5),
            ("独立开发", 16, 6, 4, 2), ("工作流自动化", 12, 4, 4, 0), ("知识库", 14, 4, 5, -1)])
        for topic in data["topics"]:
            self.assertEqual(len(topic["series"]), 30)
            self.assertEqual(sum(topic["series"]), topic["count"])
            self.assertEqual(len(topic["evidence"]), 10)

    def test_utc_window_includes_both_endpoints(self):
        stamps = ["2026-11-18T23:59:59Z", "2026-11-19", "2026-12-19T07:59:59+08:00",
                  "2026-12-19T08:00:00+08:00", "2026-11-19T03:00:00+08:00"]
        data = report([row(i, published_at=t) for i, t in enumerate(stamps)])
        self.assertEqual(data["total"], 2)
        self.assertEqual(data["topics"][0]["series"], [1] + [0] * 28 + [1])

    def test_two_nonoverlapping_weeks(self):
        stamps = ["2026-12-04", "2026-12-05", "2026-12-11", "2026-12-12"]
        result = report([row(i, published_at=t) for i, t in enumerate(stamps)])["topics"][0]
        self.assertEqual((result["recent"], result["previous"], result["change"]), (1, 2, -1))

    def test_empty_data_zero_fills_and_does_not_invent_evidence(self):
        topic = report([])["topics"][0]
        self.assertEqual(topic["series"], [0] * 30)
        self.assertEqual((topic["evidence"], topic["count"], topic["change"]), ([], 0, 0))

    def test_canonical_links_and_source_dedup(self):
        events = [
            row(1, url="https://EXAMPLE.COM:443/post?b=2&UTM_Medium=test&a=1#top",
                published_at="2026-12-09"),
            row(2, url="https://example.com/post?a=1&b=2&fbclid=tracking", source="虚构乙"),
            row(3, url="https://example.com/post?b=3&a=1")
        ]
        data = report(events)
        self.assertEqual(data, report(events[::-1]))
        self.assertEqual(data["total"], 2)
        self.assertEqual(data["sources"], ["虚构甲"])
        self.assertIn("https://example.com/post?a=1&b=2",
                      [x["url"] for x in data["topics"][0]["evidence"]])

    def test_reposted_link_does_not_refresh_an_old_publication(self):
        data = report([row(), row(published_at="2026-09-01")])
        self.assertEqual(data["total"], 0)

    def test_whole_english_terms_and_literal_metacharacters(self):
        titles = ["AI编程", "email", "ai_agent", "生成式ＡＩ", "AIR", "C++ 实践", "RAG问答"]
        topics = report([row(i, title=t) for i,t in enumerate(titles)],
                        {"模型": ["AI"], "开发": ["C++"], "检索": ["rag"]})["topics"]
        self.assertEqual({t["name"]: t["count"] for t in topics}, {"模型":2, "开发":1, "检索":1})

    def test_no_double_count_within_one_topic(self):
        data = report([row(title="AI 编程和 AI 工具"), row(2,title="其他内容")],
                      {"甲":["AI", "编程"], "乙":["AI 工具"]})
        self.assertEqual(data["total"], 2)
        self.assertEqual([t["count"] for t in data["topics"]], [1,1])

    def test_cross_source_growth_outranks_single_source_burst(self):
        rows = [row(i, title="机器人", engagement=10**10) for i in range(22)]
        rows.extend([row(99), row(100,source="虚构乙")])
        result = report(rows, {"机器人":["机器人"], "编程":["AI"]})
        self.assertEqual(result["topics"][0]["name"], "编程")
        self.assertEqual(result["topics"][1]["change"], 22)

    def test_evidence_cap_and_variety(self):
        rows = [row(i) for i in range(20)]
        rows.append(row(100,source="虚构乙", published_at="2026-12-16"))
        evidence = report(rows)["topics"][0]["evidence"]
        self.assertEqual(len(evidence), 10)
        self.assertEqual([e["source"] for e in evidence[:2]], ["虚构甲", "虚构乙"])
        self.assertEqual(evidence[0]["engagement"], 8)

    def test_invalid_or_unsafe_urls(self):
        for url in ["javascript:alert(0)", "data:text/plain,x", "file:///etc", "//example.com",
                    "https://example.com@evil.org", "http://127.0.0.1", "http://[::1]/",
                    "https://example.com:70000", "https://exam\\ple.com",
                    "https://example.com/%0aX", "https://example.com/ bad", "http://local.lan/"]:
            with self.subTest(url=url), self.assertRaises(ValueError):
                report([row(url=url)])

    def test_invalid_timestamps_or_cutoff(self):
        for stamp in ["2026-02-29", "2026-12-18T12:00:00", "2026-12-18T00:00:00+01:61", 42]:
            with self.assertRaises(ValueError):
                report([row(published_at=stamp)])
        for bad in ["2026-01-32", "0001-01-01", "2026-12-18Z", None]:
            with self.assertRaises(ValueError):
                build([], {"A":["a"]}, bad)

    def test_rejects_bad_metrics_and_sources(self):
        for value in [True, -1, 1.1, None, "1e4", "1,200", "9" * 18]:
            with self.assertRaises(ValueError):
                report([row(engagement=value)])
        for bad in [row(source=" "), row(extra=""), row(title="\0"), {}, None]:
            with self.assertRaises(ValueError):
                report([bad])

    def test_invalid_topics(self):
        for bad in [{}, {" ":["x"]}, {"A":[]}, {"A":[""]}, {"A":"x"}, {"A":["..."]},
                    {"A":["x"], "a":["y"]}, {"A":[None]}]:
            with self.assertRaises(ValueError):
                report([], bad)


if __name__ == "__main__":
    unittest.main()
