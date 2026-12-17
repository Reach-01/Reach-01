import base64
import contextlib
import io
import json
from pathlib import Path
import re
import tempfile
import unittest
from unittest.mock import patch

import desk


def story(day, url="https://example.org/a", title="Design notes"):
    return dict(published_at=day, url=url, title=title, source="Studio", engagement=12)


class DeskTest(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.archive=Path(tmp.name)/"archive.sqlite"
        self.out=Path(tmp.name)/"studio.html"
        self.rules={"Design":["design"]}
        self.now="2026-12-18"
        self.topic=desk.signals.build([story(self.now)],self.rules,self.now)['topics'][0]

    def test_repeated_snapshots_and_replay(self):
        load=lambda rows,day: desk.from_archive(self.archive,rows,self.rules,day)
        load([story("2026-11-23")], self.now)
        report=load([story("2026-12-16","https://example.org/a?utm_source=test"),
                     story("2026-12-17","https://example.org/b")], self.now)
        self.assertEqual(report['total'],2)
        self.assertEqual(report['topics'][0]['recent'],1)
        self.assertEqual(load([],"2026-11-25")['total'],1)
        self.assertEqual(load([],"2027-01-22")['total'],0)

    def test_invalid_batch_all_or_nothing(self):
        with self.assertRaises(ValueError):
            desk.from_archive(self.archive,[story(self.now), story("x")],self.rules,self.now)
        self.assertFalse(self.archive.exists())

    def test_demo_is_offline_and_tagged(self):
        with patch('desk.feeds.collect',side_effect=AssertionError),patch('desk.ai_draft',side_effect=AssertionError):
            desk.main(['--demo','--out',str(self.out)])
        html=self.out.read_text('utf-8')
        encoded=re.search(r'<script[^>]*id="snapshot"[^>]*>([^<]+)</script>',html)[1]
        snapshot=json.loads(base64.b64decode(encoded))
        self.assertEqual(snapshot['total'],76)
        self.assertTrue(snapshot['demo'])
        self.assertEqual(snapshot['topics'][0]['draft']['mode'],'local')

    def test_untrusted_samples_stay_outside_document_grammar(self):
        payload=desk.render({'text':'</script><img onerror=test()>'})
        self.assertNotIn('<img onerror=test()',payload)

    def test_no_feed_no_silent_demo(self):
        with patch('desk.feeds.collect',return_value=([],['未取得记录'])),contextlib.redirect_stderr(io.StringIO()):
            with self.assertRaises(SystemExit):
                desk.main(['--feed','https://example.org/feed','--out',str(self.out)])
        self.assertFalse(self.out.exists())

    def test_local_completion_only_minimal_evidence(self):
        model_text=dict(title='独立设计',body='这个样例展示了一条记录 [1]。')
        with patch("http.client.HTTPConnection") as conn:
            response=conn.return_value.getresponse.return_value
            response.status=200
            response.read.return_value=json.dumps({'choices':[{'message':{'content':json.dumps(model_text)}}]}).encode()
            value=desk.ai_draft(self.topic,'local',8123,connect=conn)
            self.assertEqual(value['mode'],'ai')
            self.assertNotIn(b'example.org',conn.return_value.request.call_args.kwargs['body'])
            self.assertEqual(conn.call_args.args,('127.0.0.1',8123))
            for bad in ('missing','[2]','https://example.org [1]'):
                model_text['body']=bad
                response.read.return_value=json.dumps({'choices':[{'message':{'content':json.dumps(model_text)}}]}).encode()
                with self.assertRaises(ValueError):
                    desk.ai_draft(self.topic,'local',8123,connect=conn)

    def test_no_evidence_no_story(self):
        empty=desk.signals.build([],self.rules,self.now)['topics'][0]
        self.assertIn('暂缓',desk.local_draft(empty)['body'])
