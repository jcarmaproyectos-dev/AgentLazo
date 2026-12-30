const revealOrbit=require("./orbit-helper.cjs");
// Regression: visual navigation + preferences, synthetic IPC only.
const assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs");
const esbuild=require("esbuild"),{chromium}=require("playwright");
const root=path.resolve(__dirname,"..");
(async()=>{
 const bundle=await esbuild.build({
  absWorkingDir:root,entryPoints:["ui.tsx"],bundle:true,jsx:"automatic",outfile:"visual-settings-fixture.js",write:false,
  loader:{".ttf":"dataurl",".svg":"dataurl"},define:{"process.env.NODE_ENV":'"production"'},
  plugins:[{name:"fixture-tailwind",setup(build){build.onLoad({filter:/ui\.css$/},({path:filename})=>({contents:fs.readFileSync(filename,"utf8").replace(/^@(?:import|source)[^;]+;/gm,""),loader:"css",resolveDir:path.dirname(filename)}))}}]
 });
 const systemChrome="C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
 const executablePath=process.env.AB_CHROME||(process.platform==="win32"&&fs.existsSync(systemChrome)?systemChrome:undefined);
 const browser=await chromium.launch({executablePath,headless:true});
 const errors=[],requests=[];
 try{
 for(const reducedMotion of ["reduce","no-preference"]){
 const p=await browser.newPage({viewport:{width:990,height:700},reducedMotion});
 p.on("pageerror",e=>errors.push(e.message));await p.route(/^https?:/,r=>{requests.push(r.request().url());return r.abort()});
 await p.setContent('<style>html,body{margin:0}</style><div id="root"></div>');
 await p.addStyleTag({content:bundle.outputFiles.find(x=>x.path.endsWith(".css")).text});
 await p.evaluate(()=>{
  let config={theme:"light",mode:"Manual",thresholds:[60,30,15,5],preferred:"codex",profile:"Equilibrado",minutes:10,max:2,timeout:30};
  window.calls=[];
  if(!crypto.randomUUID){let n=0;Object.defineProperty(crypto,"randomUUID",{value:()=>("00000000-0000-4000-8000-"+String(++n).padStart(12,"0"))});}
  const state=()=>({revision:1,firstRunRequired:false,tasks:[],projects:[],rank:[],requests:[],history:[],providers:[],config:{...config},dir:"fixture"});
  window.bridge={onPage:()=>()=>{},call:async(op,x={})=>{window.calls.push({op,x});switch(op){
    case "state":return state();case "config":config={...config,...x};return true;
    case "groupsAgentsList":case "groupsRoomsList":case "skillsWorkspaces":return [];
    case "groupsTeamPolicy":return {mode:"serial",revision:1,limit:1,active:0,reserved:0,canChange:true,localActive:0,hybrid:false,hybridTarget:null};
    default:return false;
  }}};
 });
 await p.addScriptTag({content:bundle.outputFiles.find(x=>x.path.endsWith(".js")).text});
 const top=p.locator(".alz-orbit-buttons button[data-destination]");
 await revealOrbit(p,"Ajustes");
 assert.equal(await top.count(),7);
 await p.locator(".alz-orbit-buttons button[data-destination='6']").click();
 await p.locator("main.alz-settings-page").waitFor({state:"visible"});
 for(const [width,height,expected] of [[990,700,810],[1366,800,1120]]){
  await p.setViewportSize({width,height});
  const box=await p.locator("main.alz-settings-page").boundingBox();
  assert.ok(Math.abs(box.width-expected)<=2, "Ajustes conserva ancho de la base Mac: "+JSON.stringify(box));
  assert.ok(Math.abs(box.x-(width-expected)/2)<=2,"Ajustes centrados al retirar el menú lateral");
 }
 await p.setViewportSize({width:990,height:700});
 const side=p.locator(".alz-orbit-buttons button[data-destination]");
 assert.equal(await side.count(),7);
 assert.equal(await p.locator(".alz-orbit-buttons [aria-current]").getAttribute("data-destination"),"6");
 await p.locator(".alz-appearance .dark-sample").click();
 assert.equal(await p.locator(".alz-appearance .dark-sample").getAttribute("aria-pressed"),"true");
 assert.equal(await p.locator(".shell.light").count(),1,"theme changes only after Save");
 assert.equal(await p.evaluate(()=>window.calls.filter(x=>x.op==="config").length),0);
 await p.getByRole("button",{name:"Guardar cambios"}).click();
 await p.locator(".shell.dark").waitFor();
 assert.equal(await p.evaluate(()=>window.calls.filter(x=>x.op==="config").length),1);
 assert.equal(await p.evaluate(()=>window.calls.find(x=>x.op==="config").x.theme),"dark");
 assert.equal(await p.locator(".alz-percentages input").count(),4);
 await (await revealOrbit(p,"Inicio")).click();
 await p.locator(".alz-orbit-buttons [aria-current='page']").waitFor({state:"attached"});
 assert.equal(await p.locator(".alz-orbit-buttons [aria-current='page']").getAttribute("data-destination"),"10");
 await p.waitForFunction(()=>document.querySelectorAll(".alz-nav-marker").length===0);
 await p.close();
 }
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
 console.log("Visual settings/navigation PASS: 2 motion modes, 7 consolidated routes, theme saved explicitly, no mock network/page errors.");
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
