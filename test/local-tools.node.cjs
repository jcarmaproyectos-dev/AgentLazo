'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createWorkspaceTools,pinWorkspaceRoot,assertWorkspaceRoot}=require('../core/local-tools.cjs');
const {groupReadToolDefinitions,isGroupReadToolSession}=require('../core/local-tools.cjs');
function fixture(t) {
 const base=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'agentlazo-local-tools-'));
 const root=path.join(base,'workspace');fs.mkdirSync(root);fs.mkdirSync(path.join(root,'src'));
 const put=(p,v)=>fs.writeFileSync(path.join(root,p),v);
 put('src/demo.js','one\nNeedle here\nthird');put('README.md','hello');put('.env','PRIVATE_DATA');put('credentials.json','PRIVATE_DATA');put('src/private.key','PRIVATE_DATA');put('secrets.txt','PRIVATE_DATA');
 put('src/hidden.txt','password = "this-is-an-actual-secret"');
 put('src/big.txt',Buffer.alloc(66000,65));put('src/binary.txt',Buffer.from([0,5,255]));
 fs.writeFileSync(path.join(base,'outside.txt'),'PRIVATE_DATA');
 try{fs.linkSync(path.join(base,'outside.txt'),path.join(root,'src','hard.txt'));}catch(e){if(!['EPERM','EACCES'].includes(e.code))throw e;}
 fs.mkdirSync(path.join(base,'outside'));
 fs.writeFileSync(path.join(base,'outside','leak.txt'),'PRIVATE_DATA');
 try{fs.symlinkSync(path.join(base,'outside'),path.join(root,'junction'),process.platform==='win32'?'junction':'dir');}catch(e){if(!['EPERM','EACCES'].includes(e.code))throw e;}
 t.after(()=>{fs.rmSync(base,{recursive:true,force:true})});
 return {root,put,base,tools:createWorkspaceTools({root,skillReference:'Pinned skill text'})};
}
test('group contract is exactly three canonical read tools without reference tool',t=>{
 const f=fixture(t),g=createWorkspaceTools({root:f.root});assert.deepEqual(g.definitions,groupReadToolDefinitions());assert.equal(isGroupReadToolSession(g),true);assert.equal(isGroupReadToolSession(f.tools),false);
 const changed=groupReadToolDefinitions();changed[0].function.parameters.additionalProperties=true;assert.equal(isGroupReadToolSession({...g,definitions:changed}),false);
 const hidden=groupReadToolDefinitions();Object.defineProperty(hidden[0],'toJSON',{value:()=>groupReadToolDefinitions()[0]});assert.equal(isGroupReadToolSession({...g,definitions:hidden}),false);
 assert.deepEqual(groupReadToolDefinitions().map(x=>x.function.name),['list_files','read_file','search_text']);
});
test('exact schemas and read-only bounded outputs with opaque receipts', t=>{
 const f=fixture(t), x=f.tools;
 assert.deepEqual(x.definitions.map(d=>d.function.name),['list_files','read_file','search_text','read_skill_reference']);
 assert.ok(x.definitions.every(d=>d.type==='function'&&d.function.parameters.additionalProperties===false));
 const listed=x.execute('list_files',{});assert.equal(listed.result.ok,true);
 const s=JSON.stringify(listed);assert.match(s,/README.md/);assert.match(s,/src/);assert.doesNotMatch(s,/env|credentials|private.key|secrets|junction|PRIVATE_DATA|outside|[A-Za-z]:\\\\/i);
 const r=x.execute('read_file',{path:'src/demo.js',startLine:2,maxLines:1});
 assert.deepEqual(r.result.lines,[{line:2,text:'Needle here'}]);assert.equal(r.result.truncated,true);assert.equal(r.result.untrusted,true);
 assert.doesNotMatch(JSON.stringify(r.receipt),/Needle|demo.js/);
 const q=x.execute('search_text',{query:'NEEDLE'});assert.deepEqual(q.result.matches,[{path:'src/demo.js',line:2,text:'Needle here'}]);
 const p=x.execute('read_skill_reference',{});assert.equal(p.result.text,'Pinned skill text');
 assert.equal(x.counts().calls,4);
 assert.equal(fs.readFileSync(path.join(f.root,'src/demo.js'),'utf8'),'one\nNeedle here\nthird');
});
test('refuses traversal, symlinks/junctions, hardlinks, sensitive files, malformed paths',t=>{
 for (const p of ['../outside.txt','src/../README.md','C:/Windows/win.ini','src\\demo.js','src//demo.js','src/demo.js:alt','src/CON.txt','junction/leak.txt','src/hard.txt','.env','credentials.json','src/private.key','secrets.txt','src/hidden.txt','src/big.txt','src/binary.txt','.git/config','.agents/skill.md']){
  const {root}=fixture(t),x=createWorkspaceTools({root}),r=x.execute('read_file',{path:p});
  assert.equal(r.result.ok,false,p);assert.doesNotMatch(JSON.stringify(r),/PRIVATE_DATA|actual-secret|outside.txt|credential|private.key|win.ini/);
 }
});
test('arguments strict, query literal and no skill if absent',t=>{
 const {root}=fixture(t),x=createWorkspaceTools({root});
 assert.equal(x.definitions.length,3);assert.equal(x.execute('read_skill_reference',{}).result.ok,false);
 assert.equal(x.execute('read_file',{path:'README.md',surprise:true}).result.ok,false);
 assert.equal(x.execute('read_file',{path:'README.md',startLine:0}).result.ok,false);
 assert.deepEqual(x.execute('search_text',{query:'.*'}).result.matches,[]);
});
test('stop and budget before touching filesystem',t=>{
 const {root}=fixture(t),ac=new AbortController(),x=createWorkspaceTools({root,signal:ac.signal});
 let n=0;const orig=fs.lstatSync;
 fs.lstatSync=function(...a){n++;return orig.apply(this,a)};
 try {
  ac.abort();assert.equal(x.execute('list_files',{}).result.code,'STOPPED');assert.equal(n,0);
  const y=createWorkspaceTools({root});for(let i=0;i<6;i++)assert.equal(y.execute('list_files',{}).result.ok,true);
  const before=n;assert.equal(y.execute('list_files',{}).result.code,'BUDGET');assert.equal(n,before);
  assert.equal(y.counts().reservedBytes,12*1024);assert.ok(y.counts().bytes<=12*1024);
 }finally{fs.lstatSync=orig;}
});
test('cancel during read and prevent root replacement',t=>{
 const {root,base}=fixture(t);
 let active=true;const x=createWorkspaceTools({root,checkActive:()=>active});
 const orig=fs.readSync;fs.readSync=function(...a){const n=orig.apply(this,a);active=false;return n};
 try{assert.equal(x.execute('read_file',{path:'README.md'}).result.code,'STOPPED');}finally{fs.readSync=orig;}
 const y=createWorkspaceTools({root});assert.equal(y.execute('list_files',{}).result.ok,true);
 fs.renameSync(root,path.join(base,'moved'));fs.mkdirSync(root);fs.writeFileSync(path.join(root,'a.txt'),'PRIVATE_DATA');
 assert.equal(y.execute('read_file',{path:'a.txt'}).result.ok,false);
});
test('descriptor/file identity rechecked; no swapped file contents',t=>{
 const {root}=fixture(t);const target=path.join(root,'README.md');
 const orig=fs.openSync;fs.openSync=function(p,...a){if(p===target){fs.renameSync(target,target+'.old');fs.writeFileSync(target,'PRIVATE_DATA')}return orig.call(this,p,...a)};
 try{const y=createWorkspaceTools({root});const r=y.execute('read_file',{path:'README.md'});assert.equal(r.result.ok,false);assert.doesNotMatch(JSON.stringify(r),/PRIVATE_DATA/);}finally{fs.openSync=orig;}
});
test('results bounded including JSON escaping and search entries',t=>{
 const {root,put}=fixture(t);
 put('dense.txt',Array.from({length:300},()=>'"\\'.repeat(100)+' needle').join('\n'));
 const x=createWorkspaceTools({root});for(const [tool,args] of [['read_file',{path:'dense.txt'}],['search_text',{query:'needle'}]]){const r=x.execute(tool,args);assert.equal(r.result.ok,true);assert.ok(Buffer.byteLength(JSON.stringify(r.result))<=2048);assert.equal(r.result.truncated,true);}
});


test('hardlink and symlink metadata rejected even if sandbox cannot create links',t=>{
 const {root,put}=fixture(t);put('link-report.txt','ordinary');
 const leaf=path.join(root,'link-report.txt'),orig=fs.lstatSync,open=fs.openSync;let accesses=0;
 fs.openSync=function(p,...a){if(p===leaf)accesses++;return open.call(this,p,...a)};
 try{for(const kind of ['hard','symbolic']){
  fs.lstatSync=function(p,...a){const s=orig.call(this,p,...a);if(p===leaf){if(kind==='hard')s.nlink=2n;else s.isSymbolicLink=()=>true;}return s;};
  const x=createWorkspaceTools({root});assert.equal(x.execute('read_file',{path:'link-report.txt'}).result.ok,false);assert.equal(accesses,0);
 }}finally{fs.lstatSync=orig;fs.openSync=open;}
});
test('ancestry link or alias fails before leaf access',t=>{
 const {root}=fixture(t);const orig=fs.lstatSync,dir=path.join(root,'src');
 fs.lstatSync=function(p,...a){const s=orig.call(this,p,...a);if(p===dir)s.isSymbolicLink=()=>true;return s};
 try{assert.equal(createWorkspaceTools({root}).execute('read_file',{path:'src/demo.js'}).result.ok,false);}finally{fs.lstatSync=orig;}
 const fn=fs.realpathSync.native;fs.realpathSync.native=function(p,...a){const result=fn.call(this,p,...a);return p===dir?path.join(root,'other'):result;};
 try{assert.equal(createWorkspaceTools({root}).execute('read_file',{path:'src/demo.js'}).result.ok,false);}finally{fs.realpathSync.native=fn;}
});
test('directory walk and hostile schema mutation remain bounded',t=>{
 const {root,put}=fixture(t);for(let n=0;n<140;n++)put('sample'+n+'.txt','ok');
 const x=createWorkspaceTools({root});x.definitions[0].function.parameters.additionalProperties=true;
 assert.equal(x.execute('list_files',{bad:1}).result.ok,false);
 const r=x.execute('list_files',{});assert.equal(r.result.ok,true);assert.equal(r.result.truncated,true);assert.ok(Buffer.byteLength(JSON.stringify(r.result))<=2048);
});
test('pins main-owned workspace before consent, rejects replacement before factory or first tool',t=>{
 const {root,base}=fixture(t);const prior=pinWorkspaceRoot(root);
 assert.equal(Object.isFrozen(prior),true);assert.equal(JSON.stringify(prior),'{}');
 assert.equal(assertWorkspaceRoot(root,prior),true);const x=createWorkspaceTools({root,rootPin:prior});const legacy=createWorkspaceTools({root});
 fs.renameSync(root,path.join(base,'saved'));fs.mkdirSync(root);fs.writeFileSync(path.join(root,'new.txt'),'PRIVATE_DATA');
 assert.throws(()=>assertWorkspaceRoot(root,prior),/UNAVAILABLE/);
 assert.throws(()=>createWorkspaceTools({root,rootPin:prior}),/UNAVAILABLE/);
 assert.throws(()=>createWorkspaceTools({root,rootPin:{}}),/UNAVAILABLE/);
 for(const tool of [x,legacy]){const r=tool.execute('read_file',{path:'new.txt'});assert.equal(r.result.ok,false);assert.doesNotMatch(JSON.stringify(r),/PRIVATE_DATA|new.txt/);}
});
test('pin and revalidation only read metadata, not content or directory entries',t=>{
 const {root}=fixture(t);const keys=['openSync','opendirSync','readSync','readdirSync'];const original={};
 for(const k of keys){original[k]=fs[k];fs[k]=()=>{throw new Error('Forbidden content IO')};}
 try{const p=pinWorkspaceRoot(root);assert.equal(assertWorkspaceRoot(root,p),true);const x=createWorkspaceTools({root,rootPin:p});assert.deepEqual(x.counts(),{calls:0,bytes:0,reservedBytes:0});}
 finally{for(const k of keys)fs[k]=original[k];}
});
test('search_text reserves real file size and scans directories named like text files',t=>{
 const {root,put}=fixture(t);
 for(let i=0;i<7;i++)put('small'+i+'.txt',i===6?'TARGET_NEEDLE':'filler');
 fs.mkdirSync(path.join(root,'readme'));
 put('readme/inside.txt','INSIDE_DIR_MATCH');
 const x=createWorkspaceTools({root});
 const all=x.execute('search_text',{query:'TARGET_NEEDLE'});
 assert.equal(all.result.ok,true);
 assert.equal(all.result.truncated,false);
 assert.deepEqual(all.result.matches,[{path:'small6.txt',line:1,text:'TARGET_NEEDLE'}]);
 const dirSearch=x.execute('search_text',{path:'readme',query:'INSIDE_DIR_MATCH'});
 assert.equal(dirSearch.result.ok,true);
 assert.deepEqual(dirSearch.result.matches,[{path:'readme/inside.txt',line:1,text:'INSIDE_DIR_MATCH'}]);
});
