const revealOrbit=require("./orbit-helper.cjs");
// Approved message-bubble treatment, exercised through the actual TeamPanel renderer.
const assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs");
const esbuild=require("esbuild"),{chromium}=require("playwright");
const root=path.resolve(__dirname,"..");

const luminance=color=>{
 if(color.startsWith("color(srgb "))return luminance("rgb("+color.match(/[0-9.]+/g).slice(0,3).map(v=>Math.round(Number(v)*255)).join(",")+")");
 const vals=color.match(/\d+(?:\.\d+)?/g).slice(0,3).map(v=>Number(v)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
 return .2126*vals[0]+.7152*vals[1]+.0722*vals[2];
};
const contrast=(a,b)=>{const aL=luminance(a),bL=luminance(b);return (Math.max(aL,bL)+.05)/(Math.min(aL,bL)+.05)};
(async()=>{
 const bundle=await esbuild.build({absWorkingDir:root,stdin:{contents:`import React from "react";import {createRoot} from "react-dom/client";import {TeamPanel} from "./team-panel";createRoot(document.querySelector("#root")).render(<TeamPanel active={true} openClassic={()=>{}}/>);`,resolveDir:root,loader:"tsx"},bundle:true,jsx:"automatic",outfile:"messages-fixture.js",write:false,define:{"process.env.NODE_ENV":'"production"'}});
 const systemChrome="C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
 const executablePath=process.env.AB_CHROME||(process.platform==="win32"&&fs.existsSync(systemChrome)?systemChrome:undefined);
 const browser=await chromium.launch({executablePath,headless:true});
 try {
  const page=await browser.newPage({viewport:{width:990,height:700}});
  const errors=[],requests=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.route(/^https?:/,r=>{requests.push(r.request().url());return r.abort()});
  await page.setContent('<style>html,body{margin:0}</style><div class="shell dark alz-team-shell"><div class="body"><main class="team-page"><div id="root" class="alz-team-host"></div></main></div></div>');
  await page.addStyleTag({content:fs.readFileSync(path.join(root,"ui.css"),"utf8").replace(/^@(?:import|source)[^;]+;/gm,"")});
  for(const out of bundle.outputFiles.filter(x=>x.path.endsWith(".css"))) await page.addStyleTag({content:out.text});
  await page.addStyleTag({content:fs.readFileSync(path.join(root,"lazo.css"),"utf8")});
  await page.evaluate(()=>{
   const now=Date.now();
   const agents=["a","b","c"].map((id,i)=>({id,revision:1,alias:["codex","agy","qwen"][i],label:["Codex","Antigravity","Qwen"][i],color:["#376353","#924d3c","#bca7ff"][i],enabled:true,engine:["codex","agy","ollama"][i],model:null}));
   const room={id:"room",revision:1,title:"Revisión de la app",workspaceId:"space",participantIds:agents.map(a=>a.id)};
   const author=id=>({kind:"agent",id,label:agents.find(a=>a.id===id).label});
   const fence=String.fromCharCode(96).repeat(3),longWord="L".repeat(900),exactCode="const x = '"+longWord+"';";
   const messages=[
    {id:"m1",seq:1,turnId:"t1",author:{kind:"user",label:"Tú"},text:"Hola a todos",createdAt:now},
    {id:"m2",seq:2,turnId:"t1",author:author("a"),text:"Revisaré el código.\n\n"+fence+"js\n"+exactCode+"\n"+fence+"\n\n"+longWord,createdAt:now,state:"succeeded"},
    {id:"m3",seq:3,turnId:"t1",author:author("b"),text:"Plan revisado.",createdAt:now,model:"Gemini"},
    {id:"m4",seq:4,turnId:"t1",author:author("a"),text:"Terminado.",createdAt:now+1000},
    {id:"m5",seq:5,turnId:"t1",author:author("c"),text:"**Resultado** local.",createdAt:now+2000},
   ];
   window.fixtureAgents=agents;
   const second={...room,id:"other",title:"Otra sala"};
   window.fixtureCode=exactCode;window.fixtureMessages=messages;
   window.bridge={call:async(op,x)=>{switch(op){
    case "groupsAgentsList":return agents;
    case "groupsRoomsList":return [room,second];
    case "skillsWorkspaces":return [{id:"space",name:"AgentLazo",skills:[]}];
    case "groupsRoomRead":
     if(x.id==="other")return {room:second,messages:[messages[2],messages[3]],turns:[],seq:4};
     return {room,messages:[...messages].reverse(),turns:[],seq:messages.length};
    case "groupsTeamPolicy":return {mode:"serial",revision:1,limit:1,active:0,reserved:0,canChange:true,localActive:0,hybrid:false,hybridTarget:null};
    default:return false;
   }}};
  });
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  await page.locator(".team-message").nth(4).waitFor();
  await page.setViewportSize({width:1366,height:800});
  const tabs=page.locator('.alz-orbit-buttons button,.team-browser-button,.team-policy button');
  const tabCount=await tabs.count();
  assert.equal(tabCount,9);
  for (let i=0;i<tabCount;i++){
    await page.mouse.move(1100,400);
    const button=tabs.nth(i);
    if(await button.getAttribute("data-destination"))await revealOrbit(page,await button.getAttribute("aria-label"));
    await button.hover();
    const motions=await button.locator("svg").evaluate(svg=>svg.getAnimations({subtree:true}).filter(a=>a.animationName?.startsWith("alz-")).map(a=>[a.animationName,a.effect.getComputedTiming().endTime]));

    assert.ok(motions.length && motions.every(([,ms])=>ms<=1000));
  }
  await page.mouse.move(0,0);
  await page.emulateMedia({reducedMotion:"reduce"});
  await revealOrbit(page,await tabs.nth(6).getAttribute("aria-label"));
  await tabs.nth(6).hover();
  assert.equal(await tabs.nth(6).locator('svg').evaluate(s=>s.getAnimations({subtree:true}).length),0);
  await page.mouse.move(0,0);
  await page.emulateMedia({reducedMotion:"no-preference"});
  await page.locator("#orbit-hub").click();
  await page.setViewportSize({width:990,height:700});
  const colors=async()=>page.locator(".team-message .team-bubble").evaluateAll(els=>els.map(e=>getComputedStyle(e).backgroundColor));
  const speakers=async()=>page.locator(".team-message:not(.mine)").evaluateAll(els=>els.map(e=>getComputedStyle(e).getPropertyValue("--speaker").trim()));
  const initial=await colors();
  assert.equal(initial[0],"rgb(65, 85, 215)");
  assert.equal(initial[1],initial[3]);
  assert.equal(new Set(initial).size,4);
  assert.deepEqual(await speakers(),["#376353","#924d3c","#376353","#bca7ff"]);
  for(const theme of ["dark","light"]) {
   await page.locator(".shell").evaluate((el,theme)=>el.className="shell alz-team-shell "+theme,theme);
   for(const size of [{width:1280,height:800},{width:990,height:700},{width:850,height:540}]){
    await page.setViewportSize(size);
    const layout=await page.locator(".team-message").evaluateAll(els=>els.map(el=>{
     const b=el.querySelector(".team-bubble"),meta=el.querySelector(".team-msg-meta");
     const rect=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width}};
     const style=getComputedStyle(b);
     return {message:rect(el),bubble:rect(b),meta:rect(meta),color:style.color,background:style.backgroundColor,radius:parseFloat(style.borderRadius),body:innerWidth,metaColor:getComputedStyle(meta.querySelector("b")).color,metaBG:getComputedStyle(document.querySelector(".team-room")).backgroundColor}
    }));
    for(const [i,l] of layout.entries()){
     assert.ok(l.radius>=4,"bubbles are rounded");
     assert.ok(l.bubble.left>=l.message.left-1&&l.bubble.right<=l.message.right+1&&l.bubble.right<=l.body+1,"message width must not overflow");
     assert.ok(l.meta.bottom<=l.bubble.top+1,"sender and time sit above the bubble");
     assert.ok(contrast(l.color,l.background)>=4.5,`text contrast ${theme} ${i}`);
     assert.ok(contrast(l.metaColor,l.metaBG)>=4.5,`sender contrast ${theme} ${i}`);
     if(i===0) assert.ok(l.bubble.left>l.message.left+15&&Math.abs(l.bubble.right-l.message.right)<2,"user message aligns right");
     else assert.ok(Math.abs(l.bubble.left-l.message.left)<2,"agent message aligns left");
    }
    const code=await page.locator(".team-message .lp-code pre").evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,text:el.innerText}));
    assert.ok(code.width<code.scroll,"wide code scrolls inside its own block");
    assert.equal(code.text,await page.evaluate(()=>window.fixtureCode));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   }
   const copy=page.getByRole("button",{name:"Copiar",exact:true});
   await copy.focus();
   assert.equal(await copy.evaluate(el=>document.activeElement===el),true);
   assert.ok(await copy.evaluate(el=>parseFloat(getComputedStyle(el).outlineWidth)>=2),"copy button retains keyboard focus ring");
   if(theme==="light"){
    const [mine,first,second,repeat,third]=await colors();
    assert.equal(mine,"rgb(57, 75, 212)");
    assert.equal(first,repeat);
    assert.equal(new Set([first,second,third]).size,3);
    assert.ok([first,second,third].every(c=>luminance(c)>.7));
   }else {
    assert.deepEqual(await colors(),initial);
    assert.ok(initial.slice(1).every(c=>luminance(c)<.12));
    assert.equal(await page.locator(".team-message:not(.mine) .team-bubble").first().evaluate(e=>getComputedStyle(e).borderLeftWidth),"3px");
   }
  }
  await page.locator(".shell").evaluate(el=>el.className="shell alz-team-shell dark");
  await page.getByRole("button",{name:"Otra sala",exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll(".team-message").length===2);
  assert.deepEqual(await colors(),[initial[2],initial[1]]);
  await page.evaluate(()=>{window.fixtureAgents[0].color="#99c9ff"});
  await page.getByRole("button",{name:"Actualizar salas",exact:true}).click();
  await page.waitForFunction(()=>getComputedStyle(document.querySelectorAll(".team-message")[1]).getPropertyValue("--speaker").trim()==="#99c9ff");
  await page.getByRole("button",{name:"Revisión de la app",exact:true}).click();
  await page.locator(".team-message").nth(4).waitFor();
  const updated=await colors();
  assert.notEqual(updated[1],initial[1]);
  assert.deepEqual(updated,[initial[0],updated[1],initial[2],updated[1],initial[4]]);
  await page.evaluate(()=>{window.fixtureAgents[0].color="#376353"});
  // Visual receipt from the same renderer, with short fictional responses.
  await page.setViewportSize({width:1280,height:800});
  await page.locator(".shell").evaluate(el=>el.className="shell alz-team-shell dark");
  await page.evaluate(logo=>{
   document.querySelector(".team-brand img").src=logo;
   window.fixtureMessages[1].text="Revisaré el código y prepararé una solución. Primero compruebo los requisitos.";
   window.fixtureMessages[2].text="Plan revisado. Puedo validar las rutas de navegación.";
   window.fixtureMessages[3].text="He terminado la revisión.";
   window.fixtureMessages[4].text="**Resultado local:** no hay solicitudes externas.";
  },"data:image/svg+xml;base64,"+fs.readFileSync(path.join(root,"public","agentlazo-logo.svg")).toString("base64"));
  await page.getByRole("button",{name:"Actualizar salas",exact:true}).click();
  await page.getByText("He terminado la revisión.",{exact:true}).waitFor();
  await page.locator(".team-stream").evaluate(el=>el.scrollTop=0);
  await page.evaluate(()=>document.activeElement?.blur());
  const output=path.resolve(process.env.AB_SHOTS||path.join(root,"../verification-output"));fs.mkdirSync(output,{recursive:true});
  await page.screenshot({path:path.join(output,"studio-messages-1280x800.png")});
  await page.evaluate(()=>{
    window.arrivals=[];
    document.addEventListener("animationstart",e=>{if(e.animationName==="team-arrive")window.arrivals.push(e.target.dataset.messageSeq)});
    const pane=document.querySelector(".team-stream");
    pane.scrollTop=pane.scrollHeight;
  });
  const append=async seq=>{
    await page.evaluate(seq=>window.fixtureMessages.push({...window.fixtureMessages[4],id:"m"+seq,seq,text:"Nueva respuesta "+seq}),seq);
    await page.getByRole("button",{name:"Actualizar salas",exact:true}).click();
    await page.getByText("Nueva respuesta "+seq,{exact:true}).waitFor();
  };
  await append(6);
  await page.waitForFunction(()=>window.arrivals.length>0,null,{timeout:3000});
  assert.deepEqual(await page.evaluate(()=>window.arrivals),["6"]);
  await page.emulateMedia({reducedMotion:"reduce"});
  await append(7);
  assert.equal(await page.locator(".team-message").last().evaluate(el=>getComputedStyle(el).animationName),"none");
  assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
  console.log("Message bubbles: approved palette, stable participant color, alignment, dark/light WCAG contrast, long text and code, keyboard copy, 3 widths PASS.");
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
