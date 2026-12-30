// Real App renderer with synthetic state; no provider execution.
const assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs");
const esbuild=require("esbuild"),{chromium}=require("playwright");
const root=path.resolve(__dirname,"..");
(async()=>{
 const bundle=await esbuild.build({absWorkingDir:root,entryPoints:["ui.tsx"],bundle:true,jsx:"automatic",outfile:"cli-selector-fixture.js",write:false,loader:{".ttf":"dataurl",".svg":"dataurl"},define:{"process.env.NODE_ENV":'"production"'},plugins:[{name:"fixture-tailwind",setup(build){build.onLoad({filter:/ui\.css$/},({path:filename})=>({contents:fs.readFileSync(filename,"utf8").replace(/^@(?:import|source)[^;]+;/gm,""),loader:"css",resolveDir:path.dirname(filename)}))}}]});
 const chrome="C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
 const browser=await chromium.launch({executablePath:process.env.AB_CHROME||(process.platform==="win32"&&fs.existsSync(chrome)?chrome:undefined),headless:true});
 const p=await browser.newPage({viewport:{width:990,height:700},reducedMotion:"reduce"}),errors=[],requests=[];
 try{
 p.on("pageerror",e=>errors.push(e.message));await p.route(/^https?:/,r=>{requests.push(r.request().url());return r.abort()});await p.setContent('<div id="root"></div>');await p.addStyleTag({content:bundle.outputFiles.find(x=>x.path.endsWith(".css")).text});
 await p.evaluate(()=>{
   window.calls=[];
   if(!crypto.randomUUID){let n=0;Object.defineProperty(crypto,"randomUUID",{value:()=>("00000000-0000-4000-8000-"+String(++n).padStart(12,"0"))});}
   window.cliRows=[{engine:"codex",models:["gpt-fixture"],quota:97,observedAt:Date.now(),status:"cached"},{engine:"agy",models:["agy-fixture"],quota:0,observedAt:Date.now(),status:"cached"}];
   const state=()=>({revision:1,firstRunRequired:false,tasks:[],projects:[],rank:[],requests:[],history:[],providers:[],config:{theme:"light",mode:"Manual",thresholds:[60,30,15,5],preferred:"codex",profile:"Equilibrado",minutes:10,max:2,timeout:30},dir:"fixture",cachedCli:window.cliRows});
   window.bridge={onPage:()=>()=>{},call:async(op,x={})=>{window.calls.push(op);switch(op){
     case "state":return state();case "groupsAgentsList":case "groupsRoomsList":case "skillsWorkspaces":return [];
     case "groupsTeamPolicy":return {mode:"serial",revision:1,limit:1,active:0,reserved:0,canChange:true,localActive:0,hybrid:false,hybridTarget:null};
     case "groupsCatalog":return {local:[{name:"local-fixture"}],cli:window.cliRows};
     default:return false;
   }}};
 });
 await p.addScriptTag({content:bundle.outputFiles.find(x=>x.path.endsWith(".js")).text});
 await p.getByRole("button",{name:"Nuevo perfil",exact:true}).click();
 const engine=p.getByLabel("Motor",{exact:true}),model=p.getByLabel("Modelo",{exact:true});
 await engine.selectOption("codex");
 assert.match(await engine.locator('option[value="codex"]').textContent(),/cuota 97%.*caché/i,"known Codex quota should not show a fixed pending label");
 assert.match(await engine.locator('option[value="agy"]').textContent(),/cuota 0%.*caché/i,"zero quota is not available execution");
 assert.deepEqual(await model.locator("option").evaluateAll(els=>els.map(e=>e.value)),["","gpt-fixture"],"CLI models available from state without refresh");
 assert.equal(await model.locator('option[value=""]').textContent(),"Sin modelo seleccionado");
 assert.equal(await engine.locator('option[value="claude"]').isDisabled(),true);
 assert.equal(await p.evaluate(()=>window.calls.includes("groupsCatalog")),false,"opening profile must not call local catalog or provider automatically");
 await engine.selectOption("agy");assert.ok(await model.locator('option[value="agy-fixture"]').count());
 await p.evaluate(()=>{window.cliRows=[{engine:"codex",models:["gpt-fixture"],quota:null,observedAt:null,status:"unknown"},{engine:"agy",models:[],quota:null,observedAt:null,status:"unknown"}]});
 await p.waitForFunction(()=>document.querySelector('select[aria-label="Motor"] option[value="agy"]')?.textContent?.includes("sin comprobar"),{},{timeout:8000});
 assert.match(await engine.locator('option[value="codex"]').textContent(),/cuota sin verificar/i);
 assert.match(await engine.locator('option[value="agy"]').textContent(),/sin comprobar/i);
 assert.deepEqual(await model.locator("option").evaluateAll(els=>els.map(e=>e.value)),[""]);
 await p.evaluate(()=>{window.cliRows=[{engine:"codex",models:["gpt-fixture"],quota:150,observedAt:Date.now(),status:"cached"},{engine:"agy",models:["agy-fixture"],quota:55,observedAt:null,status:"cached"}]});
 await p.waitForFunction(()=>document.querySelector('select[aria-label="Motor"] option[value="agy"]')?.textContent?.includes("cuota sin verificar"),{},{timeout:8000});
 assert.match(await engine.locator('option[value="codex"]').textContent(),/cuota sin verificar/i);
 await engine.selectOption("ollama");await p.getByRole("button",{name:"Actualizar catálogo",exact:true}).click();
 await model.locator('option[value="local-fixture"]').waitFor({state:"attached"});
 const calls=await p.evaluate(()=>window.calls);assert.equal(calls.filter(x=>x==="groupsCatalog").length,1);assert.ok(!calls.some(x=>["run","refresh","groupsTurnConfirm","groupsHandoffExecute","groupsCliModelInfo"].includes(x)));
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
 console.log("CLI profile selector PASS: cached quota, zero, unknown, malformed quota, automatic state models, separate local refresh; no provider execution.");
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
