'use strict';
// Anonymous, bounded, read-only transport. Git blob hashes check consistency
// with the pinned tree; they neither sign the author nor make a skill trusted.
const https = require('node:https');
const { createHash } = require('node:crypto');
const ORIGIN = 'https://api.github.com';
const MAX = Object.freeze({ json:1024*1024, wire:8*1024*1024, files:64, file:256*1024,
  total:2*1024*1024, depth:8, dirs:24, entries:3000, calls:100, ms:45000 });
const sha = x => typeof x === 'string' && /^[a-f0-9]{40}$/.test(x);
function check(ok, msg) { if (!ok) throw new Error(msg); }
function safePart(x) {
 return typeof x==='string' && x.length<=100 && /^[A-Za-z0-9_.-]+$/.test(x) &&
   !x.endsWith('.') && x!=='.' && x!=='..' && x.toLowerCase()!=='.git' &&
   !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(x);
}
function refOk(x) { return safePart(x) && /^[a-z0-9]/i.test(x) && !x.includes('..') && !x.endsWith('.lock'); }
function parse(raw) {
 check(typeof raw==='string' && raw.length<=1024,'URL GitHub no válida.');
 const m=/^https:\/\/github\.com\/([a-z0-9-]{1,39})\/([a-z0-9_.-]{1,100})(?:\/tree\/([^/]+)((?:\/[^/]+)*))?\/?$/i.exec(raw);
 check(m && m[0]===raw && safePart(m[1]) && safePart(m[2]),'Usa una URL pública https://github.com/propietario/repositorio.');
 const parts=(m[4]||'').split('/').filter(Boolean);
 check((!m[3] || refOk(m[3])) && parts.length<=MAX.depth && parts.every(safePart),'Referencia o carpeta no admitida. Si la rama contiene barras, usa el SHA completo.');
 return {raw,owner:m[1],repo:m[2],ref:m[3],parts};
}
// Reject redirects before reading their bodies. https.request does not follow
// redirects; the origin and HTTPS options are fixed; no forwarded headers.
function getJson(url, {remainingMs, byteLimit}) {
 const u = new URL(url);
 check(u.origin===ORIGIN && !u.username && !u.password && !u.search && !u.hash,'Origen no admitido.');
 return new Promise((resolve,reject)=>{
  const req=https.request({hostname:'api.github.com',port:443,method:'GET',path:u.pathname,agent:false,
    headers:{Accept:'application/vnd.github+json','Accept-Encoding':'identity','User-Agent':'AgentLazo-Skills','X-GitHub-Api-Version':'2022-11-28'}},res=>{
   if (res.statusCode!==200){res.destroy();resolve({status:res.statusCode,body:null,bytes:0});return;}
   if ((res.headers['content-encoding'] && res.headers['content-encoding']!=='identity') || !/^application\/(?:json|[a-z0-9.v-]+\+json)(?:\s*;|$)/i.test(res.headers['content-type']||'')){res.destroy();reject(new Error('GitHub devolvió un tipo de respuesta inesperado.'));return;}
   let n=0; const chunks=[];
   res.on('data',x=>{n+=x.length;if(n>byteLimit){req.destroy(new Error('Respuesta de GitHub demasiado grande.'));return;}chunks.push(x);});
   res.on('error',reject);res.on('aborted',()=>reject(new Error('Respuesta de GitHub incompleta.')));
   res.on('end',()=>{if(!res.complete){reject(new Error('Respuesta de GitHub incompleta.'));return;}try{resolve({status:200,body:JSON.parse(Buffer.concat(chunks).toString('utf8')),bytes:n});}catch {reject(new Error('Respuesta JSON de GitHub no válida.'));}});
  });
  const timer=setTimeout(()=>req.destroy(new Error('Tiempo agotado al consultar GitHub.')),Math.max(1,Math.min(remainingMs,12000)));
  timer.unref?.();
  req.on('close',()=>clearTimeout(timer));req.on('error',reject);req.end();
 });
}
async function fetchGithubBundle(raw,{request=getJson}={}) {
 const {owner,repo,ref,parts}=parse(raw); const base='/repos/'+owner+'/'+repo;
 let calls=0, wire=0; const end=Date.now()+MAX.ms;
 async function api(path){
  const remainingMs=end-Date.now(),byteLimit=Math.min(MAX.json,MAX.wire-wire);
  check(++calls<=MAX.calls && remainingMs>0 && byteLimit>0,'Límite de consulta GitHub alcanzado.');
  const result=await request(ORIGIN+base+path,{remainingMs,byteLimit});
  check(result && result.status===200,'GitHub no completó la consulta (HTTP '+(Number.isInteger(result?.status)?result.status:'desconocido')+'). Sin reintento.');
  const size=result.bytes===undefined?Buffer.byteLength(JSON.stringify(result.body)??''):result.bytes;
  check(Number.isSafeInteger(size) && size>=0 && size<=byteLimit && Date.now()<=end,'Límite de respuesta GitHub excedido.');wire+=size;
  return result.body;
 }
 const meta=await api('');
 check(meta?.private===false && typeof meta.full_name==='string' && meta.full_name.toLowerCase()===(owner+'/'+repo).toLowerCase(),'Se requiere un repositorio público con ese nombre exacto.');
 const selected=ref||meta.default_branch;
 check(refOk(selected),'Rama no admitida: usa un enlace con el SHA completo del commit.');
 if(ref && !sha(ref) && parts.length){
  // GitHub tree URLs can refer to feature/x instead of folder x on feature.
  // Never guess if a matching longer branch or tag is a prefix of this path.
  const possible=new Set(parts.map((_,i)=>[ref,...parts.slice(0,i+1)].join('/')));
  for(const ns of ['heads','tags']){
   const prefix='refs/'+ns+'/';
   const rows=await api('/git/matching-refs/'+ns+'/'+ref+'/');
   check(Array.isArray(rows) && rows.length<=MAX.entries,'No se pudo descartar una referencia ambigua; usa el SHA completo.');
   for(const r of rows){
    check(typeof r?.ref==='string' && r.ref.startsWith(prefix+ref+'/') && !possible.has(r.ref.slice(prefix.length)),
          'Rama o etiqueta ambigua con barras; usa el SHA completo del commit.');
   }
  }
 }
 const commit=await api('/commits/'+selected);
 check(sha(commit?.sha) && sha(commit?.commit?.tree?.sha) && (!sha(selected)||commit.sha===selected),'GitHub no devolvió el commit solicitado.');
 let treeId=commit.commit.tree.sha, dirs=0, count=0,total=0;
 const walkAncestors=new Set(), files=[];
 async function tree(id,ancestors){
  check(sha(id) && !ancestors.has(id) && ++dirs<=MAX.dirs,'Árbol repetido o límite de carpetas.');
  const x=await api('/git/trees/'+id);
  check(x?.sha===id && x.truncated===false && Array.isArray(x.tree) && x.tree.length<=MAX.entries,'Árbol GitHub truncado, incompleto o demasiado grande.');
  return x.tree;
 }
 const dirRow=e=>e?.mode==='040000' && e.type==='tree' && sha(e.sha);
 for(const part of parts){
  const list=await tree(treeId,walkAncestors),matches=list.filter(e=>typeof e?.path==='string' && e.path.toLowerCase()===part.toLowerCase());
  check(matches.length===1 && matches[0].path===part && dirRow(matches[0]),'Carpeta no encontrada o ambigua; para ramas con barras usa un SHA completo.');
  walkAncestors.add(treeId);
  treeId=matches[0].sha;
 }
 async function collect(id,prefix,depth,ancestors){
  check(depth<MAX.depth,'Demasiados niveles en la skill.');
  const rows=await tree(id,ancestors);
  ancestors.add(id);
  try{
   if(!prefix)check(rows.some(x=>x?.path==='SKILL.md' && x.type==='blob'),'La carpeta seleccionada no contiene SKILL.md.');
   const names=new Set();
   for(const e of rows){
    check(e && safePart(e.path) && !names.has(e.path.toLowerCase()),'Nombre no portátil o colisión de nombres.');
    names.add(e.path.toLowerCase());
    const path=prefix+e.path;
    check(path.length<=220,'Ruta demasiado larga.');
    if(dirRow(e)){await collect(e.sha,path+'/',depth+1,ancestors);continue;}
    check(e.mode!=='100755','No se admiten archivos con permiso ejecutable.');
    check(e.mode==='100644' && e.type==='blob' && sha(e.sha),'No se admiten enlaces simbólicos, submódulos ni tipos especiales.');
    check(Number.isSafeInteger(e.size) && e.size>=0 && e.size<=MAX.file && ++count<=MAX.files && (total+=e.size)<=MAX.total,'La skill supera los límites de tamaño o número de archivos.');
    files.push({path,sha:e.sha,size:e.size});
   }
  }finally{ancestors.delete(id);}
 }
 await collect(treeId,'',0,walkAncestors);
 const blobs=new Map(),output=[];
 files.sort((x,y)=>x.path<y.path?-1:x.path>y.path?1:0);
 for(const f of files){
  if(!blobs.has(f.sha)){
   const v=await api('/git/blobs/'+f.sha);
   check(v?.sha===f.sha && v.size===f.size && v.encoding==='base64' && typeof v.content==='string','Blob GitHub no válido.');
   const str=v.content.replace(/[\r\n]/g,'');
   check(str.length===4*Math.ceil(f.size/3),'Tamaño base64 no válido.');
   const bytes=Buffer.from(str,'base64');
   check(bytes.length===f.size && bytes.toString('base64')===str && createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')===f.sha,'Contenido no coincide con el blob fijado.');
   blobs.set(f.sha,{size:f.size,str});
  }
  check(blobs.get(f.sha).size===f.size,'Tamaño contradictorio para el mismo blob.');
  output.push({path:f.path,contentBase64:blobs.get(f.sha).str});
 }
 return {source:{kind:'github',url:raw,commit:commit.sha,folder:parts.join('/')},files:output};
}
const TEXT_ONLY_EXT = /\.(?:md|markdown|txt|json|yaml|yml)$/i;
async function fetchGithubTextOnly(raw, { request = getJson } = {}) {
  const { owner, repo, ref, parts } = parse(raw);
  const base = '/repos/' + owner + '/' + repo;
  let calls = 0, wire = 0;
  const end = Date.now() + MAX.ms;
  async function api(apiPath) {
    const remainingMs = end - Date.now(), byteLimit = Math.min(MAX.json, MAX.wire - wire);
    check(++calls <= MAX.calls && remainingMs > 0 && byteLimit > 0, 'Límite de consulta GitHub alcanzado.');
    const result = await request(ORIGIN + base + apiPath, { remainingMs, byteLimit });
    check(result && result.status === 200, 'GitHub no completó la consulta (HTTP ' + (Number.isInteger(result?.status) ? result.status : 'desconocido') + '). Sin reintento.');
    const size = result.bytes === undefined ? Buffer.byteLength(JSON.stringify(result.body) ?? '') : result.bytes;
    check(Number.isSafeInteger(size) && size >= 0 && size <= byteLimit && Date.now() <= end, 'Límite de respuesta GitHub excedido.');
    wire += size;
    return result.body;
  }
  const meta = await api('');
  check(meta?.private === false && typeof meta.full_name === 'string' && meta.full_name.toLowerCase() === (owner + '/' + repo).toLowerCase(), 'Se requiere un repositorio público con ese nombre exacto.');
  const selected = ref || meta.default_branch;
  check(refOk(selected), 'Rama no admitida: usa un enlace con el SHA completo del commit.');
  const commit = await api('/commits/' + selected);
  check(sha(commit?.sha), 'GitHub no devolvió el commit solicitado.');
  const files = [], skipped = [];
  let total = 0;
  const rootPath = parts.join('/');
  async function collectDir(subPath, relPrefix, depth) {
    check(depth <= 4, 'Demasiados niveles en la skill.');
    const fullPath = subPath ? '/contents/' + subPath.split('/').map(encodeURIComponent).join('/') : '/contents';
    const entries = await api(fullPath);
    check(Array.isArray(entries), 'La ruta seleccionada no es una carpeta válida.');
    for (const e of entries) {
      if (!e || typeof e.name !== 'string' || !safePart(e.name)) {
        if (e?.name) skipped.push(String(e.name));
        continue;
      }
      const rel = relPrefix + e.name;
      if (rel.length > 220) { skipped.push(rel); continue; }
      if (e.type === 'dir') {
        if (/^(?:node_modules|\.git|dist|build|__pycache__)$/i.test(e.name)) { skipped.push(rel + '/'); continue; }
        if (depth < 4 && calls < 24) await collectDir((subPath ? subPath + '/' : '') + e.name, rel + '/', depth + 1);
        else skipped.push(rel + '/');
        continue;
      }
      if (e.type !== 'file' || !sha(e.sha) || !Number.isSafeInteger(e.size) || e.size < 0 || e.size > MAX.file) {
        skipped.push(rel);
        continue;
      }
      if (e.name !== 'SKILL.md' && !TEXT_ONLY_EXT.test(e.name)) {
        skipped.push(rel);
        continue;
      }
      if (files.length >= MAX.files || total + e.size > MAX.total) {
        skipped.push(rel);
        continue;
      }
      const blob = await api('/git/blobs/' + e.sha);
      check(blob?.sha === e.sha && blob.size === e.size && blob.encoding === 'base64' && typeof blob.content === 'string', 'Blob GitHub no válido.');
      const str = blob.content.replace(/[\r\n]/g, '');
      const buf = Buffer.from(str, 'base64');
      check(buf.length === e.size && createHash('sha1').update('blob ' + buf.length + '\0').update(buf).digest('hex') === e.sha, 'Contenido no coincide con el blob fijado.');
      total += e.size;
      files.push({ path: rel, contentBase64: str });
    }
  }
  await collectDir(rootPath, '', 0);
  check(files.some((f) => f.path === 'SKILL.md'), 'La carpeta seleccionada no contiene SKILL.md.');
  files.sort((x, y) => (x.path < y.path ? -1 : x.path > y.path ? 1 : 0));
  return { source: { kind: 'github', url: raw, commit: commit.sha, folder: rootPath }, files, skipped };
}
module.exports={fetchGithubBundle,fetchGithubTextOnly};
