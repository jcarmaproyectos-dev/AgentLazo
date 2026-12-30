'use strict';
const assert=require('node:assert/strict');const {test}=require('node:test');const directory=require('../core/skills-directory.json');
const {sourceFor}=require('../core/skills-directory.cjs');const {links}=require('../core/setup.cjs');
test('curated source identifiers and account URLs are static and exact',()=>{
assert.deepEqual(Object.entries(Object.groupBy(directory.entries,e=>e.kind)).map(([k,v])=>[k,v.length]),[['skill',82],['plugin',7],['connector',6]]);
const ids=new Set();for(const e of directory.entries){assert.ok(!ids.has(e.id));ids.add(e.id);if(e.kind==='skill')assert.match(e.source,/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/tree\/main\/(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+$/);else assert.equal(e.sourceOnly,true);assert.equal(sourceFor(e.id),e.source);if(e.account){assert.ok(Object.hasOwn(links,e.account));assert.equal(new URL(links[e.account]).protocol,'https:');}}
assert.equal(directory.entries.filter(e=>e.verifiedBlob&&/^[a-f0-9]{40}$/.test(e.verifiedBlob)).length,31);
assert.equal(sourceFor('connector-zapier'),'https://docs.zapier.com/mcp/home');
assert.equal(sourceFor('plugin-superpowers'),'https://github.com/obra/superpowers');
assert.equal(links.firebase,'https://firebase.google.com/docs/cli');assert.equal(links['google-workspace'],'https://github.com/googleworkspace/cli#authentication');
for(const bad of [null,{},'https://evil.example','__proto__','constructor',directory.entries[0].id+'?redirect=x'])assert.throws(()=>sourceFor(bad));
});

test('publisher artwork is an exact, small, local reviewed asset with no remote image dependencies',()=>{
 const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),a=require('../core/skill-artwork.json');
 const folder=path.join(__dirname,'..','public','skill-artwork');
 assert.deepEqual(Object.keys(a).sort(),['figma','firebase','flutter','gsap','huggingface','play','react','supabase','superpowers','threedotjs','vite','vitest']);
 assert.deepEqual(fs.readdirSync(folder).sort(),Object.values(a).map(x=>x.file).sort());
 for(const [id,v] of Object.entries(a)){
  assert.match(v.file,/^[a-z]+\.(png|svg)$/);assert.equal(new URL(v.source).protocol,'https:');
  const b=fs.readFileSync(path.join(folder,v.file));assert.ok(b.length<256*1024);
  assert.equal(crypto.createHash('sha256').update(b).digest('hex'),v.sha256);
  if(v.blob)assert.equal(crypto.createHash('sha1').update('blob '+b.length).update(Buffer.from([0])).update(b).digest('hex'),v.blob);
  if(v.file.endsWith('.png'))assert.equal(b.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  else assert.doesNotMatch(b.toString('utf8'),/<script\b|<foreignObject\b|(?:\b(?:xlink:)?href\s*=)|\bon[a-z]+\s*=|<!DOCTYPE|url\(\s*['"]?https?:/i);
 }
});
