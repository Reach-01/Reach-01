"""Offline tests. No real DNS lookup, TLS handshake or article request."""

import socket
import unittest
from unittest.mock import MagicMock, patch

import feeds


SOURCE = "https://news.example.com/feed.xml"
RSS = b"""<rss version="2.0"><channel><item>
<title><![CDATA[<b>Atlas</b> &amp; Orbit]]></title>
<link>/posts/42</link><pubDate>Tue, 02 Jun 2026 12:30:00 +0800</pubDate>
<description>Never include the article in results.</description>
</item></channel></rss>"""
ATOM = b"""<feed xmlns="http://www.w3.org/2005/Atom" xml:base="https://blog.example.com/">
<entry><title>First</title><published>2026-06-01T09:10:00+08:00</published>
<updated>2026-06-02T13:00:00Z</updated>
<link rel="self" href="api/1"/><link rel="alternate" href="notes/1"/></entry>
<entry><title>Second</title><updated>2026-06-02T13:00:00Z</updated>
<link href="notes/2"/></entry></feed>"""


class FeedTests(unittest.TestCase):
    def setUp(self):
        self.dns = self.enterContext(patch("feeds.socket.getaddrinfo",
                                           side_effect=AssertionError("No live DNS")))
        self.enterContext(patch("feeds.socket.socket", side_effect=AssertionError("No network")))

    def read_body(self, body):
        with patch("feeds._download", return_value=body) as download:
            result = feeds.collect([SOURCE])
            download.assert_called_once()
            return result

    def test_rss_text_time_and_shape(self):
        rows, warnings = self.read_body(RSS)
        self.assertFalse(warnings)
        self.assertEqual(rows, [{
            "published_at": "2026-06-02T04:30:00+00:00", "source": "news.example.com",
            "title": "Atlas & Orbit", "url": "https://news.example.com/posts/42",
            "engagement": 0,
        }])

    def test_atom_published_precedence_and_updated_fallback(self):
        rows, warnings = self.read_body(ATOM)
        self.assertEqual(warnings, [])
        self.assertEqual(rows[0]["url"], "https://blog.example.com/notes/1")
        self.assertEqual(rows[0]["published_at"], "2026-06-01T01:10:00+00:00")
        self.assertEqual(rows[1]["published_at"], "2026-06-02T13:00:00+00:00")

    def test_missing_date_and_invalid_link_are_not_invented(self):
        bad = [RSS.replace(b"pubDate", b"other"), RSS.replace(b"/posts/42", b"javascript:alert(1)"),
               RSS.replace(b"/posts/42", b"https://u:pwd@blog.example.com/"),
               RSS.replace(b"/posts/42", b"http://127.0.0.1/admin")]
        for sample in bad:
            with self.subTest(sample=sample):
                rows, notes = self.read_body(sample)
                self.assertFalse(rows)
                self.assertIn("跳过 1 条", notes[0])

    def test_reject_non_https_credentials_internal_and_weird_ips(self):
        bad = ["http://news.example.com/", "https://user:secret@news.example.com/",
               "https://localhost/", "https://127.0.0.1", "https://[::1]/",
               "https://[::ffff:127.0.0.1]", "https://10.1.0.2/", "https://news.example.com:444/",
               "https://169.254.169.254", "https://2130706433/", "https://[fc00::2]/"]
        with patch("feeds._download") as download:
            for source in bad:
                with self.subTest(source=source):
                    rows, notes = feeds.collect([source])
                    self.assertEqual(rows, [])
                    self.assertEqual(len(notes), 1)
                    self.assertNotIn("secret", notes[0])
            download.assert_not_called()

    def test_resolver_rejects_mixed_answers_and_pins_single_public_target(self):
        def answer(ip):
            return (socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, 443))
        allowed = answer("8.8.8.8")
        self.dns.side_effect = None
        self.dns.return_value = [allowed, answer("192.168.10.1")]
        with self.assertRaises(feeds._FeedError):
            feeds._resolve("news.example.com")
        self.dns.return_value = [allowed]
        tls = MagicMock()
        raw = MagicMock()
        with patch("feeds.socket.socket", return_value=raw):
            conn = feeds._PinnedHTTPS("news.example.com", timeout=2, context=tls)
            conn.connect()
            raw.connect.assert_called_once_with(("8.8.8.8", 443))
            tls.wrap_socket.assert_called_once_with(raw, server_hostname="news.example.com")
        self.assertEqual(self.dns.call_count, 2)

    def test_forbidden_xml_and_oversize(self):
        samples = [b"<!DOCTYPE feed><feed/>", b'<!ENTITY x "secret"><feed/>',
                   "<!DOCTYPE feed><feed/>".encode("utf-16"), b"not xml",
                   b"<html/>", b"x"*(feeds.MAX_BYTES+1)]
        for sample in samples:
            rows, notes = self.read_body(sample)
            self.assertFalse(rows)
            self.assertTrue(notes)
            self.assertNotIn("secret", str(notes))

    def test_redirection_and_compression_never_followed(self):
        for code, encoding in [(301, "identity"), (307, "identity"), (200, "gzip")]:
            with patch("feeds._PinnedHTTPS") as transport:
                response = transport.return_value.getresponse.return_value.__enter__.return_value
                response.status = code
                response.getheader.return_value = encoding
                rows, notes = feeds.collect([SOURCE])
                self.assertFalse(rows)
                self.assertTrue(notes)
                response.read.assert_not_called()
                transport.return_value.request.assert_called_once()

    def test_read_size_cap_even_without_content_length(self):
        with patch("feeds._PinnedHTTPS") as transport:
            response = transport.return_value.getresponse.return_value.__enter__.return_value
            response.status, response.length = 200, None
            response.getheader.return_value = "identity"
            response.read.return_value = b"x"*(feeds.MAX_BYTES+1)
            rows, notes = feeds.collect([SOURCE])
            response.read.assert_called_once_with(feeds.MAX_BYTES+1)
            self.assertFalse(rows)
            self.assertIn("1 MiB", str(notes))

    def test_private_exception_details_hidden_and_next_feed_processed(self):
        secret = "hidden-value"
        with patch("feeds._fetch", side_effect=[OSError(secret), RSS]):
            rows, notes = feeds.collect([SOURCE+"?query="+secret, SOURCE])
            self.assertEqual(len(rows), 1)
            self.assertEqual(len(notes), 1)
            self.assertNotIn(secret, str(notes))
            self.assertNotIn("news.example.com", str(notes))

    def test_source_limit_and_timeout(self):
        with patch("feeds._fetch", side_effect=TimeoutError) as fetch:
            rows, notes = feeds.collect([SOURCE]*(feeds.MAX_FEEDS + 2))
            self.assertFalse(rows)
            self.assertEqual(fetch.call_count, feeds.MAX_FEEDS)
            self.assertIn("超时", str(notes))
            self.assertEqual(len(notes), feeds.MAX_FEEDS+1)
        self.assertEqual(feeds.collect([]), ([], []))


if __name__ == "__main__":
    unittest.main()
