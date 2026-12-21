# Arquitectura y operación

Se eligió Electron 45 con Node SQLite integrado porque el entorno de compilación Linux carecía de Rust y WebKitGTK. Esto permitió validar la ventana real y generar paquetes Mac Intel y Apple Silicon, Windows y Linux desde una sola máquina. El coste es una distribución más pesada. La interfaz React y TypeScript usa Vite, Tailwind y CSS. Los procesos locales son módulos JavaScript CommonJS.

- main.cjs controla ventana, bandeja, diálogos, comprobación del remitente IPC y ciclo de vida. preload.cjs publica una única función. ui.tsx renderiza texto sin HTML de agentes.
- core/providers.cjs declara capacidades y normaliza lectura, porcentaje restante, ventana y renovación. El App Server usa solicitudes identificadas por JSON-RPC y delimitadas por líneas. El uso de Antigravity procede de usage, nunca de un prompt de prueba. Para añadir un adaptador amplía providers, command, lector de eventos en runner, UI y casos de prueba.
- core/store.cjs aplica la migración inicial y guarda JSON en records e history de bridge.sqlite con WAL. core/reports.cjs consulta toda la actividad del intervalo elegido y agrupa las muestras de cuota por proveedor y límite. En el directorio de datos projects/UUID/.agentbridge se separan contexto editable, checkpoints e informes de traspaso. La DB es la fuente de verdad para tareas, métricas y eventos. No se escribe memoria en la carpeta principal del usuario.
- core/runner.cjs refresca proveedores por separado, con espera exponencial hasta ocho veces el intervalo y comprobación previa por tarea. La cadencia de revisión interna es 15 s. En Codex lee eventos de exec --json y reanuda con exec resume. Google usa salida final JSON. La pausa solicita el cierre del proceso y guarda el estado local. El identificador de Google puede faltar si se interrumpe antes del resultado.
- Un solo proceso de escritorio, un mapa de tareas activas y una cola persistente evitan ejecuciones repetidas. La dependencia apunta a una tarea existente del mismo proyecto. Máximo ocho dependencias encadenadas, tres revisiones en la cadena, cuatro ejecuciones simultáneas y tres traspasos por tarea. El reinicio revoca la ejecución pendiente.
- Los cambios viven en worktrees/UUID en ramas bridge/UUID. git stash create genera un objeto sin limpiar el directorio. update-ref lo conserva en refs/agentbridge/UUID/marca. Para inspección usa `git show REFERENCIA:archivo`. Para recuperar sin tocar el original usa `git worktree add --detach /ruta/nueva REFERENCIA` desde el repositorio. Los archivos sin seguimiento solo permanecen en la carpeta original de la tarea.

## Asignación y estimaciones

Una muestra con error, de antigüedad superior a dos intervalos o cuya renovación ya pasó no autoriza el inicio. La selección usa el mínimo entre todas las ventanas del proveedor para evitar suponer qué modelos comparten cada límite. Esto puede bloquear modelos que aún tengan cuota propia. Las tareas complejas exigen una reserva mayor. Se proyecta el consumo mediante una media suavizada de puntos porcentuales por hora con peso 0,35 para la lectura reciente. Se reinicia al cambiar la renovación observada. La duración usa tareas históricas del mismo tipo y proveedor o, inicialmente, cinco minutos por nivel de complejidad. La puntuación combina proyección, renovación cercana, duración, preferencia y la proporción suavizada (éxitos + 1)/(intentos + 2). Los perfiles cambian pesos. Es una heurística, no una probabilidad calibrada ni una medida de inteligencia. Las cifras de tokens por proyecto proceden de informes de ejecución y pueden faltar. La cuota global incluye otras aplicaciones.

## Contrato de agentbridge-mcp

Transporte stdio JSON-RPC 2.0. initialize, ping, tools/list y tools/call. Versiones anunciadas desde 2024-11-05 hasta 2025-11-25. Los esquemas reales se devuelven en tools/list. Cada petición admite únicamente los campos indicados, todos obligatorios. id es un UUID de tarea del proyecto, agent es codex o agy y text admite 1–3000 caracteres. La salida contiene tool y json (cadena JSON serializada), además de content de texto. Nunca se aceptan rutas, instrucciones de shell ni credenciales como parámetros de control.

| Herramienta | Entradas | Resultado o propuesta |
|---|---|---|
| get_quotas | ninguna | Ventanas, fecha y obsolescencia |
| get_available_agents | ninguna | Proveedores utilizables |
| get_available_models | ninguna | Modelos observados por CLI |
| get_project_context | ninguna | Contexto compacto |
| get_project_state | ninguna | Listado de estado sin resultados |
| get_pending_tasks | ninguna | Tareas pendientes |
| get_best_agent | ninguna | Mejor candidato o null |
| estimate_usage | ninguna | Duración, muestras y cuota proyectada |
| get_task_status | id | Estado, referencia y resultado |
| get_agent_capabilities | ninguna | Capacidades de adaptadores |
| delegate_task | agent, text | Nueva tarea pendiente |
| handoff_task | id, agent, text | Traspaso con nota |
| save_checkpoint | id, text | Checkpoint con nota |
| resume_task | id | Reanudación con diálogo local |
| request_code_review | id, agent, text | Revisión dependiente |
| report_task_result | id, text | Anotación de resultado para revisión |

Las últimas seis requieren --propose. Devuelven una clave y pending_approval. No ejecutan operaciones directamente. Se admiten hasta 50 solicitudes abiertas. El usuario puede rechazarlas o aprobarlas individualmente. Los resultados enviados por MCP no marcan trabajo como completado automáticamente.
