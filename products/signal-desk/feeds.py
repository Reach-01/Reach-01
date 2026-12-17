"""Read bounded public HTTPS feeds. Fetch only feed XML, never article bodies."""

from __future__ import annotations

import http.client
import ipaddress
import queue
import re
import socket
import ssl
import threading
import time
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
from itertools import islice
from urllib.parse import quote, urljoin, urlsplit
from xml.etree import ElementTree as ET

MAX_FEEDS = 8
MAX_BYTES = 1024 * 1024
MAX_ITEMS = 1000
FEED_TIMEOUT = 8
BATCH_TIMEOUT = 30


class _FeedError(ValueError):
    """Only static, safe messages may be exposed to callers."""


def _public(ip):
    addr = ipaddress.ip_address(ip)
    if isinstance(addr, ipaddress.IPv6Address):
        if addr.ipv4_mapped:
            return _public(addr.ipv4_mapped)
        if (addr.is_site_local or addr.sixtofour or addr.teredo
                or addr in ipaddress.ip_network("64:ff9b::/96")):
            return False
    return (addr.is_global and not addr.is_multicast and not addr.is_reserved
            and not addr.is_link_local and not addr.is_loopback and not addr.is_unspecified)


def _parts(url, *, feed=False):
    try:
        if (not isinstance(url, str) or not url or len(url) > 4096 or "\\" in url
                or any(c.isspace() or ord(c) < 32 or ord(c) == 127 for c in url)):
            raise ValueError
        p = urlsplit(url)
        if (not p.hostname or p.username is not None or "%" in p.netloc
                or p.scheme not in ({"https"} if feed else {"http", "https"})
                or p.port == 0 or (feed and p.port not in {None, 443})):
            raise ValueError
        host = p.hostname.encode("idna").decode("ascii").lower().rstrip(".")
        if not host or host.endswith((".local", ".localhost", ".lan", ".internal")):
            raise ValueError
        try:
            ip = ipaddress.ip_address(host)
        except ValueError:
            if ("." not in host or not re.fullmatch(r"[a-z0-9.-]+", host)
                    or ".." in host or host.split(".")[-1].isdigit()):
                raise ValueError
        else:
            if not _public(ip):
                raise ValueError
        return p, host
    except (ValueError, UnicodeError):
        raise _FeedError("地址无效，请使用不含登录信息的公网 HTTPS 源（443 端口）。") from None


def _resolve(host):
    answers = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    if not answers or not all(_public(answer[4][0]) for answer in answers):
        raise _FeedError("域名解析未通过公网地址检查。")
    return answers[0]


class _PinnedHTTPS(http.client.HTTPSConnection):
    """Connect to a validated sockaddr once; keep the hostname for TLS and HTTP."""

    def connect(self):
        family, kind, proto, _, addr = _resolve(self.host)
        raw = socket.socket(family, kind, proto)
        try:
            raw.settimeout(self.timeout)
            raw.connect(addr)
            self.sock = self._context.wrap_socket(raw, server_hostname=self.host)
        except BaseException:
            raw.close()
            raise


def _fetch(parts, host, timeout):
    path = quote(parts.path or "/", safe="/%:@!$&'()*+,;=-._~")
    if parts.query:
        path += "?" + quote(parts.query, safe="/?%:@!$&'()*+,;=-._~")
    conn = _PinnedHTTPS(host, timeout=timeout, context=ssl.create_default_context())
    try:
        conn.request("GET", path, headers={
            "User-Agent": "SignalDesk/1.0",
            "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml",
            "Accept-Encoding": "identity",
            "Connection": "close",
        })
        with conn.getresponse() as response:
            if 300 <= response.status < 400:
                raise _FeedError("拒绝重定向，请直接填写最终订阅地址。")
            if response.status != 200:
                raise _FeedError("订阅端点未返回 HTTP 200。")
            if response.getheader("Content-Encoding", "identity").lower() != "identity":
                raise _FeedError("请使用未压缩的订阅源。")
            if response.length is not None and response.length > MAX_BYTES:
                raise _FeedError("订阅内容超过 1 MiB。")
            body = response.read(MAX_BYTES + 1)
            if len(body) > MAX_BYTES:
                raise _FeedError("订阅内容超过 1 MiB。")
            return body
    finally:
        conn.close()


def _download(parts, host, timeout):
    # A socket inactivity timeout alone cannot bound DNS or a trickling response.
    result = queue.Queue(maxsize=1)

    def worker():
        try:
            result.put(_fetch(parts, host, timeout))
        except _FeedError as exc:
            result.put(exc)
        except TimeoutError:
            result.put(_FeedError("请求超时。"))
        except Exception:
            result.put(_FeedError("连接或证书校验失败。"))

    threading.Thread(target=worker, daemon=True).start()
    try:
        value = result.get(timeout=timeout)
    except queue.Empty:
        raise _FeedError("请求超时。") from None
    if isinstance(value, _FeedError):
        raise value
    return value


class _PlainText(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.hidden = 0

    def handle_starttag(self, tag, attrs):
        if tag in {"script", "style", "template", "noscript"}:
            self.hidden += 1

    def handle_endtag(self, tag):
        if tag in {"script", "style", "template", "noscript"}:
            self.hidden = max(0, self.hidden - 1)

    def handle_data(self, value):
        if not self.hidden:
            self.parts.append(value)


def _name(node):
    return node.tag.rsplit("}", 1)[-1].lower()


def _get(entry, *names):
    for name in names:
        for child in entry:
            if _name(child) == name:
                value = " ".join(child.itertext()).strip()
                if value:
                    return value
    return ""


def _title(entry):
    parser = _PlainText()
    parser.feed(_get(entry, "title")[:4096])
    parser.close()
    return " ".join(" ".join(parser.parts).split())[:512]


def _utc(value):
    try:
        stamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        try:
            stamp = parsedate_to_datetime(value)
        except (TypeError, ValueError, OverflowError):
            return ""
    if stamp.tzinfo is None:
        stamp = stamp.replace(tzinfo=timezone.utc)
    try:
        return stamp.astimezone(timezone.utc).isoformat(timespec="seconds")
    except (ValueError, OverflowError):
        return ""


_XML_BASE = "{http://www.w3.org/XML/1998/namespace}base"


def _link(entry, base):
    base = urljoin(base, entry.get(_XML_BASE, ""))
    for child in entry:
        if _name(child) == "link" and child.get("rel", "alternate").lower() == "alternate":
            value = (child.get("href") or child.text or "").strip()
            if value:
                return urljoin(urljoin(base, child.get(_XML_BASE, "")), value)
    for child in entry:
        if _name(child) == "guid" and child.get("isPermaLink", "true").lower() == "true":
            return (child.text or "").strip()
    return ""


def _parse(body, parts, host):
    if len(body) > MAX_BYTES:
        raise _FeedError("订阅内容超过 1 MiB。")
    try:
        text = body.decode("utf-8-sig")
        if "\0" in text or re.search(r"<!\s*(DOCTYPE|ENTITY)\b", text, re.I):
            raise _FeedError("拒绝含 DTD、实体声明或空字符的 XML。")
        root = ET.fromstring(text)
    except (UnicodeError, ET.ParseError, LookupError):
        raise _FeedError("无法读取 UTF-8 XML。") from None

    base = urljoin(parts._replace(query="", fragment="").geturl(), root.get(_XML_BASE, ""))
    if _name(root) == "rss":
        channel = next((node for node in root if _name(node) == "channel"), None)
        if channel is None:
            raise _FeedError("未找到 RSS channel。")
        base = urljoin(base, channel.get(_XML_BASE, ""))
        items = [node for node in channel if _name(node) == "item"]
    elif _name(root) == "feed":
        items = [node for node in root if _name(node) == "entry"]
    else:
        raise _FeedError("仅支持 RSS 2.0 和 Atom。")

    rows = []
    for entry in items[:MAX_ITEMS]:
        try:
            link = _link(entry, base)
            _parts(link)
            title = _title(entry)
            date = _utc(_get(entry, "published", "pubdate", "date", "updated"))
            if not title or not date:
                continue
            rows.append({"published_at": date, "source": host, "title": title,
                         "url": link, "engagement": 0})
        except (ValueError, OverflowError, AssertionError):
            continue
    notes = []
    if len(items) > MAX_ITEMS:
        notes.append("仅处理前 1,000 条。")
    skipped = min(len(items), MAX_ITEMS) - len(rows)
    if skipped:
        notes.append(f"跳过 {skipped} 条标题、时间或链接无效的记录。")
    if not items:
        notes.append("当前没有条目。")
    return rows, notes


def collect(urls):
    """Return normalized rows and warnings with source ordinals, never raw errors."""
    rows, warnings = [], []
    sources = [urls] if isinstance(urls, str) else list(islice(urls, MAX_FEEDS + 1))
    if len(sources) > MAX_FEEDS:
        warnings.append("本批次仅处理前 8 个订阅源。")
    deadline = time.monotonic() + BATCH_TIMEOUT
    for number, url in enumerate(sources[:MAX_FEEDS], 1):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            warnings.append("本批次达到时间上限，剩余订阅源未请求。")
            break
        prefix = f"订阅源 {number}："
        try:
            parts, host = _parts(url, feed=True)
            body = _download(parts, host, min(FEED_TIMEOUT, remaining))
            batch, notes = _parse(body, parts, host)
            rows.extend(batch)
            warnings.extend(prefix + note for note in notes)
        except _FeedError as exc:
            warnings.append(prefix + str(exc))
        except Exception:
            warnings.append(prefix + "读取失败，请检查订阅格式。")
    return rows, warnings
