const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const html=fs.readFileSync(path.join(__dirname,'proof-press.html'),'utf8').replaceAll('\r\n','\n')
const scripts=[...html.matchAll(/<script id="(\w+)">([\s\S]*?)<\/script>/g)]
const core=scripts[0][2]
const P=vm.runInNewContext(core+'\nPress')
const paper=html.match(/<style id="paperStyle">([\s\S]*?)<\/style>/)[1]
const sign=d=>new Map(d.claims.map(c=>[c,P.mark(d,c)]))
const issue=(d,i=0)=>P.check(d,d.claims[i]).join('|')
const release=(d,a=sign(d),format='html')=>P.release(d,a,format,paper)
test('error fixture reports all six discrepancies, fixed fixture still requires human review',()=>{
  const d=P.sample()
  assert.equal(P.status(d,new Map()).flatMap(x=>x.issues).length,6)
  assert.match(issue(d),/数字不一致/)
  assert.match(issue(d,1),/单位不一致.*范围不一致/)
  assert.match(issue(d,2),/统计期不一致.*过期/)
  assert.match(issue(d,3),/没有可用来源/)
  assert.throws(()=>release(d))
  const fixed=P.sample(true)
  assert.ok(P.status(fixed,new Map()).every(s=>!s.issues.length&&!s.approved))
  assert.throws(()=>release(fixed,new Map()))
  assert.match(release(fixed),/89%/)
})
test('exact decimal values, no inferred conversions or passive acceptance of extra values',()=>{
  const d=P.sample(true), c=d.claims[0], f=d.facts[0]
  f.amount='89.00';c.text='通过率 89.0％'
  assert.equal(issue(d),'')
  for(const s of ['盈利 89 元','89 个百分点','0.89%','89','89% 加 89%','-89%','8.9e1%','8,9%','89％/年','89万%','089%','８９％','89%\n','+89%']){
    c.text=s;assert.notEqual(issue(d),'',s)
  }
  f.amount='999999999999999.000001';c.text='999999999999999.000002%'
  assert.match(issue(d),/数字不一致/)
})
test('date window includes both endpoints and checks invalid days and reversed windows',()=>{
  const d=P.sample(true),f=d.facts[0]
  for(const s of [f.start,f.end]){d.date=s;assert.equal(issue(d),'')}
  d.date='2026-11-30';assert.match(issue(d),/尚未生效/)
  d.date='2027-01-01';assert.match(issue(d),/已过期/)
  d.date='2026-02-29';assert.match(issue(d),/发布日期/)
  d.date='2026-12-16';f.start='2026-12-31';f.end='2026-12-01'
  assert.match(issue(d),/起止日/)
})
test('missing, duplicate and incomplete evidence fail closed',()=>{
  const d=P.sample(true);d.facts[1].id='F-01'
  assert.match(issue(d),/重复/)
  d.facts[1].id='F-02';d.facts[0].internal='  '
  assert.match(issue(d),/内部依据/)
  d.facts[0].internal='记录';d.headline='宣称 100% 通过'
  assert.match(issue(d),/标题/)
  d.headline='正常标题';d.claims[0].ref='未知'
  assert.match(issue(d),/可用来源/)
})
test('changing approvals, source, headline, content or planned date prevents stale release',()=>{
  const d=P.sample(true),signed=sign(d)
  for(const [o,k,v] of [[d,'date','2026-12-19'],[d,'headline','新标题'],[d.claims[3],'text','24 家'],[d.facts[0],'internal','另一份依据']]){
    const original=o[k];o[k]=v;assert.throws(()=>release(d,signed));o[k]=original
  }
  signed.delete(d.claims[2]);assert.throws(()=>release(d,signed,'txt'))
})
test('only public fields reach the standalone article or plain text, even with markup-like input',()=>{
  const d=P.sample(true)
  d.headline='标题</title><script>alert()</script>'
  d.claims[0].text='89% <img src=x onerror=run()>'
  d.claims[0].scope=d.facts[0].scope='</div><script>bad()</script>'
  const page=release(d),plain=release(d,sign(d),'txt')
  for(const s of [page,plain]){
    for(const f of d.facts){assert.ok(!s.includes(f.internal));assert.ok(!s.includes(f.id))}
    assert.match(s,/虚构演示/)
    assert.match(s,/89%/)
  }
  assert.doesNotMatch(page,/<script\b|<img\b|<iframe\b/i)
  assert.match(page,/&lt;img/)
  assert.match(page,/default-src 'none'/)
  assert.match(page,/@media print/)
  assert.match(plain,/<img src=/)
})
test('draft parser rejects stale schema, unknown props, empty manuscripts and invalid values',()=>{
  const good=P.sample(true)
  for(const patch of [{schema:'x'},{approved:true},{date:'2026-12-99'},{claims:[]},{facts:[]},{claims:[null]},{claims:Array(101).fill(P.claim())},{sample:'true'}]){
    assert.throws(()=>P.restore(JSON.stringify({...good,...patch})))
  }
  good.claims[0].text='尚未\n完成'
  const draft=P.restore(JSON.stringify(good))
  assert.equal(draft.claims[0].text,'尚未\n完成')
  assert.throws(()=>release(draft))
  good.facts[0].unit='未知单位'
  assert.throws(()=>P.restore(JSON.stringify(good)))
})
function mount(){
  class El{
    constructor(){this.value='';this.textContent='';this.children=[];this.style={};this.disabled=false;this.checked=false}
    appendChild(x){this.children.push(x);return x}
    replaceChildren(){this.children=[];this.textContent=''}
    setAttribute(k,v){this[k]=v}
    click(){if(this.disabled)return;if(this.download)files.push({name:this.download,blob:blobs.get(this.href)});this.onclick?.()}
    showModal(){this.open=true}
    close(){this.open=false}
    focus(){}
    remove(){}
  }
  const files=[],blobs=new Map(),nodes={}
  for(const [,id] of html.matchAll(/\bid="([^"]+)"/g)){
    assert.ok(!nodes[id],'duplicate id '+id);nodes[id]=new El()
  }
  const $=id=>nodes[id];$('paperStyle').textContent=paper
  const document={getElementById:$,body:new El(),createElement:()=>new El()}
  const context=vm.createContext({document,Blob,URL:{createObjectURL:b=>{const k='file'+blobs.size;blobs.set(k,b);return k},revokeObjectURL(){}},setTimeout(){},confirm:()=>true})
  scripts.forEach(([,name,contents])=>vm.runInContext(contents,context,{filename:name+'.js'}))
  const input=(id,val)=>{$(id).value=val;$(id).oninput()}
  const click=id=>$(id).click()
  const choose=i=>{$('choose').value=String(i);$('choose').onchange()}
  const approve=()=>{$('ack').checked=true;$('ack').onchange();click('approve')}
  const load=async text=>{$('file').files=[{size:text.length,text:async()=>text}];await $('file').onchange()}
  return {$,input,click,choose,approve,files,load}
}
test('repair all four fixture rows in situ, export both formats and recheck on subsequent change',async()=>{
  const {$,input,click,choose,approve,files}=mount()
  assert.ok($('html').disabled)
  $('html').onclick();assert.equal(files.length,0)
  input('bodyText',$('bodyText').value.replace('98','89'))
  approve();assert.equal($('index').textContent,'正文　2 / 4')
  input('bodyText',$('bodyText').value.replace('秒','分钟'))
  click('copy');approve()
  assert.equal($('index').textContent,'正文　3 / 4')
  choose(3);assert.match($('linked').textContent,/F-03/);click('bind');approve()
  choose(4);click('bind');approve()
  assert.equal($('progress').textContent,'可导出公开稿')
  click('preview');assert.match($('paper').innerHTML,/89%/);click('close')
  click('html');click('txt');assert.equal(files.length,2)
  assert.match(files[0].name,/\.html$/);assert.match(files[1].name,/\.txt$/)
  for(const f of files)assert.doesNotMatch(await f.blob.text(),/内部资料|F-0[1-5]|98%/)
  input('internal','更新依据');assert.equal($('html').disabled,true)
  approve();assert.equal($('html').disabled,false)
  input('date','2026-12-20');assert.match($('progress').textContent,/0 \/ 4/)
})
test('draft round trip drops confirmations, invalid input leaves existing manuscript in place',async()=>{
  const {$,click,approve,files,load}=mount()
  click('fixed');for(let i=0;i<4;i++)approve()
  click('save');const text=await files[0].blob.text()
  assert.match(text,/内部资料/)
  click('new');assert.equal($('headline').value,'')
  await load(text);assert.equal($('html').disabled,true)
  const title=$('headline').value
  await load('not-json');assert.equal($('headline').value,title)
  assert.match($('toast').textContent,/有效 JSON/)
})
test('paste, append, reorder and delete update only the manuscript',()=>{
  const {$,click}=mount()
  click('new');click('paste')
  $('bulkText').value='记录 10 条\n  \n统计 2 家';click('append')
  assert.equal($('list').children.length,2)
  click('down');assert.equal($('bodyText').value,'记录 10 条')
  click('prev');assert.equal($('bodyText').value,'统计 2 家')
  click('remove');assert.equal($('bodyText').value,'记录 10 条')
  click('newFact');assert.equal($('choose').children.length,2)
  click('deleteFact');assert.equal($('choose').children.length,1)
})
test('self-contained UI with local processing and no remote dependencies',()=>{
  assert.equal(scripts.length,2)
  assert.match(html,/connect-src 'none'/)
  assert.doesNotMatch(html,/fetch\(|XMLHttpRequest|localStorage|indexedDB|<script[^>]+\bsrc\s*=/i)
})
