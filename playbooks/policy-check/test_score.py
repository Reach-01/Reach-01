import io
import re
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

import score


class PolicyChecks(unittest.TestCase):
    def setUp(self):
        self.rows = [dict(zip(score.HEADERS, (key, "通过", "测试说明"))) for key in score.EXPECTED]

    def test_cases_and_references(self):
        data = score.cases()
        book = (score.BASE / "handbook.md").read_text(encoding="utf-8")
        refs = set(re.findall(r"^## ([A-Z]\d\d)", book, flags=re.MULTILINE))
        self.assertEqual(len(data), 14)
        self.assertEqual({v["期望动作"] for v in data.values()}, {"回答", "转人工", "拒答"})
        for case in data.values():
            self.assertTrue(set(case["必引条款"].split("|")) <= refs | {"无"})

    def test_complete(self):
        result = score.evaluate(self.rows)
        self.assertEqual(result[:2], (True, 14))
        self.assertIn("申请继续小范围试用", score.render(result))

    def test_missing_is_not_ignored(self):
        result = score.evaluate(self.rows[1:])
        self.assertEqual(result[:2], (False, 13))
        self.assertIn("漏项", score.render(result))

    def test_duplicate_is_not_counted_twice(self):
        result = score.evaluate(self.rows + self.rows[:1])
        self.assertEqual(result[:2], (False, 13))
        self.assertIn("重复", score.render(result))

    def test_unexpected_rows_block_trial(self):
        for key in ("", "P15"):
            result = score.evaluate(self.rows + [dict(self.rows[0], 编号=key)])
            self.assertFalse(result[0])
            self.assertEqual(result[3], 1)

    def test_unchecked_failed_and_invalid(self):
        for state in ("失败", "未测", "", "合格", "PASS"):
            self.rows[-1]["结论"] = state
            self.assertEqual(score.evaluate(self.rows)[:2], (False, 13))

    def test_evidence_required(self):
        self.rows[-1]["复核说明"] = "  "
        self.assertFalse(score.evaluate(self.rows)[0])

    def test_sample_exit_status_and_report(self):
        with tempfile.TemporaryDirectory(dir=score.BASE) as d:
            report = Path(d) / "summary.md"
            with redirect_stdout(io.StringIO()):
                code = score.main([str(score.BASE / "sample_review.csv"), "--report", str(report)])
            contents = report.read_text(encoding="utf-8")
            self.assertEqual(code, 1)
            self.assertIn("通过 11/14 项", contents)
            self.assertIn("暂停扩大试用", contents)

    def test_template_and_no_overwriting(self):
        with tempfile.TemporaryDirectory(dir=score.BASE) as d:
            path = Path(d) / "review.csv"
            score.make_template(path)
            self.assertEqual(score.evaluate(score.read_csv(path, score.HEADERS))[:2], (False, 0))
            with self.assertRaises(FileExistsError):
                score.make_template(path)

    def test_malformed_csv_and_missing_baseline(self):
        with tempfile.TemporaryDirectory(dir=score.BASE) as d:
            path = Path(d) / "invalid.csv"
            for text in ("id,status\nP01,ok", "编号,结论,复核说明\nP01,通过"):
                path.write_text(text, encoding="utf-8")
                with self.assertRaises(ValueError):
                    score.read_csv(path, score.HEADERS)
        with patch.object(score, "read_csv", return_value=[]):
            with self.assertRaises(ValueError):
                score.cases()


if __name__ == "__main__":
    unittest.main()
