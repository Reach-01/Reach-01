"""Summarize the freshness of cumulative meter readings from two local CSVs."""
import argparse
import csv
import json
import re
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

DEVICE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,63}")
KWH = re.compile(r"[0-9]+(?:\.[0-9]+)?")
STAMP = re.compile(r"\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)")
LABELS = {
    "healthy": "末次有效",
    "degraded": "末次有异常",
    "no_value": "近期无有效值",
    "stale": "上报超时",
    "unseen": "未见上报",
}


def timestamp(text):
    """Require an explicit offset so replay never depends on the host timezone."""
    text = text.strip()
    if not STAMP.fullmatch(text):
        raise ValueError("时间需包含秒和时区，如 2026-01-08T08:00:00+08:00")
    if text[-1] != "Z" and (int(text[-5:-3]) > 23 or int(text[-2:]) > 59):
        raise ValueError("时区偏移无效")
    try:
        return datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        raise ValueError("日期或时间无效") from None


def records(stream, fields, label):
    reader = csv.DictReader(stream, strict=True)
    names = reader.fieldnames or []
    if len(names) != len(set(names)) or not set(fields) <= set(names) or "" in names:
        raise ValueError(f"{label}缺少必需列或列名无效，必需列为 {', '.join(fields)}")
    for row in reader:
        position = f"{label}第 {reader.line_num} 行"
        if None in row or None in row.values():
            raise ValueError(f"{position}列数与表头不符")
        key = row["device_id"].strip()
        if not DEVICE.fullmatch(key):
            raise ValueError(f"{position} 的 device_id 无效")
        yield position, key, row


@dataclass
class Meter:
    last_seen: datetime | None = None
    last_good: datetime | None = None
    last_bad: bool = False

    def add(self, at, valid):
        # Ties and out-of-order arrivals must not make results order-dependent.
        if self.last_seen is None or at > self.last_seen:
            self.last_seen, self.last_bad = at, not valid
        elif at == self.last_seen and not valid:
            self.last_bad = True
        if valid and (self.last_good is None or at > self.last_good):
            self.last_good = at

    def status(self, cutoff):
        if self.last_seen is None:
            return "unseen"
        if self.last_seen < cutoff:
            return "stale"
        if self.last_good is None or self.last_good < cutoff:
            return "no_value"
        return "degraded" if self.last_bad else "healthy"


def evaluate(roster, events, as_of, minutes=15):
    if not 1 <= minutes <= 525600:
        raise ValueError("窗口需为 1 至 525600 分钟")
    end = timestamp(as_of)
    start = end - timedelta(minutes=minutes)
    meters = {}
    for position, key, _ in records(roster, ["device_id"], "台账"):
        if key in meters:
            raise ValueError(f"{position} 的编号重复")
        meters[key] = Meter()
    if not meters:
        raise ValueError("设备台账为空")

    unknown = future = invalid = 0
    for position, key, row in records(events, ["device_id", "received_at", "kwh"], "记录"):
        if key not in meters:
            unknown += 1
            continue
        try:
            at = timestamp(row["received_at"]).astimezone(timezone.utc)
        except ValueError as exc:
            raise ValueError(f"{position}，{exc}") from exc
        if at > end:
            future += 1
            continue
        valid = bool(KWH.fullmatch(row["kwh"].strip()))
        if not valid and at >= start:
            invalid += 1
        meters[key].add(at, valid)

    def iso(at):
        return at.astimezone(end.tzinfo).isoformat() if at else None

    counts = dict.fromkeys(LABELS, 0)
    rows = []
    for key, meter in meters.items():
        status = meter.status(start)
        counts[status] += 1
        rows.append(dict(device_id=key, status=status, last_seen=iso(meter.last_seen),
                         last_good=iso(meter.last_good)))
    good = counts["healthy"] + counts["degraded"]
    return dict(start=iso(start), end=iso(end), total=len(rows),
                reporting=good + counts["no_value"], readable=good,
                review=len(rows) - counts["healthy"], counts=counts,
                unknown_events=unknown, future_events=future, invalid_in_window=invalid,
                devices=rows)


def markdown(report):
    lines = [
        "# 电表读数检查",
        "",
        f"检查窗口从 {report['start']} 到 {report['end']}，含两端。",
        "",
        f"台账 **{report['total']} 台**，窗口内有上报 **{report['reporting']} 台**，"
        f"有有效读数 **{report['readable']} 台**，需复核 **{report['review']} 台**。",
        "",
        "| 设备 | 状态 | 最近上报 | 最近有效读数时间 |",
        "| --- | --- | --- | --- |",
    ]
    for r in report["devices"]:
        lines.append(f"| {r['device_id']} | {LABELS[r['status']]} | "
                     f"{r['last_seen'] or '—'} | {r['last_good'] or '—'} |")
    lines += [
        "",
        f"窗口内无效读数 {report['invalid_in_window']} 条。"
        f"已排除台账外记录 {report['unknown_events']} 条、检查时点之后的记录 "
        f"{report['future_events']} 条。",
        "",
        "需复核的设备包括末次上报含无效值、近期无有效值、上报超时和未见上报四类。"
        "表中时间按检查时点的时区显示。",
    ]
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("roster", help="设备清单 CSV")
    parser.add_argument("events", help="采集记录 CSV")
    parser.add_argument("--as-of", required=True, help="含时区的检查时点")
    parser.add_argument("--minutes", type=int, default=15, help="检查窗口分钟数")
    parser.add_argument("--format", choices=["md", "json"], default="md")
    args = parser.parse_args()
    try:
        with open(args.roster, encoding="utf-8-sig", newline="") as a, \
             open(args.events, encoding="utf-8-sig", newline="") as b:
            report = evaluate(a, b, args.as_of, args.minutes)
    except (ValueError, OSError, csv.Error, OverflowError) as exc:
        parser.error(str(exc))
    if args.format == "json":
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(markdown(report))


if __name__ == "__main__":
    main()
