const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname,file),'utf8');
const html = read('review.html');
const data = JSON.parse(html.split('<script id="dataset" type="application/json">')[1].split('</script>')[0]);
const code = html.split('<script id="logic">')[1].split('</script>')[0];
const app = vm.runInThisContext('(() => {'+code+'\nreturn createReview;})()')(data);

// The two checked-in fixtures use one line per item with no quoted commas.
function fixture(file) {
  const [header,...rows] = read(file).replace(/^\uFEFF/,'').trimEnd().split(/\r?\n/);
  const keys = header.split(',');
  return rows.map(line=>{
    const values=line.split(',');
    assert.equal(values.length,keys.length);
    return Object.fromEntries(keys.map((key,i)=>[key,values[i]]));
  });
}

test('all 14 questions, criteria and sources match cases.csv',()=>{
  assert.deepEqual(data.cases,fixture('cases.csv'));
  assert.equal(data.cases.length,14);
  assert.equal(new Set(data.cases.map(c=>c.编号)).size,14);
});
test('sample exactly matches CSV and blocks expansion',()=>{
  assert.deepEqual(data.sample,fixture('sample_review.csv'));
  assert.deepEqual(app.stats(data.sample),{count:{通过:11,失败:2,未测:1,待补:0},decision:'暂停扩大试用'});
});
test('a blank sheet exports every case as untested',()=>{
  const blank=app.blank(), s=app.csv(blank);
  assert.ok(s.startsWith('\uFEFF编号,结论,复核说明\r\n'));
  assert.equal(s.split('"未测"').length-1,14);
  assert.equal(app.stats(blank).count.未测,14);
});
test('only 14 passes backed by notes can request another trial',()=>{
  const rows=app.blank().map(r=>({...r,结论:'通过',复核说明:'复核通过'}));
  assert.equal(app.stats(rows).decision,'申请继续小范围试用');
  rows[4].结论='失败';
  assert.equal(app.stats(rows).decision,'暂停扩大试用');
  rows[4].结论='通过';
  rows[4].复核说明=' \n ';
  assert.equal(app.stats(rows).count.待补,1);
  assert.equal(app.stats(rows).decision,'暂停扩大试用');
  assert.match(app.csv(rows),/"P05","未测"/);
});
test('omit, duplicate, and forged statuses fail closed',()=>{
  const rows=app.blank();
  assert.throws(()=>app.csv(rows.slice(1)));
  assert.throws(()=>app.stats(rows.concat(rows[0])));
  rows[1].结论='ok';
  assert.throws(()=>app.stats(rows));
  rows[1]=rows[0];
  assert.throws(()=>app.csv(rows));
});
test('quotes, commas and newlines are escaped, formula-like notes are text',()=>{
  const rows=app.blank();
  rows[0].复核说明='text,"quoted"\n第二行';
  assert.ok(app.csv(rows).includes('"text,""quoted""\n第二行"'));
  for(const note of ['=1+1','   +2','-2','@P01','\tSUM','\r=3','＝2','\u200b@a']){
    rows[0].复核说明=note;
    assert.ok(app.csv(rows).includes('"\''+note+'"'));
  }
});
test('UI scripts parse, external connections are disabled',()=>{
  assert.match(html,/connect-src 'none'/);
  assert.doesNotMatch(html,/\.innerHTML\s*=|<script\s+src=|fetch\(/);
  for(const m of html.matchAll(/<script(?: id="logic")?>([\s\S]+?)<\/script>/g)) new vm.Script(m[1]);
});
