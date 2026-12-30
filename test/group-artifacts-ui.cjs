'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),esbuild=require('esbuild'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
(async()=>{
 const bundle=await esbuild.build({absWorkingDir:root,stdin:{contents:"import React from 'react';import{createRoot}from'react-dom/client';import{TeamPanel}from'./team-panel';createRoot(document.querySelector('#root')).render(<TeamPanel active={true} openClassic={()=>{}}/>);",resolveDir:root,loader:'tsx'},bundle:true,jsx:'automatic',outfile:'artifacts-fixture.js',write:false,define:{'process.env.NODE_ENV':'"production"'}});
 const chrome='C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',browser=await chromium.launch({executablePath:process.env.AB_CHROME||(process.platform==='win32'&&fs.existsSync(chrome)?chrome:undefined),headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1280,height:800}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route(/^https?:/,r=>r.abort());
  await page.setContent('<div class="shell light alz-team-shell"><div class="body"><main class="team-page"><div id="root" class="alz-team-host"></div></main></div></div>');
  await page.addStyleTag({content:fs.readFileSync(path.join(root,'ui.css'),'utf8').replace(/^@(?:import|source)[^;]+;/gm,'')});
  for(const out of bundle.outputFiles.filter(x=>x.path.endsWith('.css')))await page.addStyleTag({content:out.text});
  await page.addStyleTag({content:fs.readFileSync(path.join(root,'lazo.css'),'utf8')});
  await page.evaluate((image)=>{
   const room={id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',revision:1,kind:'group',title:'Proyecto Aurora',workspaceId:'ws',participantIds:['a','b'],createdAt:Date.now()};
   const agents=[{id:'a',revision:1,alias:'astra',label:'Astra',engine:'codex',model:null,color:'#385a73',role:'',enabled:true},{id:'b',revision:1,alias:'neon',label:'Neon',engine:'agy',model:null,color:'#375c63',role:'',enabled:true}];
   const shared={roomId:room.id,taskId:'task',turnId:'turn',messageId:'msg',size:64,createdAt:Date.now()};
   const items=[{...shared,id:'a'.repeat(64),agentId:'a',agentLabel:'Astra',name:'Informe.pdf',relative:'Informe.pdf',mime:'application/pdf',kind:'document'},{...shared,id:'b'.repeat(64),agentId:'b',agentLabel:'Neon',name:'Portada.png',relative:'Portada.png',mime:'image/png',kind:'image',size:atob(image.split(',')[1]).length}];
   window.calls=[];window.bridge={call:async(op,x={})=>{window.calls.push({op,x});switch(op){
    case 'groupsAgentsList':return agents;case 'groupsRoomsList':return [room];case 'skillsWorkspaces':return [{id:'ws',name:'Repo',skills:[]}];
    case 'groupsTeamPolicy':return {mode:'serial',revision:1,limit:1,active:0,reserved:0,canChange:true,localActive:0,hybrid:false,hybridTarget:null};
    case 'groupsRoomRead':return {room,messages:[{id:'msg',seq:1,turnId:'turn',author:{kind:'user',label:'Tú'},text:'Crea el informe',state:'sent',createdAt:Date.now()}],turns:[],seq:1};
    case 'groupsArtifactsList':return {items,truncated:false,incomplete:0};case 'groupsArtifactPreview':return x.id==='b'.repeat(64)?{image}:{};
    case 'groupsArtifactSave':return {saved:true};default:return false;
   }}};
  }, 'data:image/png;base64,'+fs.readFileSync(path.join(root,'public','icon.png')).toString('base64'));
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  await page.getByRole('button',{name:'Proyecto Aurora',exact:true}).click();
  await page.getByRole('button',{name:'Archivos',exact:true}).click();
  await page.getByRole('heading',{name:'Archivos del grupo'}).waitFor();
  await page.getByRole('button',{name:'Imágenes',exact:true}).click();
  await page.getByRole('button',{name:'Portada.png',exact:true}).click();
  assert.equal(await page.getByRole('button',{name:'Informe.pdf',exact:true}).count(),0);
  if(process.env.ALZ_ARTIFACT_SCREENSHOT){
   await page.getByRole('button',{name:'Todos',exact:true}).click();
   await page.getByRole('img',{name:'Vista previa de Portada.png'}).waitFor();
   await page.evaluate((logo)=>{for(const image of document.querySelectorAll('img[src$="agentlazo-logo.svg"]'))image.src=logo;},'data:image/svg+xml;base64,'+fs.readFileSync(path.join(root,'public','agentlazo-logo.svg')).toString('base64'));
   await page.screenshot({path:process.env.ALZ_ARTIFACT_SCREENSHOT});
  }
  await page.getByRole('button',{name:'Guardar',exact:true}).click();
  await page.getByText('Archivo guardado.').waitFor();
  await page.getByRole('button',{name:'Ver mensaje de origen'}).click();
  await page.getByText('Crea el informe',{exact:true}).waitFor();
  assert.equal(await page.getByRole('heading',{name:'Archivos del grupo'}).count(),0);
  assert.deepEqual(errors,[]);
  assert.equal(await page.evaluate(()=>window.calls.some(x=>x.op==='groupsArtifactSave'&&x.x.id==='b'.repeat(64))),true);
  console.log('Biblioteca UI: filtros, detalle, guardar y origen PASS');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
