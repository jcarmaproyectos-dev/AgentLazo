'use strict';
// Profile-local welcome marker. Does not grant engine access or change task policy.
const KIND='ui', KEY='first-run';
function initializeFirstRun(s){
 if(s.get(KIND,KEY)===null)s.set(KIND,KEY,{version:1,status:'complete'});
}
function firstRunRequired(s){
 const value=s.get(KIND,KEY);return value?.version===1&&value.status==='pending';
}
function completeFirstRun(s,x){
 if(!x||typeof x!=='object'||Array.isArray(x)||![Object.prototype,null].includes(Object.getPrototypeOf(x))||Object.keys(x).length!==1||!Object.hasOwn(x,'theme')||![null,'light','dark'].includes(x.theme))throw Error('Configuración inicial inválida');
 s.db.exec('BEGIN IMMEDIATE');
 try {
  if(firstRunRequired(s)){
   if(x.theme!==null)s.set('config','app',{...(s.get('config','app')??{}),theme:x.theme});
   s.set(KIND,KEY,{version:1,status:'complete'});
  }
  s.db.exec('COMMIT');return true;
 }catch(error){try{s.db.exec('ROLLBACK')}catch{};throw error}
}
module.exports={initializeFirstRun,firstRunRequired,completeFirstRun};
