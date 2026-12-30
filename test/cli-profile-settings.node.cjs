'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test');
const {isCliConfig,parseCodexModelCatalog,parseAgyModelCatalog,readCliCapability,verifyCliConfig}=require('../core/cli-profile-settings.cjs');
const {command}=require('../core/providers.cjs');
const now=12345678,age=120000;
const codex=(model='gpt-fixture',efforts=['low','medium','high'])=>({id:model,model,hidden:false,displayName:'Fixture',description:'Synthetic',defaultReasoningEffort:'medium',supportedReasoningEfforts:efforts.map(reasoningEffort=>({reasoningEffort,description:'Synthetic'}))});
const rec=catalog=>({...catalog,at:now,checked:now,failures:0});
const c={engine:'codex',model:'gpt-fixture',effort:'high'},a={engine:'agy',model:'gemini-4-neon-high',effort:'high'};
test('CLI settings are exact model/provider-bound data, not arbitrary flags',()=>{
 assert.equal(isCliConfig(c,'codex',c.model),true);assert.equal(isCliConfig(a,'agy',a.model),true);
 for(const x of [{...c,effort:'ultra'},{...c,effort:'high"'},{...c,model:'-c'},{...c,model:'abc/../../file'},{...c,engine:'claude'},{...c,options:{}},{...c,engine:'agy'},{...a,effort:'low'},Object.defineProperty({...c},'hidden',{value:true})])assert.equal(isCliConfig(x,x.engine,x.model),false);
 assert.equal(isCliConfig(c,'agy',c.model),false);assert.equal(isCliConfig(c,'codex','gpt-other'),false);
});
test('Codex model/list retains only explicit unique supported efforts and default',()=>{
 const good=codex(),hidden={...codex('gpt-hidden'),hidden:true},duplicate=codex('gpt-duplicate'),broken={...codex('gpt-broken'),defaultReasoningEffort:'max'},unknown=codex('gpt-unknown',['ultra','medium']),bad=codex('gpt-malformed',['low','low','medium']);
 const catalog=parseCodexModelCatalog([good,hidden,duplicate,{...duplicate,hidden:true},broken,unknown,bad,{id:'gpt-id-only',hidden:false}]);
 assert.deepEqual(catalog.modelEfforts,[{model:c.model,source:'codex_model_list',efforts:['low','medium','high'],defaultEffort:'medium'}]);
 assert.ok(catalog.models.includes('gpt-id-only'));assert.ok(!catalog.models.includes('gpt-hidden'));
 const cap=readCliCapability(rec(catalog),'codex',c.model,now,age);
 assert.deepEqual(cap,{engine:'codex',model:c.model,source:'codex_model_list',efforts:['low','medium','high'],defaultEffort:'medium',choices:['low','medium','high'].map(effort=>({model:c.model,effort})),observedAt:now});
 assert.equal(verifyCliConfig(c,rec(catalog),now,age),true);assert.throws(()=>verifyCliConfig({...c,effort:'xhigh'},rec(catalog),now,age));
});
test('Codex max and focused require explicit model-list evidence; never infer or enable ultra',()=>{
 const r=rec(parseCodexModelCatalog([codex(c.model,['medium','max','focused']),codex('gpt-other')]));
 for(const effort of ['max','focused']){assert.equal(verifyCliConfig({...c,effort},r,now,age),true);assert.throws(()=>verifyCliConfig({...c,model:'gpt-other',effort},r,now,age));}
 assert.throws(()=>verifyCliConfig({...c,effort:'ultra'},r,now,age));
 const x={...r};Object.defineProperty(x,'error',{enumerable:true,get(){throw Error('must not read accessor')}});assert.equal(readCliCapability(x,'codex',c.model,now,age),null);
});
test('Agy documented model table requires slug + display agreement, no guessed variants',()=>{
 const catalog=parseAgyModelCatalog('gemini-4-neon-xhigh           Gemini Neon (XHigh)\ngemini-4-neon-high            Gemini Neon (High)\ngemini-4-neon-medium Gemini Neon (Medium)\ngemini-pro-orchestrator Orchestrator (Carbon)\ngemini-4-carbon-high Gemini Carbon (Medium)\ngemini-helium-high Gemini Helium\ngemini-helium-low Gemini Helium (Low)\ngemini-helium-low Gemini Helium (Low)\ngemini-no-effort\n');
 assert.equal(catalog.modelEfforts.length,3);assert.ok(catalog.models.includes('gemini-pro-orchestrator'));
 const r=rec(catalog),cap=readCliCapability(r,'agy',a.model,now,age);
 assert.equal(cap.source,'agy_model_variant');assert.deepEqual(cap.efforts,['high']);assert.equal(cap.defaultEffort,'high');
 assert.deepEqual(cap.choices,[{model:'gemini-4-neon-medium',effort:'medium'},{model:'gemini-4-neon-high',effort:'high'},{model:'gemini-4-neon-xhigh',effort:'xhigh'}]);
 assert.equal(verifyCliConfig(a,r,now,age),true);assert.throws(()=>verifyCliConfig({...a,model:'gemini-4-neon-low',effort:'low'},r,now,age));
 for(const model of ['gemini-pro-orchestrator','gemini-4-carbon-high','gemini-helium-high','gemini-helium-low','gemini-no-effort'])assert.equal(readCliCapability(r,'agy',model,now,age),null);
});
test('stale failed or malformed cache never enables explicit effort',()=>{
 const r=rec(parseCodexModelCatalog([codex()]));
 for(const x of [{...r,at:now-age-1},{...r,at:now+1},{...r,error:'failure'},{...r,failures:1},{...r,checked:now+1},{...r,models:[]},{...r,models:[c.model,c.model]},{...r,modelEfforts:[...r.modelEfforts,...r.modelEfforts]},{...r,modelEfforts:[{...r.modelEfforts[0],source:'agy_model_variant'}]},{...r,modelEfforts:[{...r.modelEfforts[0],extra:'bad'}]},{...r,modelEfforts:[{...r.modelEfforts[0],efforts:['high','high']}]},{...r,modelEfforts:[{...r.modelEfforts[0],defaultEffort:'xhigh'}]}]){
  assert.equal(readCliCapability(x,'codex',c.model,now,age),null);assert.throws(()=>verifyCliConfig(c,x,now,age));
 }
 assert.equal(readCliCapability(r,'codex',c.model,now+age,age).observedAt,now);assert.equal(readCliCapability(r,'agy',c.model,now,age),null);
});
test('command exact settings for selected group only; no fallback or permission change',()=>{
 const task=x=>({agent:x.engine,model:x.model,groupOrigin:{engine:x.engine,model:x.model},groupCliConfig:x});
 const old=command({agent:'codex',model:c.model},'fixture');const cmd=command(task(c),'fixture');
 assert.equal(cmd.input,'fixture');assert.ok(cmd.args.includes('model_reasoning_effort="high"'));assert.deepEqual(cmd.args.filter((v,i)=>v==='--model'||cmd.args[i-1]==='--model'),['--model',c.model]);assert.ok(cmd.args.includes('workspace-write'));assert.ok(cmd.args.includes('forced_login_method="chatgpt"'));assert.deepEqual(cmd.args.filter((v,i)=>v!=='model_reasoning_effort="high"'&&cmd.args[i+1]!=='model_reasoning_effort="high"'),old.args);
 const agy=command(task(a),'fixture');assert.deepEqual(agy,command({agent:'agy',model:a.model},'fixture'));assert.equal(agy.args.includes('--effort'),false);
 for(const x of [{...task(c),session:'synthetic-existing-session'},{...task(c),groupOrigin:undefined},{...task(c),model:'gpt-other'},{...task(c),groupCliConfig:{...c,effort:'high"'}},{...task(c),groupCliConfig:{...c,engine:'agy'}},{...task(a),groupCliConfig:{...a,effort:'medium'}},{agent:'claude'},{agent:'unknown'}])assert.throws(()=>command(x,'fixture'));
});
