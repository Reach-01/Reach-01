const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname,'page-finder.html'),'utf8');
const source = html.split('<script id="finder">')[1].split('</script>')[0];
const f = vm.runInThisContext('(() => {'+source+'\nreturn Finder;})()');
const ix = f.build(f.examples);
const doc = (text,name='示例.md') => ({text,name});
const mock = (name,text) => {
  const bytes = typeof text==='string' ? new TextEncoder().encode(text) : text;
  return {name,size:bytes.length,arrayBuffer:async()=>bytes.buffer};
};

test('sample corpus and first citation match the displayed source', () => {
  assert.equal(ix.passages.length,10);
  const [first] = f.search(ix,'出差打车需要什么凭证？');
  assert.equal(f.cite(first),'差旅指南.md · 差旅指南 / 市内交通 · L7–8\n'+
    '出差打车需要同时提交电子发票和平台行程单。行程单应列明上下车地点、时间与金额。\n'+
    '同一张发票包含多次行程时，请逐笔标注对应的出差事由。');
  assert.equal(first.text,f.examples[0].text.split('\n').slice(6,8).join('\n'));
});

test('all three suggested searches rank their relevant passage first', () => {
  for (const [i, [,query]] of f.prompts.entries()) {
    const top = f.search(ix,query)[0];
    assert.equal(top.file,f.examples[i].name);
    assert.equal(top.from,[7,4,3][i]);
  }
});

test('scope and absent terms never manufacture results', () => {
  for (const q of ['','  ','？？','量子计算','XQ7002']) assert.equal(f.search(ix,q).length,0);
  assert.equal(f.search(ix,'打车','设备借用.txt').length,0);
  assert.equal(f.search(f.build([]),'设备').length,0);
  assert.ok(f.search(ix,'车').length>0);
});

test('a custom alias recovers an otherwise missing passage with its exact source', () => {
  const q='网约车报销要带哪些材料？';
  assert.equal(f.search(ix,q).length,0);
  const extras=f.expand(q,'网约车=打车\n打车=访客\n网约车=打车');
  assert.deepEqual(extras,['打车']);
  const [first]=f.search(ix,q,'',extras);
  assert.equal(f.lines(first),'L7–8');
  assert.equal(first.file,'差旅指南.md');
  assert.ok(first.text.startsWith('出差打车需要同时提交电子发票和平台行程单。'));
  assert.equal(f.search(ix,q,'访客手册.md',extras).length,0);
});

test('aliases are one-way, literal, and reject ambiguous entries', () => {
  assert.deepEqual(f.expand('打车','网约车=打车'),[]);
  assert.deepEqual(f.expand('X.1','x.1＝设备'),['设备']);
  assert.deepEqual(f.expand('Xa1','x.1＝设备'),[]);
  for (const bad of ['=出差','访客=','访客=设备=借用','***=访客'])
    assert.throws(()=>f.expand('访客',bad),/每行/);
});

test('Markdown preserves hierarchies, fenced examples and CRLF line numbers', () => {
  const rows=f.split(doc('\uFEFF# 总览\r\n\r\n## A\r\n一\r\n~~~\r\n# 示例\r\n~~~\r\n## B\r\n二'));
  assert.equal(rows.length,2);
  assert.equal(rows[0].title,'总览 / A');
  assert.equal(rows[0].text,'一\n~~~\n# 示例\n~~~');
  assert.equal(rows[1].title,'总览 / B');
  assert.equal(f.lines(rows[1]),'L9');
});

test('TXT respects blank lines, hashes and original indentation', () => {
  const rows=f.split(doc('# 标记\r  文本\r\r下一段','资料.TXT'));
  assert.deepEqual(rows.map(r=>r.text),['# 标记\n  文本','下一段']);
  assert.equal(f.cite(rows[1]),'资料.TXT · L4\n下一段');
});

test('long paragraphs split on source lines without dropping content', () => {
  const lines=Array.from({length:70},(_,i)=>'line '+i+' '+'.'.repeat(65));
  const chunks=f.split(doc(lines.join('\n')));
  assert.ok(chunks.length>1);
  assert.equal(chunks.map(c=>c.text).join('\n'),lines.join('\n'));
  for (const c of chunks) assert.equal(c.text,lines.slice(c.from-1,c.to).join('\n'));
});

test('title matches, whole English words and case-insensitive search', () => {
  const local=f.build([doc('## Onboarding\nOrder B721\n## Support\nOrders B7210')]);
  for (const term of ['ORDER','b721','onboarding']) {
    const found=f.search(local,term);
    assert.equal(found.length,1);
    assert.equal(found[0].title,'Onboarding');
  }
  assert.deepEqual(f.highlight('Ordering ORDER',['order']),[[9,14]]);
});

test('overlapping matches and Unicode offsets do not corrupt source', () => {
  const text='🚕出差打车 <b>AB</b> 𠀀字';
  const ranges=f.highlight(text,['出差','差打','打车','ab','𠀀字']);
  assert.deepEqual(ranges.map(([a,b])=>text.slice(a,b)),['出差打车','AB','𠀀字']);
  assert.doesNotMatch(html,/\.innerHTML\s*=|\.insertAdjacentHTML\(/);
  assert.match(html,/connect-src 'none'/);
});

test('reject ambiguous sources and overlong content', () => {
  assert.throws(()=>f.build([doc('a'),doc('b')]),/同名/);
  assert.throws(()=>f.build([doc('# 标题\n\n')]),/正文/);
  assert.throws(()=>f.build([doc('a'.repeat(6001))]),/太长/);
  assert.throws(()=>f.build([doc('a\n\n'.repeat(3001),'a.txt')]),/3,000/);
});

test('strict UTF-8 import, file type and size checks',async()=>{
  const result=await f.read([mock('资料.markdown','\uFEFF出差')]);
  assert.equal(result[0].text,'出差');
  await assert.rejects(f.read([mock('x.txt',new Uint8Array([255]))]),/UTF-8/);
  await assert.rejects(f.read([mock('x.md','a\0b')]),/有效/);
  await assert.rejects(f.read([mock('a.pdf','test')]),/仅支持/);
  await assert.rejects(f.read([{name:'x.txt',size:1048577}]),/1 MiB/);
  await assert.rejects(f.read(Array(41).fill(mock('x.txt','x'))),/40/);
});
