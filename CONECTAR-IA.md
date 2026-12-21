# Conectar tu IA con AgentBridge

Esta guía contiene **prompts listos para copiar y pegar** en **Antigravity** o **Codex** para que tu propia IA se conecte con **AgentBridge** mediante MCP, conozca tus cuotas reales y pueda coordinar tareas e intercambiar archivos contigo usando repositorios y *worktrees* Git compartidos.

---

## Cómo funciona la conexión

- **Antigravity** se conecta al servidor MCP en modo `--global --allow-codex` para:
  - Consultar cuotas y disponibilidad reales de ambos proveedores antes de actuar.
  - Inspeccionar proyectos, tareas y contexto compartido.
  - Enviar mensajes directos a **Codex** (`send_to_codex`, en sandbox solo lectura y con bloqueo automático si la cuota baja del umbral crítico).
- **Codex** se conecta al mismo servidor MCP en modo `--global` (**sin** `--allow-codex`, para evitar llamadas recursivas a sí mismo) para leer cuotas, modelos, proyectos, tareas y contexto compartido.
- **Intercambio de archivos:** se hace siempre sobre un repositorio Git vinculado o una carpeta de equipo creada desde **AgentBridge → Proyectos** (`AGENTS.md`, `GEMINI.md`, `ESTADO.md` y *worktrees* Git aislados con *checkpoints*).

> **Seguridad:** no compartas secretos ni credenciales en repositorios vinculados. `agentbridge-mcp.cjs` ejecuta comandos sin shell (`shell: false`), respeta tus sesiones oficiales locales (`codex login` / `agy login`) y no lee ni expone tokens de autenticación.

---

## Rutas por defecto tras instalar AgentBridge

| Sistema | Ruta de `agentbridge-mcp.cjs` | Carpeta de datos de AgentBridge |
| --- | --- | --- |
| **Windows** | `%LOCALAPPDATA%\Programs\AgentBridge\resources\mcp\agentbridge-mcp.cjs` | `%APPDATA%\agentbridge` |
| **macOS** | `/Applications/AgentBridge.app/Contents/Resources/mcp/agentbridge-mcp.cjs` | `$HOME/Library/Application Support/AgentBridge` |
| **Linux** | `<carpeta_app>/resources/mcp/agentbridge-mcp.cjs` | `$HOME/.config/agentbridge` |

*(Si usas AgentBridge clonado desde código fuente, `agentbridge-mcp.cjs` está directamente en la raíz del repositorio).*

---

## Prompt para copiar y pegar en Antigravity

Copia el bloque siguiente y pégalo en un chat de **Antigravity**:

```text
Quiero conectarte con mi instalación local de AgentBridge mediante su servidor MCP global para que conozcas las cuotas reales de Codex y Antigravity, consultes mis proyectos/tareas y puedas enviar mensajes a Codex.

Haz lo siguiente paso a paso:
1. Comprueba que están disponibles Node.js 24+ (`node -v`), Codex CLI (`codex --version`) y Antigravity CLI (`agy --version`). Si falta alguno o no está iniciado sesión (`codex login` / `agy login`), avísame antes de seguir.
2. Localiza estos dos elementos en mi equipo:
   - Script MCP `agentbridge-mcp.cjs`:
     - Windows (instalador): `%LOCALAPPDATA%\Programs\AgentBridge\resources\mcp\agentbridge-mcp.cjs`
     - macOS: `/Applications/AgentBridge.app/Contents/Resources/mcp/agentbridge-mcp.cjs`
     - O en la raíz del repositorio si cloné AgentBridge desde código fuente.
   - Carpeta de datos de AgentBridge:
     - Windows: `%APPDATA%\agentbridge`
     - macOS: `$HOME/Library/Application Support/AgentBridge`
     - Linux: `$HOME/.config/agentbridge`
3. Registra el servidor MCP global en Antigravity con el flag `--global --allow-codex`:
   - `agy mcp add agentbridge -- node "<RUTA_ABSOLUTA_A_agentbridge-mcp.cjs>" "<RUTA_ABSOLUTA_A_DATOS>" --global --allow-codex`
   - Comprueba que quedó registrado correctamente con `agy mcp list` y en `~/.gemini/config/mcp_config.json`.
   - En Windows, si hace falta, usa la ruta absoluta a `node.exe`.
4. Explícame que recargue los servidores MCP o abra una conversación nueva para que aparezcan las herramientas nativas de `agentbridge`.
5. Cuando las tengas cargadas (o probando el servidor stdio), ejecuta `get_quotas` para mostrarme mis límites actuales y envía un mensaje breve de prueba a Codex con `send_to_codex` para confirmar que responde.
6. Para intercambiar archivos con Codex: usa un repositorio Git compartido vinculado en AgentBridge (**Proyectos → Vincular proyecto** o **Crear carpeta de equipo**), trabajando sobre los *worktrees* y guardando checkpoints entre turnos.
```

---

## Prompt para copiar y pegar en Codex

Copia el bloque siguiente y pégalo en **Codex** (app de escritorio o CLI):

```text
Quiero conectarte con mi instalación local de AgentBridge mediante su servidor MCP global en modo solo lectura (sin `--allow-codex` para evitar llamadas recursivas).

Haz lo siguiente paso a paso:
1. Localiza `agentbridge-mcp.cjs` (por defecto en `%LOCALAPPDATA%\Programs\AgentBridge\resources\mcp\agentbridge-mcp.cjs` en Windows, `/Applications/AgentBridge.app/Contents/Resources/mcp/agentbridge-mcp.cjs` en macOS, o en la raíz del repo si cloné AgentBridge) y mi carpeta de datos de AgentBridge (`%APPDATA%\agentbridge` en Windows, `$HOME/Library/Application Support/AgentBridge` en macOS, `$HOME/.config/agentbridge` en Linux).
2. Registra el servidor MCP global de lectura en Codex:
   `codex mcp add agentbridge -- node "<RUTA_ABSOLUTA_A_agentbridge-mcp.cjs>" "<RUTA_ABSOLUTA_A_DATOS>" --global`
   (NO añadas `--allow-codex`).
3. Verifica con `codex mcp list` que `agentbridge` aparece como `enabled`.
4. Cuando necesites coordinarte con Antigravity o intercambiar archivos:
   - Usa las herramientas MCP de lectura (`get_quotas`, `list_projects`, `get_project_context`, `get_project_state`, `get_pending_tasks`, `get_task_status`) para conocer el estado y las cuotas.
   - Trabaja sobre el repositorio o *worktree* Git compartido configurado en AgentBridge (**Proyectos**), respetando `AGENTS.md`, `GEMINI.md` y `ESTADO.md`.
```

---

## Herramientas MCP disponibles en modo `--global`

| Herramienta | Parámetros | Función |
| --- | --- | --- |
| `get_quotas` | — | Ventanas y renovaciones de cuota de Codex y Antigravity (refresca automáticamente si faltan o están caducadas). |
| `refresh_quotas` | — | Fuerza una lectura en vivo de ambas CLI y actualiza el ranking. |
| `get_available_agents` | — | Lista proveedores con cuota utilizable. |
| `get_available_models` | — | Modelos anunciados por cada CLI. |
| `get_best_agent` | — | Mejor candidato según cuotas, historial y perfil. |
| `estimate_usage` | — | Estimaciones de duración, muestras y cuota proyectada. |
| `get_agent_capabilities` | — | Capacidades declaradas por cada adaptador. |
| `list_projects` | — | Lista los proyectos registrados en AgentBridge. |
| `get_project_context` | `project` (UUID) | Lee la memoria compartida del proyecto. |
| `get_project_state` | `project` (UUID) | Resume el estado de las tareas del proyecto. |
| `get_pending_tasks` | `project` (UUID) | Devuelve tareas pendientes del proyecto. |
| `get_task_status` | `project` (UUID), `id` (UUID) | Estado, referencia Git y resultado de una tarea. |
| `send_to_codex` *(solo con `--allow-codex`)* | `message`, opcionales: `session`, `model`, `cwd` | Comprueba cuota de Codex, envía un mensaje directo (sandbox solo lectura, sesión oficial ChatGPT), guarda registro en SQLite y devuelve `{ ok, reply, session, usage, quotas }`. |

### Protección de cuotas integrada
- `send_to_codex` actualiza la cuota de Codex si está desactualizada y **rechaza el envío** si hay error de sesión o si la cuota restante está por debajo del umbral crítico configurado en **AgentBridge → Ajustes**.
- Las conversaciones enviadas mediante `send_to_codex` quedan guardadas localmente en `~/.codex/sessions` (puedes verlas y continuarlas en la app de escritorio de Codex o con `codex resume <session_id>`). No se sincronizan automáticamente con la lista web de chats de ChatGPT.

---

## Notas para Windows
- AgentBridge resuelve automáticamente ejecutables nativos (`.exe`/`.com`) y lanzadores `.cmd` de npm (incluido `@openai/codex`) **sin usar `shell: true`**.
- Si PowerShell bloquea `codex.ps1` por política de scripts, ejecuta una vez:
  ```powershell
  Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
  ```
- Si acabas de instalar `codex` o `agy`, cierra y vuelve a abrir la terminal y AgentBridge para que recarguen el `PATH`.
