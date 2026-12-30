export type ThinkVal=boolean|'off'|'low'|'medium'|'high'|'xhigh'|'auto';
export type NumKey='num_ctx'|'temperature'|'top_p'|'num_predict'|'repeat_penalty';
export type Drafts=Record<NumKey,string>;
export type Settings={num_ctx:number;temperature:number;top_p:number;num_predict?:number;repeat_penalty:number;keep_alive:string|number;think?:ThinkVal};
export const defaults:Settings={num_ctx:8192,temperature:0.2,top_p:0.9,num_predict:undefined,repeat_penalty:1.1,keep_alive:'5m',think:false};
export const ctxPresets:Array<[string,number]>=[['4K',4096],['8K',8192],['16K',16384],['32K',32768],['64K',65536]];
export const numSpecs:Record<NumKey,[string,number,number,boolean,boolean]>={num_ctx:['Contexto',1024,65536,true,false],temperature:['Temperatura',0,2,false,false],top_p:['Top P',0.05,1,false,false],num_predict:['Máx. tokens',1,65536,true,true],repeat_penalty:['Repetición',0.5,2.5,false,false]};
export const toDrafts=(s:Partial<Settings>):Drafts=>({num_ctx:String(s.num_ctx??defaults.num_ctx),temperature:String(s.temperature??defaults.temperature),top_p:String(s.top_p??defaults.top_p),num_predict:typeof s.num_predict==='number'?String(s.num_predict):'',repeat_penalty:String(s.repeat_penalty??defaults.repeat_penalty)});
export function parseDraftOptions(drafts:Drafts):{values:Partial<Record<NumKey,number>>;error:string}{const values:Partial<Record<NumKey,number>>={};for(const key of Object.keys(numSpecs) as NumKey[]){const [label,min,max,integer,optional]=numSpecs[key];const raw=drafts[key].trim();if(!raw){if(optional)continue;return{values,error:`${label}: escribe un valor (${min}–${max})`};}const n=Number(raw);if(!Number.isFinite(n)||n<min||n>max||(integer&&!Number.isInteger(n)))return{values,error:`${label}: debe ser ${integer?'entero ':''}entre ${min} y ${max}`};values[key]=n;}return{values,error:''}}
export const thinkLabel=(v:ThinkVal)=>v===false?'Desactivado':v===true?'Activado':v==='auto'?'Automático':v;
export const parseThink=(v:string):ThinkVal=>v==='false'?false:v==='true'?true:(['off','low','medium','high','xhigh','auto'].includes(v)?v as ThinkVal:'auto');
