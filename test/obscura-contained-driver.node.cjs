'use strict';
// Mock only: regular text fixtures stand in for the binaries and the helper
// is an EventEmitter. No native containment, process or network claim.
const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {EventEmitter}=require('node:events'),{PassThrough}=require('node:stream');
const {createObscuraMcpDriver}=require('../core/obscura-mcp.cjs');
const {createObscuraJobSpawn}=require('../core/obscura-job-spawn.cjs');
const MARKER='AGENTLAZO_OBSCURA_FIXTURE_17',PNG='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGOQUHD4DwACRAF4IdJlCwAAAABJRU5ErkJggg==';
function setup(t,mode='ok'){
 const base=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'contained-driver-fixture-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const runtimeRoot=path.join(base,'runtime'),sessionDir=path.join(base,'session'),native=path.join(base,'native');for(const d of [runtimeRoot,sessionDir,native])fs.mkdirSync(d);
 const exePath=path.join(runtimeRoot,'obscura.exe'),helperPath=path.join(native,'obscura-job-host.exe'),bytes=Buffer.from('synthetic job host not executable');
 fs.writeFileSync(exePath,'synthetic runtime');fs.writeFileSync(helperPath,bytes);
 const calls=[],launches=[],stages=[];let child,kills=0,closes=0,pins=0;
 const runtime=Object.freeze({exePath,runtimeRoot,manifestDigest:'a'.repeat(64),assertCurrent:()=>{pins++;return true;},assertIdentityCurrent:()=>true});
 function close(code){if(!closes++){child.emit('close',code,null);}}
 const rawSpawn=(file,args,opts)=>{
  launches.push({file,args,opts});child=new EventEmitter();child.pid=42;child.stdin=new PassThrough();child.stdout=new PassThrough();child.stderr=new PassThrough();
  child.kill=()=>{kills++;if(mode!=='unknown')setImmediate(()=>close(1));return true;};
  let buf='';child.stdin.on('data',d=>{
   buf+=d.toString();let i;while((i=buf.indexOf('\n'))>=0){const m=JSON.parse(buf.slice(0,i));buf=buf.slice(i+1);calls.push(m);if(!m.id||mode==='unknown')continue;
    const result=m.method==='initialize'?{protocolVersion:'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'obscura-mcp',version:'0.3.0'}}:
     m.params.name==='browser_snapshot'?{content:[{type:'text',text:MARKER+'\nPRIVATE_SYNTHETIC_TEXT_NOT_PROJECTED'}]}:
     m.params.name==='browser_screenshot'?{content:[{type:'image',mimeType:'image/png',data:PNG}]}:{content:[{type:'text',text:'fixture'}]};
    setImmediate(()=>{if(!closes)child.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result})+'\n');});
   }
  });
  child.stdin.on('end',()=>{if(mode!=='unknown'&&!closes)setImmediate(()=>{if(!closes)close(mode==='nonzero'?91:0);});});
  return child;
 };
 const spawnImpl=createObscuraJobSpawn({runtime,sessionDir,helperPath,helperSha256:crypto.createHash('sha256').update(bytes).digest('hex'),checkActive:()=>true,spawnImpl:rawSpawn});
 const driver=createObscuraMcpDriver({runtime,sessionDir,checkActive:()=>true,spawnImpl,freeRam:()=>16*2**30,clock:()=>1000});
 return {driver,calls,launches,stages,sessionDir,helperPath,exePath,start:()=>driver.start(x=>stages.push(x)),killCount:()=>kills,closedCount:()=>closes,pinChecks:()=>pins,close};
}
async function until(fn){for(let i=0;i<1000&&!fn();i++)await new Promise(r=>setImmediate(r));assert.ok(fn());}
const skip=process.platform!=='win32';
test('mocked driver to exact job host wrapper returns fixed receipt only after helper clean close',{skip},async t=>{
 const f=setup(t),result=await f.start();
 assert.equal(f.launches.length,1);const {file,args,opts}=f.launches[0];
 assert.equal(file,f.helperPath);assert.deepEqual(args,['--parent-pid',String(process.pid),'--exe',f.exePath]);assert.equal(opts.cwd,f.sessionDir);assert.equal(opts.shell,false);assert.equal(opts.windowsHide,true);assert.deepEqual(opts.stdio,['pipe','pipe','pipe']);
 for(const k of Object.keys(opts.env))assert.doesNotMatch(k,/API.KEY|TOKEN|PROXY|STEALTH|WEB_SEARCH|ALLOW_PRIVATE_NETWORK/i);
 assert.equal(opts.env.HOME,f.sessionDir);assert.equal(opts.env.TEMP,f.sessionDir);assert.equal(f.pinChecks()>=2,true);
 assert.deepEqual(f.calls.map(x=>x.method==='tools/call'?x.params.name:x.method),['initialize','notifications/initialized','browser_navigate','browser_snapshot','browser_screenshot','browser_close']);
 assert.equal(result.text,MARKER);assert.equal(result.closed,true);assert.equal(result.screenshot.mime,'image/png');assert.doesNotMatch(JSON.stringify(result),/PRIVATE_SYNTHETIC_TEXT/);
 assert.equal(f.driver.closed(),true);assert.equal(f.closedCount(),1);assert.equal(f.killCount(),0);assert.deepEqual(f.stages,['starting','initialized','navigated','snapshot','screenshot','closing','closed']);
});
test('mocked contained driver STOP holds unknown close and nonzero helper exit never yields success',{skip},async t=>{
 const f=setup(t,'unknown'),p=f.start();p.catch(()=>{});await until(()=>f.calls.length===1);
 assert.deepEqual(await f.driver.stop(),{requested:true,closed:false});await assert.rejects(p);assert.equal(f.driver.closed(),false);assert.equal(f.killCount(),1);assert.equal(f.calls.length,1);assert.equal(f.launches.length,1);
 f.close(91);assert.equal(f.driver.closed(),true);await assert.rejects(f.start());assert.equal(f.launches.length,1);
 const g=setup(t,'nonzero');await assert.rejects(g.start());assert.equal(g.driver.closed(),true);assert.equal(g.stages.includes('closed'),false);assert.equal(g.launches.length,1);
});