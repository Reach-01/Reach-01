const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const page = fs.readFileSync(require('node:path').join(__dirname,'fieldbook.html'),'utf8')
function mount(){
  const nodes={},saved=[]
  for(const [,id] of page.matchAll(/\sid="([^"]+)"/g)){
    assert.ok(!nodes[id])
    nodes[id]={setAttribute(k,v){this[k]=v},focus(){this.focused=true}}
  }
  const document={getElementById:id=>nodes[id],body:{appendChild(){}},createElement:()=>({click(){},remove(){}})}
  const run=vm.createContext({document,Blob,URL:{createObjectURL(b){saved.push(b);return 'blob:sample'},revokeObjectURL(){}},setTimeout(){}})
  vm.runInContext(page.match(/<script>([\s\S]+?)<\/script>/)[1],run)
  return {nodes,saved,data:vm.runInContext('stories',run)}
}
test('all five projects have a primary or vendor source and working decision exercise',()=>{
  const {nodes:n,data}=mount()
  assert.equal(data.length,5)
  assert.equal(data.filter(s=>s.kind==='团队自述').length,2)
  data.forEach((s,i)=>{
    n['tab'+i].onclick()
    assert.equal(n.project.href,'https://github.com/'+s.repo)
    assert.ok(n.lic.href.startsWith(n.project.href+'/blob/'))
    assert.match(n.evidence.href,/^https:\/\//)
    assert.ok(n.guide.href.includes(s.kit))
    assert.ok(n.answer.hidden)
    n['opt'+(1-s.right)].onclick()
    assert.match(n.answer.textContent,/再核对/)
    n['opt'+s.right].onclick()
    assert.match(n.answer.textContent,/判断正确/)
  })
})
test('switching a scenario preserves its private draft and choice',()=>{
  const {nodes:n}=mount()
  n.owner.value='行政经理';n.owner.oninput();n.opt1.onclick()
  n.tab1.onclick();assert.notEqual(n.owner.value,'行政经理')
  n.tab0.onclick();assert.equal(n.owner.value,'行政经理');assert.equal(n.opt1['aria-pressed'],'true')
})
test('export requires complete fields and produces escaped, script-free HTML',async()=>{
  const {nodes:n,saved}=mount()
  n.owner.value='   ';n.save.onclick()
  assert.ok(n.owner.focused);assert.equal(saved.length,0)
  n.owner.value='<script>x</script>';n.save.onclick()
  const text=await saved[0].text()
  assert.ok(text.includes('&lt;script&gt;'))
  assert.doesNotMatch(text,/<script/i)
  assert.ok(text.includes(n.metric.value))
  assert.ok(text.includes(n.date.value))
})
test('no external code, background requests or persistence',()=>{
  assert.match(page,/connect-src 'none'/)
  assert.doesNotMatch(page,/fetch\(|<script\s+src|localStorage|indexedDB|XMLHttpRequest/)
})
