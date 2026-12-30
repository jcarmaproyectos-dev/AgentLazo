'use strict';
const {entries}=require('./skills-directory.json');
// Renderer supplies an identifier only; no arbitrary URL or command is accepted.
const sources=new Map(entries.map(e=>[e.id,e]));
const skillPath=/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/tree\/main\/(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+$/;
const repoRoot=/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const externalGuides=new Set(["https://docs.zapier.com/mcp/home"]);
function sourceFor(id){
  if(typeof id!=='string'||!sources.has(id))throw Error('Skill del directorio desconocida');
  const entry=sources.get(id),url=entry.source;
  const skill=entry.kind==="skill"&&skillPath.test(url);
  const reference=entry.sourceOnly===true&&["plugin","connector"].includes(entry.kind)&&
    (skillPath.test(url)||repoRoot.test(url)||(entry.kind==="connector"&&externalGuides.has(url)));
  if(!skill&&!reference)throw Error('Origen del directorio no válido');
  return url;
}
module.exports={sourceFor};
