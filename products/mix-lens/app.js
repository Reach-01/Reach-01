'use strict'
const $=id=>document.getElementById(id)
const keys=['name','n0','k0','n1','k1'], header=['渠道','上期人数','上期成交人数','本期人数','本期成交人数']
const colors=['#188674','#4a76bf','#e5aa53','#a8759d','#346076','#86beb0','#9c604b','#9baaba']
const clean=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
const num=x=>Number(x).toLocaleString('zh-CN',{maximumFractionDigits:2})
const rate=x=>x===null?'—':num(100*x)+'%'
function signed(n){
  if(Math.abs(n)<1e-11)return '0'
  return (n>0?'+':'−')+(Math.abs(n)<0.005?'<0.01':num(Math.abs(n)))
}
const pp=x=>signed(100*x)
const tone=x=>Math.abs(x)<1e-13?'':x<0?'neg':'pos'
let active=null,loading=0
function download(name,text,mime){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([text],{type:mime+';charset=utf-8'}))
  a.download=name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
function parse(text){
  if(text.length>180000)throw Error('数据过长，请控制在 18 万字符内。')
  const src=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')
  const delimiter=src.split('\n',1)[0].includes('\t')?'\t':','
  const result=Papa.parse(src,{delimiter,skipEmptyLines:true,header:false,download:false,worker:false})
  if(result.errors.length)throw Error('请检查 CSV 引号和分隔符。')
  const cols=(result.data.shift()||[]).map(x=>x.trim())
  if(cols.length!==5||!header.every(key=>cols.includes(key)))throw Error('请保留以下五列　'+header.join('、'))
  return result.data.map((line,i)=>{
    if(line.length!==5)throw Error('第 '+(i+2)+' 行须有五列，人数不加千位逗号。')
    const r=Object.fromEntries(keys.map((k,j)=>[k,line[cols.indexOf(header[j])].trim()]))
    if(r.name.length>60)throw Error('第 '+(i+2)+' 行渠道名称请限制在 60 字内。')
    return r
  })
}
function csv(d){
  const dec=x=>x===null?'':Number((x*100).toFixed(8))
  const rows=d.rows.map(t=>[/^[\s\u0000-\u001f]*[=+\-@＝＋－＠]/u.test(t.name)?"'"+t.name:t.name,t.n0,t.k0,t.n1,t.k1,...[t.r0,t.r1,t.w0,t.w1,t.rateEffect,t.mixEffect,t.effect].map(dec)])
  const cols=header.concat('上期成交率(%)','本期成交率(%)','上期占比(%)','本期占比(%)','表现贡献(百分点)','结构贡献(百分点)','合计贡献(百分点)')
  return '\uFEFF'+Papa.unparse([cols,...rows],{quotes:true,newline:'\r\n'})
}
function headline(d){
  if(d.reversal)return d.delta<0?'每个渠道的成交率都提高了，整体却在下降':'每个渠道的成交率都下降了，整体却在提高'
  if(!d.delta)return '整体成交率持平，仍需核对各渠道变化'
  if(Math.abs(d.rateEffect)<1e-13&&Math.abs(d.mixEffect)<1e-13)return '整体变化很小，请查看明细'
  const dominant=Math.abs(d.rateEffect)>Math.abs(d.mixEffect)?'渠道表现':'客群结构'
  return '整体成交率'+(d.delta>0?'上升':'下降')+'，'+dominant+'的贡献'+(Math.abs(Math.abs(d.rateEffect)-Math.abs(d.mixEffect))<1e-13?'与另一项相当':'更大')
}
function summary(d){
  return '上期 '+num(d.n0)+' 人中有 '+num(d.k0)+' 人成交，本期 '+num(d.n1)+' 人中有 '+num(d.k1)+' 人成交。整体从 '+rate(d.r0)+' 变为 '+rate(d.r1)+'，变化 '+pp(d.delta)+' 个百分点。'
}
const fixed=d=>d.sameMix===null?'有渠道本期退出，缺少其成交率，无法按上期占比试算。':'如果保持上期的客群占比，按本期各渠道的成交率试算，整体会是 '+rate(d.sameMix)+'。'
function brief(d,label){
  const row=(k,v)=>'<div><span>'+k+'</span><strong>'+v+'</strong></div>'
  const counts=d.rows.filter(t=>!t.n0||!t.n1).length
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MixLens · 转化率复盘</title>'+
    '<style>body{font:16px/1.7 system-ui,sans-serif;color:#143443;max-width:780px;margin:35px auto;width:90%}header{color:#047261;border-bottom:2px solid;padding-bottom:15px}h1{font-size:26px;line-height:1.4}div{display:flex;flex-wrap:wrap;justify-content:space-between;border-top:1px solid #ceddde;padding:10px 0}b{color:#027566}small{color:#486070}@page{size:A4;margin:17mm}@media print{body{margin:0;width:100%;font-size:14px}}</style></head><body>'+
    '<header>REACH STUDIO　/　MixLens　·　'+label+'</header><h1>'+headline(d)+'</h1><p>'+summary(d)+'</p>'+
    row('渠道表现的贡献',pp(d.rateEffect)+' 个百分点')+row('客群结构的贡献',pp(d.mixEffect)+' 个百分点')+row('整体变化',pp(d.delta)+' 个百分点')+
    '<p><b>'+fixed(d)+'</b></p><h3>复盘会上要确认</h3><p>共 '+d.rows.length+' 个渠道，其中 '+counts+' 个为新增或退出。两期是否按同样的口径去重、分配归属、留足成交观察期？下次用哪组同类客群验证？</p><p>负责人 __________　复核日 __________</p>'+
    '<small>渠道表现按两期平均人数占比加权。结构贡献按渠道相对平均水平及占比变化计算，含新增和退出。仅为算术拆解。简报不含渠道名和调配假设，金额之外的业务数字亦可能敏感。打印或转发前请复核。</small></body></html>'
}
function distribution(d){
  const parts=[...d.rows].sort((a,b)=>b.w1+b.w0-a.w1-a.w0)
  if(parts.length>8){
    const tail=parts.splice(7)
    parts.push({name:'其余 '+tail.length+' 个渠道',w0:tail.reduce((s,r)=>s+r.w0,0),w1:tail.reduce((s,r)=>s+r.w1,0)})
  }
  $('shares').innerHTML=[0,1].map(j=>'<div class="mix"><div class="row"><b>'+(j?'本期':'上期')+'</b><small>'+num(d['n'+j])+' 人</small></div><div class="strip">'+parts.map((r,i)=>'<i style="width:'+100*r['w'+j]+'%;background:'+colors[i]+'" title="'+clean(r.name)+' '+rate(r['w'+j])+'"></i>').join('')+'</div></div>').join('')+
    '<div class="key">'+parts.map((r,i)=>'<span><i style="background:'+colors[i]+'"></i>'+clean(r.name)+'　'+rate(r.w0)+' → '+rate(r.w1)+'</span>').join('')+'</div>'
  $('weightNote').textContent=fixed(d)
}
function details(d){
  const note=n=>'<td class="'+tone(n)+'">'+pp(n)+'</td>'
  const cols=['渠道','上期成交 / 人数','本期成交 / 人数','上期成交率','本期成交率','表现贡献','结构贡献','合计影响']
  const rows=[...d.rows].sort((a,b)=>Math.abs(b.effect)-Math.abs(a.effect))
  $('table').innerHTML='<table><thead><tr>'+cols.map(v=>'<th>'+v+'</th>').join('')+'</tr></thead><tbody>'+rows.map(t=>'<tr><td>'+clean(t.name)+(t.n0?t.n1?'':' · 退出':' · 新增')+'</td><td>'+num(t.k0)+' / '+num(t.n0)+'</td><td>'+num(t.k1)+' / '+num(t.n1)+'</td><td>'+rate(t.r0)+'</td><td>'+rate(t.r1)+'</td>'+note(t.rateEffect)+note(t.mixEffect)+note(t.effect)+'</tr>').join('')+'</tbody></table>'
  $('foot').textContent='核对合计　'+pp(d.rateEffect)+'（表现）与 '+pp(d.mixEffect)+'（结构）合计 '+pp(d.delta)+' 个百分点。展示值有舍入。'
}

function simulate(){
  if(!active)return
  const d=active.d
  try{
    const s=MixLens.move(d,$('from').value,$('to').value,$('count').value)
    $('sim').innerHTML='<strong>预计成交 '+signed(s.extra)+' 人</strong><br>按本期总人数试算，约 '+num(s.newK)+' 人成交，整体成交率 '+rate(s.newRate)+'。'
  }catch(e){$('sim').textContent=e.message}
}
function configure(d){
  const valid=d.rows.map((r,i)=>({...r,i})).filter(r=>r.n1).sort((a,b)=>a.r1-b.r1)
  $('scenario').hidden=valid.length<2
  if(valid.length<2){
    $('sim').textContent='本期至少需要两个有访客的渠道才能试算。'
    return
  }
  const options=valid.map(r=>'<option value="'+r.i+'">'+clean(r.name)+'</option>').join('')
  $('from').innerHTML=$('to').innerHTML=options
  $('from').value=String(valid[0].i)
  $('to').value=String(valid.at(-1).i)
  $('count').value=String(Math.min(100,valid[0].n1))
  simulate()
}
function block(message){
  active=null
  $('error').hidden=false
  $('error').textContent=message
  $('report').hidden=true
  $('brief').disabled=$('csv').disabled=true
  $('kind').textContent='待核对'
}
function apply(){
  loading++
  try{
    const text=$('entry').value
    const rows=parse(text)
    const d=MixLens.analyze(rows)
    const label=text.trim()===demoCSV.trim()?'虚构样例':'自填明细'
    active={d,label}
    $('error').hidden=true
    $('brief').disabled=$('csv').disabled=false
    $('report').hidden=false
    $('kind').textContent=label
    $('title').textContent=headline(d)
    $('desc').textContent=summary(d)
    $('kpis').innerHTML=[['上期成交率',rate(d.r0),''],['本期成交率',rate(d.r1),''],['渠道表现 · 百分点',pp(d.rateEffect),tone(d.rateEffect)],['客群结构 · 百分点',pp(d.mixEffect),tone(d.mixEffect)]].map(([k,v,c])=>'<div><span>'+k+'</span><b class="'+c+'">'+v+'</b></div>').join('')
    distribution(d)
    details(d)
    configure(d)
  }catch(e){block(e.message)}
}
function mark(){
  loading++
  block('草稿已更改，请点击「应用这份明细」重新计算。')
}
$('import').onclick=()=>{$('source').open=true;$('entry').focus()}
$('entry').oninput=mark
$('choose').onclick=()=>$('file').click()
$('file').onchange=async()=>{
  const f=$('file').files[0]
  if(!f)return
  $('file').value=''
  const seq=++loading
  block('正在读取明细…')
  try{
    if(f.size>480000)throw Error()
    const raw=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer())
    if(seq!==loading)return
    $('entry').value=raw
    mark()
  }catch{if(seq===loading)block('请使用小于 480 KB 的 UTF-8 CSV，或复制 Excel 中含表头的区域。')}
}
$('template').onclick=()=>download('mix-lens-sample.csv','\uFEFF'+demoCSV,'text/csv')
$('apply').onclick=apply
$('reset').onclick=()=>{$('entry').value=demoCSV;apply()}
$('from').onchange=$('to').onchange=$('count').oninput=simulate
$('csv').onclick=()=>{if(active)download('mix-lens-breakdown.csv',csv(active.d),'text/csv')}
$('brief').onclick=()=>{if(active)download('mix-lens-brief.html',brief(active.d,active.label),'text/html')}
$('reset').onclick()
