// Claude discovery/session controls, synthetic IPC only; never launches a CLI or opens external URLs.
const assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs");
const esbuild=require("esbuild"),{chromium}=require("playwright");
const root=path.resolve(__dirname,"..");
(async()=>{
 const bundle=await esbuild.build({absWorkingDir:root,stdin:{contents:`import React from "react";import {createRoot} from "react-dom/client";import {OnboardingPanel} from "./onboarding-panel";createRoot(document.querySelector("#root")).render(<OnboardingPanel call={(op,x)=>window.fixture(op,x)} act={(op,x)=>window.fixture(op,x)} go={()=>{}}/>);`,resolveDir:root,loader:"tsx"},bundle:true,jsx:"automatic",write:false,define:{"process.env.NODE_ENV":'"production"'}});
 const systemChrome="C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
 const executablePath=process.env.AB_CHROME||(process.platform==="win32"&&fs.existsSync(systemChrome)?systemChrome:undefined);
 const browser=await chromium.launch({executablePath,headless:true});
 try {
  const page=await browser.newPage({viewport:{width:990,height:700}});
  const requests=[],errors=[];
  await page.route(/^https?:/,r=>{requests.push(r.request().url());return r.abort()});page.on("pageerror",e=>errors.push(e.message));
  await page.setContent('<div class="shell light"><div class="body"><main id="root"></main></div></div>');
  await page.addStyleTag({content:fs.readFileSync(path.join(root,"ui.css"),"utf8").replace(/^@(?:import|source)[^;]+;/gm,"")});
  await page.evaluate(()=>{
   window.calls=[];window.detection="detected";window.session="authenticated";window.variant="normal";
   window.fixture=async(op,x={})=>{
    window.calls.push({op,x});
    if(op==="claudeDetect"||op==="claudeSession"){
     if(window.variant==="error")throw Error("PRIVATE_FIXTURE_SECRET");
     const status=op==="claudeDetect"?window.detection:window.session;
     if(window.variant==="malformed")return {status,quota:"infinite",executionEnabled:true,account:"PRIVATE_FIXTURE_SECRET"};
     if(window.variant==="slow")await new Promise(r=>setTimeout(r,200));
     return {status,quota:"unknown",executionEnabled:false};
    }
    if(op==="onboardingStatus")return {at:Date.now(),commands:{git:true,codex:null,agy:null,ollama:false,claude:window.generalClaude??false},ollama:{service:"unavailable",version:null,localModels:null}};
    return true;
   };
  });
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const card=page.getByRole("region",{name:"Claude Code preparación"});
  await card.waitFor();
  const detect=card.getByRole("button",{name:"Detectar Claude Code",exact:true});
  const session=card.getByRole("button",{name:"Comprobar sesión de Claude",exact:true});
  const copy=card.getByRole("button",{name:"Copiar comando de acceso",exact:true});
  await detect.waitFor({timeout:5000});
  assert.deepEqual(await page.evaluate(()=>window.calls),[]);
  assert.equal(await session.isDisabled(),true,"must detect native CLI first");
  await card.getByText("Sesión sin comprobar",{exact:true}).waitFor();
  await card.getByText("Cuota desconocida",{exact:true}).waitFor();
  await card.getByText("Ejecución pendiente",{exact:true}).waitFor();

  for(const [status,label,disabled] of [["not_found","Claude CLI no detectada",true],["unsupported","Comprobación de sesión no disponible en este sistema",true],["unknown","No se pudo verificar Claude CLI",true],["detected","Claude CLI detectada · sesión sin comprobar",false]]){
   await page.evaluate(status=>window.detection=status,status);await detect.click();await card.getByText(label,{exact:true}).waitFor();
   assert.equal(await session.isDisabled(),disabled);
   assert.deepEqual(await page.evaluate(()=>window.calls.at(-1)),{op:"claudeDetect",x:{}});
  }

  for(const [status,label] of [["authenticated","Sesión iniciada verificada"],["not_authenticated","Sin sesión iniciada"],["unknown","Sesión desconocida · no verificada"],["cancelled","Comprobación cancelada · sesión sin verificar"]]){
   await page.evaluate(status=>window.session=status,status);await session.click();await card.getByText(label,{exact:true}).waitFor();
   assert.deepEqual(await page.evaluate(()=>window.calls.at(-1)),{op:"claudeSession",x:{}});
   assert.equal(await session.isDisabled(),false);
  }
  await page.evaluate(()=>window.variant="slow");await session.click();
  assert.ok(await detect.isDisabled());assert.ok(await session.isDisabled());assert.ok(await copy.isDisabled());
  await card.getByText("Comprobación cancelada · sesión sin verificar",{exact:true}).waitFor();
  await page.evaluate(()=>window.variant="normal");
  await copy.click();assert.deepEqual(await page.evaluate(()=>window.calls.at(-1)),{op:"onboardingCopy",x:{id:"claude"}});
  await card.getByText("Claude CLI detectada · sesión sin comprobar",{exact:true}).waitFor();
  await card.getByRole("button",{name:"Instalación oficial",exact:true}).click();
  assert.deepEqual(await page.evaluate(()=>window.calls.at(-1)),{op:"download",x:{id:"claude"}});

  await page.evaluate(()=>{window.variant="malformed";window.session="authenticated"});
  await session.click();await card.getByText("Sesión desconocida · no verificada",{exact:true}).waitFor();
  assert.equal(await card.getByText("Sesión iniciada verificada",{exact:true}).count(),0);
  assert.equal(await card.getByText(/PRIVATE_FIXTURE_SECRET/).count(),0);
  await page.evaluate(()=>window.variant="error");await session.click();await card.getByText("Sesión desconocida · no verificada",{exact:true}).waitFor();
  assert.equal(await card.getByText(/PRIVATE_FIXTURE_SECRET/).count(),0);

  await page.evaluate(()=>{window.variant="normal";window.generalClaude=false});await page.getByRole("button",{name:"Comprobar entorno local",exact:true}).click();
  await card.getByText("Claude CLI no detectada",{exact:true}).waitFor();
  assert.equal(await session.isDisabled(),true);
  await page.evaluate(()=>window.generalClaude=true);await page.getByRole("button",{name:"Comprobar entorno local",exact:true}).click();
  await card.getByText("Claude CLI detectada · sesión sin comprobar",{exact:true}).waitFor();
  assert.equal(await session.isDisabled(),false);
  assert.ok((await page.evaluate(()=>window.calls)).every(c=>["claudeDetect","claudeSession","onboardingCopy","download","onboardingStatus"].includes(c.op)));
  assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
  console.log("Claude UI: inert mount, native detection, explicit session checks, missing/unsupported/authenticated/disconnected/unknown/cancelled, malformed and error fail-closed, manual login links, guard and no network PASS.");
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
