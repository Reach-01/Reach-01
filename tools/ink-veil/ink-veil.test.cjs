const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname,'ink-veil.html'),'utf8');
const core = html.split('<script id="ink-core">')[1].split('</script>')[0];
const {mask, sample} = vm.runInThisContext('(() => {\n' + core + '\nreturn Ink; })()');

test('demo has six replacements, four distinct identifiers and no raw terms', () => {
  const result = mask(sample.text, sample.words);
  assert.equal(result.total, 6);
  assert.equal(result.distinct, 4);
  assert.deepEqual(result.counts, {phone:1,mail:2,id:0,word:3});
  assert.match(result.output, /【自定义1】的【自定义2】希望周三试用样机/);
  assert.doesNotMatch(result.output, /云朵样品社|林小舟|138|lin@example/);
  assert.equal(result.output.match(/【邮箱1】/g).length, 2);
  assert.equal(result.output, result.chunks.map(c => c.text).join(''));
});
test('numbering skips placeholders in raw source, even those occurring later', () => {
  const s = 'a@example.com 和 b@example.org，a@example.com 【邮箱1】【邮箱3】';
  assert.equal(mask(s).output, '【邮箱2】 和 【邮箱4】，【邮箱2】 【邮箱1】【邮箱3】');
});
test('phone canonicalization recognizes mainland prefixes and full-width digits', () => {
  const s = '13800000000，+86 138-0000-0000，００８６ １３８ ００００ ００００';
  assert.equal(mask(s).output, '【手机1】，【手机1】，【手机1】');
  assert.equal(mask('9138000000005').total, 0);
});
test('ID format accepts X, grouped entries and normalized repeats', () => {
  assert.equal(mask('00000020000101000X 和 000000 20000101 000x').output, '【身份证1】 和 【身份证1】');
});
test('email supports subdomains, tags and full-width ASCII, leaving punctuation intact', () => {
  assert.equal(mask('发给 li+n@a.example.com. 抄送 li+n＠a.EXAMPLE.COM。').output,
    '发给 【邮箱1】. 抄送 【邮箱1】。');
});
test('custom terms are literal, case sensitive, can overlap, and can be adjacent', () => {
  const v = mask('a.*b A.*B ABABA 春天春天', ' a.*b \r\nABA\n春天\n春天');
  assert.equal(v.output, '【自定义1】 A.*B 【自定义2】 【自定义3】【自定义3】');
});
test('merges a chain of partial matches, keeping neither the head nor tail', () => {
  const v = mask('收件人小林lin@example.com备用地址。','小林lin@\n.com备用\n备用地址');
  assert.equal(v.output, '收件人【邮箱1】。');
  assert.equal(v.total,1);
});
test('disabled matches alone stay visible but do not leak part of an overlap', () => {
  const s = 'joe@example.com，13800000000';
  assert.equal(mask(s, 'joe', {mail:false}).output, '【自定义1】，【手机1】');
  assert.equal(mask(s, 'joe', {mail:false,phone:false,word:false}).output, s);
});
test('pure text and line endings preserved, source strings never interpreted as markup', () => {
  assert.equal(mask('').output, '');
  assert.equal(mask('<p>A&B\r\nx@example.org</p>').output, '<p>A&B\r\n【邮箱1】</p>');
  assert.doesNotMatch(html, /innerHTML|localStorage|sessionStorage|indexedDB/);
  assert.match(html, /connect-src 'none'/);
});
test('limits fail explicitly, without returning a partial replacement', () => {
  assert.throws(()=>mask('A'.repeat(50001)), /分段/);
  assert.throws(()=>mask('abc', 'a'.repeat(5001)), /分段/);
  assert.throws(()=>mask('abc', Array.from({length:81}, (_,i)=>i).join('\n')), /80/);
  assert.throws(()=>mask('a'.repeat(30000), 'a\naa'), /命中/);
  assert.equal(mask('1'.repeat(50000)).total,0);
});
