const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const test=require('node:test');
const source=fs.readFileSync(path.join(__dirname,'studio.html'),'utf8').replace(/\r\n?/g,'\n');
const script=source.split('<script>')[1].split('</script>')[0];
const studio=vm.runInNewContext(script.split('function mount(data)')[0]+';Studio',{URL});

function sample(){
  const topic={
    name:'体验设计',count:9,recent:6,previous:2,change:4,
    series:[1,...Array(15).fill(0),2,...Array(6).fill(0),6,...Array(6).fill(0)],
    sources:['出版物 A','发布页 B'],
    evidence:[
      {date:'2028-03-01',title:'第一份记录',url:'https://example.org/item?id=34&lang=zh',engagement:0,source:'出版物 A'},
      {date:'2028-03-02',title:'另一条记录',url:'https://example.com/item(2)',engagement:41,source:'发布页 B'}
    ],
    draft:{mode:'ai',title:'为什么关注体验设计？',body:'第一段。\n\n第二段。\n下一行。'}
  };
  return {
    asOf:'2028-03-11',start:'2028-02-11',total:18,demo:true,sources:topic.sources,
    topics:[topic,{...topic,name:'可访问性',draft:{mode:'local',title:'本地标题',body:'另一份正文'}}]
  };
}

// Execute the actual embedded script with a tiny offline DOM stand-in.
function open(data) {
  const payload=Buffer.from(JSON.stringify(data),'utf8').toString('base64');
  const page=source.replace('__SIGNAL_DATA__',payload);
  class Element {
    constructor(tag){this.tag=tag;this.children=[];this.value='';this.textContent='';this.attrs={};}
    append(...nodes){this.children.push(...nodes);}
    replaceChildren(){this.children=[];}
    setAttribute(k,v){this.attrs[k]=v;}
    remove(){}
    select(){this.selected=true;}
    click(){return this.onclick?.();}
  }
  const ids=new Map();
  for(const [,tag,id] of page.matchAll(/<(\w+)\b[^>]*\bid="([^"]+)"/g)){
    assert(!ids.has(id),'duplicate id: '+id);
    ids.set(id,new Element(tag));
  }
  const get=id=>{assert(ids.has(id),'missing '+id);return ids.get(id);};
  get('snapshot').textContent=page.split('id="snapshot">')[1].split('</script>')[0];
  const document={getElementById:get,createElement:tag=>new Element(tag),createElementNS:(_,tag)=>new Element(tag),body:new Element('body')};
  let downloaded=null;
  class LocalURL extends URL {
    static createObjectURL(blob){downloaded=blob;return 'blob:test';}
  }
  const context={document,window:{confirm:()=>true},navigator:{},Blob,URL:LocalURL,TextDecoder,atob,setTimeout(){}};
  vm.runInNewContext(script,context);
  return {get,context,download:()=>downloaded.text()};
}

test('a single inert snapshot slot, script hash and offline policy',()=>{
  assert.equal(source.match(/__SIGNAL_DATA__/g).length,1);
  const hash=crypto.createHash('sha256').update(script).digest('base64');
  assert(source.includes("script-src 'sha256-"+hash+"'"));
  assert.match(source,/connect-src 'none'/);
  assert.doesNotMatch(script,/\.innerHTML|\.insertAdjacentHTML|XMLHttpRequest|fetch\(|localStorage|sessionStorage/);
});

test('30 calendar days include leap day and two distinct seven-day windows',()=>{
  const {start,topics:[t]}=sample();
  const rows=studio.series(start,t.series);
  assert.equal(rows.length,30);
  assert.equal(rows[18].date,'2028-02-29');
  assert.equal(rows[29].date,'2028-03-11');
  assert.equal(rows[23].height,126);
  assert.equal(rows[16].height,42);
  assert.notEqual(rows[15].color,rows[16].color);
  assert.notEqual(rows[22].color,rows[23].color);
  assert(studio.series(start,Array(30).fill(0)).every(p=>p.height===0));
  assert.equal(studio.signed(-4),'-4');
});

test('sample and AI disclosures survive all export formats',()=>{
  const data=sample(), t=data.topics[0];
  for(const render of [studio.article,studio.markdown,studio.social]){
    const out=render(data,t,t.draft);
    assert.match(out,/虚构样例/);
    assert.match(out,/AI 辅助/);
    assert.match(out,/第一份记录/);
  }
  data.demo=false;
  const other=data.topics[1];
  assert.doesNotMatch(studio.article(data,other,other.draft),/虚构样例|AI 辅助/);
});

test('article is self-contained with paragraphs, numbered sources and no active code',()=>{
  const data=sample(),t=data.topics[0];
  const out=studio.article(data,t,t.draft);
  assert.match(out,/<p>第一段。<\/p><p>第二段。<br>下一行。<\/p>/);
  assert.match(out,/<ol><li>/);
  assert.equal(out.match(/<li>/g).length,2);
  assert.match(out,/互动 0/);
  assert.match(out,/&amp;lang=zh/);
  assert.match(out,/default-src 'none'/);
  assert.doesNotMatch(out,/<script|<iframe/);
  const md=studio.markdown(data,t,t.draft);
  assert.match(md,/1\. \[第一份记录\]/);
  assert.match(md,/2\. \[另一条记录\]/);
  assert.match(md,/item%282%29/);
});

test('unsafe schemes, embedded credentials and attribute breakout are rejected',()=>{
  for(const bad of ['javascript:alert(1)','data:text/html,bad','//example.org','file:///foo',
    'https://name:pass@example.org','http://test\nexample.com','https://','https://a/\\b',null]){
    assert.equal(studio.safeURL(bad),'');
  }
  assert.equal(studio.safeURL('http://example.org'),'http://example.org/');
  const data=sample(),t=data.topics[0];
  const x='</script><img src=x onerror=alert(1)>[bad](javascript:alert(2))';
  t.draft.title=t.draft.body=t.name=t.evidence[0].title=t.evidence[0].source=x;
  t.evidence[0].url='javascript:alert(3)';
  const out=studio.article(data,t,t.draft);
  assert.doesNotMatch(out,/<img|<script|href="javascript:/);
  assert.match(out,/&lt;img/);
  assert.doesNotMatch(studio.markdown(data,t,t.draft),/\[bad\]\(javascript:/);
  const {get}=open(data);
  assert.equal(get('topic').textContent,x);
  assert.equal(get('evidence').children[0].children[0].tag,'span');
});

test('actual template renders 30 bars, sample warning, title, evidence and increment',()=>{
  const {get}=open(sample());
  assert.equal(get('layout').hidden,false);
  assert.equal(get('demo').hidden,false);
  assert.equal(get('warning').hidden,false);
  assert.equal(get('topic').textContent,'体验设计');
  assert.equal(get('delta').textContent,'+4');
  assert.equal(get('plot').children.filter(n=>n.tag==='rect').length,30);
  assert.equal(get('evidence').children.length,2);
});

test('edits are per-topic and both downloads reflect edited text',async()=>{
  const {get,download}=open(sample());
  get('title').value='手动改题';
  get('body').value='修改正文';
  get('body').oninput();
  get('topics').children[1].click();
  assert.equal(get('title').value,'本地标题');
  assert.equal(get('warning').hidden,true);
  get('topics').children[0].click();
  assert.equal(get('body').value,'修改正文');
  for(const id of ['html','markdown']){
    get(id).click();
    const value=await download();
    assert(value.includes('手动改题') && value.includes('修改正文'));
  }
  get('reset').click();
  assert.equal(get('title').value,'为什么关注体验设计？');
  get('body').value=' ';
  get('body').oninput();
  assert(get('html').disabled && get('markdown').disabled && get('copy').disabled);
});

test('copy falls back to selectable text if clipboard is unavailable',async()=>{
  const {get,context}=open(sample());
  await get('copy').click();
  assert.equal(get('fallback').selected,true);
  assert.match(get('fallback').value,/虚构样例/);
  let clip;
  context.navigator.clipboard={writeText:async text=>{clip=text;}};
  await get('copy').click();
  assert.match(clip,/为什么关注体验设计？/);
  assert.match(clip,/近 7 天 6 条/);
});

test('empty snapshot gives the reader an actionable message',()=>{
  const {get}=open({...sample(),topics:[]});
  assert.equal(get('empty').hidden,false);
  assert.equal(get('topics').children.length,0);
});
