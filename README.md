# AgentBridge 0.5.1 · Orquestador local de Codex y Antigravity

## Instalación rápida (Windows x64)

1. Descarga el instalador **`AgentBridge-Setup-0.5.1.exe`** desde la sección [Releases (última versión)](https://github.com/jcarmaproyectos-dev/AgentBridge/releases/latest).
2. Ejecútalo para instalar por usuario en `%LOCALAPPDATA%\Programs\AgentBridge` *(compilación sin firma de código: Windows SmartScreen puede mostrar un aviso)*.
3. Asegúrate de tener iniciada sesión en tus CLI oficiales (`codex login` y `agy login`).
4. Para conectar tu propia IA (**Antigravity** o **Codex**) con AgentBridge mediante MCP, consulta los prompts listos para copiar y pegar en **[CONECTAR-IA.md](CONECTAR-IA.md)**.

[Versión 0.5 · Intercambio automático y chat](INTERCAMBIO.md)

[Versión 0.4 · Responder y autorizar un turno](RESPONDER.md)

[Cambios de la versión y guía de actualización](NOVEDADES.md)
Compilación de evaluación para macOS, Windows y Linux. Incluye interfaz en español, SQLite, ramas y worktrees, adaptadores CLI y un servidor MCP por stdio. No se ha certificado para producción. Empieza con un repositorio de prueba y revisa [Seguridad y límites](SEGURIDAD.md).

Lee primero [Primer inicio](INICIO.md). El botón Conectar Codex y Antigravity configura MCP sin comandos. Las instrucciones manuales de MCP de esta guía son opcionales.

## Instalación en Mac

1. En  → Acerca de este Mac comprueba si el equipo tiene chip Apple o procesador Intel. Descomprime el ZIP correspondiente y mueve AgentBridge.app a Aplicaciones. Las compilaciones tienen firma ad hoc sin Developer ID ni notarización. Gatekeeper puede impedir su apertura. En ese caso usa la compilación local descrita abajo. No desactives Gatekeeper.
2. En Terminal comprueba Git con `git --version`. Si hace falta instala las herramientas de Apple mediante `xcode-select --install`.
3. Instala las CLI desde [OpenAI](https://developers.openai.com/codex/cli/) y [Google](https://antigravity.google/docs/install?tab=cli). Usa versiones recientes. La app busca ejecutables en PATH, Homebrew, ~/.local/bin, ~/.npm-global/bin y los recursos de Codex.app. Si usas nvm y Finder no ve los ejecutables, inicia desde Terminal con `/Applications/AgentBridge.app/Contents/MacOS/AgentBridge`.
4. Configura únicamente los proveedores que uses. En Terminal ejecuta `codex login` y elige ChatGPT. Para Google ejecuta `agy login` y usa el acceso de tu cuenta personal. No pegues claves en la aplicación. Desactiva el gasto extra y la recarga automática de créditos en las cuentas y Use AI Credits en /config de Antigravity.
5. Comprueba los comandos siguientes. Los dos últimos consultan estado y cuota, sin enviar una tarea. No publiques los informes de tu cuenta.

```sh
codex --version
codex app-server --help
agy --version
agy login --status
agy usage --json
```

6. Abre AgentBridge → Agentes → Actualizar. Una sesión de la aplicación gráfica por sí sola puede no autenticar la CLI. Las CLI se conectan a sus proveedores. AgentBridge no opera un servidor en Internet.

### Windows y Linux

El instalador NSIS x64 para Windows se instala por usuario en `%LOCALAPPDATA%\Programs\AgentBridge`, registra accesos directos en Inicio/Escritorio y permite desinstalarlo desde Aplicaciones (no está firmado). **AgentBridge resuelve automáticamente en Windows tanto ejecutables nativos (`.exe`/`.com`) como shims `.cmd` de npm (incluido `@openai/codex`) sin usar `shell: true`**, e incluye `%APPDATA%\npm` y `Program Files\nodejs` como rutas de respaldo. Además, el servidor `agentbridge-mcp.cjs` admite el modo global **`--global [--allow-codex]`** para exponer cuotas, proyectos, tareas y mensajería directa a Codex (`send_to_codex`) a tus agentes MCP. Consulta **[CONECTAR-IA.md](CONECTAR-IA.md)**. En Linux x64 se puede arrancar desde el código o desde el directorio descomprimido con `./agentbridge`. Requiere entorno gráfico y las bibliotecas de Electron. En todas las plataformas, cerrar la ventana deja la bandeja activa. Usa Salir para terminar.

### Compilar y ejecutar desde el código

Instala Node.js 24 con npm y Git. Dentro de la carpeta del código ejecuta

```sh
npm ci
npm test
npm start
```

El primer inicio descarga Electron si es necesario. Para generar una aplicación local en macOS usa `npm run pack -- --mac --dir --publish never` y abre la aplicación de la carpeta release. Para crear paquetes usa `npm run pack -- --mac --arm64 --x64 --publish never` en macOS, `npm run pack -- --win --x64 --publish never` en Windows o `npm run pack -- --linux --x64 --publish never` en Linux. Para reproducir el instalador NSIS alternativo de esta entrega genera primero el directorio Windows mediante `npm run pack -- --win --dir --x64 --publish never`, luego `node windows.cjs` y `makensis windows.nsi` con NSIS 3. La firma de distribución requiere identidades propias. Los scripts de empaquetado no publican las compilaciones de esta entrega.

## Manual rápido

1. Vincula la raíz de un repositorio local de confianza con al menos un commit. Revisa cambios y conflictos en Proyectos. La carpeta principal queda intacta. El worktree arranca del HEAD confirmado, sin copiar cambios sin confirmar.
2. Guarda el estado del proyecto. La ruta de memoria se indica en Proyectos. Puedes editar ARCHITECTURE.md, REQUIREMENTS.md y DECISIONS.md ahí. Los archivos de instrucciones del repositorio, como AGENTS.md, quedan a cargo de cada CLI.
3. En Nueva tarea indica objetivo, aceptación, prioridad (P3 alta), complejidad, proveedor y, opcionalmente, modelo y dependencia. La recomendación usa datos locales. Puedes ignorarla. El selector predeterminado deja la elección final a la CLI.
4. Abre la tarea en el tablero. Preparar worktree permite trabajar incluso sin cuota. Ejecutar requiere aprobación nativa y vuelve a comprobar la cuota. Revisa permisos antes de autorizar. Para una revisión encadenada, crea una tarea de tipo Revisión dependiente de la primera. El worktree pendiente parte del checkpoint de la tarea completada.
5. Pausar interrumpe el proceso y guarda el estado cuando cierra. Reanudar usa la sesión de la misma CLI si se registró su ID. Detener todo interrumpe los trabajos administrados y retira las autorizaciones de la cola. Comprueba el estado antes de reintentar un trabajo de resultado incierto.
6. Escribe decisiones, errores y pruebas pendientes. Guardar checkpoint conserva una referencia Git local de cambios rastreados. Transferir cambia de proveedor, conserva el worktree y descarta el identificador de sesión anterior. La nueva ejecución recibe el informe. Para trabajar manualmente, prepara y abre el worktree, copia las instrucciones en la CLI oficial abierta en esa carpeta y registra el resultado antes de marcar la tarea como completada.
7. Revisa diferencias y archivos nuevos. Confirma los archivos deseados manualmente con Git en el worktree. Para integrar, cambia el repositorio principal a una rama de trabajo limpia y no protegida. Integrar rama solicita confirmación y solo permite fast-forward. Nunca publica. Si hay divergencia resuélvela en Git fuera de la aplicación.
8. En Ajustes define el intervalo, perfil, concurrencia y umbrales. Manual conserva el checkpoint al agotarse la cuota. Semiautomático prepara el traspaso si hay otra lectura válida. Automático admite hasta tres cambios de proveedor con autorización previa para ambos por tarea. Las solicitudes MCP siempre pasan por aprobación.

## MCP opcional

El procedimiento manual de esta sección necesita Node.js 24. En Proyectos activa MCP solo para el proyecto autorizado. Copia el UUID y la ruta de datos mostrados. En macOS, con la aplicación instalada en Aplicaciones, sustituye los valores de DATOS e ID por los de tu pantalla.

```sh
DATOS="$HOME/Library/Application Support/AgentBridge"
ID="UUID-del-proyecto"
MCP="/Applications/AgentBridge.app/Contents/Resources/mcp/agentbridge-mcp.cjs"
codex mcp add agentbridge-mcp -- "$(command -v node)" "$MCP" "$DATOS" "$ID"
agy mcp add agentbridge-mcp -- "$(command -v node)" "$MCP" "$DATOS" "$ID"
```

Con código fuente usa la ruta absoluta de agentbridge-mcp.cjs. En Windows y Linux busca resources/mcp. Los comandos registran el servidor en las CLI del usuario y pueden habilitarlo en otras sesiones. Un registro por proyecto con nombres distintos evita reemplazar configuraciones. Para permitir propuestas añade `--propose` al final. Usa clientes de confianza y revoca el acceso desde Proyectos cuando acabes. La ejecución aislada de Codex ignora configuración de usuario, incluido el MCP global. Para usarlo accede desde una sesión interactiva configurada. Consulta [Arquitectura y herramientas](ARQUITECTURA.md).

## Pruebas y mantenimiento

- `npm run build` valida TypeScript y genera dist. `npm test` usa Vitest con bases temporales, Git real y CLI de prueba en POSIX. `npm run e2e` necesita dist y entorno gráfico. BRIDGE_TEST_BINARY permite elegir un ejecutable empaquetado. No uses la variable CI al probar fuera de entornos aislados.
- Cierra la aplicación y todos los clientes MCP antes de respaldar el directorio de datos completo, incluidos SQLite, memoria, worktrees y repositorios originales con .git. Las referencias Git y rutas pueden depender del equipo. No muevas los worktrees a mano.
- Para actualizar crea una copia, revisa las notas de las CLI, instala dependencias bloqueadas, vuelve a probar y sustituye la aplicación. Comprueba `npm audit`. La versión usa el esquema SQLite 1. No borra proyectos, referencias ni worktrees al desinstalar. Revisa primero `git worktree list`.
- Consulta [evidencias y compatibilidad](INVESTIGACION.md), [limitaciones](SEGURIDAD.md) y [progreso](PROGRESS.md).
