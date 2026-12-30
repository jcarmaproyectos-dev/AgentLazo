// First-run wizard through the actual App renderer, entirely synthetic IPC.
const assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs");
const esbuild=require("esbuild"),{chromium}=require("playwright");
const root=path.resolve(__dirname,"..");
(async()=>{
 const bundle=await esbuild.build({
  absWorkingDir:root,entryPoints:["ui.tsx"],bundle:true,jsx:"automatic",outfile:"first-run-fixture.js",write:false,
  loader:{".ttf":"dataurl",".svg":"dataurl"},define:{"process.env.NODE_ENV":'"production"'},
  plugins:[{name:"fixture-tailwind",setup(build){build.onLoad({filter:/ui\.css$/},({path:filename})=>({contents:fs.readFileSync(filename,"utf8").replace(/^@(?:import|source)[^;]+;/gm,""),loader:"css",resolveDir:path.dirname(filename)}))}}]
 });
 const systemChrome="C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
 const executablePath=process.env.AB_CHROME||(process.platform==="win32"&&fs.existsSync(systemChrome)?systemChrome:undefined);
 const browser=await chromium.launch({executablePath,headless:true});
 const script=bundle.outputFiles.find(x=>x.path.endsWith(".js")).text;
 const css=bundle.outputFiles.find(x=>x.path.endsWith(".css")).text;
 const errors=[],requests=[];
 async function setup(options={}){
  const page=await browser.newPage({viewport:{width:990,height:700},reducedMotion:"reduce"});
  page.on("pageerror",e=>errors.push(e.message));await page.route(/^https?:/,r=>{requests.push(r.request().url());return r.abort()});
  await page.setContent('<style>html,body{margin:0}</style><div id="root"></div>');await page.addStyleTag({content:css});
  await page.evaluate(options=>{
   let required=options.required===undefined?true:options.required;
   let theme=options.theme||"light";window.calls=[];window.checkVariant=options.checkVariant||"available";
   // about:blank is not a secure context; provide synthetic local chat IDs only for this fixture.
   if(!crypto.randomUUID){let n=0;Object.defineProperty(crypto,"randomUUID",{value:()=>`00000000-0000-4000-8000-${String(++n).padStart(12,"0")}`});}
   window.saveVariant=options.saveVariant||"ok";
   const state=()=>({revision:1,tasks:[],projects:[],rank:[],requests:[],history:[],providers:[],config:{theme,mode:"Manual",thresholds:[60,30,15,5],preferred:"codex",profile:"Equilibrado"},dir:"fixture",...(required==="missing"?{}:{firstRunRequired:required})});
   window.bridge={onPage:()=>()=>{},call:async(op,x={})=>{window.calls.push({op,x});switch(op){
    case "state":return state();
    case "onboardingStatus":
     if(window.checkVariant==="error")throw Error("fixture");
     return {at:Date.now(),commands:{git:true,codex:true,agy:false,ollama:true,claude:null},ollama:window.checkVariant==="available"?{service:"available",version:"0.1.0",localModels:2}:{service:"unavailable",version:null,localModels:null}};
    case "download":return true;
    case "firstRunComplete":
     if(window.saveVariant==="error")throw Error("fixture");
     if(window.saveVariant==="unverified")return true;
     if(required!==true)throw Error("fixture: not pending");
     if(x.theme)theme=x.theme;required=false;return true;
    case "groupsAgentsList":case "groupsRoomsList":case "skillsWorkspaces":return [];
    case "groupsTeamPolicy":return {mode:"serial",revision:1,limit:1,active:0,reserved:0,canChange:true,localActive:0,hybrid:false,hybridTarget:null};
    default:return false;
   }}};
  },options);
  await page.addScriptTag({content:script});
  return page;
 }
 async function outbound(page){return page.evaluate(()=>window.calls.filter(c=>c.op!=="state"));}
 async function assertPending(page){
  const panel=page.getByRole("region",{name:"Configuración inicial"});
  await panel.waitFor({timeout:5000});
  assert.deepEqual(await outbound(page),[],"Opening wizard only reads state; no agents or tools start automatically");
  return panel;
 }
 try {
  let page=await setup();
  const panel=await assertPending(page);
  assert.equal(await panel.getByRole("radio",{name:"Claro",exact:true}).isChecked(),true);
  assert.equal(await panel.getByRole("radio",{name:"Oscuro",exact:true}).isChecked(),false);
  await panel.getByRole("radio",{name:"Oscuro",exact:true}).check();
  assert.ok(await page.locator(".shell.dark").isVisible(),"theme preview updates before saving");
  assert.deepEqual(await outbound(page),[]);
  await panel.getByRole("button",{name:"Continuar",exact:true}).click();
  assert.equal(await panel.getByText("Sin comprobar",{exact:true}).count(),5);
  assert.deepEqual(await outbound(page),[]);
  for(const size of [{width:990,height:700},{width:850,height:540}]){
   await page.setViewportSize(size);
   for(const name of ["Saltar configuración","Continuar","Volver"]){
    const box=await panel.getByRole("button",{name,exact:true}).boundingBox();
    assert.ok(box&&box.y>=0&&box.y+box.height<=size.height&&box.x>=0&&box.x+box.width<=size.width,name+" must remain accessible");
   }
  }
  await panel.getByRole("button",{name:"Comprobar entorno local",exact:true}).click();
  await panel.getByText("2 modelos locales candidatos",{exact:false}).waitFor();
  assert.equal(await panel.getByText("Detectado",{exact:true}).count(),3);
  assert.equal(await panel.getByText("No detectado",{exact:true}).count(),1);
  assert.equal(await panel.getByText("Sin comprobar",{exact:true}).count(),1);
  await panel.getByText(/Adaptador pendiente/).waitFor();
  for(const [id,label,visible] of [["git","Descargar Git","Descargar"],["codex","Instalación oficial de Codex CLI","Cómo instalar"],["agy","Instalación oficial de Antigravity CLI","Cómo instalar"],["ollama","Descargar Ollama","Descargar"],["claude","Instalación oficial de Claude Code","Cómo instalar"]]){
   const link=panel.getByRole("button",{name:label,exact:true});
   assert.equal((await link.innerText()).trim(),visible);
   await link.click();
  }
  assert.deepEqual(await outbound(page),[{op:"onboardingStatus",x:{}},...["git","codex","agy","ollama","claude"].map(id=>({op:"download",x:{id}}))]);
  await page.evaluate(()=>window.checkVariant="error");
  await panel.getByRole("button",{name:"Comprobar entorno local",exact:true}).click();
  await panel.getByRole("alert").waitFor();
  await panel.getByRole("button",{name:"Continuar",exact:true}).click();
  await panel.getByRole("radio",{name:"Ir a Agentes",exact:true}).check();
  await panel.getByRole("button",{name:"Finalizar configuración",exact:true}).click();
  await page.getByRole("region",{name:"Asistente de conexión"}).waitFor({timeout:5000}).catch(async e=>{console.error("after finish",await page.evaluate(()=>({body:document.body.innerText.slice(0,2000),calls:window.calls.slice(-20)})),errors);throw e;});
  assert.equal(await panel.count(),0);
  assert.ok(await page.locator(".shell.dark").isVisible());
  assert.deepEqual((await outbound(page)).filter(c=>c.op==="firstRunComplete"),[{op:"firstRunComplete",x:{theme:"dark"}}]);
  await page.waitForTimeout(2700);
  assert.equal(await panel.count(),0,"refresh cannot reopen completed wizard");
  await page.close();

  page=await setup({theme:"dark"});
  const skipPanel=await assertPending(page);
  await skipPanel.getByRole("radio",{name:"Claro",exact:true}).check();
  await skipPanel.getByRole("button",{name:"Saltar configuración",exact:true}).click();
  await page.getByRole("navigation",{name:"Navegación principal"}).waitFor();
  assert.ok(await page.locator(".shell.dark").isVisible(),"skip preserves saved theme");
  assert.deepEqual((await outbound(page)).filter(c=>c.op==="firstRunComplete"),[{op:"firstRunComplete",x:{theme:null}}]);
  await page.close();

  page=await setup({saveVariant:"error"});
  const failPanel=await assertPending(page);
  await failPanel.getByRole("button",{name:"Saltar configuración",exact:true}).click();
  await page.getByRole("navigation",{name:"Navegación principal"}).waitFor();
  await page.getByRole("alert").filter({hasText:"No se pudo guardar"}).waitFor();
  await page.waitForTimeout(2700);
  assert.equal(await failPanel.count(),0,"failure allows current session even while pending");
  assert.deepEqual((await outbound(page)).filter(c=>c.op==="firstRunComplete"),[{op:"firstRunComplete",x:{theme:null}}]);
  await page.close();

  page=await setup({saveVariant:"unverified"});
  const unverified=await assertPending(page);
  await unverified.getByRole("button",{name:"Saltar configuración",exact:true}).click();
  await page.getByRole("navigation",{name:"Navegación principal"}).waitFor();
  await page.getByRole("alert").filter({hasText:"No se pudo guardar"}).waitFor();
  await page.close();

  for(const required of [false,"missing"]){
   page=await setup({required});
   await page.getByRole("navigation",{name:"Navegación principal"}).waitFor();
   assert.equal(await page.getByRole("region",{name:"Configuración inicial"}).count(),0);
   assert.equal((await outbound(page)).some(c=>["onboardingStatus","firstRunComplete","download"].includes(c.op)),false);
   await page.close();
  }
  assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
  console.log("First-run actual renderer: inert startup, theme preview/save, manual discovery and links, errors, skip, persistence verification, existing/legacy profiles PASS.");
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
