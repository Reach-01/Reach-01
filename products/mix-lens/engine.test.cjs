const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
require('./engine.js')
const {analyze, move} = globalThis.MixLens
const row = (name, n0, k0, n1, k1) => ({name, n0, k0, n1, k1})
const source = [row('官网',800,80,200,24),row('活动',200,4,800,24)]
const reverse = data => data.map(d=>row(d.name,d.n1,d.k1,d.n0,d.k0))
const near = (actual, expected, tolerance=2e-15) =>
  assert.ok(Math.abs(actual-expected) <= tolerance, actual + ' ≠ ' + expected)

test('plain browser script works without a DOM, Node APIs or network',()=>{
  const sandbox = vm.createContext({})
  vm.runInContext(fs.readFileSync(path.join(__dirname,'engine.js'),'utf8'),sandbox)
  assert.equal(sandbox.MixLens.analyze(source).reversal,true)
  assert.ok(Object.isFrozen(sandbox.MixLens))
})

test('every channel improves while the combined rate falls',()=>{
  const result = analyze(source)
  assert.equal(result.reversal,true)
  assert.deepEqual([result.n0,result.n1,result.k0,result.k1],[1000,1000,84,48])
  near(result.r0,.084)
  near(result.r1,.048)
  near(result.delta,-.036)
  near(result.sameMix,.102)
  near(result.rateEffect,.015)
  near(result.mixEffect,-.051)
  near(result.rows[0].rateEffect,.010)
  near(result.rows[0].mixEffect,-.0264)
  near(result.rows[1].rateEffect,.005)
  near(result.rows[1].mixEffect,-.0246)
  const flip = analyze(reverse(source))
  assert.equal(flip.reversal,true)
  near(flip.sameMix,.036)
})

test('strict reversal excludes ties in a channel, an aggregate tie or matching trends',()=>{
  assert.equal(analyze([source[0],row('活动',200,4,800,16)]).reversal,false)
  assert.equal(analyze([source[0],row('活动',200,4,800,60)]).reversal,false)
  assert.equal(analyze([source[0]]).reversal,false)
  assert.equal(analyze([row('A',20,1,20,5),row('B',30,3,30,1)]).reversal,false)
})

test('unknown rate is null for the missing period, not zero',()=>{
  const data=[row('留存',90,45,50,25),row('退出',10,0,0,0),row('新增',0,0,50,10)]
  const result=analyze(data)
  assert.equal(result.reversal,false)
  assert.equal(result.sameMix,null)
  assert.equal(result.rows[1].r0,0)
  assert.equal(result.rows[1].r1,null)
  assert.equal(result.rows[2].r0,null)
  assert.equal(result.rows[2].r1,.2)
  assert.equal(result.rateEffect,0)
  near(result.mixEffect,-.1)
  near(result.rows[0].mixEffect,-.04)
  near(result.rows[1].mixEffect,.04)
  near(result.rows[2].mixEffect,-.1)
  near(analyze([data[0],data[2]]).sameMix,.5)
})

test('all channels replaced, no invented within-channel growth',()=>{
  const result=analyze([row('退出',4,1,0,0),row('新增',0,0,2,2)])
  assert.equal(result.reversal,false)
  assert.equal(result.rateEffect,0)
  assert.equal(result.mixEffect,.75)
  assert.equal(result.sameMix,null)
})

test('unchanged shares isolate rates, identical rates isolate mix',()=>{
  const rates=analyze([row('A',2,0,8,4),row('B',1,1,4,4)])
  assert.equal(rates.mixEffect,0)
  near(rates.rateEffect,rates.delta)
  near(rates.sameMix,rates.r1)
  const mix=analyze([row('A',2,0,7,0),row('B',3,3,1,1)])
  assert.equal(mix.rateEffect,0)
  near(mix.mixEffect,mix.delta)
  near(mix.sameMix,mix.r0)
})

test('input is immutable, trimmed decimal integers are parsed and all results serialize',()=>{
  const rows=Object.freeze([Object.freeze(row('  新增渠道  ',' 009 ','2',' 5',' 0 '))])
  const r=analyze(rows)
  assert.equal(r.rows[0].name,'新增渠道')
  assert.equal(r.n0,9)
  near(r.r0,2/9)
  assert.equal(r.sameMix,0)
  assert.deepEqual(JSON.parse(JSON.stringify(r)),r)
})

test('invalid row shape, missing fields, duplicate spelling and size limits are reported',()=>{
  for(const arg of [undefined,{},[],Array(201)])assert.throws(()=>analyze(arg),/200/)
  assert.throws(()=>analyze([source[0],,source[1]]),/第 3 行/)
  for(const name of [undefined,3,'','   '])assert.throws(()=>analyze([{...source[0],name}]),/第 2 行「渠道」/)
  for(const name of [' Direct ','direct','ＤＩＲＥＣＴ']){
    assert.throws(()=>analyze([row('DIRECT',4,0,4,0),row(name,5,0,5,1)]),/第 3 行「渠道」与第 2 行重复/)
  }
  assert.equal(analyze(Array.from({length:200},(_,i)=>row('渠道'+i,1,1,1,1))).rows.length,200)
})

test('rejects non-integer, absent or unsafe counts with row and column',()=>{
  for(const bad of [undefined,null,true,false,{},[],NaN,Infinity,-1,.1,2**53,'','\t','1,000','1.2','1e2','+1','0x10','9007199254740992']){
    assert.throws(()=>analyze([source[0],{...source[1],k1:bad}]),/第 3 行「本期成交人数」/)
  }
  assert.throws(()=>analyze([row('A',1,2,1,1)]),/上期成交人数.*上期人数/)
  assert.throws(()=>analyze([row('B',5,0,0,1)]),/本期成交人数.*本期人数/)
  assert.throws(()=>analyze([row('C',0,0,0,0)]),/同时为零/)
  assert.throws(()=>analyze([row('D',0,0,1,1)]),/上期人数.*合计/)
  assert.throws(()=>analyze([row('E',1,1,0,0)]),/本期人数.*合计/)
  assert.throws(()=>analyze([row('F',1,0,Number.MAX_SAFE_INTEGER,1),source[0]]),/第 3 行「本期人数」.*合计/)
})

test('nearly identical fractions keep their direction even at safe-integer limits',()=>{
  const m=Number.MAX_SAFE_INTEGER
  const r=analyze([row('A',m,m-1,m-1,m-2)])
  assert.equal(r.r0,r.r1)
  assert.ok(r.delta<0)
  assert.equal(r.rateEffect,r.delta)
  near(r.delta,-1/(m*(m-1)),1e-46)
})

test('forecast uses current rates and never rounds expected conversions to an integer',()=>{
  const a=analyze(source)
  const before=JSON.stringify(a)
  const p=move(a,1,0,'101')
  near(p.extra,9.09)
  near(p.newK,57.09,1e-13)
  near(p.newRate,.05709)
  assert.deepEqual(move(a,1,0,0),{extra:0,newK:48,newRate:.048})
  assert.deepEqual(move(a,0,1,200),{extra:-18,newK:30,newRate:.03})
  assert.equal(JSON.stringify(a),before)
  a.rows[1].r1=1
  assert.equal(move(a,1,0,100).extra,9)
})

test('scenario guards invalid indices, missing current samples and oversubscribed counts',()=>{
  const a=analyze([...source,row('退出',3,1,0,0)])
  for(const k of [-1,'',3,NaN])assert.throws(()=>move(a,k,0,12),/渠道/)
  assert.throws(()=>move(a,0,0,1),/不同渠道/)
  assert.throws(()=>move(a,2,0,0),/本期人数/)
  assert.throws(()=>move(a,1,2,2),/本期人数/)
  for(const val of [201,undefined,false,1.5,-1,'  '])assert.throws(()=>move(a,0,1,val),/转移人数/)
  assert.throws(()=>move(null,0,1,1),/渠道明细/)
})

test('1,000 deterministic random portfolios reconcile and invert under period swap',()=>{
  let seed=617813
  function int(upper){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    return Math.floor((seed/4294967296)*upper)
  }
  for(let t=0;t<1000;t++){
    const input=Array.from({length:2+int(18)},(_,i)=>{
      const n0=i>1&&!int(4)?0:1+int(100000)
      const n1=n0&&i>1&&!int(4)?0:1+int(100000)
      return row('渠道'+i,n0,int(n0+1),n1,int(n1+1))
    })
    const a=analyze(input),b=analyze(reverse(input))
    near(a.rows.reduce((acc,d)=>acc+d.w0,0),1)
    near(a.rows.reduce((acc,d)=>acc+d.w1,0),1)
    near(a.delta,a.r1-a.r0)
    near(a.rateEffect+a.mixEffect,a.delta)
    near(a.rows.reduce((acc,d)=>acc+d.effect,0),a.delta)
    near(a.rateEffect,-b.rateEffect)
    near(a.mixEffect,-b.mixEffect)
    const ref=(a.r0+a.r1)/2
    a.rows.forEach((d,i)=>{
      near(d.effect,d.w1*((d.r1??0)-ref)-d.w0*((d.r0??0)-ref))
      near(d.effect,-b.rows[i].effect)
    })
    const count=int(a.rows[0].n1+1)
    const p=move(a,0,1,count)
    const alternate=a.rows.reduce((acc,d,i)=>acc+(d.n1+(i===0?-count:i===1?count:0))*(d.r1??0),0)
    near(p.newRate,alternate/a.n1)
    near(p.newK/a.n1,p.newRate)
    assert.ok(p.newRate>=0&&p.newRate<=1)
  }
})
