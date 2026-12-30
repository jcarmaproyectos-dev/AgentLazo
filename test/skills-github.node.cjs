'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {fetchGithubBundle,fetchGithubTextOnly}=require('../core/skills-github.cjs');
const root='https://github.com/acme/demo', base='/repos/acme/demo', a='a'.repeat(40), b='b'.repeat(40), c='c'.repeat(40);
const bytes=Buffer.from('---\nname: demo\ndescription: Hello\n---\nHi');
const h=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
const file={path:'SKILL.md',mode:'100644',type:'blob',sha:h,size:bytes.length};
function fixture(edit=()=>{}){
 const m=new Map([
 [base,{private:false,full_name:'acme/demo',default_branch:'main'}],
 [base+'/git/matching-refs/heads/main/',[]],[base+'/git/matching-refs/tags/main/',[]],
 [base+'/commits/main',{sha:a,commit:{tree:{sha:b}}}],[base+'/commits/'+a,{sha:a,commit:{tree:{sha:b}}}],
 [base+'/git/trees/'+b,{sha:b,truncated:false,tree:[{path:'skill',mode:'040000',type:'tree',sha:c},file]}],
 [base+'/git/trees/'+c,{sha:c,truncated:false,tree:[file]}],
 [base+'/git/blobs/'+h,{sha:h,encoding:'base64',size:bytes.length,content:bytes.toString('base64')} ] ]);
 edit(m); const calls=[];
 return {calls,request:async(url)=>{const u=new URL(url);assert.equal(u.origin,'https://api.github.com');calls.push(u.pathname);assert.ok(m.has(u.pathname),u.pathname);const data=m.get(u.pathname);return data?.status ? data : {status:200,body:data}}};
}
test('pinned nested skill, exact interface, anonymous official endpoints',async()=>{const f=fixture();assert.deepEqual(await fetchGithubBundle(root+'/tree/main/skill',f),{source:{kind:'github',url:root+'/tree/main/skill',commit:a,folder:'skill'},files:[{path:'SKILL.md',contentBase64:bytes.toString('base64')}]});assert.equal(f.calls.filter(x=>x.includes('/blobs/')).length,1);});
test('repo root uses default branch; root without skill refuses before fetching bytes',async()=>{const f=fixture(m=>{m.get(base+'/git/trees/'+b).tree=[file]});assert.equal((await fetchGithubBundle(root,f)).source.folder,'');const g=fixture(m=>{m.get(base+'/git/trees/'+b).tree.shift();m.get(base+'/git/trees/'+b).tree=[]});await assert.rejects(fetchGithubBundle(root,g),/SKILL/);assert.ok(!g.calls.some(x=>x.includes('/blobs/')));});
test('explicit SHA is immutable; excludes ambiguous slash branch/tag paths',async()=>{const f=fixture();assert.equal((await fetchGithubBundle(root+'/tree/'+a+'/skill',f)).source.commit,a);assert.ok(!f.calls.some(x=>x.includes('matching-refs')));for(const ns of ['heads','tags']){const g=fixture(m=>m.set(base+'/git/matching-refs/'+ns+'/main/',[{ref:'refs/'+ns+'/main/skill'}]));await assert.rejects(fetchGithubBundle(root+'/tree/main/skill',g),/SHA/);}});
test('rejects invalid URLs before making any request',async()=>{for(const u of [root+'?token=a',root+'#x',root+'/tree/main/../x','https://github.com:443/acme/demo','https://example.com/acme/demo','https://user@github.com/acme/demo',root+'/tree/main/a%2Fb',root+'/tree/main/a\\b',root+'/tree/main/CON']){const f=fixture();await assert.rejects(fetchGithubBundle(u,f));assert.equal(f.calls.length,0,u);}});
test('redirect, rate limit, private repo, metadata alias or moved repo fail closed',async()=>{for(const val of [{status:302,body:{location:'https://example.org'}},{status:429,body:{}},{private:true,full_name:'acme/demo'},{private:false,full_name:'other/demo'}]){const f=fixture(m=>m.set(base,val));await assert.rejects(fetchGithubBundle(root,f));assert.equal(f.calls.length,1);}});
test('rejects hazardous entries, aliases, collisions and unsafe totals before blob retrieval',async()=>{for(const extra of [[{...file,path:'../x'}],[{...file,path:'aux.txt'}],[{...file,path:'skill.MD'}],[{...file,path:'s',mode:'120000'}],[{...file,path:'m',mode:'160000',type:'commit'}],[{...file,path:'big',size:9e6}],Array.from({length:130},(_,i)=>({...file,path:'s'+i}))]){const f=fixture(m=>m.get(base+'/git/trees/'+c).tree.push(...extra));await assert.rejects(fetchGithubBundle(root+'/tree/main/skill',f));assert.ok(!f.calls.some(x=>x.includes('/blobs/')));}});
test('rejects truncated trees, aliased identities, invalid hash/size/encoding',async()=>{for(const edit of [m=>m.get(base+'/git/trees/'+c).truncated=true,m=>m.get(base+'/git/trees/'+c).sha=b,m=>m.get(base+'/commits/'+a).sha=c,m=>m.get(base+'/git/blobs/'+h).content='@@',m=>m.get(base+'/git/blobs/'+h).content=Buffer.alloc(bytes.length).toString('base64'),m=>m.get(base+'/git/blobs/'+h).encoding='raw',m=>m.get(base+'/git/blobs/'+h).size++]){await assert.rejects(fetchGithubBundle(root+'/tree/'+a+'/skill',fixture(edit)));}});
test('read-only script bytes allowed without execution; unconditional exclusion of .git',async()=>{const f=fixture(m=>m.get(base+'/git/trees/'+c).tree.push({...file,path:'demo.sh',mode:'100644'}));assert.deepEqual((await fetchGithubBundle(root+'/tree/main/skill',f)).files.map(x=>x.path).sort(),['SKILL.md','demo.sh']);await assert.rejects(fetchGithubBundle(root+'/tree/main/skill',fixture(m=>m.get(base+'/git/trees/'+c).tree.push({...file,path:'.git'}))));});


test('rejects executable Git blob mode regardless of extension, before bytes',async()=>{for(const path of ['tool.md','tool.sh','SKILL.md']){const f=fixture(m=>{const t=m.get(base+'/git/trees/'+c).tree;if(path==='SKILL.md')t[0].mode='100755';else t.push({...file,path,mode:'100755'})});await assert.rejects(fetchGithubBundle(root+'/tree/main/skill',f),/ejecut/i);assert.ok(!f.calls.some(x=>x.includes('/blobs/')));}});
test('accepts sibling directories with identical tree SHA and rejects excessive nesting before blobs',async()=>{
 const d='d'.repeat(40),cleanFile={...file,mode:'100644',type:'blob'};
 const f=fixture(m=>{
  m.set(base+'/git/trees/'+c,{sha:c,truncated:false,tree:[cleanFile,{path:'dirA',mode:'040000',type:'tree',sha:d},{path:'dirB',mode:'040000',type:'tree',sha:d}]});
  m.set(base+'/git/trees/'+d,{sha:d,truncated:false,tree:[{...cleanFile,path:'note.md'}]});
 });
 const res=await fetchGithubBundle(root+'/tree/main/skill',f);
 assert.deepEqual(res.files.map(x=>x.path).sort(),['SKILL.md','dirA/note.md','dirB/note.md']);
 const deep=fixture(m=>{
  const shas=Array.from({length:9},(_,i)=>String(i+1).repeat(40));
  m.set(base+'/git/trees/'+c,{sha:c,truncated:false,tree:[cleanFile,{path:'d0',mode:'040000',type:'tree',sha:shas[0]}]});
  for(let i=0;i<8;i++)m.set(base+'/git/trees/'+shas[i],{sha:shas[i],truncated:false,tree:[{path:'d'+(i+1),mode:'040000',type:'tree',sha:shas[i+1]}]});
  m.set(base+'/git/trees/'+shas[8],{sha:shas[8],truncated:false,tree:[{...cleanFile,path:'leaf.md'}]});
 });
 await assert.rejects(fetchGithubBundle(root+'/tree/main/skill',deep),/niveles/i);
 assert.ok(!deep.calls.some(x=>x.includes('/blobs/')));
});


test('fetchGithubTextOnly downloads SKILL.md and markdown docs while safely skipping scripts',async()=>{
 const shBuf=Buffer.from('#!/bin/sh\necho hi\n');
 const shSha=createHash('sha1').update('blob '+shBuf.length+'\0').update(shBuf).digest('hex');
 const docBuf=Buffer.from('# Reference\nNotes');
 const docSha=createHash('sha1').update('blob '+docBuf.length+'\0').update(docBuf).digest('hex');
 const map=new Map([
  [base,{private:false,full_name:'acme/demo',default_branch:'main'}],
  [base+'/commits/main',{sha:a}],
  [base+'/contents/skills/.curated/demo',[
   {name:'SKILL.md',type:'file',sha:h,size:bytes.length},
   {name:'ref.md',type:'file',sha:docSha,size:docBuf.length},
   {name:'run.sh',type:'file',sha:shSha,size:shBuf.length},
  ]],
  [base+'/git/blobs/'+h,{sha:h,encoding:'base64',size:bytes.length,content:bytes.toString('base64')}],
  [base+'/git/blobs/'+docSha,{sha:docSha,encoding:'base64',size:docBuf.length,content:docBuf.toString('base64')}],
 ]);
 const res=await fetchGithubTextOnly(root+'/tree/main/skills/.curated/demo',{request:async(url)=>{const u=new URL(url);return {status:200,body:map.get(u.pathname)};}});
 assert.deepEqual(res.files.map(f=>f.path),['SKILL.md','ref.md']);
 assert.deepEqual(res.skipped,['run.sh']);
 assert.equal(res.source.commit,a);
});
