'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {validateGroupToolReceipts}=require('../core/group-tool-receipts.cjs');
test('only ordered bounded read activity receipts, no paths, args or result body',()=>{
 const first={tool:'read_file',ok:true,call:1,bytes:120},valid=[first,{tool:'search_text',ok:false,call:2,bytes:64}];
 assert.equal(validateGroupToolReceipts([]),true);assert.equal(validateGroupToolReceipts(valid),true);
 assert.equal(validateGroupToolReceipts(Array.from({length:6},(_,i)=>({tool:'list_files',ok:true,call:i+1,bytes:2048}))),true);
 for(const r of [null,{},[{...first,tool:'read_skill_reference'}],[{...first,path:'private.txt'}],[{...first,args:{}}],[{...first,result:'private'}],[{...first,bytes:2049}],[{...first,bytes:0}],[{...first,bytes:NaN}],[{...first,call:2}],[{...first,ok:'true'}],[first,first],Array(7).fill(first)])assert.equal(validateGroupToolReceipts(r),false);
 const hidden={...first};Object.defineProperty(hidden,'raw',{value:'private'});assert.equal(validateGroupToolReceipts([hidden]),false);assert.equal(validateGroupToolReceipts(Array(1)),false);
});
