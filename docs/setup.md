# Setup and usage / Instalación y uso

[English](#english) · [Español](#español)

## English

### 1. Download or install
- Choose your OS and architecture on [GitHub Releases](https://github.com/jcarmaproyectos-dev/AgentLazo/releases); verify the SHA-256 and extract the complete archive. Use the entry point described in the README. A missing asset is not an available package. Windows/Linux beta binaries are unsigned; macOS is ad-hoc signed, without Developer ID or notarization. Do not weaken OS security; use source if blocked.
- Packaged app data is separate from AgentBridge/older AgentLazo versions under the standard OS app-data location, in the `AgentLazo 0.21 Beta` profile. A source build instead uses `../datos-preview` relative to the project root and requires a dedicated enclosing directory.
- Source: install [Node.js 24+ and npm](https://nodejs.org/en/download). Git is optional for local chat, required for managed Git projects. Open the source root containing package.json:

```sh
node scripts/setup.cjs doctor
node scripts/setup.cjs install
node scripts/setup.cjs launch
```

On Windows the two .cmd wrappers are equivalent. Install prepares locked dependencies and Electron; launch never silently installs anything. If dependencies are incomplete, inspect the first error; `install --repair` intentionally reinstalls checkout-local dependencies, not your data. Windows x64 offers a cache-only `install --offline` option. Do not edit the profile ownership marker or share the parent between installations. No system-wide admin installation is necessary for AgentLazo itself.

### 2. Connect agents
The first-run wizard includes official download buttons for Git and Ollama and installation guides for Codex, Antigravity and Claude Code. Then in **Agentes**, choose **Comprobar entorno local**. Detection is not authentication, quota or a successful inference. Choose only the providers you need:

| Engine | Official installation | Next step |
| --- | --- | --- |
| Codex | [CLI](https://github.com/openai/codex) | `codex login` in your own terminal |
| Antigravity | [CLI](https://antigravity.google/docs/install/?tab=cli) | `agy login` in your own terminal |
| Ollama | [Local runtime](https://ollama.com/download) | Start service if needed, `ollama list` |
| Claude Code | [Official native CLI](https://code.claude.com/docs/en/setup) | `claude auth login` in your terminal; explicit diagnostic only |
| Git | [Git](https://git-scm.com/downloads) | Needed for Git projects/worktrees |

Complete account login yourself through the official flow. Do not paste passwords, API keys, OAuth codes or credential files into chats. Request a separate session/quota check; consent dialogs identify external actions. Unknown quota is not verified. Provider accounts and paid plans are not included. Install optional CLIs and download models only if wanted; check disk and memory before downloading.

Claude: in Agentes, select Detectar Claude Code, then complete personal login in your terminal if necessary. Select Comprobar sesión de Claude and review the native consent. It runs only the official `claude auth status` command for supported native installs; the CLI may manage its own login, and the app returns only a status label, not account metadata. Unsupported CLI layouts are not executed. Quota remains unknown and Claude tasks disabled pending separate verification. [Official command reference](https://code.claude.com/docs/en/cli-reference).

### 3. Use your workspace
- **Equipo:** create a room and agent profiles, choose the available model/reasoning, and message one recipient or all. External CLI tasks require their own approval. Review the draft, exact workspace and output before merging. Serial is the default; bounded parallel mode is optional and not a security sandbox.
- **IA local:** choose an existing model. Connects only to loopback Ollama at `127.0.0.1:11434`; do not start a duplicate service. Start with modest context and token limits. Attach only files you want processed. Tools are read-only and bounded when explicitly authorized; no automatic model download.
- **Proyectos/Espacios:** select a trusted workspace. Test with disposable repositories first.
- **Skills:** explore the catalog and review source, version and content, then assign a compatible skill. It does not grant system commands, network access or account permissions. Scripts/hooks and unsupported bundles are not automatically executed.
- **STOP:** stop managed tasks; if status is uncertain, check the actual provider/process before restarting.
- **Connections:** Firebase account discovery and read-only verification are Windows-only. No Firebase writes, no Vercel/Figma live connector, no Google OAuth integration, no global MCP registration, no Claude execution or real Obscura browser in this beta.

### 4. Troubleshooting and privacy
- If the app fails, report OS/architecture, app version and a redacted error. On source run doctor/build. Do not disable security or use old AgentBridge binaries.
- If a CLI is missing verify its official installation/PATH, restart the app and check again. A GUI app does not necessarily include its CLI.
- If a local model is missing use `ollama list`; if RAM/VRAM is insufficient choose a smaller installed model, reduce context/output.
- External tasks may send authorized data to the chosen provider. Local history is not encrypted by AgentLazo. Never share unreviewed logs or account data. See [security policy](../SECURITY.md).

## Español

### 1. Descargar o instalar
- Elige tu sistema y arquitectura en [GitHub Releases](https://github.com/jcarmaproyectos-dev/AgentLazo/releases), compara el SHA-256 y extrae todo el archivo. Abre el ejecutable indicado en el README. Si falta un paquete, no está disponible todavía. Beta Windows/Linux sin firma, macOS con firma ad hoc y sin notarización: no desactives protecciones del sistema; utiliza el código si el binario está bloqueado.
- Los datos de la app empaquetada se guardan por separado de AgentBridge y versiones anteriores en la ubicación de datos del sistema, perfil `AgentLazo 0.21 Beta`. Desde código se usa `../datos-preview`; requiere una carpeta superior propia.
- Desde código instala [Node.js 24+ y npm](https://nodejs.org/en/download). Git es opcional para chat local, necesario para espacios Git. Abre la raíz que contiene package.json:

```sh
node scripts/setup.cjs doctor
node scripts/setup.cjs install
node scripts/setup.cjs launch
```

En Windows los dos .cmd son equivalentes. El instalador prepara las dependencias fijadas y Electron; el lanzador no instala nada sin avisar. Si las dependencias están incompletas, revisa el primer error. `install --repair` reinstala intencionadamente las dependencias del proyecto, no borra el perfil. Windows x64 dispone de `install --offline` solo con caché completa. No modifiques la marca de propietario del perfil ni compartas la carpeta superior entre instalaciones.

### 2. Conectar las IA
Al abrir un perfil nuevo, el asistente permite elegir tema y comprobar opcionalmente el entorno local. Finaliza o salta; queda guardado en el perfil. Los perfiles existentes no lo repiten. No accede automáticamente a cuentas, cuotas, modelos ni tareas.
El asistente inicial incluye los botones **Descargar** de Git y Ollama y **Cómo instalar** para Codex, Antigravity y Claude Code. Después, en **Agentes**, pulsa **Comprobar entorno local**. Detectar una herramienta no acredita sesión, cuota ni inferencia. Instala solo lo que necesites:

| Motor | Instalación oficial | Siguiente paso |
| --- | --- | --- |
| Codex | [CLI](https://github.com/openai/codex) | `codex login` en tu terminal |
| Antigravity | [CLI](https://antigravity.google/docs/install/?tab=cli) | `agy login` en tu terminal |
| Ollama | [Motor local](https://ollama.com/download) | Inicia servicio si falta, `ollama list` |
| Claude Code | [CLI nativa oficial](https://code.claude.com/docs/en/setup) | `claude auth login` en tu terminal; solo diagnóstico explícito |
| Git | [Git](https://git-scm.com/downloads) | Necesario para proyectos/worktrees Git |

Inicia sesión personalmente en el flujo oficial; no pegues contraseñas, API keys, códigos OAuth ni archivos de credenciales. Solicita la comprobación de sesión y cuota por separado. Los diálogos nativos identifican las acciones externas; una cuota desconocida no se considera verificada. Las cuentas y suscripciones de proveedores no están incluidas. Descarga modelos solo cuando lo decidas, comprobando espacio y memoria.

Claude: en Agentes, pulsa Detectar Claude Code y completa personalmente el inicio de sesión desde tu terminal si hace falta. Pulsa Comprobar sesión de Claude y revisa el consentimiento nativo. Solo ejecuta `claude auth status` en instalaciones nativas compatibles; la CLI puede gestionar su sesión y la app devuelve solo el estado, no datos de cuenta. No ejecuta rutas de CLI no admitidas. La cuota permanece desconocida y sus tareas deshabilitadas hasta verificarlas por separado. [Referencia oficial](https://code.claude.com/docs/en/cli-reference).

### 3. Utilizar el espacio de trabajo
- **Equipo:** crea una sala y perfiles, elige modelo/razonamiento disponibles y escribe a uno o a todos. Cada tarea CLI requiere aprobación propia; revisa borrador, carpeta y resultado antes de incorporar cambios. Por turnos predeterminado; paralelo acotado opcional, no sandbox.
- **IA local:** selecciona un modelo ya instalado. Conexión solo a Ollama en `127.0.0.1:11434`; no dupliques el servicio. Empieza con contexto y salida modestos. Adjunta solo archivos que quieras procesar; herramientas de lectura acotadas con permiso explícito. No descarga modelos automáticamente.
- **Proyectos/Espacios:** elige un área de confianza. Empieza por repositorios descartables.
- **Skills:** explora, revisa origen, versión y contenido, e instala/asigna skills compatibles. No otorgan acceso a cuentas ni comandos; los scripts o hooks no se ejecutan automáticamente.
- **STOP:** detiene tareas gestionadas. Si hay un estado incierto, comprueba proceso/proveedor antes de repetir.
- **Conexiones:** Firebase solo verifica cuenta en Windows y en modo lectura. Escrituras de Firebase, Vercel/Figma, OAuth Google, MCP global, ejecución Claude y navegación Obscura no están activos en esta beta.

### 4. Problemas y privacidad
- Si no abre, informa sistema/arquitectura, versión y error sin datos privados. Desde código ejecuta doctor/build. No desactives seguridad ni uses el instalador AgentBridge antiguo.
- CLI no detectada: comprueba la instalación oficial y PATH; reinicia la aplicación. La app gráfica de un proveedor no garantiza su CLI.
- Modelos: verifica `ollama list`. Si falta RAM/VRAM, selecciona un modelo instalado más pequeño y reduce contexto/salida.
- Las tareas externas pueden enviar los datos autorizados al proveedor. AgentLazo no cifra el historial local. No compartas logs sin revisar, tokens ni datos de cuenta. Consulta [seguridad](../SECURITY.md).
