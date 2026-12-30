'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),zlib=require('node:zlib');
const {OBSCURA_RELEASE,createObscuraRuntime}=require('../core/obscura-runtime.cjs');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
function crc(buf){let c=0xffffffff;for(const byte of buf){c^=byte;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0}
function zip(entries){
 let at=0;const local=[],central=[];
 for(const raw of entries){
  const n=Buffer.from(raw.name),ln=Buffer.from(raw.localName??raw.name),body=Buffer.from(raw.body??''),method=raw.method??0,b=method===8?zlib.deflateRawSync(body):body,c=raw.crc??crc(body),size=raw.size??body.length,flags=raw.flags??0,ext=raw.ext??(raw.name.endsWith('/')?0x10:0x20),extra=raw.extra??Buffer.alloc(0);
  const a=Buffer.alloc(30);a.writeUInt32LE(0x04034b50);a.writeUInt16LE(20,4);a.writeUInt16LE(flags,6);a.writeUInt16LE(method,8);a.writeUInt32LE(c,14);a.writeUInt32LE(b.length,18);a.writeUInt32LE(size,22);a.writeUInt16LE(ln.length,26);a.writeUInt16LE(extra.length,28);
  const h=Buffer.alloc(46);h.writeUInt32LE(0x02014b50);h.writeUInt16LE(raw.made??20,4);h.writeUInt16LE(20,6);h.writeUInt16LE(flags,8);h.writeUInt16LE(method,10);h.writeUInt32LE(c,16);h.writeUInt32LE(b.length,20);h.writeUInt32LE(size,24);h.writeUInt16LE(n.length,28);h.writeUInt16LE(extra.length,30);h.writeUInt32LE(ext>>>0,38);h.writeUInt32LE(at,42);
  local.push(a,ln,extra,b);central.push(h,n,extra);at+=a.length+ln.length+extra.length+b.length;
 }
 const cd=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(cd.length,12);end.writeUInt32LE(at,16);
 return Buffer.concat([...local,cd,end]);
}
const good=[{name:'release/'},{name:'release/obscura.exe',body:'synthetic executable not executable',method:8},{name:'release/obscura-worker.exe',body:'synthetic worker'},{name:'release/LICENSE',body:'Apache notice'},{name:'release/NOTICE.txt',body:'fixture notice'}];
function fixture(t,entries=good,expected){
 const base=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'agentlazo-obscura-')),root=path.join(base,'runtime-root'),archive=path.join(base,'source.zip'),bytes=zip(entries);
 fs.writeFileSync(archive,bytes);t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const release={...OBSCURA_RELEASE,sha256:expected??sha(bytes)};
 let now=100;const open=()=>createObscuraRuntime({root,release,clock:()=>now});return {base,root,archive,bytes,open,runtime:open(),advance:n=>now+=n};
}
test('official release metadata exact pinned non-stealth Windows x64',()=>{
 assert.equal(OBSCURA_RELEASE.sha256,'953de759aef7839876a03423cd905d64ad79a334be28bce4bc1cec642acea579');
 assert.match(OBSCURA_RELEASE.releaseUrl,/releases\/tag\/v0\.3\.0$/);assert.equal(OBSCURA_RELEASE.archiveName,'obscura-x86_64-windows.zip');assert.equal(OBSCURA_RELEASE.license,'Apache-2.0');
});
test('pinned ZIP preview no paths, exclusive install, restart reverify and fresh session directories',t=>{
 const f=fixture(t),r=f.runtime;assert.equal(r.status().state,'missing');
 const p=r.previewArchive(f.archive);assert.equal(p.size,f.bytes.length);assert.equal(p.release.sha256,sha(f.bytes));assert.doesNotMatch(JSON.stringify(p),/source\.zip|agentlazo-obscura-/);
 assert.equal(r.install(p.previewId,p.digest).state,'verified');assert.equal(r.status().state,'verified');
 const held=r.verifyForLaunch();assert.equal(path.basename(held.exePath),'obscura.exe');assert.equal(held.assertCurrent(),true);
 assert.equal(fs.readFileSync(path.join(path.dirname(held.exePath),'NOTICE.txt'),'utf8'),'fixture notice');
 assert.equal(f.open().status().state,'verified');assert.equal(f.open().verifyForLaunch().manifestDigest,held.manifestDigest);
 const a=r.createSessionDir(),b=r.createSessionDir();assert.notEqual(a,b);assert.deepEqual(fs.readdirSync(a),[]);assert.deepEqual(fs.readdirSync(b),[]);
 assert.throws(()=>r.install(p.previewId,p.digest));assert.equal(r.status().state,'verified');
});
test('SHA check happens before ZIP parse; source identity drift / stale nonce reject before writes',t=>{
 const bad=fixture(t,good,'a'.repeat(64));assert.throws(()=>bad.runtime.previewArchive(bad.archive));assert.equal(bad.runtime.status().state,'missing');
 const f=fixture(t),p=f.runtime.previewArchive(f.archive);fs.writeFileSync(f.archive,Buffer.concat([f.bytes,Buffer.from('x')]));
 assert.throws(()=>f.runtime.install(p.previewId,p.digest));assert.equal(f.runtime.status().state,'missing');
 const g=fixture(t),q=g.runtime.previewArchive(g.archive);g.advance(120000);assert.throws(()=>g.runtime.install(q.previewId,q.digest));assert.equal(g.runtime.status().state,'missing');
 const h=fixture(t),v=h.runtime.previewArchive(h.archive);fs.renameSync(h.archive,h.archive+'.old');fs.writeFileSync(h.archive,h.bytes);assert.throws(()=>h.runtime.install(v.previewId,v.digest));
});
test('ZIP traversal, collisions, reserved devices, Unix links, encryption, oversized and mismatched local name/CRC reject',t=>{
 for(const extra of [
  {name:'../outside.txt',body:'unsafe'},{name:'release\\evil.txt',body:'unsafe'},{name:'C:/evil.txt',body:'unsafe'},{name:'release/CON.txt',body:'unsafe'},{name:'release/OBSCURA.EXE',body:'duplicate'},
  {name:'Release/new.txt',body:'case ancestor'},{name:'release/obscura.exe/child',body:'prefix conflict'},{name:'link',body:'target',made:0x0314,ext:0xa1ff0000},
  {name:'encrypted',body:'unsafe',flags:1},{name:'bomb',body:'tiny',size:0x20000000},{name:'mismatch',localName:'other',body:'unsafe'},{name:'badcrc',body:'bad',crc:0},
  {name:'zip64',body:'x',extra:Buffer.from([1,0,0,0])},{name:'release/other/obscura.exe',body:'duplicate'}
 ]){const f=fixture(t,[...good,extra]);assert.throws(()=>f.runtime.previewArchive(f.archive));assert.equal(f.runtime.status().state,'missing');}
 assert.throws(()=>fixture(t,[good[1]]).runtime.previewArchive(fixture(t,[good[1]]).archive));
});
test('runtime tamper including extra file and link replacement detected before launch',t=>{
 const f=fixture(t),p=f.runtime.previewArchive(f.archive);f.runtime.install(p.previewId,p.digest);const held=f.runtime.verifyForLaunch();
 fs.writeFileSync(held.exePath,'modified');assert.equal(f.runtime.status().state,'invalid');assert.throws(()=>held.assertCurrent());assert.throws(()=>f.runtime.verifyForLaunch());
 const g=fixture(t),q=g.runtime.previewArchive(g.archive);g.runtime.install(q.previewId,q.digest);const launch=g.runtime.verifyForLaunch();
 fs.writeFileSync(path.join(launch.runtimeRoot,'unexpected.txt'),'x');assert.equal(g.open().status().state,'invalid');assert.throws(()=>launch.assertCurrent());
});
test('hard-linked source/payload and forged manifest plus binary cannot authenticate',t=>{
 // Windows sandbox disallows creating hard links; inject only the reported
 // nlink drift, while the actual file I/O and cryptographic verification remain.
 const f=fixture(t),original=fs.lstatSync;
 fs.lstatSync=(p,...args)=>{const st=original(p,...args);if(p===f.archive)st.nlink=2n;return st;};
 try{assert.throws(()=>f.runtime.previewArchive(f.archive));}finally{fs.lstatSync=original;}
 const g=fixture(t),p=g.runtime.previewArchive(g.archive);g.runtime.install(p.previewId,p.digest);
 const v=g.runtime.verifyForLaunch();
 fs.lstatSync=(p,...args)=>{const st=original(p,...args);if(p===v.exePath)st.nlink=2n;return st;};
 try{assert.equal(g.runtime.status().state,'invalid');assert.throws(()=>v.assertCurrent());}finally{fs.lstatSync=original;}
 const h=fixture(t),q=h.runtime.previewArchive(h.archive);h.runtime.install(q.previewId,q.digest);
 const w=h.runtime.verifyForLaunch(),manifest=path.join(path.dirname(w.runtimeRoot),'manifest.json');
 const bytes=Buffer.from('forged but self-consistent');fs.writeFileSync(w.exePath,bytes);
 const m=JSON.parse(fs.readFileSync(manifest,'utf8')),item=m.files.find(x=>path.posix.basename(x.path)==='obscura.exe');item.size=bytes.length;item.sha256=sha(bytes);fs.writeFileSync(manifest,JSON.stringify(m));
 assert.equal(h.open().status().state,'invalid');assert.throws(()=>h.open().verifyForLaunch());
});
test('rapid runtime identity guard does not hash or read file bytes, detects exact metadata and entries',t=>{
 const f=fixture(t),p=f.runtime.previewArchive(f.archive);f.runtime.install(p.previewId,p.digest);
 const v=f.runtime.verifyForLaunch(),oldHash=crypto.createHash,oldRead=fs.readSync;
 crypto.createHash=()=>{throw Error('full content hash prohibited in rapid guard')};
 fs.readSync=()=>{throw Error('content read prohibited in rapid guard')};
 try{assert.equal(v.assertIdentityCurrent(),true);}finally{crypto.createHash=oldHash;fs.readSync=oldRead;}
 const old=fs.statSync(v.exePath);fs.utimesSync(v.exePath,old.atime,new Date(old.mtimeMs+10000));
 assert.throws(()=>v.assertIdentityCurrent());assert.throws(()=>v.assertCurrent());
 const g=fixture(t),q=g.runtime.previewArchive(g.archive);g.runtime.install(q.previewId,q.digest);const x=g.runtime.verifyForLaunch();
 fs.writeFileSync(path.join(x.runtimeRoot,'rogue.txt'),'x');assert.throws(()=>x.assertIdentityCurrent());
});
test('retained archive/manifest metadata drift and same-size binary content alteration fail final verification',t=>{
 for(const file of ['archive.zip','manifest.json']){
  const f=fixture(t),p=f.runtime.previewArchive(f.archive);f.runtime.install(p.previewId,p.digest);const v=f.runtime.verifyForLaunch();
  const target=path.join(path.dirname(v.runtimeRoot),file),st=fs.statSync(target);fs.utimesSync(target,st.atime,new Date(st.mtimeMs+20000));
  assert.throws(()=>v.assertIdentityCurrent());
 }
 const g=fixture(t),q=g.runtime.previewArchive(g.archive);g.runtime.install(q.previewId,q.digest);const v=g.runtime.verifyForLaunch(),st=fs.statSync(v.exePath),b=fs.readFileSync(v.exePath);
 b[0]^=1;fs.writeFileSync(v.exePath,b);fs.utimesSync(v.exePath,st.atime,st.mtime);
 assert.equal(fs.statSync(v.exePath).size,st.size);assert.throws(()=>v.assertCurrent());
});
test('same-size tamper with spoofed file metadata can pass rapid guard but cryptographic final rejects bytes',t=>{
 const f=fixture(t),p=f.runtime.previewArchive(f.archive);f.runtime.install(p.previewId,p.digest);const v=f.runtime.verifyForLaunch();
 const before=fs.lstatSync(v.exePath,{bigint:true}),b=fs.readFileSync(v.exePath);b[0]^=1;fs.writeFileSync(v.exePath,b);
 const ls=fs.lstatSync,open=fs.openSync,stat=fs.fstatSync,close=fs.closeSync,tracked=new Set();
 fs.lstatSync=(p,...args)=>p===v.exePath?before:ls(p,...args);
 fs.openSync=(p,...args)=>{const fd=open(p,...args);if(p===v.exePath)tracked.add(fd);return fd;};
 fs.fstatSync=(fd,...args)=>tracked.has(fd)?before:stat(fd,...args);
 fs.closeSync=fd=>{tracked.delete(fd);return close(fd);};
 try{assert.equal(v.assertIdentityCurrent(),true);assert.throws(()=>v.assertCurrent());}
 finally{fs.lstatSync=ls;fs.openSync=open;fs.fstatSync=stat;fs.closeSync=close;}
});