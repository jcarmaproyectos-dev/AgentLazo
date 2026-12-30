// Exercise the built renderer through its actual initial entry point; all IPC is synthetic.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),http=require("node:http");
const {chromium}=require("playwright");
const root=path.resolve(__dirname,".."),dist=path.resolve(process.env.AB_UI_DIST||path.join(root,"dist"));
const server=http.createServer((req,res)=>{
  const u=new URL(req.url,"http://127.0.0.1"),f=path.resolve(dist,u.pathname==="/"
    ?"index.html":u.pathname.slice(1));
  if(!f.startsWith(dist+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404).end();return}
  const types={".html":"text/html",".js":"application/javascript",".css":"text/css",".svg":"image/svg+xml",".gif":"image/gif",".png":"image/png"};
  res.writeHead(200,{"Content-Type":types[path.extname(f)]||"application/octet-stream"});
  fs.createReadStream(f).pipe(res);
});
const chrome="C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const executablePath=process.env.AB_CHROME||(process.platform==="win32"&&fs.existsSync(chrome)?chrome:undefined);
const safeCalls=new Set(["state","groupsAgentsList","groupsRoomsList","groupsTeamPolicy","skillsWorkspaces"]);
(async()=>{
  let browser;
  try{
    await new Promise((ok,fail)=>{server.once("error",fail);server.listen(0,"127.0.0.1",ok)});
    const origin="http://127.0.0.1:"+server.address().port;
    browser=await chromium.launch({executablePath,headless:true});
    async function scenario(label,options={}){
      const page=await browser.newPage({viewport:{width:990,height:540},reducedMotion:options.reduced?"reduce":"no-preference"});
      const errors=[],external=[],blocked=[],gifRequests=[];
      page.on("pageerror",e=>errors.push(e.message));
      await page.route("**/*",route=>{
        const url=new URL(route.request().url());
        if(url.origin!==origin){external.push(url.href);return route.abort()}
        if(url.pathname==="/agentlazo-splash.gif"){
          gifRequests.push(url.pathname);
          if(options.broken)return route.abort();
          if(options.stalled){blocked.push(route);return;}
        }
        return route.continue();
      });
      await page.addInitScript(()=>{
        window.__calls=[];
        window.bridge={onPage:()=>()=>{},call:async(op,x)=>{
          window.__calls.push(op);
          switch(op){
            case "state":return {revision:0,tasks:[],projects:[],rank:[],requests:[],history:[],providers:[],config:{theme:"dark",mode:"Manual",thresholds:[60,30,15,5],preferred:"codex",profile:"Equilibrado"},dir:"fixture"};
            case "groupsAgentsList":case "groupsRoomsList":case "skillsWorkspaces":return [];
            case "groupsTeamPolicy":return {mode:"serial",revision:1,limit:1,active:0,reserved:0,canChange:true,localActive:0,hybrid:false,hybridTarget:null};
            default:return false;
          }
        }};
      });
      try{
        await page.goto(origin,{waitUntil:"domcontentloaded"});
        const splash=page.locator(".launch-splash"),skip=splash.getByRole("button",{name:"Saltar animación"});
        const nav=page.getByRole("navigation",{name:"Navegación principal"});
        if(options.reduced){
          await nav.waitFor();assert.equal(await splash.count(),0);assert.equal(gifRequests.length,0);
        } else if(options.broken||options.stalled){
          if(options.stalled){
            await splash.waitFor({state:"visible",timeout:1200});
            const start=Date.now();
            await splash.waitFor({state:"detached",timeout:3600});
            assert.ok(Date.now()-start>=1800,"watchdog test must observe the stalled overlay before it is dismissed");
          } else {
            await nav.waitFor();
            await splash.waitFor({state:"detached",timeout:1200});
          }
          await nav.waitFor();assert.equal(gifRequests.length,1);
        } else {
          await splash.waitFor({state:"visible",timeout:1200});
          await skip.waitFor();
          const rect=await splash.boundingBox(); assert.ok(rect&&rect.x===0&&rect.y===0&&rect.width===990&&rect.height===540);
          if(options.skip==="click")await skip.click();
          else if(options.skip==="escape")await page.keyboard.press("Escape");
          else if(options.skip==="focus")await nav.getByRole("button",{name:"Panel",exact:true}).focus();
          else if(options.skip==="motion")await page.emulateMedia({reducedMotion:"reduce"});
          else {
            const start=Date.now();
            await splash.locator("img").waitFor();
            await page.waitForFunction(()=>document.querySelector(".launch-splash img")?.complete===true);
            await page.waitForTimeout(1100);assert.equal(await splash.count(),1,"animation should not disappear before the logo forms");
            if(process.env.AB_SPLASH_SCREENSHOT){await page.waitForTimeout(650);await page.screenshot({path:process.env.AB_SPLASH_SCREENSHOT});}
            await splash.waitFor({state:"detached",timeout:3000});assert.ok(Date.now()-start>=1400,"launch animation disappeared prematurely");
          }
          await splash.waitFor({state:"detached",timeout:1200});await nav.waitFor();
          assert.equal(gifRequests.length,1,"only the supplied local media is loaded once");
        }
        // Confirm the user can navigate and returning to Studio never replays launch.
        await nav.getByRole("button",{name:"Panel",exact:true}).click();
        await page.getByRole("button",{name:"Equipo",exact:true}).click();
        await nav.waitFor();
        assert.equal(await splash.count(),0);
        if(label.startsWith("normal")){
          await page.reload({waitUntil:"domcontentloaded"});await nav.waitFor();
          assert.equal(await splash.count(),0,"same application window must not replay animation on reload");
          assert.equal(gifRequests.length,1,"reload must not reload the startup media");
        }
        assert.ok((await page.evaluate(()=>window.__calls)).every(op=>safeCalls.has(op)),"launch/navigation triggered an unexpected IPC operation");
        assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
        console.log("PASS launch splash "+label);
      }finally{
        for(const route of blocked)await route.abort().catch(()=>{});
        await page.close();
      }
    }
    await scenario("normal playback / return to Studio");
    await scenario("skip click",{skip:"click"});
    await scenario("skip Escape",{skip:"escape"});
    await scenario("focus underlying urgent control",{skip:"focus"});
    await scenario("reduced motion changed during playback",{skip:"motion"});
    await scenario("reduced motion / no media request",{reduced:true});
    await scenario("media error / fail-open",{broken:true});
    await scenario("stalled media / watchdog",{stalled:true});
  }finally{if(browser)await browser.close();server.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
