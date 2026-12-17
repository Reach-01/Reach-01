// Load the actual distributed HTML in a network-free in-memory DOM.
// This exercises event wiring and exported payloads, not browser-specific layout.
const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const {createHash} = require('node:crypto')
const read = file => require('node:fs').readFileSync(require('node:path').join(__dirname,file),'utf8').replaceAll('\r\n','\n')
const page = read('mix-lens.html')
const scripts = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1])
const sample = read('sample.csv').trimEnd()
const head = sample.split('\n')[0]
function mount() {
  const ids=new Map(), writes=[], urls=new Map(), saved=[]
  class Element {
    constructor(tag){
      this.tagName=tag.toUpperCase()
      this.dataset={}
      this.style={}
      this._html=this._value=this.className=''
      this.children=[]
      this.disabled=this.hidden=this.open=false
    }
    get value(){return this._value}
    set value(v){this._value=String(v)}
    get innerHTML(){return this._html}
    set innerHTML(v){this.replaceChildren();this._html=String(v);writes.push(this._html)}
    get textContent(){
      return this._html.replace(/<[^>]*>/g,' ')+this.children.map(child=>typeof child==='string'?child:child.textContent).join('')
    }
    set textContent(v){this.replaceChildren(String(v??''))}
    append(...children){this.children.push(...children)}
    appendChild(child){this.append(child);return child}
    replaceChildren(...children){this._html='';this.children=children}
    setAttribute(k,v){this[k]=String(v)}
    focus(){}
    remove(){}
    scrollIntoView(){}
    click(){
      if(this.disabled)return
      if(this.tagName==='A' && this.download) {
        assert.ok(urls.has(this.href))
        saved.push({name:this.download,blob:urls.get(this.href)})
      }
      return this.onclick?.({target:this})
    }
  }
  for(const [,tag,attrs,id] of page.matchAll(/<([a-z][a-z0-9]*)\b([^>]*?\bid="([^"]+)"[^>]*)>/gi)){
    assert.ok(!ids.has(id),'Duplicate ID '+id)
    const el=new Element(tag)
    el.id=id
    for(const flag of ['hidden','disabled','open'])el[flag]=new RegExp('\\s'+flag+'(?:\\s|$)').test(attrs)
    ids.set(id,el)
  }
  const $=id=>{assert.ok(ids.has(id),'Missing element '+id);return ids.get(id)}
  const document={getElementById:$,body:new Element('body'),createElement:tag=>new Element(tag),createTextNode:s=>String(s)}
  const ctx=vm.createContext({document,Blob,TextEncoder,TextDecoder,URL:{
    createObjectURL(blob){const key='blob:mock-'+urls.size;urls.set(key,blob);return key},
    revokeObjectURL(key){urls.delete(key)}
  },setTimeout(fn){fn();return 1},clearTimeout(){}})
  ctx.self=ctx.window=ctx
  for(const [index,code] of scripts.entries())vm.runInContext(code,ctx,{filename:'mix-lens.html#'+index,timeout:3000})
  const change=(id,v)=>{
    const el=$(id)
    el.value=v
    const fn=el.tagName==='SELECT'?el.onchange:el.oninput
    assert.equal(typeof fn,'function','Missing control handler '+id)
    fn.call(el,{target:el})
  }
  const apply=s=>{change('entry',s);$('apply').click()}
  const output=()=>['title','desc','kpis','weightNote','table','foot'].map(n=>$(n).textContent).join('\n')
  const download=async id=>{
    const last=saved.length
    await $(id).click()
    assert.equal(saved.length,last+1,'Missing export '+id)
    return {name:saved[last].name,data:await saved[last].blob.text()}
  }
  return {$,change,apply,output,download,writes,saved,parser:ctx.Papa}
}

test('CSP hashes cover every script in the self-contained file',()=>{
  assert.equal(scripts.length,4)
  assert.match(page,/connect-src 'none'/)
  assert.doesNotMatch(page,/<script[^>]*\bsrc=|<!--INLINE-->|SCRIPT_HASHES/i)
  const hashes=[...page.matchAll(/'sha256-([^']+)'/g)].map(m=>m[1])
  assert.deepEqual(hashes,scripts.map(s=>createHash('sha256').update(s).digest('base64')))
  assert.equal(scripts[1],'\n'+read('engine.js')+'\n')
  assert.equal(scripts[3],'\n'+read('app.js')+'\n')
})

test('bundled sample shows the total decline and the fixed-share comparison',async()=>{
  const {$,output,download}=mount()
  assert.equal($('entry').value.trimEnd(),sample)
  assert.ok($('error').hidden,$('error').textContent)
  assert.ok(!$('report').hidden)
  assert.match(output(),/8\.40?%/)
  assert.match(output(),/4\.60?%/)
  assert.match(output(),/[−-]3\.80?/)
  assert.match(output(),/[−-]4\.80?/)
  assert.match(output(),/9\.40?%/)
  assert.match($('title').textContent,/都提高.*下降/)
  assert.match($('kpis').textContent,/\+1\b/)
  assert.match($('table').textContent,/老客推荐/)
  assert.match($('table').textContent,/内容引流/)
  assert.equal((await download('template')).data.trimEnd(),sample)
})

test('the two current conversion rates imply eight more conversions per hundred moved',()=>{
  const {$,change}=mount()
  change('from',1);change('to',0);change('count',100)
  assert.match($('sim').textContent,/5\.40?%/)
  assert.match($('sim').textContent,/\+8 人/)
  assert.match($('sim').textContent,/54 人成交/)
  change('count',801)
  assert.doesNotMatch($('sim').textContent,/5\.40?%/)
  assert.match($('sim').textContent,/超过|800/)
  change('count',100);change('from',0);change('to',1)
  assert.match($('sim').textContent,/3\.80?%/)
})

test('tabular paste locks both exports until the draft is applied',()=>{
  const {$,change,output}=mount()
  $('import').click()
  assert.ok($('source').open)
  change('entry',head.replaceAll(',','\t')+'\n全新渠道\t0\t0\t100\t20\n原有渠道\t100\t30\t100\t20')
  assert.ok($('brief').disabled && $('csv').disabled)
  $('apply').click()
  assert.ok($('error').hidden,$('error').textContent)
  assert.match(output(),/全新渠道/)
  assert.match(output(),/原有渠道/)
  assert.doesNotMatch(output(),/老客推荐|NaN|Infinity/)
  assert.ok(!$('brief').disabled && !$('csv').disabled)
})

test('invalid row and header cannot reuse the previous reports',()=>{
  const {$,apply,saved}=mount()
  for (const [data,re] of [
    [head+'\n店铺,30,2,10,11',/第 2 行.*本期成交/],
    [head+'\nA,10,1,10,3\na,20,4,20,5',/第 3 行.*重复/],
    [head+'\n广告,15,4,30',/第 2 行/],
    [head.replace('渠道','渠道名')+'\n广告,15,4,30,8',/表头|渠道/]
  ]){
    apply(data)
    assert.equal($('error').hidden,false)
    assert.match($('error').textContent,re)
    assert.ok($('brief').disabled && $('csv').disabled)
    $('brief').click();$('csv').click()
    assert.equal(saved.length,0)
  }
  $('reset').click()
  assert.equal($('entry').value.trimEnd(),sample)
  assert.ok($('error').hidden)
  assert.ok(!$('brief').disabled && !$('csv').disabled)
})

test('an exit and one remaining active channel hide the allocation controls',()=>{
  const {$,apply,output}=mount()
  apply(head+'\n停售,100,20,0,0\n正常,30,3,90,9')
  assert.ok($('error').hidden,$('error').textContent)
  assert.ok($('scenario').hidden)
  assert.match($('weightNote').textContent,/退出|无法|缺少/)
  assert.doesNotMatch(output(),/NaN|Infinity/)
})

test('channel names never become raw markup in the table, selectors or summary',()=>{
  const {$,apply,writes}=mount()
  const label='<em data-demo>转化组</em>'
  apply(head+'\n'+label+',100,20,90,11\nB,70,30,80,50')
  assert.ok($('error').hidden,$('error').textContent)
  assert.match($('table').textContent,/转化组/)
  assert.ok(writes.every(value=>!value.includes(label)))
})

test('HTML summary omits the original channel names and all scripts',async()=>{
  const {apply,download}=mount()
  apply(head+'\n内部渠道甲,100,20,100,30\n内部渠道乙,100,30,100,40')
  const {name,data}=await download('brief')
  assert.match(name,/\.html$/i)
  assert.match(data,/25(?:\.0+)?%/)
  assert.match(data,/35(?:\.0+)?%/)
  assert.doesNotMatch(data,/内部渠道|<script\b/i)
})

test('CSV quotes comma-bearing names and escapes formula-like strings',async()=>{
  const {apply,download,parser}=mount()
  apply(head+'\n"=1,2",100,20,90,11\n+3,70,30,80,50\n@公开,1,0,1,1')
  const {name,data}=await download('csv')
  assert.match(name,/\.csv$/i)
  const out=parser.parse(data,{skipEmptyLines:true})
  assert.equal(out.errors.length,0)
  assert.equal(out.data.length,4)
  assert.ok(out.data.every(line=>line.length===out.data[0].length))
  for(const text of ["'=1,2","'+3","'@公开"])assert.ok(out.data.flat().includes(text))
})

test('local UTF-8 file requires applying, and bad bytes do not export stale data',async()=>{
  const {$}=mount()
  const text=head+'\n活动入口,15,2,30,8'
  const bytes=new TextEncoder().encode('\uFEFF'+text)
  $('file').files=[{size:bytes.length,arrayBuffer:async()=>bytes.buffer}]
  await $('file').onchange()
  assert.equal($('entry').value,text)
  assert.ok($('brief').disabled && $('csv').disabled)
  $('apply').click()
  assert.match($('table').textContent,/活动入口/)
  $('file').files=[{size:1,arrayBuffer:async()=>new Uint8Array([255]).buffer}]
  await $('file').onchange()
  assert.match($('error').textContent,/UTF-8/)
  assert.ok($('brief').disabled && $('csv').disabled)
})

test('a delayed file read must not replace newer edits',async()=>{
  const {$,change}=mount()
  let release
  $('file').files=[{size:3,arrayBuffer:()=>new Promise(resolve=>{release=resolve})}]
  const pending=$('file').onchange()
  change('entry','手动草稿')
  release(new TextEncoder().encode('old').buffer)
  await pending
  assert.equal($('entry').value,'手动草稿')
})

test('a grouped chart keeps individual rows in the table and download',async()=>{
  const {$,apply,parser,download}=mount()
  const lines=Array.from({length:12},(_,i)=>'渠道'+i+',100,'+i+',120,'+(i+1))
  apply([head,...lines].join('\n'))
  assert.match($('shares').textContent,/其余 5 个渠道/)
  assert.equal(($('table').innerHTML.match(/<tr>/g)||[]).length,13)
  const data=parser.parse((await download('csv')).data,{skipEmptyLines:true}).data
  assert.equal(data.length,13)
  assert.equal(data[12][0],'渠道11')
  assert.ok(data.every(line=>line.length===12))
})

test('new and retired channels have blank absent rates but explicit zero contribution to performance',async()=>{
  const {$,apply,parser,download}=mount()
  apply('渠道,本期人数,本期成交人数,上期人数,上期成交人数\n甲,0,0,100,20\n乙,100,25,0,0')
  assert.ok($('error').hidden,$('error').textContent)
  const data=parser.parse((await download('csv')).data,{skipEmptyLines:true}).data
  assert.deepEqual(Array.from(data[1].slice(5,7)),['20',''])
  assert.deepEqual(Array.from(data[2].slice(5,7)),['','25'])
  assert.equal(Number(data[1][9]),0)
  assert.equal(Number(data[2][9]),0)
  assert.equal(Number(data[1][11])+Number(data[2][11]),5)
})
