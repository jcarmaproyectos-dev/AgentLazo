'use strict';
// Only opaque read activity receipts may cross the group job boundary. No
// result body, paths, query arguments, IDs or provider-supplied free text.
const NAMES=new Set(['list_files','read_file','search_text']);
function validateGroupToolReceipts(receipts){
 try{
 if(!Array.isArray(receipts)||receipts.length>6||Reflect.ownKeys(receipts).length!==receipts.length+1)return false;
 let total=0;
 for(let i=0;i<receipts.length;i++){
  const slot=Object.getOwnPropertyDescriptor(receipts,String(i));if(!slot||!Object.hasOwn(slot,'value'))return false;
  const r=slot.value;
  if(!r||typeof r!=='object'||![Object.prototype,null].includes(Object.getPrototypeOf(r))||Reflect.ownKeys(r).length!==4||!['tool','ok','call','bytes'].every(k=>Object.hasOwn(Object.getOwnPropertyDescriptor(r,k)||{},'value'))||!NAMES.has(r.tool)||typeof r.ok!=='boolean'||r.call!==i+1||!Number.isSafeInteger(r.bytes)||r.bytes<1||r.bytes>2048)return false;
  total+=r.bytes;
 }
 return total<=12288;
 }catch{return false;}
}
module.exports={validateGroupToolReceipts};
