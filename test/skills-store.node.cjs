'use strict';
const t=require('node:test'), a=require('node:assert/strict'), fs=require('node:fs'), os=require('node:os'), path=require('node:path');
const {createSkillStore}=require('../core/skills-store.cjs');
const doc=(extra='',body='Review the supplied text.')=>'---\nname: read-notes\ndescription: Review notes\n'+extra+'---\n'+body+'\n';
const file=(p,s)=>({path:p,contentBase64:Buffer.from(s).toString('base64')});
const gh=(md=doc(),others=[])=>({source:{kind:'github',url:'https://github.com/acme/demo/tree/main/read-notes',commit:'a'.repeat(40),folder:'read-notes'},files:[file('SKILL.md',md),...others]});
function setup(test){const tmp=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'skill-store-test-'));test.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));const root=path.join(tmp,'profile');return {s:createSkillStore(root),root,tmp};}
const put=(s,p)=>s.install(p.previewId,p.digest);
t.test('preview/install/read survives restart; immutable bytes; metadata and version',test=>{const {s,root}=setup(test), b=gh(doc(),[file('references/note.txt','ok')]),p=s.previewBundle(b);a.equal(p.name,'read-notes');a.match(p.instructions,/Review the supplied/);a.equal(p.risk.blockedNative,false);a.equal(s.list().length,0);b.files[0].contentBase64='';p.files[0].path='bad';a.throws(()=>s.install(p.previewId,'0'.repeat(64)));const i=put(s,s.previewBundle(gh(doc(),[file('references/note.txt','ok')])));a.equal(s.read(i.id).digest,p.digest);a.equal(createSkillStore(root).list().length,1);a.equal('instructions' in s.list()[0],false);});
t.test('builtin exact origin, ISC, idempotent and snapshots revalidated',test=>{const {s}=setup(test),b=gh(doc('license: ISC\n'));b.source={kind:'builtin',url:'builtin:agentlazo',commit:'0.6.0-preview.1',folder:'read-notes'};a.equal(put(s,s.previewBundle(b)).id,put(s,s.previewBundle(b)).id);a.equal(s.list().length,1);a.throws(()=>s.previewBundle({...b,source:{...b.source,url:'builtin:else'}}));a.throws(()=>s.previewBundle({...b,files:[file('SKILL.md',doc())]}));});
t.test('local source changes refused; local and external files not modified',test=>{const {s,tmp}=setup(test),dir=path.join(tmp,'read-notes');fs.mkdirSync(dir);const f=path.join(dir,'SKILL.md');fs.writeFileSync(f,doc());const p=s.previewLocal(dir);fs.writeFileSync(f,doc('','Changed.'));a.throws(()=>put(s,p));const i=put(s,s.previewLocal(dir));a.match(s.read(i.id).instructions,/Changed/);a.equal(fs.readFileSync(f,'utf8'),doc('','Changed.'));});
t.test('reject invalid yaml, aliases, duplicates, malformed fields', test=>{const {s}=setup(test);for(const extra of ['name: other\n','license: &base ISC\n','license: !custom xx\n','metadata: {x: 2}\n','description: [a]\n','license: [a]\n'])a.throws(()=>s.previewBundle(gh(doc(extra))));});
t.test('reject invalid paths, reserved names, collisions, noncanonical base64 and limits',test=>{const {s}=setup(test);for(const p of ['../outside','a/../b','a//b','notes\\file','C:note','notes/CON.txt','notes/foo.','notes/x:y','normal/aux','/absolute','.agents/skills/x','a/'.repeat(20)+'x'])a.throws(()=>s.previewBundle(gh(doc(),[file(p,'x')])));for(const ps of [['a.txt','A.txt'],['A/b.md','a/c.md'],['a','a/b.txt']])a.throws(()=>s.previewBundle(gh(doc(),ps.map(p=>file(p,'x')))));a.throws(()=>s.previewBundle(gh(doc(),[file('a',Buffer.alloc(1024*1024+1))])));a.throws(()=>s.previewBundle(gh(doc(),[{path:'a',contentBase64:'xxxx!!!'}])));});
t.test('executable, tools, unknown permission and active content stay inert',test=>{const {s}=setup(test),w=s.createWorkspace('Laboratorio');for(const b of [gh(doc(),[file('scripts/run.js','never run')]),gh(doc('allowed-tools: Bash\n')),gh(doc('permissions: network\n')),gh(doc(),[file('notes.md','#!/bin/sh')]),gh(doc(),[file('refs/abc.bin',Buffer.from([0]))])]){const p=s.previewBundle(b);a.equal(p.risk.blockedNative,true);const i=put(s,p);a.throws(()=>s.assign(w.id,i.id));a.match(s.read(i.id).instructions,/supplied text/);}a.equal(s.listWorkspaces()[0].skills.length,0);});
t.test('workspace assignment pinned, no global skill, existing name is never replaced',test=>{const {s,root}=setup(test),w=s.createWorkspace('Demo A'),i=put(s,s.previewBundle(gh(doc(),[file('references/note.txt','Doc')])));a.throws(()=>s.workspacePath('../outside'));const wd=s.workspacePath(w.id);a.ok(wd.startsWith(root+path.sep));s.assign(w.id,i.id);const f=path.join(wd,'.agents','skills','read-notes','SKILL.md');a.equal(fs.readFileSync(f,'utf8'),doc());a.equal(s.listWorkspaces()[0].skills[0].digest,i.digest);a.equal(s.assign(w.id,i.id).skills.length,1);const j=put(s,s.previewBundle(gh(doc('','new text'))));a.throws(()=>s.assign(w.id,j.id));a.equal(fs.readFileSync(f,'utf8'),doc());fs.writeFileSync(f,'user edits');a.throws(()=>s.assign(w.id,i.id));a.equal(fs.readFileSync(f,'utf8'),'user edits');});
t.test('junctions cannot import or redirect writes; unknown contents not overwritten',test=>{const {s,tmp}=setup(test),dir=path.join(tmp,'external');fs.mkdirSync(dir);fs.writeFileSync(path.join(dir,'SKILL.md'),doc());const link=path.join(tmp,'read-notes');try{fs.symlinkSync(dir,link,process.platform==='win32'?'junction':'dir');}catch(e){if(!['EPERM','EACCES','ENOTSUP','ENOSYS'].includes(e.code))throw e;test.skip('Platform does not permit symlinks/junctions for this process');return;}a.throws(()=>s.previewLocal(link));const w=s.createWorkspace('Links'),wd=s.workspacePath(w.id),i=put(s,s.previewBundle(gh()));const agents=path.join(wd,'.agents');if(fs.existsSync(agents))fs.rmSync(agents,{recursive:true});try{fs.symlinkSync(dir,agents,process.platform==='win32'?'junction':'dir');}catch(e){if(!['EPERM','EACCES','ENOTSUP','ENOSYS'].includes(e.code))throw e;test.skip('Platform does not permit symlinks/junctions for this process');return;}a.throws(()=>s.assign(w.id,i.id));a.deepEqual(fs.readdirSync(dir),['SKILL.md']);});
t.test('previews expire and cannot be installed by fabricated ids',test=>{const {root}=setup(test);let now=Date.now();const s=createSkillStore(root,{now:()=>now});const p=s.previewBundle(gh());now+=24*60*60*1000;a.throws(()=>put(s,p));a.throws(()=>s.install('untrusted',p.digest));});
t.test('caller edits after GitHub preview cannot replace the accepted bytes', test=>{
  const {s}=setup(test), b=gh(), p=s.previewBundle(b);
  b.files[0].contentBase64=file('',doc('','mutated after preview')).contentBase64;
  p.name='mutated';p.source.folder='mutated';p.instructions='mutated';
  const i=put(s,p);a.equal(i.name,'read-notes');a.match(s.read(i.id).instructions,/Review the supplied/);
  a.throws(()=>put(s,p));a.equal(i.license,null);
});
t.test('metadata with capability-like keys and implicit tool declarations cannot activate natively',test=>{
  const {s}=setup(test);for(const field of ['metadata: {permissions: write}\n','required_tools: []\n','custom-policy: restricted\n']){
    const p=s.previewBundle(gh(doc(field)));a.equal(p.risk.blockedNative,true);
  }
});
t.test('stored data integrity is checked on read and before assignment',test=>{
  const {s,root}=setup(test),i=put(s,s.previewBundle(gh())),w=s.createWorkspace('Integrity');
  const f=path.join(root,'packages',i.id+'.json'),obj=JSON.parse(fs.readFileSync(f,'utf8'));
  obj.bundle.files[0].contentBase64=file('',doc('','externally edited')).contentBase64;
  fs.writeFileSync(f,JSON.stringify(obj));a.throws(()=>s.read(i.id));a.throws(()=>s.assign(w.id,i.id));
  a.equal(fs.existsSync(path.join(s.workspacePath(w.id),'.agents')),false);
});
t.test('pre-existing unclaimed workspace skill is not adopted or altered', test=>{
  const {s}=setup(test),w=s.createWorkspace('Existing'),i=put(s,s.previewBundle(gh()));
  const dest=path.join(s.workspacePath(w.id),'.agents','skills','read-notes');fs.mkdirSync(dest,{recursive:true});
  fs.writeFileSync(path.join(dest,'SKILL.md'),'Owned by another tool.');
  a.throws(()=>s.assign(w.id,i.id));a.deepEqual(s.listWorkspaces()[0].skills,[]);
  a.equal(fs.readFileSync(path.join(dest,'SKILL.md'),'utf8'),'Owned by another tool.');
});
t.test('folder, pin, owner and immutable source URL must agree',test=>{
  const {s}=setup(test);const b=gh();
  for(const src of [{...b.source,url:'https://example.com/acme/demo/tree/main/read-notes'},
    {...b.source,commit:'main'},{...b.source,folder:'other'},
    {...b.source,url:'https://github.com/acme/demo/tree/'+('b'.repeat(40))+'/read-notes'},
    {...b.source,url:'https://github.com/acme/demo/tree/../read-notes'}])
    a.throws(()=>s.previewBundle({...b,source:src}));
});

t.test('workspace integrity reflects edited or missing copies without repairing or hiding other assignments',test=>{
  const {s}=setup(test), w=s.createWorkspace('Review'), i=put(s,s.previewBundle(gh()));
  const other=gh(doc().replace('name: read-notes','name: another-skill'));other.source={...other.source,url:'https://github.com/acme/demo/tree/main/another-skill',folder:'another-skill'};
  const j=put(s,s.previewBundle(other));
  a.equal(s.assign(w.id,i.id).skills[0].integrity,'verified');s.assign(w.id,j.id);
  const target=path.join(s.workspacePath(w.id),'.agents','skills','read-notes','SKILL.md');
  fs.writeFileSync(target,doc('','Changed by user.'));
  const status=()=>Object.fromEntries(s.listWorkspaces()[0].skills.map(r=>[r.id,r.integrity]));
  a.deepEqual(status(),{[i.id]:'changed_or_missing',[j.id]:'verified'});
  a.throws(()=>s.assign(w.id,i.id));a.equal(fs.readFileSync(target,'utf8'),doc('','Changed by user.'));
  fs.unlinkSync(target);a.deepEqual(status(),{[i.id]:'changed_or_missing',[j.id]:'verified'});
  a.throws(()=>s.assign(w.id,i.id));a.equal(fs.existsSync(target),false);
});
t.test('unknown presentation metadata stays inert in preview',test=>{
  const {s}=setup(test),p=s.previewBundle(gh(doc('argument-hint: Filename to inspect\n')));
  a.equal(p.risk.blockedNative,true);
});
t.test('rejects UNC paths and blocks zero-width or Bidi control characters',test=>{
  const {s}=setup(test);
  a.throws(()=>s.previewLocal('\\\\server\\share\\skill'));
  a.throws(()=>createSkillStore('\\\\server\\share\\profile'));
  a.throws(()=>s.previewBundle(gh(doc('description: Hidden\u202eText\n'))));
  a.throws(()=>s.previewBundle(gh(doc('metadata:\n  author: "a\u200bb"\n'))));
  const p=s.previewBundle(gh(doc('','Safe\u2066hidden\u2069text')));
  a.equal(p.risk.blockedNative,true);
});
