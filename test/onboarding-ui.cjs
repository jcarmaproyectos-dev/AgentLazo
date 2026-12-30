// Synthetic renderer: only fixture metadata; no real clipboard, browser opens, models or provider calls.
const assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs");
const esbuild=require("esbuild"),{chromium}=require("playwright");
const root=path.resolve(__dirname,"..");
(async()=>{
  const bundle=await esbuild.build({absWorkingDir:root, stdin:{contents:`
    import React from 'react'; import {createRoot} from 'react-dom/client';
    import {OnboardingPanel} from './onboarding-panel';
    createRoot(document.querySelector('#root')).render(<OnboardingPanel call={(op,x)=>window.fixture(op,x)} act={(op,x)=>window.fixture(op,x)} go={p=>window.openedPage=p}/>);
  `,resolveDir:root,loader:"tsx"},bundle:true,jsx:"automatic",write:false,define:{"process.env.NODE_ENV":'"production"'}});
  const browser=await chromium.launch({...(process.env.AB_CHROME?{executablePath:process.env.AB_CHROME}:{}),headless:true});
  try {
    const page=await browser.newPage({viewport:{width:1250,height:860}});
    const requests=[],errors=[];
    await page.route(/^https?:/,r=>{requests.push(r.request().url());return r.abort()});
    page.on("pageerror",e=>errors.push(e.message));
    await page.setContent('<div class="shell"><div class="body"><main id="root"></main></div></div>');
    await page.addStyleTag({content:fs.readFileSync(path.join(root,"ui.css"),"utf8").replace(/^@(?:import|source)[^;]+;/gm,"")});
    await page.evaluate(()=>{
      window.calls=[];window.variant="available";
      window.fixture=async(op,x)=>{
        window.calls.push({op,x});
        if(op==="onboardingStatus"){
          if(window.variant==="error")throw Error("fixture");
          return {at:Date.now(),commands:{git:true,codex:true,agy:false,ollama:true,claude:false},
            ollama:window.variant==="available"?{service:"available",version:"0.1.0",localModels:2}:{service:"unavailable",version:null,localModels:null}};
        }
        return true;
      };
    });
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const check=page.getByRole("button",{name:"Comprobar entorno local"});
    await check.waitFor();
    assert.deepEqual(await page.evaluate(()=>window.calls),[]);
    assert.equal(await page.getByText("Sin comprobar",{exact:true}).count(),5);
    await check.click();
    await page.getByText(/2 modelos locales candidatos/).waitFor();
    assert.equal(await page.getByText("Detectado",{exact:true}).count(),3);
    await page.getByText(/Adaptador pendiente/).waitFor();
    assert.equal(await page.getByRole("button",{name:"Copiar comando del servidor"}).count(),0);
    await page.getByRole("region",{name:"Ollama preparación"}).getByRole("button",{name:"Instalación oficial"}).click();
    assert.deepEqual(await page.evaluate(()=>window.calls.at(-1)),{op:"download",x:{id:"ollama"}});
    await page.getByRole("button",{name:"Abrir IA local"}).click();
    assert.equal(await page.evaluate(()=>window.openedPage),7);
    await page.evaluate(()=>window.variant="unavailable");
    await check.click();
    await page.getByText(/Servicio local no disponible/).waitFor();
    await page.getByRole("button",{name:"Copiar comando del servidor"}).click();
    assert.deepEqual(await page.evaluate(()=>window.calls.at(-1)),{op:"onboardingCopy",x:{id:"ollama"}});
    await page.evaluate(()=>window.variant="error");await check.click();
    await page.getByRole("alert").waitFor();
    assert.equal(await page.getByText("Sin comprobar",{exact:true}).count(),5);
    await page.getByRole("button",{name:"Abrir Equipo"}).click();
    assert.equal(await page.evaluate(()=>window.openedPage),10);
    assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
    console.log("onboarding renderer: 4 scenarios PASS; no external requests");
  } finally {await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
