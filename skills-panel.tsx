import {usePanelAlerts} from "./notifications";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ResizeHandle, usePaneWidth } from "./resize-handle";
import {
  BookOpen,
  Boxes,
  ChevronDown,
  FileText,
  FolderOpen,
  Layers,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import "./skills-panel.css";
import directory from "./core/skills-directory.json";
import {FirebasePanel} from "./firebase-panel";
import {SkillIcon} from './skill-icons';

type DirectoryEntry = (typeof directory.entries)[number];
const collectionLabels: Record<string, {title:string;description:string;sharedArtwork?:boolean}> = {
  "obra/superpowers": {title:"Superpowers",description:"Planificación, depuración y desarrollo mediante pruebas.",sharedArtwork:true},
  "vercel-labs/agent-skills": {title:"Vercel Agent Skills",description:"React, arquitectura de componentes y diseño web."},
  "antfu/skills": {title:"Antfu Skills",description:"Herramientas de desarrollo y pruebas con Vite y Vitest."},
  "openai/skills": {title:"OpenAI Skills",description:"Navegación, documentación y creación de herramientas CLI."},
  "anthropics/skills": {title:"Anthropic Skills",description:"Diseño de interfaces y trabajo con documentos."},
  "addyosmani/web-quality-skills": {title:"Web Quality Skills",description:"Auditoría y buenas prácticas de calidad web."},
  "greensock/gsap-skills": {title:"GSAP",description:"Animaciones, ScrollTrigger, plugins y rendimiento.",sharedArtwork:true},
  "cesartevisual/threejs-skills": {title:"Three.js Skills",description:"Gráficos 3D, materiales, física y experiencias interactivas.",sharedArtwork:true},
  "firebase/agent-skills": {title:"Firebase",description:"Bases de datos, autenticación y alojamiento.",sharedArtwork:true},
  "googleworkspace/cli": {title:"Google Workspace",description:"Gmail, Drive, Calendar, Docs, Sheets y configuración de la CLI."},
  "cloudflare/skills": {title:"Cloudflare",description:"Workers, agentes, rendimiento y estado distribuido."},
  "flutter/agent-plugins": {title:"Flutter SDK",description:"Arquitectura, pantallas adaptables, navegación y pruebas.",sharedArtwork:true},
  "expo/skills": {title:"Expo Skills",description:"Interfaces móviles, rutas, datos y actualización del SDK."},
  "huggingface/skills": {title:"Hugging Face",description:"Modelos locales, datasets, memoria GPU y entrenamiento.",sharedArtwork:true},
  "github/awesome-copilot": {title:"Awesome GitHub Copilot",description:"Seguridad, CI, documentación y servidores MCP.",sharedArtwork:true},
  "figma/mcp-server-guide": {title:"Figma · Skills",description:"Implementación de diseños y composición de pantallas.",sharedArtwork:true},
};

function groupDirectory(entries: DirectoryEntry[]) {
  const grouped = new Map<string,DirectoryEntry[]>();
  for (const entry of entries) {
    const key = entry.kind==="skill"?entry.repo:entry.id;
    const list = grouped.get(key);
    if (list) list.push(entry);
    else grouped.set(key,[entry]);
  }
  return [...grouped.entries()];
}

type View = "skills" | "workspaces";
type Skill = {
  id?: string;
  previewId?: string;
  name: string;
  description: string;
  digest: string;
  instructions?: string;
  license?: string;
  compatibility?: string;
  source: { kind: string; url?: string; commit?: string; folder?: string };
  files: { path: string; size: number }[];
  risk: { executable: boolean; tools: boolean; blockedNative: boolean };
};
type Assignment = {
  id: string;
  name: string;
  digest: string;
  integrity?: "verified" | "changed_or_missing";
};
const integrityLabel = (a: Assignment) =>
  a.integrity === "verified"
    ? "Intacta"
    : a.integrity === "changed_or_missing"
      ? "Modificada o ausente"
      : "Asignación registrada, no comprobada";
type Space = {
  id: string;
  name: string;
  skills: Assignment[];
};
type Input = Record<string, string>;
const ipc = (op: string, x?: Input) => window.bridge.call(op, x);
const origin = (s: Skill) =>
  ({
    builtin: "Preinstalada",
    local: "Carpeta local",
    github: "GitHub público",
  })[s.source.kind] || "Otro origen";
const onlyText = (s: Skill) =>
  s.risk?.executable === false &&
  s.risk?.tools === false &&
  s.risk?.blockedNative === false;
const brief = (d: string) => d.slice(0, 12);
function validSkill(x: unknown): x is Skill {
  const s = x as Skill | undefined;
  return (
    !!s &&
    typeof s.name === "string" &&
    typeof s.description === "string" &&
    typeof s.digest === "string" &&
    /^[a-f0-9]{64}$/i.test(s.digest) &&
    typeof s.source?.kind === "string" &&
    Array.isArray(s.files) &&
    s.files.every(
      (f) => typeof f?.path === "string" && Number.isFinite(f?.size),
    ) &&
    typeof s.risk?.blockedNative === "boolean" &&
    typeof s.risk?.tools === "boolean" &&
    typeof s.risk?.executable === "boolean"
  );
}
function validSpace(x: unknown): x is Space {
  const s = x as Space | undefined;
  return (
    !!s &&
    typeof s.id === "string" &&
    typeof s.name === "string" &&
    Array.isArray(s.skills) &&
    s.skills.every(
      (i) =>
        typeof i?.id === "string" &&
        typeof i?.name === "string" &&
        typeof i?.digest === "string" &&
        (i.integrity === undefined ||
          i.integrity === "verified" ||
          i.integrity === "changed_or_missing"),
    )
  );
}
async function catalog(): Promise<Skill[]> {
  const result = await ipc("skillsList");
  if (
    !Array.isArray(result) ||
    !result.every((s) => validSkill(s) && typeof s.id === "string")
  )
    throw Error("No se pudo verificar el catálogo.");
  return result;
}
async function workspaces(): Promise<Space[]> {
  const result = await ipc("skillsWorkspaces");
  if (!Array.isArray(result) || !result.every(validSpace))
    throw Error("No se pudo verificar la lista de espacios.");
  return result;
}
const stop = (x: unknown) =>
  x === null ||
  x === undefined ||
  x === false ||
  !!(
    x &&
    typeof x === "object" &&
    (("cancelled" in x && x.cancelled === true) ||
      ("canceled" in x && x.canceled === true))
  );
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
function Inspector({ s }: { s?: Skill }) {
  return (
    <div className="alz-sk-inspect" aria-label="Inspector de la versión">
      <div className="alz-sk-kicker">
        <ShieldCheck size={14} /> Inspector
      </div>
      {!s ? (
        <p>
          Selecciona una skill para revisar su origen y los permisos que
          solicita.
        </p>
      ) : (
        <>
          <h3>Ficha de la versión</h3>
          <dl>
            <dt>Origen</dt>
            <dd>
              {origin(s)}
              {s.source.url && <small>{s.source.url}</small>}
              {s.source.folder && <small>{s.source.folder}</small>}
            </dd>
            {s.source.commit && (
              <>
                <dt>Commit</dt>
                <dd>
                  <code>{s.source.commit}</code>
                </dd>
              </>
            )}
            <dt>Licencia declarada</dt>
            <dd>
              {s.license ||
                "Sin declarar; no se presupone permiso para redistribuir."}
            </dd>
            <dt>Compatibilidad</dt>
            <dd>{s.compatibility || "No declarada"}</dd>
            <dt>Permisos declarados</dt>
            <dd>
              {s.risk.tools
                ? "Solicita herramientas; no se conceden."
                : "Sin herramientas declaradas."}{" "}
              {s.risk.executable ? "Incluye ejecutables; no se ejecutan." : ""}
            </dd>
            <dt>Uso en espacios</dt>
            <dd>
              {onlyText(s)
                ? "Solo instrucciones y documentación."
                : "Bloqueado; se conserva inerte en biblioteca."}
            </dd>
            <dt>SHA-256 · versión</dt>
            <dd>
              <code>{s.digest}</code>
            </dd>
          </dl>
          <details>
            <summary>Archivos ({s.files.length})</summary>
            <ul>
              {s.files.map((f) => (
                <li key={f.path}>
                  {f.path} <small>{f.size} B</small>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </div>
  );
}
export function SkillsPanel({ active, view }: { active: boolean; view: View }) {
  const [railWidth, setRailWidth, resetRail] = usePaneWidth("agentlazo.width.sk.left", 215, 160, 360);
  const [skills, setSkills] = useState<Skill[]>([]),
    [spaces, setSpaces] = useState<Space[]>([]),
    [read, setRead] = useState<Skill>(),
    [offer, setOffer] = useState<Skill>();
  const [exploring, setExploring] = useState(false);
  const [firebaseOpen,setFirebaseOpen]=useState(false);
  const [catalogQuery, setCatalogQuery] = useState("");
  const [category, setCategory] = useState("");
  const [resourceKind, setResourceKind] = useState("");
  const [expandedCollections, setExpandedCollections] = useState<Set<string>>(() => new Set());
  const categories = [...new Set(directory.entries.filter(e=>!resourceKind||e.kind===resourceKind).map(e => e.category))];
  const normalize = (s:string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase();
  const discovered = directory.entries.filter(e => (!resourceKind || e.kind===resourceKind) && (!category || e.category===category) && normalize(`${e.title} ${e.description} ${e.repo} ${e.category} ${collectionLabels[e.repo]?.title||""}`).includes(normalize(catalogQuery.trim())));
  const collections = groupDirectory(discovered);
  const toggleCollection = (repo:string) => setExpandedCollections(previous => {
    const next = new Set(previous);
    if (next.has(repo)) next.delete(repo);
    else next.add(repo);
    return next;
  });
  const [adding, setAdding] = useState(false),
    [query, setQuery] = useState(""),
    [url, setUrl] = useState(""),
    [spaceId, setSpaceId] = useState(""),
    [name, setName] = useState(""),
    [chosen, setChosen] = useState(""),
    [textOnlyHint, setTextOnlyHint] = useState(false),
    [quickSpaceId, setQuickSpaceId] = useState("");
  const [status, setStatus] = useState(""),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState("");
  usePanelAlerts(active,view==="skills"?"Skills":"Espacios",err,status);
  const generation = useRef(0),
    lock = useRef(false);
  const filteredSpaces = spaces.filter((s) =>
    s.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  const space = spaces.find((s) => s.id === spaceId),
    skill = skills.find((s) => s.id === chosen),
    inspected = view === "skills" ? (exploring ? undefined : adding ? offer : read) : skill;
  const filtered = skills.filter((s) =>
    (s.name + " " + s.description)
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase()),
  );
  async function run(
    label: string,
    action: (current: () => boolean) => Promise<void>,
  ) {
    if (lock.current) return;
    const gen = generation.current;
    lock.current = true;
    setBusy(label);
    setErr("");
    setStatus("");
    const current = () => gen === generation.current;
    try {
      await action(current);
    } catch (e) {
      if (current()) setErr(errorText(e));
    } finally {
      if (current()) {
        lock.current = false;
        setBusy("");
      }
    }
  }
  async function refresh(current: () => boolean) {
    const [a, b] = await Promise.all([catalog(), workspaces()]);
    if (current()) {
      setSkills(a);
      setSpaces(b);
      setSpaceId((prev) =>
        b.some((s) => s.id === prev) ? prev : b[0]?.id || "",
      );
    }
  }
  useEffect(() => {
    generation.current++;
    lock.current = false;
    setBusy("");
    setErr("");
    setStatus("");
    setAdding(false);
    setExploring(false);
    setFirebaseOpen(false);
    setCatalogQuery("");
    setCategory("");
    setOffer(undefined);
    setRead(undefined);
    setChosen("");
    setQuery("");
    if (active) void run("Leyendo biblioteca…", refresh);
    return () => {
      generation.current++;
    };
  }, [active, view]);
  function openSkill(s: Skill) {
    if (!s.id) return;
    void run("Leyendo skill…", async (current) => {
      setAdding(false);
      setExploring(false);
      setRead(undefined);
      const r = await ipc("skillsRead", { id: s.id! });
      if (
        !validSkill(r) ||
        r.id !== s.id ||
        r.digest !== s.digest ||
        typeof r.instructions !== "string"
      )
        throw Error("La lectura no coincide con la versión seleccionada.");
      if (current()) setRead(r);
    });
  }
  function preview(from: "local" | "github" | "github-text", overrideUrl?: string) {
    const targetUrl = (overrideUrl ?? url).trim();
    if (overrideUrl !== undefined) setUrl(targetUrl);
    void run("Preparando vista previa…", async (current) => {
      setOffer(undefined);
      setTextOnlyHint(false);
      let r: any;
      try {
        r =
          from === "local"
            ? await ipc("skillsPreviewLocal")
            : from === "github-text"
              ? await ipc("skillsPreviewGitHubTextOnly", { url: targetUrl })
              : await ipc("skillsPreviewGitHub", { url: targetUrl });
      } catch (e) {
        if (current() && from === "github") {
          const msg = errorText(e);
          if (/ejecut|árbol|truncado|límite|tamaño|enlace|submódulo/i.test(msg)) setTextOnlyHint(true);
        }
        throw e;
      }
      if (!current()) return;
      if (stop(r)) {
        setStatus("Selección cancelada. No se ha instalado nada.");
        return;
      }
      if (!validSkill(r) || !r.previewId || typeof r.instructions !== "string")
        throw Error("La vista previa está incompleta. No se puede instalar.");
      setOffer(r);
      if (from === "github-text") {
        setExploring(false);
        setAdding(true);
      }
    });
  }
  function install() {
    if (!offer?.previewId) return;
    const o = offer;
    void run("Esperando confirmación…", async (current) => {
      const r = await ipc("skillsInstall", {
        previewId: o.previewId!,
        digest: o.digest,
      });
      if (!current()) return;
      if (stop(r)) {
        setStatus("Instalación no confirmada. La vista previa se conserva.");
        return;
      }
      const all = await catalog();
      const found = all.find((s) => s.digest === o.digest && s.name === o.name);
      if (!found)
        throw Error("No se pudo verificar la instalación en la biblioteca.");
      const detail = await ipc("skillsRead", { id: found.id! });
      if (
        !validSkill(detail) ||
        detail.id !== found.id ||
        detail.digest !== o.digest ||
        typeof detail.instructions !== "string"
      )
        throw Error("La versión instalada no se pudo volver a leer.");
      if (current()) {
        setSkills(all);
        setAdding(false);
        setOffer(undefined);
        setRead(detail);
        setStatus("Instalación verificada en la biblioteca.");
      }
    });
  }
  function create() {
    if (!name.trim()) return;
    void run("Creando espacio…", async (current) => {
      const n = name.trim(),
        r = await ipc("skillsCreateWorkspace", { name: n });
      if (!validSpace(r))
        throw Error("No se ha confirmado la creación del espacio.");
      const list = await workspaces();
      if (!list.some((s) => s.id === r.id && s.name === n))
        throw Error("El nuevo espacio no aparece en la lista.");
      if (current()) {
        setSpaces(list);
        setSpaceId(r.id);
        setName("");
        setChosen("");
        setStatus("Espacio creado y verificado.");
      }
    });
  }
  function assign() {
    if (!space || !skill?.id || !onlyText(skill)) return;
    void run("Esperando confirmación…", async (current) => {
      const r = await ipc("skillsAssign", {
        workspaceId: space.id,
        skillId: skill.id!,
      });
      if (!current()) return;
      if (stop(r)) {
        setStatus("Asignación no confirmada.");
        return;
      }
      const list = await workspaces();
      const entry = list
        .find((s) => s.id === space.id)
        ?.skills.find((s) => s.id === skill.id && s.digest === skill.digest);
      const receipt =
        validSpace(r) && r.id === space.id
          ? r.skills.find((s) => s.id === skill.id && s.digest === skill.digest)
          : undefined;
      if (!current()) return;
      setSpaces(list);
      if (!receipt || !entry)
        throw Error("No se pudo verificar el recibo y la versión asignada.");
      if (receipt.integrity !== "verified" || entry.integrity !== "verified")
        throw Error(
          "Asignación registrada, pero su integridad no se pudo confirmar.",
        );
      setStatus("Asignación verificada en el espacio.");
    });
  }
  const already = space?.skills.some(
      (s) => s.id === skill?.id && s.digest === skill?.digest,
    ),
    conflict = space?.skills.some(
      (s) => s.name === skill?.name && s.digest !== skill?.digest,
    );
  const renderDirectorySkill = (e:DirectoryEntry) => (<article className="alz-sk-directory-card" key={e.id}>
                  <div className="alz-sk-directory-title"><SkillIcon entry={e}/><div><h4>{e.title}</h4><div className="alz-sk-kicker">{e.kind==="plugin"?"Plugin · ":e.kind==="connector"?"Conector · ":""}{e.category} · {e.repo}</div></div></div>
                  <p>{e.description}</p>
                  {e.popularity&&<small>{e.popularity} (estimación a {e.popularityChecked||directory.checked})</small>}
                  {e.note&&<small>{e.note}</small>}
                  <small>{e.verification||"Fuente revisada; importación no comprobada."}</small>
                  <div className="alz-sk-buttons">
                    {e.kind==="skill"&&!e.sourceOnly&&<>
                      <button className="alz-sk-primary" disabled={!!busy} onClick={()=>{setExploring(false);setAdding(true);setOffer(undefined);setUrl(e.source);setErr("");setStatus("");}}>Ver y descargar</button>
                      <button disabled={!!busy} onClick={()=>{setExploring(false);setAdding(true);setOffer(undefined);setErr("");setStatus("");preview("github",e.source);}}>Descargar directo</button>
                    </>}
                    {e.kind==="skill"&&e.sourceOnly&&<button className="alz-sk-primary" disabled={!!busy} onClick={()=>{setErr("");setStatus("");preview("github-text",e.source);}}>Descargar instrucciones</button>}
                    <button disabled={!!busy} onClick={()=>void run("Abriendo origen.",async current=>{await ipc("skillsCatalogSource",{id:e.id});if(current())setStatus("Origen abierto en el navegador.");})}>{e.kind==="connector"?"Guía oficial":e.kind==="plugin"?"Abrir origen oficial":"Ver origen"}</button>
                    {e.account&&<button disabled={!!busy} onClick={()=>{if(e.account==="firebase"){setFirebaseOpen(true);return;}void run("Abriendo guía de conexión.",async current=>{await ipc("download",{id:e.account!});if(current())setStatus("Guía de conexión abierta. Cuenta no verificada; herramientas no integradas.");});}}>Conectar cuenta</button>}
                  </div>
                  {e.kind!=="skill"?<small>Solo información · integración pendiente en AgentLazo.</small>:e.sourceOnly&&<small>Se importa solo la documentación e instrucciones (sin scripts).</small>}
                </article>);
  if (!active) return null;
  return (
    <div
      className="alz-sk"
      aria-label={
        view === "skills" ? "Biblioteca de skills" : "Espacios de trabajo"
      }
    >
      <div className="alz-sk-top">
        <div className="alz-sk-mark">
          {view === "skills" ? <BookOpen size={19} /> : <Boxes size={19} />}
        </div>
        <div>
          <div className="alz-sk-kicker">AgentLazo Studio</div>
          <h2>
            {view === "skills" ? "Biblioteca de skills" : "Espacios de trabajo"}
          </h2>
        </div>
        <button
          className="alz-sk-reload"
          disabled={!!busy}
          aria-label="Actualizar biblioteca y espacios"
          title="Actualizar"
          onClick={() => void run("Actualizando…", refresh)}
        >
          <RefreshCw size={15} />
        </button>
      </div>
      <div className={"alz-sk-board"+(exploring&&view==="skills"?" is-directory":"")} style={{"--sk-left": railWidth + "px"} as CSSProperties}>
        <div
          className="alz-sk-rail"
          aria-label={view === "skills" ? "Catálogo" : "Tus espacios"}
        >
          <ResizeHandle side="left" label="Redimensionar panel lateral" onDelta={(dx) => setRailWidth(railWidth + dx)} onReset={resetRail} />
          {view === "skills" ? (
            <>
              <div className="alz-sk-kicker">Biblioteca · {skills.length}</div>
              <div className="alz-sk-directory-nav">
                <button aria-pressed={!exploring} disabled={!!busy} onClick={()=>{setExploring(false);setAdding(false);setOffer(undefined);setErr("");setStatus("");}}>Mis skills</button>
                <button aria-pressed={exploring} disabled={!!busy} onClick={()=>{setExploring(true);setFirebaseOpen(false);setAdding(false);setOffer(undefined);setErr("");setStatus("");}}>Explorar skills</button>
              </div>
              <label className="alz-sk-search">
                <Search size={14} />
                <input
                  aria-label="Buscar skills"
                  placeholder="Buscar skills"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              {(["builtin", "added"] as const).map((group) => {
                const items = filtered.filter(
                  (s) =>
                    (s.source.kind === "builtin") === (group === "builtin"),
                );
                return (
                  items.length > 0 && (
                    <div className="alz-sk-group" key={group}>
                      <span>
                        {group === "builtin" ? "Preinstaladas" : "Añadidas"}
                      </span>
                      {items.map((s) => (
                        <button
                          type="button"
                          disabled={!!busy}
                          key={s.id}
                          aria-label={s.name}
                          aria-pressed={!adding && read?.id === s.id}
                          title={s.name + " · " + brief(s.digest)}
                          onClick={() => openSkill(s)}
                        >
                          <SkillIcon source={s.source} compact />
                          <span>{s.name}</span>
                        </button>
                      ))}
                    </div>
                  )
                );
              })}
              {!busy && !filtered.length && (
                <p>{query ? "Sin coincidencias" : "Biblioteca vacía"}</p>
              )}
              <button
                disabled={!!busy}
                className="alz-sk-add"
                onClick={() => {
                  setAdding(true);
                  setExploring(false);
                  setOffer(undefined);
                  setUrl("");
                  setErr("");
                  setStatus("");
                }}
              >
                <Plus size={14} />
                Importar skill
              </button>
            </>
          ) : (
            <>
              <div className="alz-sk-kicker">
                Tus espacios · {spaces.length}
              </div>
              <label className="alz-sk-search">
                <Search size={14} />
                <input
                  aria-label="Buscar espacios"
                  placeholder="Buscar espacios"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <div className="alz-sk-group">
                {filteredSpaces.map((s) => (
                  <button
                    key={s.id}
                    aria-pressed={s.id === spaceId}
                    disabled={!!busy}
                    onClick={() => {
                      setSpaceId(s.id);
                      setChosen("");
                      setErr("");
                      setStatus("");
                    }}
                  >
                    <Layers size={13} />
                    <span>{s.name}</span>
                  </button>
                ))}
              </div>
              {!filteredSpaces.length && !busy && (
                <p>
                  {spaces.length ? "Sin coincidencias" : "Aún no hay espacios."}
                </p>
              )}
            </>
          )}
        </div>
        <div className="alz-sk-main">
          {view === "skills" ? (
            exploring && firebaseOpen ? <FirebasePanel onBack={()=>setFirebaseOpen(false)}/> : exploring ? (
              <>
                <div className="alz-sk-kicker">Directorio de la comunidad · {directory.entries.length} recursos</div>
                <h3>Descubre skills, plugins y conectores</h3>
                <p>Las skills se revisan antes de instalar. Los plugins y conectores todavía son referencias oficiales; no se conectan cuentas ni ejecutan herramientas automáticamente.</p>
                <label className="alz-sk-search"><Search size={14}/><input aria-label="Buscar en el directorio" placeholder="Buscar por nombre, autor o tecnología" value={catalogQuery} onChange={e=>setCatalogQuery(e.target.value)}/></label>
                <div className="alz-sk-directory-filters">
                  <label>Tipo<select aria-label="Tipo de recurso" value={resourceKind} onChange={e=>{setResourceKind(e.target.value);setCategory("");}}><option value="">Todos</option><option value="skill">Skills</option><option value="plugin">Plugins</option><option value="connector">Conectores</option></select></label>
                  <label>Categoría<select aria-label="Categoría del directorio" value={category} onChange={e=>setCategory(e.target.value)}><option value="">Todas</option>{categories.map(c=><option key={c}>{c}</option>)}</select></label>
                </div>
                <div className="alz-sk-directory-count">{discovered.length} {resourceKind==="skill"?"skills":resourceKind==="plugin"?"plugins":resourceKind==="connector"?"conectores":"recursos"} · {collections.length} tarjetas · actualización {directory.checked}</div>
                <div className="alz-sk-directory-list">{collections.map(([repo,entries]) => {
                  if (entries.length===1) return renderDirectorySkill(entries[0]);
                  const label=collectionLabels[repo]||{title:repo.split('/').at(-1)||repo,description:"Colección de skills del mismo repositorio."};
                  const expanded=expandedCollections.has(repo);
                  const contentId="skills-collection-"+repo.replace(/[^a-z0-9]+/gi,"-");
                  return <article className={"alz-sk-directory-card alz-sk-collection-card"+(expanded?" is-expanded":"")} key={repo}>
                    <div className="alz-sk-directory-title">
                      {label.sharedArtwork?<SkillIcon entry={entries[0]}/>:<span aria-hidden="true" className="alz-skill-icon"><Layers size={23}/></span>}
                      <div><h4>{label.title}</h4><div className="alz-sk-kicker">{entries.length} skills · {repo}</div></div>
                    </div>
                    <p>{label.description}</p>
                    <button className="alz-sk-collection-toggle" type="button" aria-expanded={expanded} aria-controls={contentId} aria-label={(expanded?"Ocultar ":"Ver ")+entries.length+" skills de "+label.title} onClick={()=>toggleCollection(repo)}>
                      <span>{expanded?"Ocultar":"Ver"} {entries.length} skills</span><ChevronDown size={16} aria-hidden="true"/>
                    </button>
                    {expanded&&<div id={contentId} role="region" aria-label={"Skills de "+label.title} className="alz-sk-collection-entries">{entries.map(renderDirectorySkill)}</div>}
                  </article>;
                })}</div>
                {!discovered.length&&<p>No hay resultados en el directorio.</p>}
              </>
            ) : adding ? (
              <>
                <div className="alz-sk-kicker">
                  Importación · {offer ? "2 / 2" : "1 / 2"}
                </div>
                <h3>
                  {offer ? "Revisar esta versión" : "Añadir a la biblioteca"}
                </h3>
                {offer ? (
                  <>
                    <h4 className="alz-sk-skill-heading"><SkillIcon source={offer.source}/>{offer.name}</h4>
                    <p>{offer.description}</p>
                    <p className="alz-sk-note">
                      Revisa el origen, los archivos y la licencia en el
                      inspector. Importar no ejecuta scripts ni concede
                      herramientas.
                    </p>
                    <details>
                      <summary>Leer instrucciones</summary>
                      <pre>{offer.instructions}</pre>
                    </details>
                    <div className="alz-sk-buttons">
                      <button
                        className="alz-sk-primary"
                        disabled={!!busy}
                        onClick={install}
                      >
                        Revisar instalación
                      </button>
                      <button
                        disabled={!!busy}
                        onClick={() => {
                          setOffer(undefined);
                          setStatus("");
                          setErr("");
                        }}
                      >
                        Volver
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p>
                      Elige una carpeta con <code>SKILL.md</code> o pega un
                      enlace a un repositorio público. Primero verás qué
                      contiene.
                    </p>
                    <button disabled={!!busy} onClick={() => preview("local")}>
                      <FolderOpen size={15} />
                      Elegir carpeta
                    </button>
                    <label>
                      Enlace público de GitHub
                      <input
                        type="url"
                        placeholder="https://github.com/autor/proyecto"
                        value={url}
                        onChange={(e) => setUrl(e.target.value)}
                      />
                    </label>
                    <div className="alz-sk-buttons">
                      <button
                        className="alz-sk-primary"
                        disabled={!!busy || !url.trim()}
                        onClick={() => preview("github")}
                      >
                        Ver vista previa
                      </button>
                      {textOnlyHint && (
                        <button
                          disabled={!!busy || !url.trim()}
                          onClick={() => preview("github-text")}
                        >
                          Importar solo instrucciones (omitir scripts)
                        </button>
                      )}
                    </div>
                  </>
                )}
              </>
            ) : read ? (
              <>
                <div className="alz-sk-kicker">
                  {origin(read)} · {brief(read.digest)}
                </div>
                <h3 className="alz-sk-skill-heading"><SkillIcon source={read.source}/>{read.name}</h3>
                <p>{read.description}</p>
                <h4>Instrucciones</h4>
                <pre>{read.instructions}</pre>
                <p className="alz-sk-note">
                  En IA local puedes elegir esta versión por turno. No se envía
                  por sí sola a ningún agente.
                </p>
                {onlyText(read) && spaces.length > 0 && read.id && (
                  <div className="alz-sk-buttons" style={{marginTop:12,alignItems:"center",flexWrap:"wrap"}}>
                    <select
                      aria-label="Espacio para asignar skill"
                      value={quickSpaceId || spaces[0]?.id || ""}
                      disabled={!!busy}
                      onChange={(e) => setQuickSpaceId(e.target.value)}
                    >
                      {spaces.map((sp) => (
                        <option key={sp.id} value={sp.id}>{sp.name}</option>
                      ))}
                    </select>
                    <button
                      disabled={!!busy}
                      onClick={() => {
                        const targetSpaceId = quickSpaceId || spaces[0]?.id;
                        if (!targetSpaceId || !read.id) return;
                        void run("Esperando confirmación…", async (current) => {
                          const r = await ipc("skillsAssign", {
                            workspaceId: targetSpaceId,
                            skillId: read.id!,
                          });
                          if (!current()) return;
                          if (stop(r)) {
                            setStatus("Asignación no confirmada.");
                            return;
                          }
                          const list = await workspaces();
                          if (current()) {
                            setSpaces(list);
                            setStatus("Skill asignada al espacio.");
                          }
                        });
                      }}
                    >
                      Asignar a espacio
                    </button>
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="alz-sk-kicker">Biblioteca compartida</div>
                <h3>Una biblioteca, varias skills</h3>
                <p>
                  Selecciona una skill del catálogo para leer sus instrucciones,
                  revisar su origen y decidir dónde usarla.
                </p>
                <p className="alz-sk-note">
                  Las skills preinstaladas están disponibles sin descargar nada.
                  Añadir otra siempre requiere tu confirmación.
                </p>
              </>
            )
          ) : (
            <>
              <div className="alz-sk-kicker">Carpetas administradas</div>
              <p>
                Prepara una carpeta con documentación. No instala skills
                globales ni activa Codex o Antigravity.
              </p>
              <label>
                Nombre del espacio
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={80}
                  placeholder="Ej.: Taller de código"
                />
              </label>
              <button disabled={!!busy || !name.trim()} onClick={create}>
                <Plus size={14} />
                Crear espacio
              </button>
              {space && (
                <>
                  <div className="alz-sk-rule" />
                  <h3>{space.name}</h3>
                  <p>
                    {space.skills.length
                      ? "Versiones registradas · última comprobación:"
                      : "Aún no hay skills asignadas."}
                  </p>
                  {!!space.skills.length && (
                    <ul className="alz-sk-assigned">
                      {space.skills.map((s) => (
                        <li key={s.id}>
                          {s.name} <code>{brief(s.digest)}</code>
                          <span
                            className={
                              "alz-sk-integrity" +
                              (s.integrity === "verified"
                                ? ""
                                : " alz-sk-integrity-warn")
                            }
                          >
                            {integrityLabel(s)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <label>
                    Skill para este espacio
                    <select
                      value={chosen}
                      disabled={!!busy}
                      onChange={(e) => {
                        setChosen(e.target.value);
                        setErr("");
                        setStatus("");
                      }}
                    >
                      <option value="">Selecciona una versión</option>
                      {skills.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} · {brief(s.digest)}
                        </option>
                      ))}
                    </select>
                  </label>
                  {chosen && (
                    <p className="alz-sk-note">
                      {conflict
                        ? "Conflicto: este espacio ya contiene otra versión. No se sobrescribirá."
                        : already
                          ? "Esta versión ya está registrada. Consulta su integridad; no se sobrescribe automáticamente."
                          : skill && !onlyText(skill)
                            ? "Esta skill queda inerte en la biblioteca; no admite asignación."
                            : "Solo se copiarán instrucciones y documentación al espacio."}
                    </p>
                  )}
                  <div className="alz-sk-buttons">
                    <button
                      className="alz-sk-primary"
                      disabled={
                        !!busy ||
                        !skill ||
                        !onlyText(skill) ||
                        already ||
                        conflict
                      }
                      onClick={assign}
                    >
                      Revisar asignación
                    </button>
                    <button
                      disabled={!!busy}
                      onClick={() =>
                        void run("Abriendo carpeta…", async (current) => {
                          const r = await ipc("skillsOpenWorkspace", {
                            workspaceId: space.id,
                          });
                          if (r !== true)
                            throw Error(
                              "No se pudo confirmar la apertura de la carpeta.",
                            );
                          if (current())
                            setStatus("Solicitud de apertura aceptada.");
                        })
                      }
                    >
                      <FolderOpen size={14} />
                      Abrir carpeta
                    </button>
                  </div>
                </>
              )}
            </>
          )}
        </div>
        {!(exploring&&view==="skills")&&<Inspector s={inspected} />}
      </div>
      <div
        className={"alz-sk-message" + (err ? " alz-sk-error" : "")}
        role={err ? "alert" : "status"}
        aria-live="polite"
      >
        <span>
          {err || busy || status || "Solo local · Sin ejecución automática"}
        </span>
      </div>
    </div>
  );
}
