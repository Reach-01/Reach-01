/**
 * Run after node build.cjs. Execute the shipped HTML, including its pinned CSV
 * parser, with a small in-memory DOM. No browser, file downloads or network.
 * This validates wiring and data flow; it does not measure visual layout.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const read = file => readFileSync(join(__dirname, file), 'utf8').replaceAll('\r\n','\n');
const page = read('cash-week.html');
const sample = read('sample.csv').trimEnd();
const header = sample.split('\n')[0];

function mount() {
  const ids = new Map(), saved = [], blobs = new Map(), htmlWrites = [];
  class Element {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.attributes = {};
      this.style = {};
      this.dataset = {};
      this.disabled = this.hidden = this.checked = this.open = false;
      this.className = this._value = this._html = '';
    }
    set value(v) { this._value = String(v); }
    get value() { return this._value; }
    set textContent(s) { this.replaceChildren(String(s ?? '')); }
    get textContent() {
      return this._html.replace(/<[^>]*>/g, '') +
        this.children.map(el => typeof el === 'string' ? el : el.textContent).join('');
    }
    set innerHTML(s) {
      htmlWrites.push(String(s));
      this.replaceChildren();
      this._html = String(s);
    }
    get innerHTML() { return this._html; }
    setAttribute(key, value) { this.attributes[key] = String(value); }
    append(...children) { this.children.push(...children); }
    appendChild(el) { this.append(el); return el; }
    replaceChildren(...children) { this._html = ''; this.children = []; this.append(...children); }
    remove() {}
    focus() {}
    scrollIntoView() {}
    click() {
      if (this.disabled) return;
      if (this.tagName === 'A' && this.download) {
        assert.ok(blobs.has(this.href), 'Download must point to a created blob.');
        saved.push({ name: this.download, blob: blobs.get(this.href) });
      }
      return this.onclick?.({target:this, preventDefault(){}});
    }
  }
  for (const [,tag,attrs,id] of page.matchAll(/<([a-z][a-z0-9]*)\b([^>]*?\bid="([^"]+)"[^>]*)>/gi)) {
    assert.ok(!ids.has(id), 'Duplicate element ID: '+id);
    const el = new Element(tag);
    el.id = id;
    for (const flag of ['hidden','disabled','checked','open']) el[flag] = new RegExp('\\s'+flag+'(?:\\s|$)').test(attrs);
    el.type = attrs.match(/\btype="([^"]+)"/)?.[1] || '';
    ids.set(id, el);
  }
  const $ = id => {
    assert.ok(ids.has(id), 'No such element in the bundled HTML: '+id);
    return ids.get(id);
  };
  const document = {
    body: new Element('body'), getElementById:$,
    createElement: tag => new Element(tag),
    createElementNS: (_,tag) => new Element(tag),
    createTextNode: s => String(s), createDocumentFragment: () => new Element('fragment')
  };
  let sequence = 0;
  const context = vm.createContext({
    document, Blob, TextEncoder, TextDecoder, console,
    URL: {
      createObjectURL(blob) { const key='blob:test-'+(++sequence); blobs.set(key,blob); return key; },
      revokeObjectURL(key) { blobs.delete(key); }
    },
    setTimeout(fn) { fn(); return 1; }, clearTimeout() {}, confirm: () => true
  });
  context.self = context.window = context;
  const scripts = [...page.matchAll(/<script>([\s\S]*?)<\/script>/gi)];
  assert.equal(scripts.length,4);
  for (const [i, [,code]] of scripts.entries()) {
    vm.runInContext(code,context,{filename:'cash-week.html#script-'+i, timeout:3000});
  }
  function input(id, value) {
    const el=$(id);
    const check = el.type === 'checkbox';
    if (check) el.checked = value; else el.value = value;
    const handler = check ? el.onchange || el.oninput : el.oninput || el.onchange;
    assert.equal(typeof handler,'function','Unwired field: '+id);
    handler.call(el,{target:el});
  }
  function apply(text) {
    input('entry',text);
    $('apply').click();
  }
  async function download(id) {
    const count=saved.length;
    await $(id).click();
    assert.equal(saved.length,count+1,'Expected one download from '+id);
    const {name,blob}=saved.at(-1);
    return {name, text:await blob.text(), type:blob.type};
  }
  const output = () => ['cards','decision','range','summary','weeks','days','actions']
    .map(id => $(id).textContent).join('\n').replaceAll(',','');
  return { $, input, apply, output, saved, download, htmlWrites, parser:context.Papa };
}

test('standalone bundle loads with its real demo data and no network access', () => {
  assert.match(page,/connect-src 'none'/);
  assert.doesNotMatch(page, /<script[^>]+\bsrc\s*=|<!--BUNDLE-->/i);
  const { $,output } = mount();
  assert.ok($('notice').hidden, $('notice').textContent);
  assert.equal($('entry').value.trimEnd(),sample);
  assert.equal($('start').value, '2026-12-21');
  assert.equal($('opening').value,'150000');
  assert.equal($('reserve').value,'50000');
  assert.equal($('delay').value,'14');
  assert.equal($('purchase').value,'20000');
  assert.equal($('purchaseDate').value,'2026-12-30');
  assert.equal($('report').disabled,false);
  assert.equal($('tasks').disabled,false);
  assert.match(output(),/31000/);
  assert.match(output(),/19000/);
  assert.match(output(),/2027-03-21/);
  assert.equal(($('plot').innerHTML.match(/<title>/g)||[]).length,91);
  assert.doesNotMatch($('plot').innerHTML,/NaN|Infinity/);
  assert.equal(($('days').innerHTML.match(/<tr>/g)||[]).length,92);
  assert.equal(($('weeks').innerHTML.match(/<tr>/g)||[]).length,14);
});

test('pasted spreadsheet rows replace the demo only after applying', () => {
  const { $,input,output }=mount();
  $('import').click();
  assert.ok($('source').open);
  input('entry',header.replaceAll(',','\t')+'\n2026-12-24\t收款\t海岛工作室\t17500\t待确认\t小赵\tT198\t一笔新订单');
  assert.doesNotMatch(output(),/海岛工作室/);
  $('apply').click();
  assert.ok($('notice').hidden,$('notice').textContent);
  assert.match(output(),/海岛工作室/);
  assert.equal($('purchase').value,'0');
  assert.equal($('delay').value,'0');
  assert.match(output(),/条件仍与示例相同/);
  assert.doesNotMatch(output(),/青禾影业/);
  assert.match(output(),/17500/);
});

test('invalid rows show a useful alert and prevent exporting stale results', () => {
  const { $,apply,saved }=mount();
  apply(header+'\n2026-12-23,付款,山谷,错值,确定,小雨,A101,尾款');
  assert.equal($('notice').hidden,false);
  assert.match($('notice').textContent,/第 2 行.*金额/);
  for (const key of ['report','tasks']) {
    assert.equal($(key).disabled,true);
    $(key).click();
  }
  assert.equal(saved.length,0);
  apply(sample);
  assert.ok($('notice').hidden);
  assert.equal($('report').disabled,false);
});

test('exclude, clear, invalid scenario, fresh draft and reset update the screen', () => {
  const { $,input,output }=mount();
  input('exclude',true);
  assert.match(output(),/115000/);
  assert.match(output(),/-65000/);
  $('baseline').click();
  assert.equal($('exclude').checked,false);
  assert.equal($('purchase').value,'0');
  assert.equal($('delay').value,'0');
  assert.match(output(),/111000/);
  input('delay',91);
  assert.equal($('notice').hidden,false);
  assert.equal($('report').disabled,true);
  $('fresh').click();
  assert.equal($('entry').value.trim(),header);
  $('reset').click();
  assert.equal($('entry').value.trimEnd(),sample);
  assert.equal($('delay').value,'14');
  assert.equal($('purchase').value,'20000');
  assert.ok($('notice').hidden);
  assert.match(output(),/19000/);
});

test('plain text counterparty names do not become executable markup', () => {
  const { $,apply,htmlWrites }=mount();
  const label='<b data-probe>新月小组</b>';
  apply(header+'\n2026-12-24,收款,'+label+',21000,待确认,经办甲,REF-A,一期');
  assert.ok($('notice').hidden,$('notice').textContent);
  assert.match($('actions').textContent,/新月小组/);
  assert.ok(htmlWrites.every(s=>!s.includes(label)));
});

test('the meeting brief contains totals without raw counterparties, staff or notes', async () => {
  const { apply,download }=mount();
  apply(header+'\n2026-12-24,收款,私有名称金星,21000,待确认,私有经办月桂,TX-928,隐藏备注底稿');
  const {text}=await download('report');
  assert.match(text,/2026-12-21/);
  assert.match(text,/2027-03-21/);
  assert.doesNotMatch(text,/金星|月桂|TX-928|底稿/);
});

test('downloaded CSV neutralizes formula-like text and preserves delimiters', async () => {
  const { $,apply,download,parser }=mount();
  apply(header+'\n2026-12-24,收款,=1+2,21000,待确认,+小赵,@单号,"-一期,尾款"');
  assert.ok($('notice').hidden,$('notice').textContent);
  const {name,text}=await download('tasks');
  assert.match(name,/\.csv$/i);
  const result=parser.parse(text,{skipEmptyLines:true});
  assert.equal(result.errors.length,0);
  assert.equal(result.data.length,2);
  const values=result.data[1];
  assert.equal(values.length,result.data[0].length);
  for (const raw of ['=1+2','+小赵','@单号','-一期,尾款']) assert.ok(values.includes("'"+raw));
});

test('file picker accepts UTF-8 as an unapplied draft and flags invalid encoding', async () => {
  const {$,output}=mount();
  const raw=header+'\n2026-12-24,收款,文件客户,21000,待确认,某甲,NEW,一期';
  const bytes = new TextEncoder().encode('\uFEFF'+raw);
  $('file').files = [{size:bytes.length, arrayBuffer:async()=>bytes.buffer}];
  await $('file').onchange();
  assert.equal($('entry').value,raw);
  assert.ok($('report').disabled && $('tasks').disabled);
  assert.doesNotMatch(output(),/文件客户/);
  $('apply').click();
  assert.match(output(),/文件客户/);
  $('file').files = [{size:1,arrayBuffer:async()=>new Uint8Array([255]).buffer}];
  await $('file').onchange();
  assert.match($('notice').textContent,/UTF-8/);
  assert.equal($('entry').value,raw);
  assert.ok($('report').disabled && $('tasks').disabled);
});

test('a delayed file read cannot override a newer hand-edited draft', async () => {
  const {$,input}=mount();
  let release;
  $('file').files=[{size:3,arrayBuffer:()=>new Promise(resolve=>{release=resolve;})}];
  const pending=$('file').onchange();
  input('entry','正在填写');
  release(new TextEncoder().encode('old').buffer);
  await pending;
  assert.equal($('entry').value,'正在填写');
  assert.ok($('report').disabled && $('tasks').disabled);
});

test('expand and collapse the follow-up list without truncating its download', async () => {
  const {$,download,parser}=mount();
  const shown=()=>($('actions').innerHTML.match(/<tr>/g)||[]).length-1;
  assert.equal(shown(),6);
  $('more').click();
  assert.equal(shown(),7);
  $('more').click();
  assert.equal(shown(),6);
  const {text}=await download('tasks');
  assert.equal(parser.parse(text,{skipEmptyLines:true}).data.length,8);
  assert.equal((await download('template')).text.trimEnd(),sample);
});
