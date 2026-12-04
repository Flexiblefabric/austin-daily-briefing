'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ctx = vm.createContext({Intl});
vm.runInContext(fs.readFileSync('apps-script/SelectionEvidenceContract.gs','utf8'),ctx);
vm.runInContext(fs.readFileSync('scripts/daily_selection_preflight.js','utf8'),ctx);
const prefix='ADB-SELECTION-NOTE-1 ';
const suffix=' Awaiting Resend dispatcher delivery.';
const make=()=>{const b=JSON.parse(fs.readFileSync('docs/selection-notes-example.json','utf8'));b.rows.forEach(r=>r.notes+=suffix);return b};
const mutate=(b,fn)=>{const r=b.rows[0],n=JSON.parse(r.notes.slice(prefix.length,-suffix.length));fn(n,b,r);r.notes=prefix+JSON.stringify(n)+suffix;return b};
const empty=(n,b,r)=>{const c=JSON.parse(JSON.stringify(n.candidate));c.lane='top';c.key='shared';c.topic='shared';delete c.fit;c.scores=[15,15,15,10,8,8,8];c.total=c.scores.reduce((a,v)=>a+v,0);c.score_reasons=Array(7).fill('Synthetic source establishes a concrete civic decision.');n.candidate=c;n.context.top.ranked=[c];n.context.top.slots=1;n.context.mfy.ranked=[];n.context.mfy.slots=0;r.section='Featured Top Story';r.key='shared'};
const cases=[
['valid live envelope',()=>make(),true],
['missing MFY search',()=>mutate(make(),n=>delete n.context.mfy_search),false],
['unread source',()=>mutate(make(),n=>n.context.mfy_search.checks[0].source.access='unread'),false],
['future source',()=>mutate(make(),n=>n.context.mfy_search.checks[0].source.accessed_at='2026-10-07T09:00:00-05:00'),false],
['unknown interest',()=>mutate(make(),n=>n.context.mfy_search.checks[0].interest_ids=['MISSING']),false],
['empty finding',()=>mutate(make(),n=>n.context.mfy_search.checks[0].finding=''),false],
['missing coverage',()=>mutate(make(),n=>n.context.mfy_search.checks=[]),false],
['valid researched empty pool',()=>mutate(make(),empty),true],
['incomplete enabled coverage',()=>mutate(make(),(n,b,r)=>{empty(n,b,r);b.profiles.SYNTHETIC.preferences.SECOND='High'}),false],
['valid complete empty pool',()=>mutate(make(),(n,b,r)=>{empty(n,b,r);b.profiles.SYNTHETIC.preferences.SECOND='High';n.context.mfy_search.checks[0].interest_ids.push('SECOND')}),true],
['all Off',()=>mutate(make(),(n,b,r)=>{empty(n,b,r);b.profiles.SYNTHETIC.preferences.TEST_INTEREST='Off';n.context.mfy_search.checks=[]}),true],
['zero slots with eligible candidate',()=>mutate(make(),(n,b,r)=>{const m=JSON.parse(JSON.stringify(n.context.mfy.ranked));empty(n,b,r);n.context.mfy.ranked=m}),false],
['missing suffix',()=>{const b=make();b.rows[0].notes=b.rows[0].notes.slice(0,-suffix.length);return b},false],
['duplicate suffix',()=>{const b=make();b.rows[0].notes+=suffix;return b},false],
['bad scores',()=>mutate(make(),n=>n.candidate.total=99),false],
['unrecognized preference',()=>mutate(make(),(n,b)=>b.profiles.SYNTHETIC.preferences.SECOND='Maybe'),false],
['Off research evidence',()=>mutate(make(),(n,b)=>{b.profiles.SYNTHETIC.preferences.SECOND='Off';n.context.mfy_search.checks[0].interest_ids.push('SECOND')}),false],
['missing history',()=>{const b=make();b.history_complete=false;return b},false]
];
for(const [name,build,valid] of cases) test(name,()=>{
  if(valid) assert.equal(ctx.adbValidateDailySelectionPreflightV1(build()).contract,'ADB-DAILY-SELECTION-PREFLIGHT-0.1');
  else assert.throws(()=>ctx.adbValidateDailySelectionPreflightV1(build()));
});

test('strict daily JS agrees with Python CLI on synthetic editorial evidence',()=>{
  const cp=require('node:child_process'), os=require('node:os'), path=require('node:path');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'adb-selection-parity-'));
  try {
    for(const [name,build,expected] of cases) {
      // The pending-envelope wrapper intentionally enforces an additional
      // live transport boundary; Python also accepts legacy JSON-only notes.
      if(name.includes('suffix')) continue;
      const file=path.join(dir,'synthetic.json');
      fs.writeFileSync(file,JSON.stringify(build()),{encoding:'utf8',mode:0o600});
      const result=cp.spawnSync('python',['scripts/validate_selection_notes.py',file],{encoding:'utf8'});
      if(result.error) throw result.error;
      assert.ok(result.status===0||result.status===1, 'Python CLI failed to execute');
      assert.equal(result.status===0,expected,'Python CLI: '+name);
    }
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
