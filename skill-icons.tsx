import { Code2, Bug, TestTube, Palette, Database, Film, Box, Cloud, Mail, Calendar, Folder, Sheet, Presentation, Search, Terminal, Sparkles, Layers, ShieldCheck, Lightbulb, Workflow, Gauge, Cpu, Play, ScrollText, FileText } from "lucide-react";
import brands from "./core/skill-brand-icons.json";
import directory from "./core/skills-directory.json";
import artwork from "./core/skill-artwork.json";

type Brand = keyof typeof brands;
const symbols = {code:Code2,bug:Bug,test:TestTube,design:Palette,database:Database,animation:Film,box:Box,cloud:Cloud,mail:Mail,calendar:Calendar,folder:Folder,sheet:Sheet,presentation:Presentation,search:Search,terminal:Terminal,sparkles:Sparkles,layers:Layers,shield:ShieldCheck,plan:Lightbulb,workflow:Workflow,gauge:Gauge,cpu:Cpu,play:Play,pdf:ScrollText,document:FileText};
type Symbol = keyof typeof symbols;
type Icon = Brand | Symbol | keyof typeof artwork;
type Entry = (typeof directory.entries)[number];
const exact: Partial<Record<string, Icon>> = {
  'obra-superpowers-brainstorming':'plan', 'obra-superpowers-systematic-debugging':'bug','obra-superpowers-test-driven-development':'test',
  'vercel-labs-agent-skills-react-best-practices':'react','vercel-labs-agent-skills-composition-patterns':'react',
  'vuejs-ai-skills-vue-best-practices':'code','antfu-skills-vitest':'vitest','antfu-skills-vite':'vite',
  'openai-skills-playwright':'play','openai-skills-openai-docs':'document','openai-skills-cli-creator':'terminal',
  'anthropics-skills-frontend-design':'design','vercel-labs-agent-skills-web-design-guidelines':'design','nextlevelbuilder-ui-ux-pro-max-skill-ui-ux-pro-max':'design','pbakaus-impeccable-impeccable':'sparkles','leonxlnx-taste-skill-taste-skill':'design',
  'addyosmani-web-quality-skills-web-quality-audit':'gauge','addyosmani-web-quality-skills-best-practices':'shield','supabase-agent-skills-supabase-postgres-best-practices':'supabase',
  'greensock-gsap-skills-gsap-core':'gsap','greensock-gsap-skills-gsap-scrolltrigger':'gsap','greensock-gsap-skills-gsap-plugins':'gsap','greensock-gsap-skills-gsap-performance':'gsap','remotion-dev-skills-remotion-best-practices':'animation',
  'cesartevisual-threejs-skills-threejs-r3f':'react',
  'googleworkspace-cli-gws-gmail':'mail','googleworkspace-cli-gws-drive':'folder','googleworkspace-cli-gws-calendar':'calendar','googleworkspace-cli-gws-docs':'document','googleworkspace-cli-gws-sheets':'sheet','googleworkspace-cli-gws-shared':'cloud',
  'anthropics-skills-pdf':'pdf','anthropics-skills-docx':'document','anthropics-skills-pptx':'presentation','anthropics-skills-xlsx':'sheet','vercel-labs-skills-find-skills':'search',
  'plugin-figma':'figma','connector-figma':'figma','plugin-supabase':'supabase','connector-supabase':'supabase','connector-github':'github',
  'plugin-superpowers':'plan','plugin-cloudflare':'cloud','connector-cloudflare':'cloud','plugin-vercel':'code','plugin-stripe':'database','plugin-expo':'layers','connector-google-workspace':'folder','connector-zapier':'workflow'
};
const categoryIcons: Record<string, Symbol> = {'Programación':'code','Pruebas':'test','Diseño UI/UX':'design','Bases de datos':'database','Animación':'animation','3D y videojuegos':'box','Servicios y cuentas':'cloud','Documentos':'document','IA y modelos':'cpu','Seguridad':'shield','Plugins':'layers','Conectores':'workflow'};
function directoryIcon(e: Entry): Icon {
  if(exact[e.id]) return exact[e.id]!;
  if(e.repo === 'firebase/agent-skills') return 'firebase';
  if(e.repo === 'flutter/agent-plugins') return 'flutter';
  if(e.repo === 'huggingface/skills') return 'huggingface';
  if(e.repo === 'figma/mcp-server-guide') return 'figma';
  if(e.repo === 'github/awesome-copilot') return 'github';
  if(e.repo === 'CloudAI-X/threejs-skills' || e.repo === 'cesartevisual/threejs-skills') return 'threedotjs';
  return categoryIcons[e.category] || 'document';
}
const builtin: Record<string, Icon> = {'github-skill-manager':'github','plan-de-trabajo':'plan','revision-de-codigo':'shield'};
type SkillSource = {kind:string;url?:string;folder?:string};
function matchingEntry(source?: SkillSource): Entry | undefined {
  // Match curated source and folder only; never fetch skill-controlled media.
  return source?.kind==='github' ? directory.entries.find(e=>e.kind==="skill"&&e.source===source.url&&source.folder===e.source.split('/').slice(7).join('/')) : undefined;
}
function installedIcon(source?: SkillSource): Icon {
  if(!source) return 'document';
  if(source.kind === 'builtin' && source.url === 'builtin:agentlazo' && source.folder && Object.hasOwn(builtin,source.folder)) return builtin[source.folder];
  const entry = matchingEntry(source);
  if(entry) return directoryIcon(entry);
  return 'document';
}
export function SkillIcon({entry,source,compact=false}:{entry?:Entry;source?:SkillSource;compact?:boolean}){
  const key=entry ? directoryIcon(entry) : installedIcon(source);
  const brand=Object.hasOwn(brands,key) ? brands[key as Brand] : undefined;
  const Glyph=Object.hasOwn(symbols,key) ? symbols[key as Symbol] : FileText;
  const knownEntry=entry||matchingEntry(source);
  const artKey=knownEntry?.repo==='obra/superpowers'?'superpowers':key;
  const original=knownEntry&&Object.hasOwn(artwork,artKey)?artwork[artKey as keyof typeof artwork]:undefined;
  return <span aria-hidden="true" data-skill-icon={key} data-skill-artwork={original?artKey:undefined} className={'alz-skill-icon'+(compact?' compact':'')+(brand?' is-brand-icon':'')+(original?' has-artwork':'')}>
    {original ? <img src={"./skill-artwork/"+original.file} alt="" decoding="async" draggable={false}/> : brand ? <svg viewBox="0 0 24 24" focusable="false" fill="currentColor"><path d={brand.path}/></svg> : <Glyph size={compact?14:23} strokeWidth={1.8} focusable="false"/>}
  </span>;
}
