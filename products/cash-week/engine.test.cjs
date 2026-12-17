const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

require('./engine.js');
const { forecast } = globalThis.CashWeek;
const start = '2026-12-21', end = '2027-03-21';
const defaults = { start, opening: 100, reserve: 50, delay: 14, exclude: false,
  purchase: 0, purchaseDate: start, rows: [] };
const run = (rows = [], options = {}) => forecast({ ...defaults, rows, ...options });
const row = (ref, patch = {}) => ({
  date: start, direction: '收款', name: '甲方', amount: 10, status: '确定',
  owner: '小组', ref, note: '', ...patch
});
const pay = (ref, patch = {}) => row(ref, {direction: '付款', ...patch});

test('no flows: complete 13-week, 91-day calendar including both endpoints', () => {
  const report = run();
  assert.equal(report.end, end);
  assert.equal(report.top, null);
  assert.deepEqual(report.base, report.stress);
  assert.equal(report.base.weeks.length, 13);
  assert.equal(report.base.days.length, 91);
  assert.deepEqual(report.base.weeks[0], {
    start, end:'2026-12-27', income:0, expense:0, balance:100, min:100, minDate:start
  });
  assert.equal(report.base.weeks.at(-1).end, end);
  assert.equal(report.base.days.at(-1).date, end);
  assert.equal(report.base.minDate, start);
  assert.equal(report.base.firstBreach, '');
  assert.equal(report.base.gap, 0);
});

test('starts on any weekday, handles leap day without local daylight saving shifts', () => {
  const r = run([], {start: '2024-02-28'});
  assert.equal(r.base.days[1].date, '2024-02-29');
  assert.equal(r.base.days[11].date, '2024-03-10');
  assert.equal(r.base.weeks[1].start, '2024-03-06');
  assert.equal(r.end, '2024-05-28');
});

test('money is exact to cents, including numeric strings and quoted thousands', () => {
  const {base} = run([row('x',{amount:0.1}), row('y',{amount:'0.20'}), pay('p',{amount:'1,000.30'})],
    {opening:'1000.00', reserve:'0', delay:'14'});
  assert.equal(base.income, 0.3);
  assert.equal(base.expense, 1000.3);
  assert.equal(base.balance, 0);
  assert.equal(base.gap, 0);
  assert.equal(base.firstBreach, '');
});

test('a midweek trough below zero is not erased by a healthy Friday close', () => {
  const {base} = run([pay('a',{amount:160,date:'2026-12-22'}), row('b',{amount:300,date:'2026-12-25'})]);
  assert.deepEqual(base.weeks[0], {
    start, end:'2026-12-27', income:300, expense:160, balance:240, min:-60, minDate:'2026-12-22'
  });
  assert.equal(base.firstBreach, '2026-12-22');
  assert.equal(base.minDate, '2026-12-22');
  assert.equal(base.gap, 110);
  assert.equal(base.balance, 240);
});

test('day close nets both directions, equality at reserve is safe, earliest tie wins', () => {
  const report = run([pay(1,{amount:500}),row(2,{amount:450})]);
  assert.equal(report.base.min, 50);
  assert.equal(report.base.minDate, start);
  assert.equal(report.base.firstBreach, '');
  assert.equal(report.base.gap, 0);
  assert.equal(run([row(1,{amount:200})], {opening:-100}).base.min, 100);
});

test('opening can be negative and the worst deficit may follow the first breach', () => {
  const {base} = run([pay(1,{date:end,amount:6.99})],{opening:'-2.01'});
  assert.equal(base.firstBreach,start);
  assert.equal(base.minDate,end);
  assert.equal(base.min,-9);
  assert.equal(base.gap,59);
});

test('overdue receipts are absent and overdue bills hit both day-one balances', () => {
  const old = {date:'2026-12-12',status:'待确认'};
  const rows = [row('IN',old),pay('OUT',{...old,amount:'20.15'}),row('A',{date:'2026-12-19'})];
  const r = run(rows);
  assert.deepEqual(r.overdue, rows);
  assert.deepEqual(r.outside, []);
  assert.equal(r.top, null);
  for (const plan of [r.base,r.stress]) {
    assert.deepEqual(plan.days[0],{date:start, income:0, expense:20.15,balance:79.85});
    assert.equal(plan.income,0);
    assert.equal(plan.expense,20.15);
  }
  assert.deepEqual(r.actions.map(a=>a.ref),['OUT','IN','A']);
  assert.deepEqual(r.actions.map(a=>a.stressDate),[start,'','']);
});

test('delay applies only to uncertain receipts; uncertain bills remain payable', () => {
  const rows = [row('x',{status:'待确认'}),row('y'),pay('z',{status:'待确认'})];
  const r = run(rows);
  assert.equal(r.base.days[0].income,20);
  assert.equal(r.stress.days[0].income,10);
  assert.equal(r.stress.days[0].expense,10);
  assert.equal(r.stress.days[14].income,10);
  assert.equal(r.actions.find(a=>a.ref==='x').stressDate, '2027-01-04');
  assert.equal(r.actions.find(a=>a.ref==='z').stressDate,start);
  assert.equal(r.stress.balance,r.base.balance);
  assert.deepEqual(run(rows,{delay:0}).stress,r.base);
});

test('exclude wins over delay; only the stress case receives an extra purchase', () => {
  const r = run([row('A',{status:'待确认'}),pay('B',{status:'待确认'})],
    {exclude:true,delay:90,purchase:'100.15',purchaseDate:end});
  assert.equal(r.base.income,10);
  assert.equal(r.base.expense,10);
  assert.equal(r.stress.income,0);
  assert.equal(r.stress.expense,110.15);
  assert.equal(r.stress.days[90].expense,100.15);
  assert.equal(r.stress.balance,-10.15);
  assert.equal(r.stress.firstBreach,end);
  assert.equal(r.actions[0].stressDate,'');
  assert.match(r.actions[0].reason,/剔除/);
});

test('outside rows keep original values, receipts pushed outside the window are flagged', () => {
  const incoming = row('delayed',{date:end,status:'待确认',amount:'50.01'});
  const outside = [row('late',{date:'2027-03-22',amount:'2'}),pay('later',{date:'2027-03-23',status:'待确认'})];
  const r = run([incoming,...outside]);
  assert.deepEqual(r.outside,outside);
  assert.equal(r.base.income,50.01);
  assert.equal(r.stress.income,0);
  assert.equal(r.stress.expense,0);
  assert.equal(r.actions[0].stressDate,'2027-04-04');
  assert.match(r.actions[0].reason,/移出预测期/);
  assert.equal(r.actions.at(-1).ref,'later');
  assert.match(r.actions.at(-1).reason,/预测期外/);
  assert.equal(run([row(1,{status:'待确认'})],{delay:90}).stress.days[90].income,10);
});

test('top collects baseline receivables by trimmed counterparty, with exact denominator', () => {
  const r = run([row('1',{name:' A ',amount:'0.10'}),row('2',{name:'A',amount:0.2,status:'待确认'}),
    row('3',{name:'B',amount:0.2}),pay('4',{name:'B',amount:200}),
    row('5',{name:'B',date:'2026-12-20'}),row('6',{name:'B',date:'2027-03-22'})],{exclude:true});
  assert.deepEqual(r.top,{name:'A',amount:0.3,share:0.6});
  assert.equal(run([row('a',{name:'乙'}),row('b',{name:'甲'})]).top.name,'乙');
});

test('large actions include day 14 and exact 10 percent, not day 15 or below threshold', () => {
  const r = run([row('small',{amount:9}),row('edge',{date:'2027-01-03',amount:10}),
    row('late',{date:'2027-01-04',amount:81}),pay('pay',{amount:0.01})]);
  assert.deepEqual(r.actions.map(a=>a.ref),['pay','edge']);
  assert.match(r.actions[1].reason,/大额收款/);
});

test('reject duplicate references after trimming, keeping leading zeros distinct', () => {
  assert.throws(()=>run([row(' 001'),row('001 ')]),/第 3 行.*单号.*第 2 行/);
  assert.throws(()=>run([row(1),row('1')]),/单号/);
  assert.equal(run([row('001'),row('1')]).base.income,20);
});

test('reject malformed rows with a precise column and header-aware line number', () => {
  for (const [key,val,col] of [
    ['date','2026-02-29','日期'],['date','2026-12-32','日期'],['direction','退费','方向'],
    ['name','  ','对方'],['ref','','单号'],['status','不定','状态'],['owner',{},'经办人'],['note',true,'备注']
  ]) {
    assert.throws(()=>run([row('a'),row('b',{[key]:val})]),new RegExp('第 3 行.*'+col));
  }
  for (const amount of [0,-1,1.111,'1e2',true,null,'¥1','12,34.2','0.000','9'.repeat(50),NaN,Infinity])
    assert.throws(()=>run([row(1,{amount})]),/第 2 行.*金额/);
});

test('invalid calendar, configuration or unrepresentable aggregates cannot disappear', () => {
  for (const options of [
    {start:'2026-02-29'}, {start:'0000-01-01'}, {start:'9999-12-31'}, {reserve:-1},
    {opening:NaN}, {delay:91}, {delay:-1}, {delay:1.5}, {delay:false}, {exclude:'false'},
    {purchase:-1}, {purchase:5,purchaseDate:'2027-03-22'}, {purchase:2,purchaseDate:''}
  ]) assert.throws(()=>run([],options));
  assert.throws(()=>run([row(1,{amount:'9999999999999.99'})]),/精确金额/);
});

test('browser entry point works without module imports and leaves inputs untouched', () => {
  const box = {};
  vm.runInNewContext(readFileSync(join(__dirname,'engine.js'),'utf8'),box);
  const rows = Object.freeze([Object.freeze(row('R',{status:'待确认'}))]);
  const raw = Object.freeze({...defaults,rows});
  assert.equal(JSON.stringify(box.CashWeek.forecast(raw)), JSON.stringify(forecast(raw)));
  assert.equal(rows[0].date,start);
});
