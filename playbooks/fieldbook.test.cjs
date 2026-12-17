const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const page = fs.readFileSync(require('node:path').join(__dirname,'fieldbook.html'),'utf8')
const prefix='https://github.com/Reach-01/Reach-01/'
const repo = ['TryGhost/Ghost','PostHog/posthog','twentyhq/twenty','langgenius/dify','metabase/metabase','n8n-io/n8n','langfuse/langfuse','chatwoot/chatwoot']
const kits=['proof-press','mix-lens','deal-drift','policy-check','queue-review','request-review','report-review.md','inbox-review.md']
function mount(mobile=false) {
  const nodes={},saved=[],downloads=[]
  for(const [,id] of page.matchAll(/\sid="([^"]+)"/g)){
    assert.ok(!nodes[id])
    nodes[id]={setAttribute(k,v){this[k]=v},focus(){this.focused=true},scrollIntoView(){this.visited=true}}
  }
  const document={getElementById:id=>nodes[id],body:{appendChild(){}},createElement:()=>({click(){downloads.push(this.download)},remove(){}})}
  const run=vm.createContext({document,matchMedia:()=>({matches:mobile}),Blob,URL:{createObjectURL(b){saved.push(b);return 'blob:sample'},revokeObjectURL(){}},setTimeout(){}})
  vm.runInContext(page.match(/<script>([\s\S]+?)<\/script>/)[1],run)
  return {nodes,saved,downloads,data:vm.runInContext('stories',run)}
}
test('all eight projects have a team or vendor source, a license link and a distinct local exercise',()=>{
  const {nodes:n,data}=mount()
  assert.equal(data.length,8)
  assert.equal(data.filter(s=>s.kind==='团队自述').length,3)
  assert.equal(new Set(data.map(s=>s.case)).size,8)
  data.forEach((s,i)=>{
    n['tab'+i].onclick()
    assert.equal(n.project.href,'https://github.com/'+repo[i])
    assert.ok(n.lic.href.startsWith(n.project.href+'/blob/'))
    assert.match(n.evidence.href,/^https:\/\//)
    assert.equal(n.guide.href,prefix+(i>5?'blob':'tree')+'/main/'+(i<3?'products/':'playbooks/')+kits[i])
    assert.equal(n.quick.hidden,i>5)
    if(i<6) assert.equal(n.quick.href,prefix+'raw/refs/heads/main/'+(i<3?'products/':'playbooks/')+kits[i]+'/'+(i<3?kits[i]+'.html':['review.html','query.sql','request-review.json'][i-3]))
    assert.equal(n.ask.textContent,s.ask)
    assert.equal(n['tab'+i]['aria-pressed'],'true')
  })
})
test('all decisions give feedback and remember the answer when the user returns',()=>{
  const {nodes:n,data}=mount()
  data.forEach((s,i)=>{
    n['tab'+i].onclick()
    assert.ok(n.answer.hidden)
    n['opt'+(1-s.right)].onclick()
    assert.match(n.answer.textContent,/再核对/)
    assert.equal(n.answer.className,'retry')
    n['opt'+s.right].onclick()
    assert.match(n.answer.textContent,/判断正确/)
    assert.equal(n.answer.className,'')
    assert.ok(n.answer.textContent.includes(s.answer))
  })
  n.tab0.onclick()
  assert.equal(n['opt'+data[0].right]['aria-pressed'],'true')
})
test('switching a scenario preserves independent drafts, including optional notes',()=>{
  const {nodes:n}=mount()
  n.owner.value='编辑小组';n.owner.oninput()
  n.memo.value='需核对统计期';n.memo.oninput()
  n.tab1.onclick()
  assert.notEqual(n.owner.value,'编辑小组')
  assert.equal(n.memo.value,'')
  n.tab0.onclick()
  assert.equal(n.owner.value,'编辑小组')
  assert.equal(n.memo.value,'需核对统计期')
})
test('export requires all five fields and produces escaped, script-free HTML',async()=>{
  const {nodes:n,saved}=mount()
  for(const k of ['owner','date','metric','goal','stop']){
    const original=n[k].value
    n[k].value='   ';n.save.onclick()
    assert.ok(n[k].focused);assert.equal(saved.length,0)
    n[k].value=original
  }
  n.owner.value='<script>x</script>';n.memo.value='<img onerror="bad()">';n.save.onclick()
  const text=await saved[0].text()
  assert.ok(text.includes('&lt;script&gt;'))
  assert.ok(text.includes('&lt;img'))
  assert.doesNotMatch(text,/<script|<img/i)
  assert.ok(text.includes(n.metric.value))
  assert.ok(text.includes(n.date.value))
})
test('all scenarios export the correct project and evidence even without notes',async()=>{
  const {nodes:n,data,saved,downloads}=mount()
  for(const [i,s] of data.entries()){
    n['tab'+i].onclick();n.save.onclick()
    const text=await saved[i].text()
    assert.equal(downloads[i],'Pilot-'+s.project+'-'+n.date.value+'.html')
    assert.ok(text.includes(s.case)&&text.includes(s.role)&&text.includes(s.goal))
    assert.ok(text.includes('待填写'))
  }
})
test('the toolbox offers exactly seven standalone downloads',()=>{
  const tools=page.split('<div class="tools">')[1].split('</div>')[0]
  const urls=Array.from(tools.matchAll(/href="([^"]+)"/g),m=>m[1])
  const paths=[...kits.slice(0,3),'pilot-ledger','cash-week'].map(k=>prefix+'raw/refs/heads/main/products/'+k+'/'+k+'.html')
  paths.push('https://github.com/Reach-01/scope-delta/raw/refs/heads/main/examples/client-preview.html',prefix+'raw/refs/heads/main/products/signal-desk/examples/sample-studio.html')
  assert.deepEqual(urls,paths)
})
test('mobile scenario picks bring the corresponding case into view',()=>{
  const {nodes:n}=mount(true)
  n.tab7.onclick()
  assert.ok(n.case.visited)
  assert.ok(page.includes('href="#tools"')&&n.tools)
})
test('no external code, background requests or persistence',()=>{
  assert.match(page,/connect-src 'none'/)
  assert.doesNotMatch(page,/fetch\(|<script\s+src|localStorage|indexedDB|XMLHttpRequest/)
})
