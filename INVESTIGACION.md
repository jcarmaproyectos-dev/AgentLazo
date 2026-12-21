# Investigación y matriz de compatibilidad

Comprobaciones realizadas en Linux x64, con perfiles de prueba vacíos. Solo se consultaron metadatos de las cuentas sin autenticar. No se usaron claves privadas ni se lanzaron inferencias de diagnóstico.

| Interfaz | Comprobación | Comportamiento |
|---|---|---|
| [Codex CLI](https://developers.openai.com/codex/cli/) y [autenticación](https://developers.openai.com/codex/auth/) | codex-cli 0.172.0-alpha.2 disponible. Ayuda de exec y resume verificada | Solo ejecuta tras observar una cuenta de tipo chatgpt. Solicita inicio oficial si falta |
| [Codex App Server](https://developers.openai.com/codex/app-server/) | Inicio, initialize y account/read en stdio. El método documentado account/rateLimits/read rechazó la consulta sin sesión | Consume rateLimitsByLimitId o el campo heredado rateLimits. Lee model/list. No atribuye ventanas a modelos por su nombre |
| [Antigravity CLI](https://antigravity.google/docs/cli/reference/) y [acceso](https://antigravity.google/docs/install?tab=cli) | Instalación temporal de agy 1.6.1 con verificación del instalador oficial. Ayuda de usage, models y mcp add | Inicio de sesión Google fuera de AgentBridge. La aplicación no conoce necesariamente identidad ni plan |
| [Cuota de Google](https://antigravity.google/docs/cli/commands/usage/) | agy usage --json disponible desde 1.5.22. En 1.6.1 sin sesión pidió autenticación. Google excluye Gemini API key | Acepta groups directo o command.data.groups, buckets, remaining_fraction y reset_time. El formato de estos campos procede de informes públicos de referencia, sin garantía de estabilidad. Los contadores sin porcentaje bloquean el inicio |
| [Modo sin interfaz](https://antigravity.google/docs/cli/headless/) y [créditos](https://antigravity.google/docs/cli/credits/) | Ayuda confirma --conversation, --settings, --sandbox, --disable-slash-commands y --no-server en 1.6.1 | Usa plan con salida JSON. No activa autoaprobación. Una versión con usage pero sin las demás opciones puede requerir trabajo manual. ACP existe y no se usa en esta versión |
| [MCP](https://modelcontextprotocol.io/specification/latest/server/tools), [Codex](https://developers.openai.com/codex/mcp/), [Google](https://antigravity.google/docs/mcp/) | JSON-RPC local probado por stdio. Registro documentado en ambos clientes | El consentimiento y la compatibilidad dependen del cliente. Faltan pruebas con ambos clientes autenticados |

## Implementaciones de referencia

Se consultaron GitHub API, documentación y ejemplos públicos. Las fechas son el último push que devolvió GitHub, no una garantía de soporte. Los cinco repositorios existían y no figuraban archivados. No se ejecutó ni se incorporó código de estos proyectos.

| Repositorio | Diseño y mecanismo descrito | Último push observado | Licencia declarada por GitHub |
|---|---|---|---|
| [CodexBar](https://github.com/steipete/CodexBar) | Swift, barra de menús, proveedores. [Notas sobre Antigravity](https://github.com/steipete/CodexBar/blob/main/docs/antigravity.md) y casos públicos de formato | 2026-12-14 | MIT |
| [AIQuotaBar](https://github.com/MDoots/AIQuotaBar) | C#, monitor Windows, App Server y comprobación de ayudantes | 2026-12-14 | MIT |
| [universal-agent-quota-tracker](https://github.com/tctinh/universal-agent-quota-tracker) | Extensión TypeScript de VS Code. El acceso a ficheros de autenticación no encaja en el diseño | 2026-01-27 | MIT |
| [ai-quota](https://github.com/chuongtrh/ai-quota) | Go, barra macOS, adaptadores, App Server y status line | 2026-09-03 | MIT |
| [antigravity-pulse](https://github.com/codavidgarcia/antigravity-pulse) | TypeScript, detecta el proceso del servidor de lenguaje. Se descartó esa vía | 2026-04-06 | README menciona MIT, API sin licencia identificada. Sin reutilización |

## Estados de plataforma

- Linux x64 probado con Git 2.56.1, Node 24, Electron 45.8.2, SQLite y Playwright en pantalla virtual.
- macOS arm64 y x64 empaquetados con firma ad hoc de rcodesign 0.29.0. No hay certificado Apple ni validación por Gatekeeper. No se probó en hardware Mac.
- Windows x64 empaquetado con NSIS 3, sin Authenticode. Integridad revisada con 7-Zip, sin instalación nativa. El instalador conserva el icono del ejecutable Electron.
- La disponibilidad de GPT, Gemini o Claude depende de los modelos que comunique cada CLI. No se conecta Claude Code ni se asume una cuota independiente por modelo.
