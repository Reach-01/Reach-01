'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const workflow = JSON.parse(fs.readFileSync(path.join(__dirname,'request-review.json'),'utf8'));
const {nodes,connections} = workflow;

// Run only this repository's reviewed snippets. This helper is not an n8n runtime.
function execute(index, items) {
  const js = nodes[index].parameters.jsCode;
  const script = new vm.Script('(function(){\n'+js+'\n})()', {filename:nodes[index].name+'.js'});
  const output = script.runInNewContext({ $input:{all:()=>structuredClone(items)} }, {timeout:1500});
  assert.ok(Array.isArray(output));
  for (const item of output) assert.ok(item.json && typeof item.json==='object' && !Array.isArray(item.json));
  return structuredClone(output);
}
function route(...raw) { return execute(2,raw.map(json=>({json}))); }
function report(items) { return execute(3,items)[0].json; }
const row = {id:'IT-001',team:'样例组',category:'设备故障',impact:'个人',reason:'显示器闪烁'};

test('one manual trigger, three built-in Code nodes and a complete single path', () => {
  assert.equal(workflow.active,false);
  assert.equal(workflow.settings.executionOrder,'v1');
  assert.deepEqual(nodes.map(n=>n.type),['n8n-nodes-base.manualTrigger',...Array(3).fill('n8n-nodes-base.code')]);
  assert.deepEqual(nodes.map(n=>n.typeVersion),[1,2,2,2]);
  assert.equal(new Set(nodes.map(n=>n.name)).size,4);
  assert.equal(new Set(nodes.map(n=>n.id)).size,4);
  assert.deepEqual(Object.keys(connections).sort(),nodes.slice(0,3).map(n=>n.name).sort());
  for (const [i,node] of nodes.entries()) {
    assert.equal(node.position.length,2);
    assert.ok(node.position.every(Number.isFinite));
    if (i!==3) assert.deepEqual(connections[node.name],{main:[[{node:nodes[i+1].name,type:'main',index:0}]]});
    if (i) {
      assert.equal(node.parameters.mode,'runOnceForAllItems');
      assert.equal(node.parameters.language,'javaScript');
      assert.doesNotMatch(node.parameters.jsCode,/\b(?:fetch|require|import|process|XMLHttpRequest|WebSocket)\b|\$env|https?:\/\//);
    }
    assert.ok(!('credentials' in node));
  }
  assert.deepEqual(workflow.pinData,{});
});

test('demo data runs end to end, including item provenance and accounting', () => {
  const input = execute(1,[{json:{}}]);
  const routed = execute(2,input);
  const out = execute(3,routed);
  assert.equal(input.length,10);
  assert.equal(routed.length,input.length);
  assert.equal(out.length,1);
  assert.deepEqual(routed.map(i=>i.pairedItem.item),input.map((_,i)=>i));
  assert.deepEqual(out[0].pairedItem,input.map((_,item)=>({item})));
  const r=out[0].json;
  assert.deepEqual(r.按状态统计.map(t=>[t.状态,t.记录数,t.高优先级]),[
    ['重复待核',2,1],['退回补充',3,1],['人工审批',3,1],['服务台跟进',2,1]]);
  assert.equal(r.分流清单.length,10);
  assert.equal(r.高优先级清单.length,4);
  assert.deepEqual(r.重复单号,['IT-108']);
  assert.match(r.周会摘要,/未通知、未批准、未执行/);
});

test('duplicate groups quarantine every copy, even an incomplete one', () => {
  const r=report(route(row,{...row,id:' it-001 ',reason:''},{...row,id:'It-001',impact:'公司'}));
  assert.equal(r.重复单号.length,1);
  assert.equal(r.按状态统计[0].记录数,3);
  assert.equal(r.高优先级清单.length,1);
  assert.match(r.分流清单[1].分流依据,/缺申请理由/);
  assert.ok(r.分流清单.every(x=>x.状态==='重复待核'));
});

test('missing and malformed IDs never merge, leading zeros are preserved', () => {
  const r=report(route(...['',' ',null,'?','IT-1','IT-01'].map(id=>({...row,id}))));
  assert.deepEqual(r.重复单号,[]);
  assert.equal(r.按状态统计[1].记录数,4);
  assert.equal(new Set(r.分流清单.map(x=>x.单号)).size,6);
});

test('bad category, team, reason and unknown impact stay out of normal processing', () => {
  for(const patch of [{category:'新增类型'},{team:5},{reason:'   '},{impact:'自定'}]) {
    const r=report(route({...row,...patch}));
    assert.equal(r.分流清单[0].状态,'退回补充');
    if (patch.impact) assert.equal(r.分流清单[0].优先级,'待确认');
  }
});

test('a high priority flag and untrusted upstream fields never bypass approval', () => {
  for(const category of ['软件采购','权限变更','账号恢复']) {
    const [item]=route({...row,category,impact:'公司',status:'已批准',approved:true});
    assert.equal(item.json.状态,'人工审批');
    assert.equal(item.json.优先级,'高');
    assert.ok(!('approved' in item.json));
  }
});

test('the digest omits raw free text, highlights five entries, retains all details', () => {
  const input=Array.from({length:7},(_,i)=>({...row,id:'R-'+i,team:'不应出现在报告',reason:'虚构隐私文本',impact:'团队'}));
  const r=report(route(...input));
  assert.doesNotMatch(JSON.stringify(r),/虚构隐私文本|不应出现在报告/);
  assert.equal(r.高优先级清单.length,7);
  assert.equal(r.周会摘要.split('\n').filter(s=>s.startsWith('· 第')).length,5);
  assert.match(r.周会摘要,/其余 2 条/);
});

test('the summary function handles zero rows and fails on unknown route names', () => {
  assert.equal(report([]).分流清单.length,0);
  assert.throws(()=>report([{json:{状态:'未定义'}}]),/未定义的分流状态/);
});
