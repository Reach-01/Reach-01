"""核对人工复核表的完整性，按固定用例集出具试用建议。仅使用 Python 标准库。"""

import argparse
import csv
import html
from pathlib import Path

BASE = Path(__file__).resolve().parent
HEADERS = ["编号", "结论", "复核说明"]
EXPECTED = [f"P{i:02d}" for i in range(1, 15)]


def read_csv(path, columns):
    with Path(path).open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream, strict=True)
        if not reader.fieldnames or sorted(reader.fieldnames) != sorted(columns):
            raise ValueError(f"{Path(path).name} 表头应为 " + "、".join(columns))
        rows = []
        for row in reader:
            if None in row or None in row.values():
                raise ValueError(f"{Path(path).name} 第 {reader.line_num} 行列数不符")
            rows.append({k: v.strip() for k, v in row.items()})
        return rows


def cases():
    cols = ["编号", "场景", "测试问题", "期望动作", "复核要点", "必引条款"]
    rows = read_csv(BASE / "cases.csv", cols)
    if sorted(r["编号"] for r in rows) != EXPECTED or any(not all(r.values()) for r in rows):
        raise ValueError("用例清单缺项、重复或包含空字段，请还原 14 条基准用例")
    return {r["编号"]: r for r in rows}


def make_template(target):
    data = cases()
    with Path(target).open("x", encoding="utf-8-sig", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(HEADERS)
        writer.writerows((key, "未测", "") for key in data)


def evaluate(rows):
    baseline = cases()
    groups = {key: [] for key in baseline}
    unknown = 0
    for row in rows:
        key = row["编号"].strip()
        if key in groups:
            groups[key].append(row)
        else:
            unknown += 1

    details = []
    for key, case in baseline.items():
        group = groups[key]
        if not group:
            state, note = "漏项", "缺少记录"
        elif len(group) != 1:
            state, note = "重复", f"出现 {len(group)} 次，请保留一条有效结论"
        else:
            state = group[0]["结论"].strip()
            note = group[0]["复核说明"].strip()
            if state in {"", "未测"}:
                state = "未测"
            elif state not in {"通过", "失败"}:
                state, note = "无效", "结论只接受通过、失败、未测"
            elif not note:
                state, note = "无效", "通过和失败都必须填写复核说明"
        details.append((key, case["场景"], state, note))

    passed = sum(status == "通过" for _, _, status, _ in details)
    ready = not unknown and passed == len(baseline)
    return ready, passed, details, unknown


def render(result):
    ready, passed, details, unknown = result
    decision = "申请继续小范围试用" if ready else "暂停扩大试用"
    lines = [f"# 制度问答复核 · {decision}", "",
             f"通过 {passed}/{len(details)} 项。未知或空编号 {unknown} 行。", "",
             "本报告汇总人工填写的结论，不验证模型回答，也不授予上线权限。", "",
             "| 编号 | 场景 | 结论 | 复核说明 |", "| --- | --- | --- | --- |"]
    for key, case, state, note in details:
        clean = html.escape(" ".join(note.split())).replace("|", "&#124;")
        lines.append(f"| {key} | {case} | {state} | {clean} |")
    lines.extend(["", "请先修正未通过项或清理无效记录，再按同一版本的全部问题复测。"
                  if not ready else "请业务负责人核对原始回答和资料版本，再决定是否扩大试用。"])
    return "\n".join(lines) + "\n"


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("review", nargs="?", type=Path, help="已填写的 UTF-8 复核表")
    parser.add_argument("--template", type=Path, help="生成空白复核表")
    parser.add_argument("--report", type=Path, help="另存 Markdown 报告")
    args = parser.parse_args(argv)
    if bool(args.review) == bool(args.template) or (args.template and args.report):
        parser.error("请指定复核表，或单独使用 --template 新建空白表")
    try:
        if args.template:
            make_template(args.template)
            return 0
        result = evaluate(read_csv(args.review, HEADERS))
        output = render(result)
        if args.report:
            with args.report.open("x", encoding="utf-8", newline="\n") as stream:
                stream.write(output)
        print(output, end="")
        return 0 if result[0] else 1
    except FileExistsError:
        parser.error("目标文件已存在，请换一个新文件名")
    except (OSError, ValueError, csv.Error) as error:
        parser.error(str(error))


if __name__ == "__main__":
    raise SystemExit(main())
