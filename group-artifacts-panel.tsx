import { useEffect, useMemo, useState } from "react";
import { Download, ExternalLink, FileText, FolderOpen, Image as ImageIcon, MessageSquare, RefreshCw, Search } from "lucide-react";
import "./group-artifacts-panel.css";

export type GroupArtifact = {
  id: string; roomId: string; taskId: string; turnId: string; agentId: string;
  agentLabel: string; messageId?: string; name: string; relative: string;
  mime: string; kind: "image" | "document"; size: number; createdAt: number;
};
type Preview = {image?: string; text?: string; width?: number; height?: number};
type Filter = "all" | "document" | "image";
const call = (op:string, value:Record<string,unknown>)=>window.bridge.call(op,value);
const sizeText = (n:number)=>n<1024?n+" B":n<1048576?(n/1024).toFixed(0)+" KB":(n/1048576).toFixed(1)+" MB";
const dateText = (n:number)=>new Date(n).toLocaleString("es-ES",{dateStyle:"short",timeStyle:"short"});
const ext = (a:GroupArtifact)=>a.name.split(".").pop()?.toUpperCase()||"ARCH";
function validItem(v:any, roomId:string):v is GroupArtifact{
 return !!v&&v.roomId===roomId&&typeof v.id==="string"&&/^[a-f0-9]{64}$/.test(v.id)&&typeof v.agentId==="string"&&typeof v.agentLabel==="string"&&typeof v.name==="string"&&typeof v.relative==="string"&&typeof v.mime==="string"&&["image","document"].includes(v.kind)&&Number.isSafeInteger(v.size)&&v.size>0&&Number.isFinite(v.createdAt);
}
function usePreview(a?:GroupArtifact, enabled=true){
 const [v,setV]=useState<{id:string;data:Preview}>();
 useEffect(()=>{
  let live=true;
  if(a&&enabled)void call("groupsArtifactPreview",{roomId:a.roomId,id:a.id}).then((raw:any)=>{
    if(!live||!raw||typeof raw!=="object")return;
    const data:Preview={};
    if(typeof raw.image==="string"&&raw.image.length<=5600000&&/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(raw.image))data.image=raw.image;
    if(typeof raw.text==="string")data.text=raw.text.slice(0,4000);
    if(Number.isSafeInteger(raw.width)&&Number.isSafeInteger(raw.height))Object.assign(data,{width:raw.width,height:raw.height});
    setV({id:a.id,data});
  }).catch(()=>{if(live)setV({id:a.id,data:{}});});
  return ()=>{live=false};
 },[a?.roomId,a?.id,enabled]);
 return v?.id===a?.id?v?.data:undefined;
}
function FileBadge({a}:{a:GroupArtifact}){
 return <span className={"artifact-badge "+(a.kind==="image"?"image":ext(a).toLowerCase())}>{a.kind==="image"?<ImageIcon size={20}/>:<><FileText size={21}/><small>{ext(a)}</small></>}</span>;
}
function Thumbnail({a,enabled}:{a:GroupArtifact;enabled:boolean}){
 const p=usePreview(a,enabled&&a.kind==="image");
 return <div className="artifact-card-preview">{p?.image?<img alt="" src={p.image} loading="lazy"/>:<FileBadge a={a}/>}</div>;
}
export function GroupArtifactsView({roomId,selected,onSelect,onCount}:{roomId:string;selected?:GroupArtifact;onSelect:(a?:GroupArtifact)=>void;onCount:(n:number)=>void}){
 const [items,setItems]=useState<GroupArtifact[]>([]),[query,setQuery]=useState(""),[filter,setFilter]=useState<Filter>("all"),[order,setOrder]=useState("recent"),[refresh,setRefresh]=useState(0),[notice,setNotice]=useState(""),[loading,setLoading]=useState(true);
 useEffect(()=>{
  let live=true;setLoading(true);setItems([]);onSelect(undefined);setNotice("");
  void call("groupsArtifactsList",{roomId}).then((r:any)=>{
   if(!live)return;if(!r||!Array.isArray(r.items))throw Error("Lista no verificable");
   const next=r.items.slice(0,80).filter((x:any)=>validItem(x,roomId));
   setItems(next);onCount(next.length);
   if(r.truncated||r.incomplete)setNotice("Algunos resultados no están disponibles o superan el límite. Actualiza cuando terminen las tareas.");
  }).catch(()=>{if(live){onCount(0);setNotice("No se pudo consultar la biblioteca. Puedes actualizarla.");}}).finally(()=>{if(live)setLoading(false)});
  return()=>{live=false};
 },[roomId,refresh,onCount,onSelect]);
 const shown=useMemo(()=>items.filter(a=>(filter==="all"||a.kind===filter)&&[a.name,a.relative,a.agentLabel].some(s=>s.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))).sort((a,b)=>order==="name"?a.name.localeCompare(b.name,"es"):b.createdAt-a.createdAt||a.name.localeCompare(b.name,"es")),[items,filter,query,order]);
 const groups=useMemo(()=>{const map=new Map<string,GroupArtifact[]>();for(const a of shown){const rows=map.get(a.agentId)||[];rows.push(a);map.set(a.agentId,rows);}return [...map.values()];},[shown]);
 const thumbnails=new Set(shown.filter(a=>a.kind==="image").slice(0,8).map(a=>a.id));
 return <section className="artifact-library" aria-label="Biblioteca de resultados">
  <div className="artifact-library-heading"><h2>Archivos del grupo</h2><button disabled={loading} onClick={()=>setRefresh(n=>n+1)} title="Actualizar archivos" aria-label="Actualizar archivos"><RefreshCw size={15}/></button></div>
  <label className="artifact-search"><Search size={16}/><input aria-label="Buscar archivos" placeholder="Buscar archivos" value={query} onChange={e=>setQuery(e.target.value)}/></label>
  <div className="artifact-filter">
    {([["all","Todos"],["document","Documentos"],["image","Imágenes"]] as const).map(([v,label])=><button key={v} aria-pressed={filter===v} onClick={()=>setFilter(v)}>{label}</button>)}
    <select aria-label="Orden de archivos" value={order} onChange={e=>setOrder(e.target.value)}><option value="recent">Más recientes</option><option value="name">Nombre</option></select>
  </div>
  {notice&&<p role="status">{notice}</p>}
  {loading?<div className="artifact-empty">Buscando entregables terminados…</div>:!shown.length?<div className="artifact-empty"><FolderOpen size={30}/><b>{items.length?"Sin coincidencias":"Aún no hay entregables"}</b><p>{items.length?"Cambia la búsqueda o el filtro.":"Aquí aparecerán los documentos e imágenes nuevos o modificados por tareas CLI completadas. No se escanea el proyecto original."}</p></div>:
    groups.map(rows=><section className="artifact-agent-section" key={rows[0].agentId}><h3><span className="artifact-avatar">{rows[0].agentLabel.slice(0,1).toUpperCase()}</span>{rows[0].agentLabel}<small>{rows.length} {rows.length===1?"archivo":"archivos"}</small></h3>
      <div className="artifact-grid">{rows.map(a=><button type="button" className="artifact-item" key={a.id} aria-label={a.name} aria-pressed={selected?.id===a.id} onClick={()=>onSelect(a)}>
       {a.kind==="image"?<Thumbnail a={a} enabled={thumbnails.has(a.id)}/>:<FileBadge a={a}/>}
       <span className="artifact-item-label"><b>{a.name}</b><small>{sizeText(a.size)} · {dateText(a.createdAt)}</small></span><ExternalLink size={14} aria-hidden="true"/>
      </button>)}</div></section>)
  }
  <small className="artifact-foot">Archivos locales del worktree de cada tarea. Si se modifican o desaparecen, actualiza. No se comparten automáticamente con los agentes.</small>
 </section>;
}
export function GroupArtifactDetail({item,onOrigin,canOrigin}:{item?:GroupArtifact;onOrigin:()=>void;canOrigin:boolean}){
 const p=usePreview(item);const [action,setAction]=useState(""),[notice,setNotice]=useState<{id:string;text:string}>();
 async function run(op:"groupsArtifactOpen"|"groupsArtifactSave"){
  if(!item||action)return;setAction(op);setNotice(undefined);
  try{
   const r:any=await call(op,{roomId:item.roomId,id:item.id});
   setNotice({id:item.id,text:r?.saved===true?"Archivo guardado.":r?.opened===true?"Archivo abierto.":"Operación cancelada o no verificada."});
  }catch{setNotice({id:item.id,text:"No se pudo completar. Actualiza la biblioteca; no se sobrescriben archivos."});}
  finally{setAction("");}
 }
 return <div className="team-inspector artifact-inspector">
   <div className="team-kicker"><FileText size={15}/> Detalle del archivo</div>
   {!item?<div className="artifact-empty"><FolderOpen size={27}/><p>Selecciona un archivo para consultar su detalle.</p></div>:<>
    <div className="artifact-detail-name"><FileBadge a={item}/><div><h3>{item.name}</h3><small>{item.kind==="image"?"Imagen":ext(item)} · {sizeText(item.size)}</small></div></div>
    <div className="artifact-detail-preview">{p?.image?<img src={p.image} alt={"Vista previa de "+item.name}/>:p?.text?<pre>{p.text}</pre>:<><FileBadge a={item}/><span>Vista previa no disponible</span></>}</div>
    <dl className="artifact-metadata"><dt>Agente</dt><dd>{item.agentLabel}</dd><dt>Registrado</dt><dd>{dateText(item.createdAt)}</dd><dt>Tipo</dt><dd>{item.mime==="text/plain"?ext(item):item.kind==="image"?"Imagen "+ext(item):ext(item)}</dd><dt>Tamaño</dt><dd>{sizeText(item.size)}</dd>{p?.width&&p.height?<><dt>Dimensiones</dt><dd>{p.width} × {p.height}</dd></>:null}</dl>
    <button className="team-primary" disabled={!!action} onClick={()=>void run("groupsArtifactOpen")}><ExternalLink size={14}/> Abrir</button>
    <button disabled={!!action} onClick={()=>void run("groupsArtifactSave")}><Download size={14}/> Guardar</button>
    <button disabled={!canOrigin||!!action} onClick={onOrigin}><MessageSquare size={14}/> Ver mensaje de origen</button>
    {notice?.id===item.id&&<small role="status">{notice.text}</small>}
    <small>Abre documentos en la aplicación del sistema. El contenido generado no es una instrucción de confianza.</small>
   </>}
 </div>;
}
