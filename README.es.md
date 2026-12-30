<div align="center">

<img src="icon.svg" width="72" alt="Logotipo de AgentLazo" />

# AgentLazo

**Tus agentes de IA. Un espacio de trabajo. Skills compartidas.**

[English](README.md) · [Descargas](https://github.com/jcarmaproyectos-dev/AgentLazo/releases) · [Instalación y uso](docs/setup.md) · [Instalación con IA](AGENTS.md)

</div>

![AgentLazo Studio](docs/assets/studio-current.png)

![AgentLazo Studio — Fusión](docs/assets/studio-dark.png)

AgentLazo es una plataforma de escritorio independiente y local para combinar asistentes de código y modelos locales, sin copiar instrucciones de un chat a otro.

- **Equipo:** habla con un agente o con todos, organiza tareas por turnos o en paralelo y revisa el trabajo individual.
- **Agentes:** detecta las CLI de Codex y Antigravity, comprueba sesión y cuota con permiso y elige las opciones de modelo y razonamiento verificadas.
- **IA local:** conversa con modelos Ollama instalados, adjunta archivos, configura parámetros y autoriza herramientas acotadas de lectura.
- **Skills:** explora una biblioteca compartida, revisa procedencia y permisos e instala instrucciones compatibles desde GitHub.
- **Espacios:** gestiona proyectos, prepara worktrees de Git y revisa cambios. Los worktrees no son un sandbox de seguridad.

## Descargar la beta

Elige el archivo adecuado en [GitHub Releases](https://github.com/jcarmaproyectos-dev/AgentLazo/releases). Solo están disponibles los archivos publicados; si falta alguno, su compilación todavía no está lista.

| Sistema | Paquete | Abrir |
| --- | --- | --- |
| Windows x64 | `AgentLazo-0.21.0-beta.1-win-x64.zip` | Extrae todo y abre `AgentLazo.exe` |
| macOS Intel | `AgentLazo-0.21.0-beta.1-mac-x64.zip` | Extrae `AgentLazo.app` |
| macOS Apple Silicon | `AgentLazo-0.21.0-beta.1-mac-arm64.zip` | Extrae `AgentLazo.app` |
| Linux x64 | `AgentLazo-0.21.0-beta.1-linux-x64.tar.gz` | Extrae todo y ejecuta `./agentlazo` |

Beta Windows/Linux sin firma; macOS tiene firma ad hoc, sin Developer ID ni notarización. No desactives SmartScreen, Gatekeeper ni el aislamiento del sistema. Si el sistema bloquea la app, usa el código fuente o espera una versión firmada. Comprueba el SHA-256 publicado antes de extraer. Los paquetes no necesitan Node.js. Git, las CLI y Ollama son herramientas opcionales independientes.

## Instalar desde código

Usa la etiqueta/rama beta, no la rama main del AgentBridge antiguo. Instala [Node.js 24+](https://nodejs.org/en/download) y npm; [Git](https://git-scm.com/downloads) es necesario para los worktrees. Extrae o clona el código en una carpeta contenedora propia.

```sh
node scripts/setup.cjs doctor
node scripts/setup.cjs install
node scripts/setup.cjs launch
```

En Windows también puedes usar `Instalar_AgentLazo.cmd` y `Abrir_AgentLazo.cmd`. El lanzador conserva un perfil propio; no instala agentes, inicia sesión, descarga modelos ni envía tareas automáticamente. Consulta la [guía bilingüe completa](docs/setup.md).

## Primeros pasos

1. En **Agentes**, comprueba el entorno local.
2. Conecta solo los motores que quieras. Inicia sesión personalmente desde la CLI o navegador oficial y solicita por separado la comprobación de cuota.
3. En **IA local**, elige un modelo Ollama ya instalado y empieza con una petición ficticia breve.
4. En **Equipo**, crea perfiles y salas, elige destinatarios y revisa borradores antes de ejecutarlos.
5. En **Skills**, explora el catálogo y revisa procedencia y permisos antes de instalar.

**Límites de la beta:** Claude Code dispone de una comprobación voluntaria de CLI nativa y sesión; no acredita cuota ni capacidad de ejecución. La ejecución de tareas Claude y la navegación real con Obscura están deshabilitadas. La comprobación de Firebase solo funciona en Windows; Vercel/Figma/Google no tienen conexión activa. Las skills son instrucciones, no permisos de cuenta. Registro MCP global no disponible. Las cuentas, servicios y costes externos son responsabilidad de cada proveedor. Pilotos anteriores en Windows probaron tareas ficticias autorizadas de Codex/Agy por separado; no demuestran paralelo real ni funcionamiento con cualquier cuenta. La publicación indicará qué plataformas y pruebas se han verificado.

## Colaborar

Consulta [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md) y [AGENTS.md](AGENTS.md). Informa de errores indicando versión, sistema, pasos y mensajes sin datos privados. AgentLazo no está afiliado a los proveedores.

Código: [licencia ISC](LICENSE). Las bibliotecas y los iconos de terceros conservan sus licencias (consulta `public/skill-icons-notice.txt` y los avisos incluidos).
