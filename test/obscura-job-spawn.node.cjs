'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {createObscuraJobSpawn}=require('../core/obscura-job-spawn.cjs');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const isWin=process.platform==='win32';
function fixture(t){
 const base=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'agentlazo-job-spawn-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const runtimeRoot=path.join(base,'runtime'),sessionDir=path.join(base,'session'),hostDir=path.join(base,'native');for(const d of [runtimeRoot,sessionDir,hostDir])fs.mkdirSync(d);
 const exePath=path.join(runtimeRoot,'obscura.exe'),helperPath=path.join(hostDir,'obscura-job-host.exe'),helperBytes=Buffer.from('synthetic host fixture not executable');
 fs.writeFileSync(exePath,'synthetic runtime');fs.writeFileSync(helperPath,helperBytes);
 const calls=[],child=Object.freeze({pid:42,fixture:true});let active=true,pinned=true,checked=0;
 const runtime=Object.freeze({exePath,runtimeRoot,manifestDigest:'a'.repeat(64),assertCurrent:()=>{checked++;return pinned;},assertIdentityCurrent:()=>pinned});
 const spawnImpl=(...args)=>{calls.push(args);return child;};
 const deps={runtime,sessionDir,helperPath,helperSha256:sha(helperBytes),checkActive:()=>active,spawnImpl};
 const system=process.env.SystemRoot||process.env.SYSTEMROOT||process.env.WINDIR;
 const env={HOME:sessionDir,USERPROFILE:sessionDir,APPDATA:sessionDir,LOCALAPPDATA:sessionDir,TEMP:sessionDir,TMP:sessionDir,TMPDIR:sessionDir,
  OBSCURA_PARALLEL_RUNTIME:'0',OBSCURA_ISOLATE_STARTUP_CONCURRENCY:'1',OBSCURA_NAV_TIMEOUT_MS:'8000',OBSCURA_SCRIPT_DEADLINE_MS:'5000',OBSCURA_FETCH_TIMEOUT_MS:'5000',OBSCURA_CDP_COMMAND_TIMEOUT_MS:'10000',OBSCURA_FETCH_MAX_BODY_BYTES:'1048576',OBSCURA_NETWORK_BODY_BUFFER_ENTRIES:'0',OBSCURA_NETWORK_BODY_BUFFER_BYTES:'0',OBSCURA_IO_STREAM_MAX_ENTRIES:'1',OBSCURA_IO_STREAM_MAX_BYTES:'1048576',OBSCURA_MAX_LIVE_FRAMES:'4',OBSCURA_FRAME_MESSAGE_QUEUE_ENTRIES:'32',OBSCURA_FRAME_MESSAGE_QUEUE_BYTES:'65536',
  SystemRoot:system,WINDIR:system,PATH:[runtimeRoot,path.join(system,'System32')].join(path.delimiter)};
 const opts={cwd:sessionDir,env,shell:false,windowsHide:true,stdio:['pipe','pipe','pipe']};
 return {deps,base,runtime,exePath,helperPath,helperBytes,sessionDir,calls,child,opts,setActive:x=>active=x,setPinned:x=>pinned=x,checked:()=>checked};
}
test('exact Windows host wrapper passes only fixed args, sanitized options and preserves child identity',{skip:!isWin},t=>{
 const f=fixture(t),launch=createObscuraJobSpawn(f.deps);
 assert.equal(f.calls.length,0);
 assert.equal(launch(f.exePath,['mcp'],f.opts),f.child);assert.equal(f.calls.length,1);
 const [file,args,opts]=f.calls[0];assert.equal(file,f.helperPath);assert.deepEqual(args,['--parent-pid',String(process.pid),'--exe',f.exePath]);assert.deepEqual(opts,f.opts);assert.notEqual(opts,f.opts);assert.notEqual(opts.env,f.opts.env);assert.ok(f.checked()>=1);
 assert.throws(()=>launch(f.exePath,['mcp'],f.opts));assert.equal(f.calls.length,1);
});
test('rejects arbitrary executable arguments, command options, environment and nonempty session before any spawn',{skip:!isWin},t=>{
 const f=fixture(t);
 for(const invoke of [
  launch=>launch(f.helperPath,['mcp'],f.opts),
  launch=>launch(f.exePath,['mcp','--url','http://example.test'],f.opts),
  launch=>launch(f.exePath,['serve'],f.opts),
  launch=>launch(f.exePath,['mcp'],{...f.opts,shell:true}),
  launch=>launch(f.exePath,['mcp'],{...f.opts,detached:true}),
  launch=>launch(f.exePath,['mcp'],{...f.opts,cwd:f.base}),
  launch=>launch(f.exePath,['mcp'],{...f.opts,env:{...f.opts.env,HTTP_PROXY:'https://example.test'}}),
  launch=>launch(f.exePath,['mcp'],{...f.opts,env:{...f.opts.env,HOME:f.base}}),
  launch=>launch(f.exePath,['mcp'],{...f.opts,env:{...f.opts.env,OBSCURA_NAV_TIMEOUT_MS:'50000'}})
 ])assert.throws(()=>invoke(createObscuraJobSpawn(f.deps)));
 const launch=createObscuraJobSpawn(f.deps);fs.writeFileSync(path.join(f.sessionDir,'unexpected.txt'),'x');assert.throws(()=>launch(f.exePath,['mcp'],f.opts));assert.equal(f.calls.length,0);
});
test('helper hash, canonical file identity and runtime/STOP checks fail closed',{skip:!isWin},t=>{
 const f=fixture(t);assert.throws(()=>createObscuraJobSpawn({...f.deps,helperSha256:'0'.repeat(64)}));
 assert.throws(()=>createObscuraJobSpawn({...f.deps,helperPath:f.exePath,helperSha256:sha(fs.readFileSync(f.exePath))}));
 const launch=createObscuraJobSpawn(f.deps),same=Buffer.from(f.helperBytes);same[0]^=1;fs.writeFileSync(f.helperPath,same);
 assert.throws(()=>launch(f.exePath,['mcp'],f.opts));assert.equal(f.calls.length,0);
 const g=fixture(t),second=createObscuraJobSpawn(g.deps);g.setPinned(false);assert.throws(()=>second(g.exePath,['mcp'],g.opts));assert.equal(g.calls.length,0);
 const h=fixture(t),third=createObscuraJobSpawn(h.deps);h.setActive(false);assert.throws(()=>third(h.exePath,['mcp'],h.opts));assert.equal(h.calls.length,0);
});
test('source helper replacement with same bytes and fake hardlink metadata reject',{skip:!isWin},t=>{
 const f=fixture(t),launch=createObscuraJobSpawn(f.deps);fs.renameSync(f.helperPath,f.helperPath+'.old');fs.writeFileSync(f.helperPath,f.helperBytes);
 assert.throws(()=>launch(f.exePath,['mcp'],f.opts));assert.equal(f.calls.length,0);
 const g=fixture(t),old=fs.lstatSync;
 fs.lstatSync=(p,...args)=>{const s=old(p,...args);if(p===g.helperPath)s.nlink=2n;return s;};
 try{assert.throws(()=>createObscuraJobSpawn(g.deps));}finally{fs.lstatSync=old;}
 assert.equal(g.calls.length,0);
});
test('spawn result or throw passed through without inventing closed descendant evidence',{skip:!isWin},t=>{
 const f=fixture(t),e=Error('mock launch failure'),launch=createObscuraJobSpawn({...f.deps,spawnImpl:()=>{throw e;}});
 assert.throws(()=>launch(f.exePath,['mcp'],f.opts),x=>x===e||x instanceof Error);assert.throws(()=>launch(f.exePath,['mcp'],f.opts));
});