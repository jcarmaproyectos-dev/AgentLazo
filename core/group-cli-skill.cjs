'use strict';
// A separate explicit CLI reference. Resolves only an assigned, verified skill
// in the managed workspace. No execution, paths from the renderer, or network.
const MAX=4096,HEX=/^[a-f0-9]{64}$/;
const CONTROL=/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\r]/;
// Conservative known credential indicators, not a general DLP guarantee.
const SECRET=/(?:-----BEGIN [^-]*(?:PRIVATE KEY|PGP PRIVATE KEY)-----|(?:\b(?:password|passwd|secret|api[_ -]?key|access[_ -]?token|refresh[_ -]?token|client[_ -]?secret|authorization|aws_secret_access_key|credential)\b["']?\s*[:=]\s*["']?[^\s,;}{]{4,})|\b(?:AKIA[A-Z0-9]{16}|gh[pousr]_[A-Za-z0-9]{15,}|github_pat_[A-Za-z0-9_]{15,}|sk-[A-Za-z0-9_-]{12,}|nvapi-[A-Za-z0-9_-]{10,}|AIza[A-Za-z0-9_-]{25,}|Bearer\s+[A-Za-z0-9_.-]{8,}|Basic\s+[A-Za-z0-9+/=]{8,})\b|https?:\/\/[^\s/:]+:[^\s/@]+@)/i;
const plain=x=>x!==null&&typeof x==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
const exact=(x,keys)=>plain(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const sha=x=>typeof x==='string'&&x.length===64&&HEX.test(x);
const nameOk=x=>typeof x==='string'&&x.length>0&&x.length<=64&&x.trim()===x&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(x);
const fail=()=>{throw Error('La referencia CLI debe ser una skill de texto asignada y verificada, sin datos sensibles (máximo 4 KiB)');};
function isCliSkillMeta(meta){
 return exact(meta,['id','name','digest','scope'])&&sha(meta.id)&&meta.digest===meta.id&&nameOk(meta.name)&&meta.scope==='cli_explicit';
}
function cliSkillMeta(ref){
 if(!exact(ref,['id','name','digest','instructions','scope'])||typeof ref.instructions!=='string'||!ref.instructions.trim()||Buffer.byteLength(ref.instructions)>MAX)fail();
 const meta={id:ref.id,name:ref.name,digest:ref.digest,scope:ref.scope};
 if(!isCliSkillMeta(meta))fail();return meta;
}
function resolveCliSkill(workspaces,workspaceId,skillId,clean){
 try{
  if(typeof workspaceId!=='string'||!workspaceId||!sha(skillId)||typeof clean!=='function')fail();
  const spaces=workspaces.listWorkspaces().filter(w=>w.id===workspaceId);if(spaces.length!==1)fail();
  const refs=spaces[0].skills.filter(s=>s.id===skillId);if(refs.length!==1)fail();
  const assigned=refs[0],skill=workspaces.read(skillId);
  if(assigned.integrity!=='verified'||assigned.digest!==skillId||skill.id!==skillId||skill.digest!==skillId||skill.name!==assigned.name||!nameOk(skill.name)||skill.risk?.blockedNative!==false||skill.risk.tools!==false||skill.risk.executable!==false)fail();
  const instructions=typeof skill.instructions==='string'?skill.instructions.replace(/\r\n/g,'\n'):skill.instructions;
  if(typeof instructions!=='string'||!instructions.trim()||Buffer.byteLength(instructions)>MAX||CONTROL.test(instructions)||SECRET.test(instructions)||clean(instructions)!==instructions)fail();
  const ref={id:skillId,name:skill.name,digest:skillId,instructions,scope:'cli_explicit'};cliSkillMeta(ref);return ref;
 }catch{fail();}
}
module.exports={resolveCliSkill,cliSkillMeta,isCliSkillMeta};
