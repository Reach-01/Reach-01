const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const html=fs.readFileSync(path.join(__dirname,'pilot-ledger.html'),'utf8').replace(/\r\n?/g,'\n');
const scripts=Array.from(html.matchAll(/<script id="ledger-(?:core|ui)">([\s\S]*?)<\/script>/g),m=>m[1]);
const {L,report}=vm.runInNewContext(scripts[0]+scripts[1].split('function start(){')[0]+'\n({L:Ledger,report:reportFor})');
const plan=L.presets.support;
const input=overrides=>({...plan.values,...overrides});
const run=overrides=>L.assess(input(overrides));
test('support pilot reconciles to exact cash, hours and quality-adjusted unit cost',()=>{
  const r=run({});
  assert.equal(r.status,'pass');
  assert.equal(r.net,700000);
  assert.equal(r.after,2100000);
  assert.equal(r.initial,2800000);
  assert.equal(r.freed,348*600);
  assert.equal(r.required,850000);
  assert.equal(r.stressed,420000);
  assert.equal(r.horizonNet,2800000);
  assert.equal(r.expected,3920);
  assert.equal(r.unit,536);
  assert.equal(L.payback(r.initial,r.net),'4.0 个月');
});
test('saved labor never becomes cash and critical defects override gains',()=>{
  const r=L.assess(L.presets.content.values);
  assert.equal(r.net,-234000);
  assert.equal(r.freed,60000);
  assert.equal(r.status,'stop');
  assert.match(r.title,/严重/);
  const s=run({cancelled:0});
  assert.equal(s.net,-500000);
  assert.match(s.title,/省时间/);
});
test('each review, mutually exclusive rework, manual rescue and overhead is counted once',()=>{
  const r=run({review:10});
  assert.deepEqual([...r.detail],[400000,12000,12000,7200]);
  assert(r.freed<0);
  assert.match(r.title,/人工负担/);
  assert.equal(r.net,run({review:1}).net);
});
test('cash floor uses cents and a conservative fractional payback',()=>{
  const r=run({before:10,cancelled:1.03,platform:0.1,usage:0.2,other:0.02,upfront:1,horizon:3});
  assert.equal(r.net,71);
  assert.equal(r.required,66);
  assert.equal(L.payback(r.initial,r.net),'1.5 个月');
  assert.equal(L.payback(500,0),'无法回收');
  assert.equal(L.payback(500,-1),'无法回收');
  assert.equal(L.payback(0,-1),'无一次投入');
  assert.equal(L.payback(1,10000),'0.1 个月');
});
test('no observations, missing coverage, all failed and full census remain distinct',()=>{
  for(const data of [{checked:0,failed:0},{balanced:false},{failed:300}]){
    const r=run(data);assert.equal(r.unit,null);assert.equal(r.qualityOK,false);
  }
  const all=run({checked:4000,balanced:false,failed:0});
  assert.equal(all.expected,4000);assert(all.full&&all.qualityOK);
  const blank=L.assess(L.presets.blank.values);
  assert.match(blank.title,/记录/);assert.equal(blank.unit,null);
});
test('no accidental rate rounding up and fragile thresholds are signaled',()=>{
  const fragile=run({checked:200,failed:10,minimum:200});
  assert(fragile.fragile&&fragile.qualityOK);
  assert.match(fragile.title,/刚过线/);
  assert.equal(run({checked:299,failed:15}).meetsRate,false);
  assert.equal(L.rate(284,299),'94.9%');
  assert.equal(run({checked:300,minimum:301}).qualityOK,false);
  assert.match(run({horizon:4}).title,/敏感/);
  assert.match(run({horizon:3}).title,/回收期/);
});
test('bad amounts, counts, sampling and contradictory workloads are rejected',()=>{
  for(const patch of [{before:1},{usage:-1},{usage:'3e1'},{upfront:0.001},{volume:0.5},{checked:5000},
    {critical:7},{failed:301},{rework:3999},{rescue:0},{repair:0},{minimum:0},{threshold:100.1},
    {manual:0},{horizon:''},{review:1441},{balanced:1}]) assert.throws(()=>run(patch));
});
test('JSON has a strict round trip, unknown fields, strings and wrong versions fail closed',()=>{
  const stored=L.encode(plan);
  assert.deepEqual(JSON.parse(L.encode(L.decode(stored))),JSON.parse(stored));
  for(const bad of ['not JSON','null',stored.replace('/v1','/v2'),stored.replace('12000','"12000"'),
    stored.replace('12000','100000'),stored.replace('{','{"extra":true,'),stored.replace('support','foo')]){
    assert.throws(()=>L.decode(bad));
  }
});
test('the standalone report never exposes plan names, markup or contact fields',()=>{
  const doc=report({...plan,name:'SECRET </title><img src=x>'});
  assert.doesNotMatch(doc,/SECRET|<img|<script|知识库辅助客服|https?:/);
  assert.match(doc,/虚构样例/);
  assert.match(doc,/7,000/);
  assert.match(doc,/¥5\.36/);
  assert.match(doc,/size:A4/);
  assert.doesNotMatch(report({...plan,sample:null}),/虚构样例/);
});
test('CSP hashes match the actual code and there is no network or browser storage API',()=>{
  assert.equal(scripts.length,2);
  for(const js of scripts){
    assert(html.includes("sha256-"+crypto.createHash('sha256').update(js).digest('base64')));
    assert.doesNotMatch(js,/innerHTML|document\.cookie|localStorage|sessionStorage|indexedDB|fetch\(|XMLHttpRequest/);
  }
  assert.match(html,/connect-src 'none'/);
});

function app(){
  const byId=new Map();
  class E{
    constructor(){this.children=[];this.dataset={};this.style={};this.value='';this.textContent='';}
    set id(v){byId.set(v,this);}
    append(...nodes){this.children.push(...nodes);}
    replaceChildren(...nodes){this.children=nodes;}
    setAttribute(k,v){this[k]=v;}
    click(){if(!this.disabled)return this.onclick?.();}
    focus(){}
    remove(){}
    scrollIntoView(){}
  }
  for (const m of html.split('<script id=')[0].matchAll(/\bid="([^"]+)"/g)) new E().id=m[1];
  const get=k=>{assert(byId.has(k),k);return byId.get(k);};
  for (const [group,ids] of [['tabs',[0,1,2]],['metrics',[0,0,1,2,2]]]){
    for(const id of ids){const b=new E();b.dataset.tab=String(id);get(group).append(b);}
  }
  let blob,answer=true;
  const document={getElementById:get,createElement:()=>new E(),body:new E()};
  const context=vm.createContext({document,window:{confirm:()=>answer},URL:{createObjectURL:b=>{blob=b;return 'blob:demo';}},
    Blob,TextDecoder,setTimeout(){}});
  scripts.forEach(js=>vm.runInContext(js,context));
  return {get,download:()=>blob.text(),allow:v=>{answer=v;},edit:(k,v)=>{get('param-'+k).value=v;get('param-'+k).oninput();},
    read:async s=>{get('file').files=[new Blob([s])];await get('file').onchange();}};
}
test('interactive edits, invalid inputs, save, restore and report use the same state',async()=>{
  const a=app(),g=a.get;
  assert.equal(g('net').textContent,'+¥7,000');
  g('tabs').children[1].click();assert.equal(g('detail-title').textContent,'时间花在哪里');
  a.edit('cancelled','29000');assert(g('report').disabled);assert.equal(g('net').textContent,'—');
  a.edit('cancelled','11000');assert.equal(g('net').textContent,'+¥6,000');
  g('save').click();const saved=await a.download();assert.equal(JSON.parse(saved).values.cancelled,11000);
  a.edit('cancelled','7000');await a.read('invalid');assert.equal(g('net').textContent,'+¥2,000');
  a.allow(false);await a.read(saved);assert.equal(g('net').textContent,'+¥2,000');
  a.allow(true);await a.read(saved);assert.equal(g('net').textContent,'+¥6,000');
  g('report').click();assert.match(await a.download(),/6,000/);
  g('preset').value='content';g('preset').onchange();assert.match(g('headline').textContent,/严重缺陷/);
  g('preset').value='blank';g('preset').onchange();assert.equal(g('unit').textContent,'—');
});
