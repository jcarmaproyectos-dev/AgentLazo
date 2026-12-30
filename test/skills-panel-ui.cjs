// Standalone synthetic renderer: no Electron, GitHub, model, or existing user profile.
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const esbuild = require("esbuild"),
  { chromium } = require("playwright");
const root = path.resolve(__dirname, "..");
(async () => {
  const result = await esbuild.build({
    absWorkingDir: root,
    stdin: {
      contents: `import React from 'react';import{createRoot}from'react-dom/client';import{SkillsPanel}from'./skills-panel';let root=createRoot(document.querySelector('#root'));window.renderPanel=(view,active=true)=>root.render(<SkillsPanel active={active} view={view}/>);window.renderPanel('skills');`,
      resolveDir: root,
      loader: "tsx",
    },
    bundle: true,
    jsx: "automatic",
    outfile: "fixture.js",
    write: false,
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const browser = await chromium.launch({
    executablePath:
      process.env.AB_CHROME ||
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    headless: true,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 990, height: 700 },
    });
    page.setDefaultTimeout(4500);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route(/^https?:/, (r) => r.abort());
    const knownArtwork=require('../core/skill-artwork.json');
    await page.route('https://fixture.invalid/skill-artwork/*',async r=>{
      const file=new URL(r.request().url()).pathname.split('/').at(-1);
      if(!Object.values(knownArtwork).some(x=>x.file===file))return r.abort();
      return r.fulfill({path:path.join(root,'public','skill-artwork',file),contentType:file.endsWith('.png')?'image/png':'image/svg+xml'});
    });
    await page.setContent(
      '<base href="https://fixture.invalid/"><div class="shell" style="margin-left:195px;height:660px"><div id="root" style="flex:1;min-width:0"></div></div>',
    );
    await page.addStyleTag({
      content: fs
        .readFileSync(path.join(root, "ui.css"), "utf8")
        .replace(/^@(?:import|source)[^;]+;/gm, ""),
    });
    for (const out of result.outputFiles.filter((x) => x.path.endsWith(".css")))
      await page.addStyleTag({ content: out.text });
    await page.evaluate(() => {
      const d = "a".repeat(64),
        e = "b".repeat(64);
      const base = {
        name: "github-guide",
        description: "Buscar skills en repositorios",
        license: "MIT",
        compatibility: "Agent Skills",
        digest: d,
        id: "builtin-1",
        source: { kind: "builtin", url: "builtin:agentlazo", folder: "github-skill-manager" },
        files: [{ path: "SKILL.md", size: 45 }],
        risk: { executable: false, tools: false, blockedNative: false },
        instructions: "# Guía fixture",
      };
      const offered = {
        ...base,
        id: "imported-2",
        name: "project-notes",
        description: "Notas de proyecto",
        source: {
          kind: "github",
          url: "https://github.com/acme/docs",
          commit: "c".repeat(40),
          folder: "skills/notes",
        },
        digest: e,
        previewId: "preview-2",
      };
      const inert = {
        ...base,
        id: "inert-3",
        name: "demo-inerte",
        source: {kind:'local',folder:'demo-inerte'},
        digest: "f".repeat(64),
        risk: { executable: true, tools: true, blockedNative: true },
      };
      let skills = [base, inert],
        spaces = [],
        refuse = true,
        conflict = true;
      window.fixtureCalls = [];
      window.failReceipt = false;
      window.clearAssignments = () => {
        spaces[0].skills = [];
      };
      window.markIntegrity = (value) => {
        if (spaces[0]?.skills[0]) spaces[0].skills[0].integrity = value;
      };
      window.bridge = {
        call: async (op, x = {}) => {
          window.fixtureCalls.push({ op, x });
          switch (op) {
            case "firebaseDetect": return {state:"detected",version:"15.36.0"};
            case "firebaseSession": return window.fixtureCalls.filter(c=>c.op===op).length===1?{state:"cancelled"}:{state:"session",version:"15.36.0",accountMasked:"t***@example.invalid",checkedAt:Date.now()};
            case "firebaseVerify": return {state:"verified",version:"15.36.0",accountMasked:"t***@example.invalid",checkedAt:Date.now(),projects:2};
            case "download": return true;
            case "skillsCatalogSource": return true;
            case "skillsList":
              return skills;
            case "skillsWorkspaces":
              return structuredClone(spaces);
            case "skillsRead":
              return skills.find((i) => i.id === x.id);
            case "skillsPreviewGitHub":
              return offered;
            case "skillsPreviewLocal":
              return null;
            case "skillsInstall":
              if (refuse) {
                refuse = false;
                return false;
              }
              if (
                x.previewId !== offered.previewId ||
                x.digest !== offered.digest
              )
                throw Error("versión incorrecta");
              skills = [base, inert, offered];
              return offered;
            case "skillsCreateWorkspace": {
              const s = {
                id: "w-1",
                name: x.name,
                createdAt: "2026-01-01",
                skills: [],
              };
              spaces = [s];
              return s;
            }
            case "skillsAssign":
              if (conflict) {
                conflict = false;
                throw Error("Conflicto: no se sobrescribe otra versión");
              }
              spaces[0].skills = [
                {
                  name: offered.name,
                  id: offered.id,
                  digest: offered.digest,
                  integrity: "verified",
                },
              ];
              const receipt = structuredClone(spaces[0]);
              if (window.failReceipt)
                receipt.skills[0].integrity = "changed_or_missing";
              return receipt;
            case "skillsOpenWorkspace":
              return true;
            default:
              throw Error(op);
          }
        },
      };
    });
    await page.addScriptTag({
      content: result.outputFiles.find((x) => x.path.endsWith(".js")).text,
    });
    const b = (s) => page.getByRole("button", { name: s, exact: true });
    await b("github-guide").waitFor();
    assert.equal(await b("github-guide").locator('[data-skill-icon="github"]').count(),1,"Known built-in GitHub skill has its own icon");
    assert.equal(await b("demo-inerte").locator('[data-skill-icon="document"]').count(),1,"Unknown skill uses a generic icon");
    await b("Explorar skills").click();
    const kind=page.getByLabel("Tipo de recurso");
    await kind.selectOption('plugin');
    assert.equal(await page.locator('.alz-sk-directory-card').count(),7,"Plugin catalog is separate from individual skills");
    assert.equal(await b("Ver y descargar").count(),0,"Plugin packages must never enter the skill importer");
    await page.getByLabel("Buscar en el directorio").fill("Superpowers");
    await b("Abrir origen oficial").click();
    await page.getByText("Origen abierto en el navegador.").waitFor();
    assert.deepEqual(await page.evaluate(()=>window.fixtureCalls.filter(x=>x.op==='skillsCatalogSource').at(-1)),{op:'skillsCatalogSource',x:{id:'plugin-superpowers'}});
    await page.getByLabel("Buscar en el directorio").fill("");
    await kind.selectOption('connector');
    assert.equal(await page.locator('.alz-sk-directory-card').count(),6,"Six documented connectors, none presented as installed");
    assert.equal(await b("Ver y descargar").count(),0);
    await page.getByLabel("Buscar en el directorio").fill("Zapier");
    await b("Guía oficial").click();
    await page.getByText("Origen abierto en el navegador.").waitFor();
    assert.deepEqual(await page.evaluate(()=>window.fixtureCalls.filter(x=>x.op==='skillsCatalogSource').at(-1)),{op:'skillsCatalogSource',x:{id:'connector-zapier'}});
    await page.getByLabel("Buscar en el directorio").fill("");
    assert.equal(await page.evaluate(()=>window.fixtureCalls.filter(x=>['skillsInstall','skillsPreviewGitHub'].includes(x.op)).length),0);
    await kind.selectOption('skill');
    const groups=page.locator('.alz-sk-collection-card');
    const entries=page.locator('.alz-sk-directory-card:not(.alz-sk-collection-card)');
    assert.equal(await groups.count(),16,"Ten multi-skill source collections are grouped");
    assert.equal(await page.locator('.alz-sk-directory-list > article').count(),27,"Initial list shows one card per source repository");
    assert.equal(await entries.count(),11,"Single skills stay accessible without expanding collections");
    assert.equal(await groups.filter({has:page.getByRole('heading',{name:'Superpowers',exact:true})}).getByRole('button',{name:'Ver 3 skills de Superpowers'}).getAttribute('aria-expanded'),'false');
    const beforeGroup=await page.evaluate(()=>window.fixtureCalls.length);
    for(const group of await groups.all())await group.getByRole('button',{name:/Ver \d+ skills de /}).click();
    assert.equal(await entries.count(),82,"Expansion preserves each original skill without duplicates");
    assert.equal(await entries.locator('[data-skill-icon]').count(),82,"Every curated card has an icon");
    assert.equal(await page.evaluate(()=>window.fixtureCalls.length),beforeGroup,"Opening collections triggers no provider, import or account action");
    assert.equal(await entries.filter({has:page.getByRole('heading',{name:'Firebase Auth',exact:true})}).locator('[data-skill-icon="firebase"]').count(),1);
    assert.equal(await entries.filter({has:page.getByRole('heading',{name:'React Best Practices',exact:true})}).locator('[data-skill-icon="react"]').count(),1);
    assert.equal(await entries.filter({has:page.getByRole('heading',{name:'Gmail',exact:true})}).locator('[data-skill-icon="mail"]').count(),1);
    assert.equal(await entries.locator('[data-skill-icon] :is(svg,img)').count(),82,"Every card retains a local visual");
    const artwork=entries.locator('[data-skill-artwork] img');
    assert.equal(await artwork.count(),42,"Reviewed original publisher artwork and technology logos must actually render as images");
    assert.equal(await artwork.evaluateAll(async imgs=>{await Promise.all(imgs.map(img=>img.decode()));return imgs.every(img=>img.naturalWidth>0&&img.naturalHeight>0&&img.getAttribute('src').startsWith('./skill-artwork/'));}),true,"All original images decode offline (no remote tracking)");
    assert.equal(await entries.filter({has:page.getByRole('heading',{name:'Firebase Auth',exact:true})}).locator('[data-skill-artwork="firebase"] img').count(),1);
    assert.equal(await entries.locator('[data-skill-artwork="superpowers"] img').count(),3);
    assert.ok(await page.locator('[data-skill-icon="firebase"]').first().evaluate(e=>{const box=e.getBoundingClientRect(),visual=e.querySelector('img,svg').getBoundingClientRect();return Math.abs((box.top+box.bottom-visual.top-visual.bottom)/2)<=2 && Math.abs((box.left+box.right-visual.left-visual.right)/2)<=2}),"Brand image must be centered in the chip");
    assert.equal(await page.locator(".alz-sk-inspect").isVisible(),false,"Discovery should use the inspector space instead of an empty pane");
    await groups.filter({has:page.getByRole('heading',{name:'Superpowers',exact:true})}).getByRole('button',{name:'Ocultar 3 skills de Superpowers'}).click();
    assert.equal(await entries.count(),79);
    await page.getByLabel("Buscar en el directorio").fill("Gmail");
    await page.getByRole("heading",{name:"Gmail",exact:true}).waitFor();
    assert.equal(await page.getByRole("heading",{name:"Firebase Auth",exact:true}).count(),0);
    await b("Conectar cuenta").click();
    await page.getByText(/guía de conexión abierta/i).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.fixtureCalls.filter(x=>x.op==='download').at(-1)),{op:'download',x:{id:'google-workspace'}});
    assert.equal(await page.evaluate(()=>window.fixtureCalls.filter(x=>['skillsInstall','skillsPreviewGitHub'].includes(x.op)).length),0);
    await page.setViewportSize({width:1304,height:681});
    await page.getByLabel("Buscar en el directorio").fill("Firebase Auth");
    await b("Conectar cuenta").click();
    await page.getByRole("heading",{name:"Conectar Firebase",exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>window.fixtureCalls.filter(x=>x.op.startsWith('firebase')).length),0);
    await b("Comprobar instalación").click();
    await page.getByText("Firebase CLI 15.36.0 detectada.",{exact:true}).waitFor();
    const verifyBox=await b("Verificar acceso de solo lectura").boundingBox();const centerBox=await page.locator(".alz-sk-main").boundingBox();assert.ok(verifyBox&&centerBox&&verifyBox.y+verifyBox.height<=centerBox.y+centerBox.height,"At desktop width all Firebase steps should be visible without scrolling");
    await b("Consultar sesión CLI").click();
    await page.getByText("Autorización cancelada.",{exact:true}).waitFor();
    await b("Consultar sesión CLI").click();
    await page.getByText(/Cuenta CLI detectada: t\*\*\*@example.invalid/).waitFor();
    assert.equal(await b("Verificar acceso de solo lectura").isEnabled(),true);
    await b("Verificar acceso de solo lectura").click();
    await page.getByText(/Acceso verificado: 2 proyectos accesibles/).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.fixtureCalls.filter(x=>x.op.startsWith('firebase')).map(x=>x.op)),['firebaseDetect','firebaseSession','firebaseSession','firebaseVerify']);
    await b("Volver al directorio").click();
    await page.setViewportSize({width:990,height:700});
    await page.getByLabel("Buscar en el directorio").fill("Playwright");
    await page.getByRole("heading",{name:"Playwright · OpenAI",exact:true}).waitFor();
    assert.equal(await b("Ver y descargar").count(),0);
    await b("Ver origen").click();
    await page.getByText("Origen abierto en el navegador.").waitFor();
    assert.deepEqual(await page.evaluate(()=>window.fixtureCalls.filter(x=>x.op==='skillsCatalogSource').at(-1)),{op:'skillsCatalogSource',x:{id:'openai-skills-playwright'}});
    await page.getByLabel("Buscar en el directorio").fill("");
    await page.getByLabel("Categoría del directorio").selectOption("3D y videojuegos");
    await page.getByRole("heading",{name:"Three.js Geometry",exact:true}).waitFor();
    assert.equal(await page.getByRole("heading",{name:"Gmail",exact:true}).count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.getByLabel("Categoría del directorio").selectOption("");
    await page.getByLabel("Buscar en el directorio").fill("Web Design Guidelines");
    await page.getByRole("heading",{name:"Web Design Guidelines",exact:true}).waitFor();
    await b("Ver y descargar").click();
    assert.equal(await page.getByLabel("Enlace público de GitHub").inputValue(),"https://github.com/vercel-labs/agent-skills/tree/main/skills/web-design-guidelines");
    assert.equal(await page.evaluate(()=>window.fixtureCalls.filter(x=>x.op==='skillsPreviewGitHub').length),0);
    await b("Mis skills").click();
    await b("github-guide").click();
    await page.getByText("# Guía fixture", { exact: true }).waitFor();
    await page.getByLabel("Buscar skills").fill("zz-no-match");
    await page.getByText("Sin coincidencias", { exact: true }).waitFor();
    await page.getByLabel("Buscar skills").fill("");
    await b("Importar skill").click();
    await b("Elegir carpeta").click();
    await page.getByText(/Selección cancelada/).waitFor();
    await page
      .getByLabel("Enlace público de GitHub")
      .fill("https://github.com/acme/docs");
    await b("Ver vista previa").click();
    await b("Revisar instalación").waitFor();
    assert.equal(
      (
        await page.evaluate(() =>
          window.fixtureCalls.filter((x) => x.op === "skillsInstall"),
        )
      ).length,
      0,
    );
    await b("Revisar instalación").click();
    await page.getByText(/Instalación no confirmada/).waitFor();
    await b("Revisar instalación").click();
    await page.getByText(/Instalación verificada/).waitFor();
    await page.evaluate(() => window.renderPanel("workspaces"));
    await page.getByLabel("Nombre del espacio").fill("Mi taller");
    await b("Crear espacio").click();
    await page.getByLabel("Skill para este espacio").selectOption("inert-3");
    assert.equal(await b("Revisar asignación").isEnabled(), false);
    await page
      .getByText(
        "Solicita herramientas; no se conceden. Incluye ejecutables; no se ejecutan.",
      )
      .waitFor();
    await page.getByLabel("Skill para este espacio").selectOption("imported-2");
    await b("Revisar asignación").click();
    await page
      .getByRole("alert")
      .getByText(/Conflicto/)
      .waitFor();
    await b("Revisar asignación").click();
    await page.getByText(/Asignación verificada/).waitFor();
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      ),
      false,
    );
    const actions = await b("Abrir carpeta").boundingBox();
    assert.ok(actions && actions.y + actions.height <= 700);
    await page.getByText("Intacta", { exact: true }).waitFor();
    await page.evaluate(() => window.markIntegrity("changed_or_missing"));
    await b("Actualizar biblioteca y espacios").click();
    await page.getByText("Modificada o ausente", { exact: true }).waitFor();
    assert.equal(await page.getByText(/Asignación verificada/).count(), 0);
    await page.evaluate(() => window.markIntegrity(undefined));
    await b("Actualizar biblioteca y espacios").click();
    await page
      .getByText("Asignación registrada, no comprobada", { exact: true })
      .waitFor();
    assert.equal(await page.getByText(/Asignación verificada/).count(), 0);
    await page.evaluate(() => {
      window.clearAssignments();
      window.failReceipt = true;
    });
    await b("Actualizar biblioteca y espacios").click();
    await b("Revisar asignación").click();
    await page
      .getByRole("alert")
      .getByText(/integridad no se pudo confirmar/)
      .waitFor();
    assert.equal(await page.getByText(/Asignación verificada/).count(), 0);
    assert.deepEqual(errors, []);
    console.log(
      "PASS synthetic UI: builtin detail, search, preview, cancelled native consent, verified install, managed workspace, conflict, verified assignment, changed/missing/unknown integrity and conflicting receipt, 990×700.",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
