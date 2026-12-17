'use strict'
const $ = id=>document.getElementById(id)
const fields = ['date','direction','name','amount','status','owner','ref','note']
const headers = ['日期','方向','对方','金额','状态','经办人','单号','备注']
const initial = {start:'2026-12-21',opening:'150000',reserve:'50000',delay:'14',purchase:'20000',purchaseDate:'2026-12-30'}
const fmt = x=>Number(x).toLocaleString('zh-CN',{minimumFractionDigits:0,maximumFractionDigits:2})
const money = x=>'¥'+fmt(x)
const md = date=>date.slice(5).replace('-','/')
const esc = value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
function readTable(input) {
  if(input.length>2000000) throw Error('明细过长，请缩小到 200 万字符内。')
  const raw=input.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')
  const delimiter=raw.split('\n',1)[0].includes('\t')?'\t':','
  const r=Papa.parse(raw,{delimiter,skipEmptyLines:true,header:false,download:false,worker:false})
  if (r.errors.length) throw Error('CSV 格式异常，请检查引号和分隔符。')
  const cols=(r.data.shift()||[]).map(x=>x.trim())
  if(cols.length!==headers.length || !headers.every(h=>cols.includes(h))) throw Error('请保留这 8 列表头　'+headers.join('、'))
  if(!r.data.length||r.data.length>5000) throw Error('请填写 1 至 5,000 笔收付款计划。')
  return r.data.map((line,i)=>{
    if(line.length!==headers.length) throw Error('第 '+(i+2)+' 行列数有误。请用双引号包住含逗号的内容。')
    if(line.some(v=>v.length>500)) throw Error('第 '+(i+2)+' 行有单元格超过 500 个字符。')
    return Object.fromEntries(fields.map((k,j)=>[k,line[cols.indexOf(headers[j])].trim()]))
  })
}
function save(name,data,type) {
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([data],{type:type+';charset=utf-8'}))
  a.download=name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
function csvOutput(actions) {
  const clean=v=>typeof v==='string'&&/^[\s\u0000-\u001f]*[=+\-@＝＋－＠]/u.test(v)?"'"+v:v
  const lines=[headers.concat('压力情景日期','核实原因'),...actions.map(item=>
    [...fields.map(k=>item[k]),item.stressDate,item.reason].map(clean))]
  return '\uFEFF'+Papa.unparse(lines,{quotes:true,escapeFormulae:true,newline:'\r\n'})
}
function chart(r,reserve) {
  const a=r.base.days,b=r.stress.days, amounts=[reserve,...a.map(t=>t.balance),...b.map(t=>t.balance)]
  const max=Math.max(...amounts),min=Math.min(...amounts),delta=Math.max(1,max-min)
  const high=max+delta*.1, low=min-delta*.1
  const x=i=>90+696*i/90, y=n=>14+198*(high-n)/(high-low)
  const text=(xx,yy,s,anchor='end')=>'<text fill="#536c80" font-size="12" x="'+xx+'" y="'+yy+'" text-anchor="'+anchor+'">'+s+'</text>'
  const line=(data,color)=>'<path fill="none" d="M'+data.map((d,i)=>x(i).toFixed(2)+' '+y(d.balance).toFixed(2)).join(' L')+'" stroke="'+color+'" stroke-linejoin="round" stroke-width="2.8"/>'
  const axis=Array.from({length:5},(_,i)=>{
    const n=low+(high-low)*i/4,k=y(n)
    return '<path d="M90 '+k+'H786" stroke="#dee6eb"/>'+text(82,k+4,Math.abs(n)>99999999?(n/1e8).toFixed(1)+'亿':Math.abs(n)>99999?(n/1e4).toFixed(1)+'万':fmt(n))
  }).join('')
  const dates=[0,14,28,42,56,70,84].map(i=>text(x(i),236,md(a[i].date),'middle')).join('')
  const m=b.findIndex(t=>t.date===r.stress.minDate)
  return '<svg viewBox="0 0 810 248" role="img" aria-label="两种情景下的逐日余额，具体数值见逐日表" xmlns="http://www.w3.org/2000/svg">'+
    '<rect x="90" y="'+y(reserve)+'" width="696" height="'+(212-y(reserve))+'" fill="#fff2ec"/>'+axis+dates+
    '<path d="M90 '+y(reserve)+'H786" stroke="#bc572e" stroke-width="1.6" stroke-dasharray="7 4"/>'+
    line(a,'#02876c')+line(b,'#2860cf')+
    '<circle cx="'+x(m)+'" cy="'+y(r.stress.min)+'" r="5" stroke="#fff" stroke-width="2" fill="#245ccc"/>'+
    b.map((d,i)=>'<rect x="'+(x(i)-3.9)+'" y="14" width="7.8" height="198" fill="transparent"><title>'+d.date+'　计划 '+money(a[i].balance)+'　压力 '+money(d.balance)+'</title></rect>').join('')+'</svg>'
}
const table=(cols,lines)=>'<table><thead><tr>'+cols.map(c=>'<th>'+c+'</th>').join('')+'</tr></thead><tbody>'+lines.join('')+'</tbody></table>'
const tr=cells=>'<tr>'+cells.map(t=>'<td>'+t+'</td>').join('')+'</tr>'
function breakdown(r,reserve,key) {
  const weekly=key==='weeks'
  const title=[weekly?'每周起止':'日期','计划收款','计划付款','计划余额','压力收款','压力付款','压力余额']
  if(weekly) title.push('压力最低 / 日期')
  const rows=r.base[key].map((a,i)=>{
    const b=r.stress[key][i], mark=v=>v<reserve?'<b class="bad">'+fmt(v)+'</b>':fmt(v)
    const cells=[weekly?md(a.start)+' – '+md(a.end):a.date,fmt(a.income),fmt(a.expense),mark(a.balance),fmt(b.income),fmt(b.expense),mark(b.balance)]
    if(weekly)cells.push(mark(b.min)+' / '+md(b.minDate))
    return tr(cells)
  })
  return table(title,rows)
}
const condition=p=>(p.exclude?'待确认收款全部剔除':'待确认收款推迟 '+p.delay+' 天')+
  (Number(String(p.purchase).replaceAll(',',''))?'，'+p.purchaseDate+' 新增支出 '+money(String(p.purchase).replaceAll(',','')):'，无新增支出')
const decision=s=>s.firstBreach?s.firstBreach+' 首次低于储备线，'+s.minDate+' 缺口最大，差 '+money(s.gap)+'。':'91 天的收盘余额都达到储备要求。'
function reportHTML(p,r,kind) {
  const b=r.base,s=r.stress
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>资金周会 · '+p.start+'</title>'+
    '<style>body{max-width:890px;margin:32px auto;padding:0 20px;color:#102c40;font:15px/1.65 system-ui,sans-serif}header{color:#006d57;border-bottom:2px solid;padding:10px 0}h1{font-size:26px}table{border-collapse:collapse;width:100%}td,th{padding:6px;text-align:right;border-bottom:1px solid #cedde0}td:first-child,th:first-child{text-align:left}small{display:block;color:#536779}b{color:#1957a4}svg{display:block;width:100%;max-height:240px}@page{size:A4;margin:16mm}@media print{body{margin:0;padding:0;font-size:12px}h1{font-size:22px}}</style>'+
    '<header>REACH STUDIO　/　CashWeek　　　'+kind+'　·　'+p.start+' 至 '+r.end+'</header><h1>压力情景下，'+decision(s)+'</h1>'+
    '<p>期初 '+money(p.opening.replaceAll(',',''))+'　储备线 '+money(p.reserve)+'　明细 '+p.rows.length+' 笔<br>'+condition(p)+'</p>'+
    table(['情景','收款','支出','最低余额','首次低于储备','期末余额'],[b,s].map((t,i)=>tr([i?'压力':'计划',money(t.income),money(t.expense),money(t.min),t.firstBreach||'无',money(t.balance)])))+
    '<p>绿色为原计划，<b>蓝色为压力情景</b>，虚线为储备线。单位为元。</p>'+chart(r,p.reserve)+
    '<h3>本次会议要落实</h3><p>① 核实 '+r.overdue.length+' 笔逾期项和 '+r.outside.length+' 笔期外项。'+(r.top?'最大收款来源占期内计划收款的 '+(100*r.top.share).toFixed(1)+'%。':'期内没有计划收款。')+
    '<br>② 核实 '+r.actions.length+' 笔跟进项的实际日期与金额，再复算。负责人 __________　复核日 __________</p>'+
    '<small>按每天收盘净额测算，不含日内先付后收的缺口。逾期应收未计，逾期应付按首日付。金额含敏感信息，转发前请复核。Ctrl / ⌘ + P 可打印。</small></html>'
}

let current=null, applied='', showAll=false, loading=0
function error(msg) {
  $('notice').textContent=msg
  $('notice').hidden=false
  $('out').hidden=$('detail').hidden=true
  $('report').disabled=$('tasks').disabled=true
  current=null
}
function reset() {
  loading++
  for(const [id,val] of Object.entries(initial))$(id).value=val
  $('exclude').checked=false
  $('entry').value=applied=EXAMPLE
  $('hint').textContent='已应用虚构示例。'
  showAll=false
  render()
}
function list() {
  if(!current)return
  const items=current.r.actions
  $('taskTitle').textContent='需跟进的款项　'+items.length+' 笔'
  $('actions').innerHTML=items.length?table(['计划日 / 单号','对方 / 方向','金额（元）','经办人','压力情景日','核实原因'],items.slice(0,showAll?items.length:6).map(t=>tr([
    t.date+'<br><small>'+esc(t.ref)+'</small>',esc(t.name)+'<br><small>'+t.direction+'</small>',money(t.amount),esc(t.owner||'待指派'),t.stressDate||'未计入',esc(t.reason)]))):'暂无符合跟进规则的款项。'
  $('more').hidden=items.length<=6
  $('more').textContent=showAll?'收起清单':'查看全部 '+items.length+' 笔'
}
function render() {
  $('delay').disabled=$('exclude').checked
  try{
    if(applied!==$('entry').value)throw Error('草稿待应用。请先应用明细，再查看结果。')
    const params=Object.fromEntries(Object.keys(initial).map(k=>[k,$(k).value]))
    if($('exclude').checked)params.delay='0'
    const p={...params,rows:readTable(applied),exclude:$('exclude').checked}
    const r=CashWeek.forecast(p)
    p.reserve=Number(p.reserve.replaceAll(',',''))
    const defaults=['start','opening','reserve'].filter(k=>params[k]===initial[k])
    const b=r.base,s=r.stress,kind=applied.trim()===EXAMPLE.trim()?'虚构示例':defaults.length?'自填计划 · 部分起算条件仍与示例相同，请复核':'自填计划'
    current={r,p,kind}
    $('range').textContent=p.start+' 至 '+r.end+'　·　'+kind+'　·　'+p.rows.length+' 笔计划'
    $('sourceName').textContent=kind+' / '+p.rows.length+' 笔'
    $('notice').hidden=true
    $('out').hidden=$('detail').hidden=false
    $('report').disabled=false
    $('tasks').disabled=!r.actions.length
    $('cards').innerHTML=[['压力情景最低余额',money(s.min),s.minDate,s.gap?'bad':'good'],['最大储备缺口',money(s.gap),'储备线 '+money(p.reserve),s.gap?'bad':'good'],['压力情景期末余额',money(s.balance),'原计划 '+money(b.balance),'']].map(([name,n,note,cls])=>'<div><small>'+name+'</small><strong class="'+cls+'">'+n+'</strong><small>'+note+'</small></div>').join('')
    $('decision').className=s.gap?'warn':''
    $('decision').textContent=decision(s)+' 原计划最低 '+money(b.min)+'。'
    $('plot').innerHTML=chart(r,p.reserve)
    $('summary').textContent='逾期 '+r.overdue.length+' 笔，原定期外 '+r.outside.length+' 笔。'+(r.top?' 期内计划收款最多的是 '+r.top.name+'，共 '+money(r.top.amount)+'，占 '+(100*r.top.share).toFixed(1)+'%。':' 期内暂无计划收款。')
    $('weeks').innerHTML=breakdown(r,p.reserve,'weeks')
    $('days').innerHTML=breakdown(r,p.reserve,'days')
    list()
  }catch(e){error(e.message)}
}
$('import').onclick=()=>{$('source').open=true;$('entry').focus()}
$('choose').onclick=()=>$('file').click()
$('template').onclick=()=>save('cash-week-sample.csv','\uFEFF'+EXAMPLE,'text/csv')
function editing(){
  loading++
  $('hint').textContent='草稿有变更，应用前暂停导出。'
  error('明细尚未应用。请检查后点击「应用这份明细」。')
}
$('file').onchange=async()=>{
  const f=$('file').files[0]
  if(!f)return
  $('file').value=''
  const seq=++loading
  try {
    if(f.size>4000000)throw Error()
    const raw=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer())
    if(seq!==loading)return
    $('entry').value=raw
    editing()
  }catch{if(seq===loading)error('未能读取文件，请使用 UTF-8 CSV 或粘贴内容，文件不能超过 4 MB。')}
}
$('entry').oninput=editing
$('fresh').onclick=()=>{$('entry').value=headers.join(',')+'\n';editing();$('entry').focus()}
$('reset').onclick=reset
$('apply').onclick=()=>{
  loading++
  showAll=false
  if(applied.trim()===EXAMPLE.trim() && $('entry').value.trim()!==EXAMPLE.trim()){
    $('purchase').value='0'
    $('delay').value='0'
    $('exclude').checked=false
  }
  applied=$('entry').value
  render()
  $('hint').textContent=current?'已应用。请核对起算条件和模拟新增付款。':'应用失败，请检查下方提示。'
}
for(const k of [...Object.keys(initial),'exclude'])$(k).oninput=render
$('baseline').onclick=()=>{$('exclude').checked=false;$('delay').value='0';$('purchase').value='0';render()}
$('more').onclick=()=>{showAll=!showAll;list()}
$('report').onclick=()=>{
  if(!current)return
  const {p,r,kind}=current
  save('cash-week-'+p.start+'.html',reportHTML(p,r,kind),'text/html')
}
$('tasks').onclick=()=>{if(current)save('cash-week-tasks.csv',csvOutput(current.r.actions),'text/csv')}
reset()
