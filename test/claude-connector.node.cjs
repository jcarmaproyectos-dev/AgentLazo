'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {resolveClaude,parseStatus,safeEnvironment,invokeStatus,createClaudeConnector}=require('../core/claude-connector.cjs');
const fixed=status=>({status,quota:'unknown',executionEnabled:false});
const resolved=(fingerprint='fixture-a')=>({status:'detected',executable:path.resolve('fixture-claude'),fingerprint});
function fixture(t){const base=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'agentlazo-claude-fixture-'));t.after(()=>{if(fs.realpathSync.native(base)===base&&path.basename(base).startsWith('agentlazo-claude-fixture-'))fs.rmSync(base,{recursive:true,force:true})});return base;}
function nativeBytes(){const b=Buffer.alloc(128);if(process.platform==='win32'){b.write('MZ');b.writeUInt32LE(64,60);b.write('PE\0\0',64);}else if(process.platform==='linux'){b.writeUInt32BE(0x7f454c46);}else b.writeUInt32BE(0xfeedfacf);return b;}
test('native default user install is detected through file metadata; missing and script/shim layouts fail closed',t=>{
 const home=fixture(t),bin=path.join(home,'.local','bin'),name=process.platform==='win32'?'claude.exe':'claude';fs.mkdirSync(bin,{recursive:true});
 assert.equal(resolveClaude({home,environment:{PATH:''}}).status,'not_found');
 const file=path.join(bin,name);fs.writeFileSync(file,'#!/bin/sh\nexit 0\n',{mode:0o700});
 assert.equal(resolveClaude({home,environment:{PATH:''}}).status,'unsupported');
 fs.writeFileSync(file,nativeBytes(),{mode:0o700});
 const d=resolveClaude({home,environment:{PATH:''}});assert.equal(d.status,'detected');assert.equal(d.executable,file);
 const a=resolveClaude({home,environment:{PATH:''},fingerprint:true});fs.writeFileSync(file,Buffer.concat([nativeBytes(),Buffer.from('changed')]),{mode:0o700});
 assert.notEqual(a.fingerprint,resolveClaude({home,environment:{PATH:''},fingerprint:true}).fingerprint);
});
test('native-looking arbitrary absolute or relative PATH candidates never become executable connection permits',t=>{
 const home=fixture(t),dir=path.join(home,'project','bin');fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,process.platform==='win32'?'claude.exe':'claude'),nativeBytes(),{mode:0o700});
 const result=resolveClaude({home,environment:{PATH:dir}});assert.equal(result.status,'unsupported');assert.equal(result.executable,undefined);
 assert.equal(resolveClaude({home,environment:{PATH:'.'}}).status,'not_found');
 assert.equal(resolveClaude({home,platform:'freebsd',environment:{PATH:dir}}).status,'unsupported');
});
test('POSIX official launcher symlink only points into canonical version store', {skip:process.platform==='win32'},t=>{
 const home=fixture(t),bin=path.join(home,'.local','bin'),versions=path.join(home,'.local','share','claude','versions');fs.mkdirSync(bin,{recursive:true});fs.mkdirSync(versions,{recursive:true});
 const target=path.join(versions,'2.1.318'),foreign=path.join(home,'foreign');fs.writeFileSync(target,nativeBytes(),{mode:0o700});fs.writeFileSync(foreign,nativeBytes(),{mode:0o700});
 const launch=path.join(bin,'claude');fs.symlinkSync(foreign,launch);assert.equal(resolveClaude({home,environment:{}}).status,'unsupported');fs.unlinkSync(launch);fs.symlinkSync(target,launch);assert.equal(resolveClaude({home,environment:{}}).executable,target);
});
test('status requires documented exit code, literal login boolean and known auth method; raw identity never returned',()=>{
 for(const authMethod of ['claude.ai','oauth_token','api_key','api_key_helper','third_party'])assert.deepEqual(parseStatus({code:0,stdout:JSON.stringify({loggedIn:true,authMethod,email:'person@fixture.invalid',subscriptionType:'private',token:'secret'})}),fixed('authenticated'));
 assert.deepEqual(parseStatus({code:1,stdout:'{"loggedIn":false,"authMethod":"none"}'}),fixed('not_authenticated'));
 for(const result of [{code:0,stdout:'{"loggedIn":false,"authMethod":"none"}'},{code:1,stdout:'{"loggedIn":true,"authMethod":"claude.ai"}'},{code:0,stdout:'{"loggedIn":true,"authMethod":"none"}'},{code:0,stdout:'{"loggedIn":true,"authMethod":"unexpected"}'},{code:0,stdout:'{"authMethod":"claude.ai"}'},{code:2,stdout:'{"loggedIn":true,"authMethod":"claude.ai"}'},{code:0,stdout:'[]'},{code:0,stdout:'raw token'},{code:0,stdout:'x'.repeat(65537)}])assert.deepEqual(parseStatus(result),fixed('unknown'));
});
test('auth status stripped environment and bounded command run in owned neutral directory',async t=>{
 const base=fixture(t),environment={HOME:base,USERPROFILE:base,ANTHROPIC_API_KEY:'fake',CLAUDE_CODE_OAUTH_TOKEN:'fake',CLAUDE_CONFIG_DIR:'redirect',NODE_OPTIONS:'injected',AWS_ACCESS_KEY_ID:'fixture',PATH:'untrusted',HTTP_PROXY:'proxy'};
 const fake=resolved();let cwd;const raw=await invokeStatus(fake,{base,environment,exec:async(file,args,opts)=>{cwd=opts.cwd;assert.equal(file,fake.executable);assert.deepEqual(args,['auth','status']);assert.equal(path.dirname(cwd),base);assert.equal(path.basename(cwd).startsWith('agentlazo-claude-'),true);assert.equal(opts.shell,false);assert.equal(opts.timeout,15000);assert.equal(opts.maxBuffer,65536);assert.equal(opts.env.DISABLE_AUTOUPDATER,'1');assert.equal(opts.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC,'1');assert.equal(opts.env.CLAUDE_CODE_SAFE_MODE,'1');assert.equal(opts.env.ENABLE_CLAUDEAI_MCP_SERVERS,'false');for(const key of ['ANTHROPIC_API_KEY','CLAUDE_CODE_OAUTH_TOKEN','CLAUDE_CONFIG_DIR','NODE_OPTIONS','AWS_ACCESS_KEY_ID','HTTP_PROXY'])assert.equal(Object.hasOwn(opts.env,key),false);assert.notEqual(opts.env.PATH,'untrusted');return {stdout:'{"loggedIn":true,"authMethod":"claude.ai"}',stderr:''};}});
 assert.deepEqual(parseStatus(raw),fixed('authenticated'));assert.equal(fs.existsSync(cwd),false);
 assert.equal(safeEnvironment(environment,base).HOME,base);
});
test('nonzero known status accepted but timeout, signal, overflow and raw errors fail closed',async t=>{
 const base=fixture(t);const raw=await invokeStatus(resolved(),{base,environment:{},exec:async()=>{throw Object.assign(Error('private'),{code:1,stdout:'{"loggedIn":false,"authMethod":"none"}',stderr:'private'});}});assert.deepEqual(parseStatus(raw),fixed('not_authenticated'));
 for(const err of [Object.assign(Error('private'),{code:1,killed:true,stdout:'{"loggedIn":false,"authMethod":"none"}'}),Object.assign(Error('private'),{code:'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'}),Object.assign(Error('private'),{code:1,signal:'SIGTERM'})])assert.deepEqual(parseStatus(await invokeStatus(resolved(),{base,environment:{},exec:async()=>{throw err}})),fixed('unknown'));
});
test('discovery never executes; denied consent never runs or exposes executable',async()=>{
 let calls=0;const connector=createClaudeConnector({resolve:()=>resolved(),confirm:async()=>false,invoke:async()=>{calls++;}});
 assert.deepEqual(connector.detect(),fixed('detected'));assert.deepEqual(await connector.session(),fixed('cancelled'));assert.equal(calls,0);
});
test('rechecks native fingerprint after every consent and after bounded execution',async()=>{
 let r=resolved(),calls=0;const connector=createClaudeConnector({resolve:()=>r,confirm:async()=>{r=resolved('different');return true;},invoke:async()=>{calls++;}});
 assert.deepEqual(await connector.session(),fixed('unknown'));assert.equal(calls,0);
 const drift=createClaudeConnector({resolve:()=>r,confirm:async()=>true,invoke:async()=>{calls++;r=resolved('third');return {code:0,stdout:'{"loggedIn":true,"authMethod":"claude.ai"}'};}});
 assert.deepEqual(await drift.session(),fixed('unknown'));assert.equal(calls,1);
});
test('missing, unsupported, busy and valid status do not invent quota or enable execution',async()=>{
 for(const status of ['not_found','unsupported']){const c=createClaudeConnector({resolve:()=>({status}),confirm:async()=>{throw Error('unexpected');},invoke:async()=>{throw Error('unexpected');}});assert.deepEqual(c.detect(),fixed(status));assert.deepEqual(await c.session(),fixed(status));}
 let accept;const gate=new Promise(r=>accept=r);let invoked=0;const c=createClaudeConnector({resolve:()=>resolved(),confirm:()=>gate,invoke:async()=>{invoked++;return {code:0,stdout:'{"loggedIn":true,"authMethod":"claude.ai","email":"fixture"}'};}});const first=c.session();assert.deepEqual(await c.session(),fixed('unknown'));accept(true);assert.deepEqual(await first,fixed('authenticated'));assert.equal(invoked,1);
});
