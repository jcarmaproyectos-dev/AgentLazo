const revealOrbit=require("./orbit-helper.cjs");
// Synthetic navigation test; no providers, external network or real account data.
const assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs");
const esbuild=require("esbuild"),{chromium}=require("playwright");
const root=path.resolve(__dirname,"..");
const names=["Agentes","Proyectos","Analíticas","Ajustes","IA local","Skills","Inicio"];
const destIds=[1,2,5,6,7,8,10];
const luminance=color=>{
 const vals=color.match(/\d+(?:\.\d+)?/g).slice(0,3).map(v=>Number(v)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
 return .2126*vals[0]+.7152*vals[1]+.0722*vals[2];
};
const contrast=(a,b)=>{const aL=luminance(a),bL=luminance(b);return (Math.max(aL,bL)+.05)/(Math.min(aL,bL)+.05)};
(async()=>{
 const bundle=await esbuild.build({absWorkingDir:root,stdin:{contents:`import React from "react";import {createRoot} from "react-dom/client";import {TeamPanel} from "./team-panel";createRoot(document.querySelector("#root")).render(<TeamPanel active={true} openClassic={n=>window.routes.push(n)}/>);`,resolveDir:root,loader:"tsx"},bundle:true,jsx:"automatic",outfile:"navigation-fixture.js",write:false,define:{"process.env.NODE_ENV":'"production"'}});
 const systemChrome="C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
 const executablePath=process.env.AB_CHROME||(process.platform==="win32"&&fs.existsSync(systemChrome)?systemChrome:undefined);
 const browser=await chromium.launch({executablePath,headless:true});
 try {
  for(const blocked of [false,true]) {
   const page=await browser.newPage({viewport:{width:990,height:700},reducedMotion:"reduce"});
   const errors=[],requests=[];
   page.on("pageerror",e=>errors.push(e.message));
   await page.route(/^https?:/,r=>{requests.push(r.request().url());return r.abort()});
   await page.setContent('<style>html,body{margin:0}</style><div class="shell alz-team-shell light"><div class="body"><main class="team-page"><div id="root" class="alz-team-host"></div></main></div></div>');
   await page.addStyleTag({content:fs.readFileSync(path.join(root,"ui.css"),"utf8").replace(/^@(?:import|source)[^;]+;/gm,"")});
   for(const out of bundle.outputFiles.filter(x=>x.path.endsWith(".css"))) await page.addStyleTag({content:out.text});
   let themeCss=fs.readFileSync(path.join(root,"lazo.css"),"utf8");
   // Inline the exact local fonts into this source-only fixture; no remote font or network dependency.
   for(const font of ["Manrope-Regular.ttf","Manrope-SemiBold.ttf"]){
    themeCss=themeCss.replace("./fonts/"+font,"data:font/ttf;base64,"+fs.readFileSync(path.join(root,"fonts",font)).toString("base64"));
   }
   await page.addStyleTag({content:themeCss});
   await page.evaluate(async()=>{for(const weight of [400,600]){const faces=await document.fonts.load(weight+" 14px Manrope");if(!faces.length||faces.some(f=>f.status!=="loaded"))throw Error("Manrope fixture font not loaded");}});
   await page.evaluate(blocked=>{
    const rooms=Array.from({length:16},(_,i)=>({id:"room"+i,revision:1,title:"Sala fixture "+i,workspaceId:"space",participantIds:[],createdAt:Date.now()}));
    const messages=["succeeded","running","failed","queued"].map((state,i)=>({id:"message"+i,seq:i+1,turnId:"fixture",author:{kind:"agent",label:"Fixture"},text:"Mensaje "+i,state,createdAt:Date.now()}));
    window.routes=[];
    window.bridge={call:async(op,x)=>{switch(op){
     case "groupsAgentsList":return [];
     case "groupsRoomsList":return rooms;
     case "skillsWorkspaces":return [{id:"space",name:"Fixture",skills:[]}];
     case "groupsRoomRead":return {room:rooms.find(r=>r.id===x.id),messages,turns:[],seq:4};
     case "groupsTeamPolicy":return {mode:"serial",revision:1,limit:1,active:blocked?1:0,reserved:0,canChange:!blocked,localActive:0,hybrid:false,hybridTarget:null};
     default:return false;
    }}};
   },blocked);
   await page.addScriptTag({content:bundle.outputFiles[0].text});
   await page.getByRole("button",{name:"Sala fixture 0",exact:true}).waitFor();
   const nav=page.getByRole("navigation",{name:"Navegación principal"});
   assert.equal(await nav.count(),1,"Studio must expose first-level navigation, not a collapsed panel beneath conversation history");
   const buttons=nav.locator("[data-destination]");
   assert.equal(await buttons.count(),names.length);
   const usage=page.locator('[aria-label="Actividad local del equipo"]');
   await usage.getByText(/CLI/).count(); // its text resides in the small itself
   await page.waitForFunction(()=>document.querySelector('[aria-label="Actividad local del equipo"]')?.textContent?.startsWith("CLI"));
   const controls=[
    page.getByRole("combobox",{name:"Modo de ejecución del equipo"}),
    usage,
    page.getByRole("button",{name:"Actualizar política local"}),
    page.getByRole("button",{name:"Navegador",exact:true}),
   ];
   async function assertVisible(locator,size,label){
    const box=await locator.boundingBox();
    assert.ok(box&&box.width>0&&box.height>0&&box.x>=0&&box.y>=0&&box.x+box.width<=size.width+0.5&&box.y+box.height<=size.height+0.5,`${label} clipped at ${size.width}x${size.height}: ${JSON.stringify(box)}`);
    assert.ok(await locator.evaluate(el=>{const r=el.getBoundingClientRect();const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return el.contains(hit)||hit===el}),`${label} covered`);
    return box;
   }
   for(const theme of ["light","dark"]){
    await page.locator(".shell").evaluate((el,theme)=>el.className="shell alz-team-shell "+theme,theme);
    for(const size of [{width:990,height:700},{width:1280,height:800},{width:990,height:540},{width:850,height:540}]){
     await page.setViewportSize(size);
     await page.locator(".team-sidebar").evaluate(el=>el.scrollTop=el.scrollHeight);
     for(const name of names) await assertVisible(await revealOrbit(page,name),size,theme+" "+name);
     assert.equal(await nav.locator(".orb:visible").count(),5);
     await revealOrbit(page,"Inicio");
     const boxes=[];
     for(const [i,control] of controls.entries()) boxes.push(await assertVisible(control,size,theme+" header "+i));
     assert.ok(boxes.every((b,i)=>!i||boxes[i-1].x+boxes[i-1].width<=b.x+0.5),"header activity and controls must not overlap");
     assert.ok(await usage.evaluate(el=>el.scrollWidth<=el.clientWidth+1),"the activity counter text must not be clipped");
     assert.match(await usage.innerText(),/CLI [01]\/1 · local 0\/1 · 0 reservas/);
     const status=await page.locator(".team-message .team-status").evaluateAll(els=>els.map(el=>({text:el.textContent,color:getComputedStyle(el).color,bg:getComputedStyle(el).backgroundColor})));
     assert.deepEqual(status.map(x=>x.text),["Respuesta recibida","En curso","Error","En cola"]);
     assert.equal(new Set(status.map(x=>x.bg)).size,4,"Success, running, failure and queued must not share a semantic color");
     assert.ok(status.every(x=>contrast(x.color,x.bg)>=4.5),"status badge contrast");
    }
    assert.equal(await nav.getByRole("button",{name:"Inicio",exact:true}).getAttribute("aria-current"),"page");
    await page.evaluate(()=>window.routes=[]);
    for(let idx=0;idx<6;idx++){
     const routeId=destIds[idx];
     const btn=await revealOrbit(page,names[idx]);
     const shouldBlock=blocked&&[1,2,6,7,8,9].includes(routeId);
     assert.equal(await btn.isDisabled(),shouldBlock,names[idx]);
     if(!shouldBlock){await btn.focus();await btn.press("Enter");}
    }
    assert.deepEqual(await page.evaluate(()=>window.routes),destIds.slice(0,6).filter(i=>!blocked||![1,2,6,7,8,9].includes(i)));
    if(!blocked){
     await page.setViewportSize({width:990,height:700});
     const output=path.resolve(process.env.AB_SHOTS||path.join(root,"../verification-output"));fs.mkdirSync(output,{recursive:true});
     await page.evaluate(logo=>{document.querySelector(".team-brand img").src=logo;document.activeElement?.blur();document.querySelector(".team-sidebar").scrollTop=0;document.querySelector(".team-stream").scrollTop=0;},"data:image/svg+xml;base64,"+fs.readFileSync(path.join(root,"public","agentlazo-logo.svg")).toString("base64"));
     await page.screenshot({path:path.join(output,`studio-navigation-${theme}-990x700.png`)});
    }
   }
   assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
   await page.close();
  }
  console.log("Studio navigation: 7 consolidated routes reachable in both themes at 4 viewport sizes; keyboard route mapping, activity, semantic statuses, fonts and active-task restrictions PASS; no external calls.");
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
