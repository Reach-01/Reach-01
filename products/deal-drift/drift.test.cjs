// Execute the shipped inline scripts, including Papa Parse, in a memory DOM.
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'), path=require('node:path'),vm=require('node:vm')
const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8').trim().replace(/\r\n/g,'\n')
const html=read('deal-drift.html')
const a=read('sample-before.csv'),b=read('sample-after.csv')
const header=a.split('\n')[0]
function mount(){
  const nodes={},downloads=[]
  for(const [,id] of html.matchAll(/\sid="([^"]+)"/g)){
    assert.equal(nodes[id],undefined)
    nodes[id]={value:'',textContent:'',checked:false,hidden:false,disabled:false,
      focus(){},scrollIntoView(){},click(){if(!this.disabled)return this.onclick?.()}}
  }
  const document={getElementById(id){assert.ok(nodes[id],id);return nodes[id]},
    createElement(tag){assert.equal(tag,'a');return {click(){downloads.push(this.href)},remove(){}}},
    body:{appendChild(){}}}
  const ctx=vm.createContext({document,Blob,TextDecoder,URL:{createObjectURL:x=>x,revokeObjectURL(){}},setTimeout(fn){fn()}})
  for(const [,code] of html.matchAll(/<script>([\s\S]*?)<\/script>/g))vm.runInContext(code,ctx,{timeout:3000})
  const input=(id,value)=>{nodes[id].value=value;(nodes[id].oninput||nodes[id].onchange)()}
  const apply=(x,y)=>{input('data0',x);input('data1',y);nodes.apply.click()}
  const compare=(x,y,f='2026-12-01',t='2026-12-31')=>ctx.Drift.compare(x,y,f,t)
  return {n:nodes,downloads,input,apply,compare,parser:ctx.Papa,core:ctx.Drift}
}
const line=(id,amount='100',date='2026-12-16',stage='进行中',name='商户',owner='小岑',action='复核')=>[id,name,owner,stage,date,amount,action].join(',')
const table=(...lines)=>[header,...lines].join('\n')
test('real bundle loads the same two samples, with no remote resources',()=>{
  const {n}=mount()
  assert.equal(n.data0.value,a);assert.equal(n.data1.value,b)
  assert.equal(n.notice.hidden,true)
  assert.equal(n.mode.textContent,'虚构示例')
  assert.match(n.eq.textContent,/620,000.*170,000.*385,000.*405,000/)
  assert.ok(!/fetch\(|<script [^>]*src=|localStorage|sessionStorage/.test(html))
  assert.ok(html.includes('Copyright (c) 2015 Matthew Holt'))
})
test('demo reconciles to cents and attributes every in-scope ID only once',()=>{
  const r=mount().compare(a,b)
  assert.deepEqual([r.opening,r.inflow,r.outflow,r.closing],[62000000,17000000,38500000,40500000])
  assert.deepEqual([r.oldCount,r.newCount,r.excluded],[8,6,1])
  assert.equal(new Set(r.records.map(x=>x.id)).size,11)
  assert.equal(r.records.length,11)
  assert.equal(r.categories.get('去向不明').value,-4000000)
  assert.equal(r.categories.get('赢单').value,-16000000)
  assert.equal(r.categories.get('延期跨期').value,-9000000)
  assert.equal(r.categories.get('重新打开').value,3000000)
  assert.equal(r.categories.get('提前移出').value,-2000000)
  assert.equal(r.categories.get('移入').value,7000000)
  assert.equal(r.categories.get('输单').value,-6000000)
})
test('net zero is not no movement, even at cent precision',()=>{
  const {compare}=mount()
  const r=compare(table(line('a','0.10'),line('b','0.20')),table(line('a','0.11'),line('b','0.19')))
  assert.deepEqual([r.opening,r.inflow,r.outflow,r.closing],[30,1,1,30])
  const max=compare(table(line('a','1,000'.replace(',',''))),table(line('a','"1,000,000,000.00"')))
  assert.equal(max.closing,100000000000)
})
test('all combinations of stage and dates reconcile including both boundaries',()=>{
  const {compare}=mount(),parts=[]
  for(const stage of ['赢单','输单','进行中'])for(const day of ['2026-11-30','2026-12-01','2026-12-31','2027-01-01'])parts.push([stage,day])
  const rows=[[],[]]
  for(const [i,[x,d]] of parts.entries())for(const [j,[y,e]] of parts.entries()){
    const id=i+'-'+j
    rows[0].push(line(id,'1.01',d,x))
    rows[1].push(line(id,'2.02',e,y))
  }
  const r=compare(...rows.map(v=>table(...v)))
  assert.equal(r.oldCount,24);assert.equal(r.newCount,24)
  assert.equal(r.opening,2424);assert.equal(r.closing,4848)
  assert.equal(r.records.length,44)
  assert.equal(r.opening+[...r.categories.values()].reduce((s,c)=>s+c.value,0),r.closing)
  assert.equal(r.records.reduce((v,x)=>v+x.delta,0),2424)
})
test('an ID absent from the later table is never assumed lost',()=>{
  const {compare}=mount()
  const r=compare(table(line('001')),table(line('1')))
  assert.equal(r.categories.get('去向不明').n,1)
  assert.equal(r.categories.get('新出现').n,1)
  assert.ok(!r.categories.has('输单'))
  assert.equal(r.closing-r.opening,0)
})
test('duplicate IDs, impossible dates, invalid money, malformed rows and empty exports are rejected',()=>{
  const {compare}=mount()
  for(const [text,re] of [
    [table(line('a'),line(' a ')),/第 3 行.*重复/],
    [table(line('a','23','2026-02-29')),/第 2 行.*日期/],
    [table(line('a','1000000000.01')),/超过/],
    ...['','-1','1.001','1e8','NaN','=1+1'].map(value=>[table(line('a',value)),/金额/]),
    [table(line('a','1','2026-12-01','未知')),/阶段/],
    [table('a,7'),/列数/],[header,/空表/],[a.replace('客户','阶段'),/表头/],
    [table(line('  ')),/编号/],[table(line('a','1','2026-12-01','进行中','"未结束')),/解析失败/]
  ])assert.throws(()=>compare(text,b),re)
  assert.throws(()=>compare(a,b,'2026-12-08','2026-12-07'),/截止日期/)
})
test('clipboard TSV and reordered header with BOM are supported',()=>{
  const {compare}=mount()
  const tsv='\uFEFF'+b.split('\n').map(l=>l.split(',').reverse().join('\t')).join('\r\n')
  assert.equal(compare(a,tsv).closing,40500000)
})
test('stale results cannot be exported after editing, mixed samples or date errors',()=>{
  const {n,input,apply,downloads}=mount()
  input('data0',table(line('a')))
  n.report.click();n.export.click()
  assert.equal(downloads.length,0)
  n.apply.click();assert.match(n.notice.textContent,/示例未替换/)
  apply(table(line('a')),table(line('a','23.45')))
  assert.equal(n.notice.hidden,true);assert.match(n.eq.textContent,/23.45/)
  input('to','2026-11-30')
  assert.ok(n.report.disabled&&n.export.disabled)
  input('to','2026-12-01')
  assert.equal(n.report.disabled,false);assert.equal(n.export.disabled,true)
  n.reset.click();assert.equal(n.mode.textContent,'虚构示例')
})
test('filtering updates the table, CSV and paging, but never the aggregate report',async()=>{
  const {n,downloads,input,parser}=mount()
  n.chart.onclick({target:{closest:()=>({dataset:{category:'去向不明'}})}})
  assert.match(n.count.textContent,/1 \/ 11/)
  n.export.click();const rows=parser.parse(await downloads[0].text(),{skipEmptyLines:true}).data
  assert.equal(rows.length,2);assert.equal(rows[1][0],'S-104')
  assert.equal(rows[1][10],'-40000.00')
  n.report.click();const report=await downloads[1].text()
  assert.match(report,/620,000.*405,000/)
  assert.doesNotMatch(report,/光池|小容|S-10|小颜|<script/i)
  n.all.click();input('search','南桥')
  assert.match(n.table.innerHTML,/南桥画社/);assert.doesNotMatch(n.table.innerHTML,/林间剧场/)
  n.all.click();n.issues.checked=true;n.issues.onchange()
  assert.match(n.count.textContent,/4 \/ 11/)
  n.all.click();input('owner','0')
  assert.match(n.table.innerHTML,/未指派/)
})
test('markup stays plain and formula-like identifiers are guarded in CSV',async()=>{
  const {n,apply,downloads,parser}=mount()
  const direct=table(line('@1','35','2026-12-01','进行中','<img src=x>','+3','=SUM(A2:A3)'))
  apply(direct,direct)
  assert.match(n.table.innerHTML,/&lt;img/);assert.doesNotMatch(n.table.innerHTML,/<img/)
  n.export.click()
  const row=parser.parse(await downloads[0].text()).data[1]
  for(const val of ['@1','+3','=SUM(A2:A3)'])assert.ok(row.includes("'"+val))
})
test('a paged export includes every matching row',async()=>{
  const {n,apply,downloads,parser}=mount()
  const t=table(...Array.from({length:53},(_,i)=>line('K'+i)))
  apply(t,t);assert.equal(n.page.textContent,'1 / 3')
  n.next.click();assert.equal(n.page.textContent,'2 / 3')
  n.export.click();assert.equal(parser.parse(await downloads[0].text()).data.length,54)
})
test('failed file decoding blocks stale submission and old reads cannot replace a later draft',async()=>{
  const {n,input}=mount()
  n.file0.files=[{size:2,arrayBuffer:async()=>new Uint8Array([0xff]).buffer}]
  await n.file0.onchange()
  n.apply.click();assert.match(n.notice.textContent,/UTF-8/);assert.ok(n.report.disabled)
  let finish
  n.file0.files=[{size:1,arrayBuffer:()=>new Promise(resolve=>finish=resolve)}]
  const read=n.file0.onchange()
  input('data0','新表');finish(new TextEncoder().encode(a).buffer);await read
  assert.equal(n.data0.value,'新表')
  n.reset.click();assert.ok(!n.report.disabled)
})
