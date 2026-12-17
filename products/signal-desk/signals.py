"""Signal Desk: reproducible topic counts from local discussion records."""
import csv
import json
import re
import unicodedata
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

FIELDS = ("published_at", "source", "title", "url", "engagement")
TRACKERS = {"fbclid", "gclid", "dclid", "msclkid", "igshid", "mc_cid", "mc_eid"}
MAX_ROWS = 20_000
DATE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
STAMP = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?"
                   r"(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)", re.ASCII)
BAD = re.compile(r"[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\ud800-\udfff]")


def _text(value, label, limit):
    if (not isinstance(value, str) or not value.strip() or len(value) > limit
            or BAD.search(value)):
        raise ValueError(f"{label}不能为空、含控制字符或超过 {limit} 个字符")
    return value.strip()


def _timestamp(value):
    value = _text(value, "发布时间", 40)
    try:
        if DATE.fullmatch(value):
            return datetime.fromisoformat(value).replace(tzinfo=timezone.utc)
        if STAMP.fullmatch(value):
            return datetime.fromisoformat(value).astimezone(timezone.utc)
    except (ValueError, OverflowError):
        pass
    raise ValueError("发布时间应为 YYYY-MM-DD 或带时区的 ISO 时间")


def _canonical(value):
    raw = _text(value, "链接", 2048)
    if re.search(r"""[\s\\<>"']|%(?![0-9a-f]{2})|%(?:0[0-9a-f]|1[0-9a-f]|7f)""", raw, re.I):
        raise ValueError("链接含不安全字符")
    try:
        parts = urlsplit(raw)
        if (parts.scheme not in {"https", "http"} or not parts.hostname
                or "@" in parts.netloc or parts.netloc.endswith(":")):
            raise ValueError
        host = parts.hostname.rstrip(".").encode("idna").decode("ascii").lower()
        labels = host.split(".")
        if (len(host) > 253 or len(labels) < 2
                or not re.fullmatch("[a-z][a-z0-9-]*", labels[-1])
                or labels[-1] in {"local", "internal", "localhost", "lan"}
                or any(not re.fullmatch("[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", s)
                       for s in labels)):
            raise ValueError
        port = parts.port
        if port == 0:
            raise ValueError
        if port is not None and port != {"https":443, "http":80}[parts.scheme]:
            host += f":{port}"
        params = parse_qsl(parts.query, keep_blank_values=True, errors="strict", max_num_fields=80)
        kept = [(k, v) for k, v in params
                if not k.lower().startswith("utm_") and k.lower() not in TRACKERS]
        query = urlencode(sorted(kept, key=lambda pair: pair[0]))
        return urlunsplit((parts.scheme, host, parts.path or "/", query, ""))
    except (ValueError, UnicodeError) as exc:
        raise ValueError("请提供不含登录信息的 HTTP 或 HTTPS 域名链接") from exc


def _norm(text):
    return " ".join(unicodedata.normalize("NFKC", text).casefold().split())


def _compile(topics):
    if not isinstance(topics, dict) or not 1 <= len(topics) <= 40:
        raise ValueError("请提供 1 至 40 组主题词")
    result = {}
    seen = set()
    for key, keywords in topics.items():
        name = _text(key, "主题名", 60)
        slug = _norm(name)
        if slug in seen or slug in {"__proto__", "prototype", "constructor"}:
            raise ValueError("主题名重复或不可用")
        seen.add(slug)
        if not isinstance(keywords, list) or not 1 <= len(keywords) <= 20:
            raise ValueError("每个主题需要 1 至 20 个关键词")
        patterns = []
        for raw in keywords:
            term = _norm(_text(raw, "关键词", 60))
            if not any(c.isalnum() for c in term):
                raise ValueError("关键词须包含文字或数字")
            # English terms can touch Chinese characters, but not English words.
            left = r"(?<![a-z0-9_])" if re.match("[a-z0-9_]", term[0]) else ""
            right = r"(?![a-z0-9_])" if re.match("[a-z0-9_]", term[-1]) else ""
            patterns.append(left + re.escape(term) + right)
        result[name] = re.compile("|".join(dict.fromkeys(patterns)))
    return result


def _event(raw):
    if not isinstance(raw, dict) or set(raw) != set(FIELDS):
        raise ValueError("列名须为 " + ",".join(FIELDS))
    engagement = raw["engagement"]
    if isinstance(engagement, str) and re.fullmatch(r"[0-9]{1,16}", engagement.strip()):
        engagement = int(engagement.strip())
    if type(engagement) is not int or not 0 <= engagement <= 9_007_199_254_740_991:
        raise ValueError("互动量须为非负安全整数")
    return (_timestamp(raw["published_at"]), _text(raw["source"], "来源", 80),
            _text(raw["title"], "标题", 300), -engagement, _canonical(raw["url"]))


def _evidence(items):
    # Prefer each source's latest observation once before adding repeat sources.
    ordered = sorted(items, key=lambda row: row[-1])
    ordered.sort(key=lambda row: row[0], reverse=True)
    first, rest, sources = [], [], set()
    for at, source, title, negative, url in ordered:
        record = dict(title=title, url=url, source=source, date=at.date().isoformat(),
                      engagement=-negative)
        (rest if source in sources else first).append(record)
        sources.add(source)
    return (first + rest)[:10]


def build(rows, topics, as_of):
    """Use the earliest observed UTC publication per canonical link, as of cutoff."""
    if not isinstance(as_of, str) or not DATE.fullmatch(as_of):
        raise ValueError("截止日须为 YYYY-MM-DD")
    try:
        end = date.fromisoformat(as_of)
        start = end - timedelta(days=29)
    except (ValueError, OverflowError) as exc:
        raise ValueError("截止日或统计窗口无效") from exc
    patterns = _compile(topics)
    if not isinstance(rows, list) or len(rows) > MAX_ROWS:
        raise ValueError(f"讨论记录须为列表，最多 {MAX_ROWS} 条")
    first = {}
    for number, raw in enumerate(rows, 2):
        try:
            event = _event(raw)
        except ValueError as exc:
            raise ValueError(f"第 {number} 条（含表头），{exc}") from exc
        if event[0].date() <= end:
            url = event[-1]
            first[url] = min(event, first.get(url, event))
    events = [(e, _norm(e[2])) for e in first.values() if e[0].date() >= start]
    result = []
    for name, pattern in patterns.items():
        hits = [event for event, title in events if pattern.search(title)]
        series = [0] * 30
        recent_sources = set()
        for at, source, *_ in hits:
            i = (at.date() - start).days
            series[i] += 1
            if i >= 23:
                recent_sources.add(source)
        recent, previous = sum(series[23:]), sum(series[16:23])
        change = recent - previous
        item = dict(name=name, count=len(hits), recent=recent, previous=previous,
                    change=change, series=series, sources=sorted({h[1] for h in hits}),
                    evidence=_evidence(hits))
        direction = (change > 0) - (change < 0)
        rank = (direction, len(recent_sources) >= 2, change, len(recent_sources), recent, len(hits))
        result.append((rank, item))
    result.sort(key=lambda pair: pair[0], reverse=True)
    return dict(asOf=end.isoformat(), start=start.isoformat(), total=len(events),
                sources=sorted({e[1] for e, _ in events}), topics=[item for _, item in result])


def read_rows(path):
    """Read CSV strictly, preserving values for validation in build()."""
    try:
        with Path(path).open(encoding="utf-8-sig", newline="") as stream:
            reader = csv.DictReader(stream, strict=True)
            if sorted(reader.fieldnames or []) != sorted(FIELDS):
                raise ValueError("表头必须包含且仅包含 " + ",".join(FIELDS))
            rows = []
            for row in reader:
                if len(rows) == MAX_ROWS:
                    raise ValueError(f"讨论记录超过 {MAX_ROWS} 条")
                rows.append(row)
            return rows
    except (csv.Error, UnicodeError) as exc:
        raise ValueError("无法解析 CSV，请检查 UTF-8 编码、引号和字段长度") from exc


def _unique(pairs):
    obj = dict(pairs)
    if len(pairs) != len(obj):
        raise ValueError("主题名不能重复")
    return obj


def read_topics(path):
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8-sig"), object_pairs_hook=_unique)
    except (json.JSONDecodeError, UnicodeError, RecursionError) as exc:
        raise ValueError("请检查主题配置的 JSON 格式和 UTF-8 编码") from exc
    _compile(data)
    return data
