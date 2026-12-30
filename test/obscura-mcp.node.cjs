'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {EventEmitter}=require('node:events'),{PassThrough}=require('node:stream');
const {createObscuraMcpDriver}=require('../core/obscura-mcp.cjs');
const MARKER='AGENTLAZO_OBSCURA_FIXTURE_17';
// Small, structurally valid synthetic PNG, no external input.
const PNG='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGOQUHD4DwACRAF4IdJlCwAAAABJRU5ErkJggg==';
const tooWide=()=>{const b=Buffer.from(PNG,'base64');b.writeUInt32BE(1281,16);let c=0xffffffff;for(let i=12;i<29;i++){c^=b[i];for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;}b.writeUInt32BE((c^0xffffffff)>>>0,29);return b.toString('base64');};
function fixture(t,mode='ok'){
 const base=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'obscura-mcp-fixture-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const runtimeRoot=path.join(base,'runtime'),sessionDir=path.join(base,'session');fs.mkdirSync(runtimeRoot);fs.mkdirSync(sessionDir);
 const exePath=path.join(runtimeRoot,process.platform==='win32'?'obscura.exe':'obscura');fs.writeFileSync(exePath,'fixture only');
 let pin=true,active=true,ram=12*2**30,time=1000,child,launch,killCount=0,ended=false,closeCount=0;const calls=[],progress=[];
 const spawnImpl=(file,args,opts)=>{
  launch={file,args,opts};child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.stdin=new PassThrough();
  const close=(code=0)=>{closeCount++;child.emit('close',code,null);};
  child.kill=()=>{killCount++;if(mode!=='unknown-close')setImmediate(()=>close(1));return true;};
  let buf='';child.stdin.on('data',d=>{buf+=d.toString();let i;while((i=buf.indexOf('\n'))>=0){const raw=buf.slice(0,i);buf=buf.slice(i+1);const m=JSON.parse(raw);calls.push(m);if(!m.id)continue;
   if(mode==='hang'||mode==='unknown-close')continue;
   let result;if(m.method==='initialize')result={protocolVersion:'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'obscura-mcp',version:'0.3.0'}};
   else if(m.params.name==='browser_snapshot')result={content:[{type:'text',text:mode==='missing-marker'?'Fixture missing':mode==='oversize-text'?'a'.repeat(8193)+MARKER:`URL: data:text/html;base64,...\nTitle: Fixture\n${MARKER}`}]};
   else if(m.params.name==='browser_screenshot')result={content:[{type:'image',mimeType:'image/png',data:mode==='bad-png'?'aGVsbG8=':mode==='oversize-png'?'A'.repeat(Math.ceil((2*1024*1024+3)/3)*4):mode==='wide-png'?tooWide():PNG}]};
   else result={content:[{type:'text',text:'Fixture ok'}]};
   let response={jsonrpc:'2.0',id:mode==='wrong-id'?m.id+50:m.id,result};if(mode==='tool-error'&&m.method==='tools/call')response.result={isError:true,content:[{type:'text',text:'PRIVATE_ERROR_TEXT'}]};
   setImmediate(()=>{if(mode==='malformed')child.stdout.write('PRIVATE_MALFORMED\n');else if(mode==='oversize-wire')child.stdout.write('x'.repeat(4*1024*1024));else{const line=JSON.stringify(response)+'\n';child.stdout.write(line.slice(0,7));child.stdout.write(line.slice(7));if(mode==='duplicate')child.stdout.write(line);}});
  }});
  child.stdin.on('end',()=>{ended=true;if(mode!=='unknown-close'&&!closeCount)setImmediate(()=>{if(!closeCount)close(mode==='bad-exit'?1:0);});});
  return child;
 };
 const runtime={exePath,runtimeRoot,manifestDigest:'a'.repeat(64),assertCurrent:()=>pin};
 const driver=createObscuraMcpDriver({runtime,sessionDir,checkActive:()=>active,spawnImpl,freeRam:()=>ram,clock:()=>time});
 return{driver,calls,progress,sessionDir,runtime,setPin:x=>pin=x,setActive:x=>active=x,setRam:x=>ram=x,setTime:x=>time=x,launch:()=>launch,killCount:()=>killCount,closed:()=>closeCount,ended:()=>ended,start:()=>driver.start(x=>progress.push(x)),close:()=>child.emit('close',1,null)};
}
async function until(fn){for(let i=0;i<1000&&!fn();i++)await new Promise(r=>setImmediate(r));assert.ok(fn());}
test('pinned single-use stdio fixture exact four tools, isolated env and observed close',async t=>{
 const f=fixture(t),r=await f.start();assert.equal(r.text,MARKER);assert.equal(r.closed,true);assert.equal(r.screenshot.mime,'image/png');assert.equal(r.screenshot.width,1);assert.equal(r.screenshot.height,1);assert.equal(f.driver.closed(),true);assert.equal(f.closed(),1);assert.equal(f.killCount(),0);assert.equal(f.ended(),true);
 const {file,args,opts}=f.launch();assert.equal(file,f.runtime.exePath);assert.deepEqual(args,['mcp']);assert.equal(opts.cwd,f.sessionDir);assert.equal(opts.shell,false);assert.equal(opts.windowsHide,true);assert.equal(opts.env.HOME,f.sessionDir);assert.equal(opts.env.TEMP,f.sessionDir);for(const k of Object.keys(opts.env))assert.doesNotMatch(k,/API.KEY|TOKEN|PROXY|STEALTH|WEB_SEARCH|ALLOW_PRIVATE_NETWORK/i);
 assert.deepEqual(f.calls.map(x=>x.method==='tools/call'?x.params.name:x.method),['initialize','notifications/initialized','browser_navigate','browser_snapshot','browser_screenshot','browser_close']);
 const url=f.calls[2].params.arguments.url;assert.ok(url.startsWith('data:text/html;base64,'));const html=Buffer.from(url.split(',')[1],'base64').toString();assert.match(html,/default-src 'none'/);assert.match(html,new RegExp(MARKER));assert.doesNotMatch(html,/<script|<a\b|https?:|<img|<form/i);
 assert.deepEqual(f.progress,['starting','initialized','navigated','snapshot','screenshot','closing','closed']);await assert.rejects(f.start());assert.deepEqual(await f.driver.stop(),{requested:false,closed:true});
});
test('invalid pin, RAM, active guard or nonempty session fails before spawn',async t=>{
 for(const mode of ['pin','ram','active','dir']){const f=fixture(t);if(mode==='pin')f.setPin(false);if(mode==='ram')f.setRam(5*2**30);if(mode==='active')f.setActive(false);if(mode==='dir')fs.writeFileSync(path.join(f.sessionDir,'unexpected'),'fixture');await assert.rejects(f.start());assert.equal(f.launch(),undefined);assert.equal(f.driver.closed(),true);}
});
test('session replacement and runtime manifest drift immediately before spawn are refused',async t=>{
 const f=fixture(t);await assert.rejects(f.driver.start(stage=>{if(stage==='starting'){fs.renameSync(f.sessionDir,f.sessionDir+'-old');fs.mkdirSync(f.sessionDir);}}));assert.equal(f.launch(),undefined);
 const g=fixture(t);await assert.rejects(g.driver.start(stage=>{if(stage==='starting')g.runtime.manifestDigest='b'.repeat(64);}));assert.equal(g.launch(),undefined);
});
test('malformed, wrong ID, oversized, tool error, missing marker and invalid PNG never leak raw output',async t=>{
 for(const mode of ['malformed','wrong-id','duplicate','oversize-wire','tool-error','missing-marker','oversize-text','bad-png','oversize-png','wide-png','bad-exit']){const f=fixture(t,mode);await assert.rejects(f.start(),e=>!String(e).includes('PRIVATE_')&&!String(e).includes(f.sessionDir));assert.equal(f.driver.closed(),true);assert.ok(f.killCount()<=1);assert.ok(!f.progress.includes('closed'));}
});
test('STOP and expiry/RAM revoke a stalled owned process without sending another tool',async t=>{
 for(const mode of ['stop','deadline','ram','active']){const f=fixture(t,'hang'),p=f.start();p.catch(()=>{});await until(()=>f.calls.length===1);
   if(mode==='stop'){assert.deepEqual(await f.driver.stop(),{requested:true,closed:true});}if(mode==='deadline')f.setTime(61001);if(mode==='ram')f.setRam(5*2**30);if(mode==='active')f.setActive(false);
   await assert.rejects(p);assert.equal(f.driver.closed(),true);assert.equal(f.calls.length,1);assert.equal(f.killCount(),1);
 }
});
test('unknown close remains unresolved until same child close event; no retry or false success',async t=>{
 const f=fixture(t,'unknown-close'),p=f.start();p.catch(()=>{});await until(()=>f.calls.length===1);const stop=await f.driver.stop();assert.deepEqual(stop,{requested:true,closed:false});await assert.rejects(p);assert.equal(f.driver.closed(),false);assert.equal(f.killCount(),1);f.close();assert.equal(f.driver.closed(),true);await assert.rejects(f.start());
});
test('spawn error with undefined pid and no close event does not deadlock driver',async t=>{
 const base=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'obscura-mcp-enoent-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const runtimeRoot=path.join(base,'runtime'),sessionDir=path.join(base,'session');fs.mkdirSync(runtimeRoot);fs.mkdirSync(sessionDir);
 const exePath=path.join(runtimeRoot,process.platform==='win32'?'obscura.exe':'obscura');fs.writeFileSync(exePath,'fixture only');
 const driver=createObscuraMcpDriver({runtime:{exePath,runtimeRoot,manifestDigest:'a'.repeat(64),assertCurrent:()=>true},sessionDir,checkActive:()=>true,freeRam:()=>12*2**30,clock:()=>1000,spawnImpl:()=>{
  const child=new EventEmitter();child.pid=undefined;child.stdout=new PassThrough();child.stderr=new PassThrough();child.stdin=new PassThrough();child.kill=()=>true;
  setImmediate(()=>child.emit('error',Object.assign(Error('ENOENT'),{code:'ENOENT'})));
  return child;
 }});
 await assert.rejects(driver.start());assert.equal(driver.closed(),true);
});
