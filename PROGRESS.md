# AgentBridge 0.5

Flujos de dos y tres turnos y chat por proveedor. Pruebas en Linux con CLI simuladas mediante test/exchange.cjs y Playwright. Pendiente comprobar sesiones autenticadas y plataformas nativas.

# AgentBridge 0.3

Historial y analíticas por período, detalle de ejecuciones y menú compacto. Ver NOVEDADES.md. Pasaron 12 pruebas Vitest y las pruebas de escritorio en Linux empaquetado. test/reports-ui.cjs verifica filtros y navegación con datos temporales. Pendientes las pruebas nativas en Mac y Windows.

# Estado de AgentBridge 0.2

Consulta INICIO.md. Configuración de cuentas, creación de repositorio y registro MCP integrados en la app. La interfaz ya distingue los errores de capacidad 503 de los límites de cuota. El usuario informó de lecturas MCP y cuotas reales correctas en el Mac con 0.1. No se incluyen detalles personales de ese informe. Se comprobaron diez pruebas Vitest y Playwright en Linux empaquetado. test/setup.cjs y test/setup-ui.cjs verifican el nuevo registro con CLI reales en perfiles de prueba aislados en Linux. Pendiente validación nativa Windows y Mac de 0.2 y firma de distribución.

## Historial

# Estado de AgentBridge 0.1

**Entrega de evaluación.** Desarrollo individual sin subagentes. Se generaron archivos Mac Apple Silicon e Intel, Windows x64 y Linux x64. La carpeta shared contiene las distribuciones y sumas SHA-256. El código reproducible está en AgentBridge.

## Pruebas ejecutadas

- CLI reales en Linux sin sesión. codex app-server aceptó inicialización y respondió a account/read. Sin sesión no facilitó límites. agy 1.6.1 reconoció usage --json y solicitó autenticación. Repetir con `node test/diagnose.cjs` en la máquina autenticada, sin inferencias. Código de salida 1 si falta alguna conexión.
- npm run build superó TypeScript y Vite. Vitest pasó diez casos de procesamiento de cuotas, fallos, recuperación, Git real, MCP, protección de gastos, cola y traspaso simulado ante un límite. Los dobles POSIX viven solo en test.
- Playwright pasó sobre Electron de desarrollo y sobre el ejecutable Linux empaquetado. Se probó vincular un Git temporal, crear tarea, guardar checkpoint, transferir, navegar, cambiar tema y recuperar tras cierre. La prueba empaquetada detectó inicialmente dos módulos ausentes. after-pack.cjs comprueba ahora que los módulos críticos coinciden con sus fuentes y copia MCP por separado.
- ZIP de Mac revisados con unzip y firma ad hoc inspeccionada. Instalador Windows NSIS comprobado con 7-Zip. Los cuatro app.asar tienen el mismo SHA-256. No se ha probado Gatekeeper, instalación en Windows ni interacción entre clientes MCP autenticados.

## Aceptación y próximos pasos

| Criterios | Estado |
|---|---|
| 1–2 Instalación y detección | Apertura verificada en Linux y ambas CLI detectadas. Faltan Mac y Windows nativos |
| 3–5 Login, cuotas y renovación | Adaptadores implementados. Falta comparar lecturas autenticadas con cada cuenta |
| 6–7 Git y asignación | Verificados con repositorio temporal |
| 8 Ejecución | Implementación CLI. Solo probada de extremo a extremo con procesos de prueba |
| 9–12 Guardado, traspaso, continuidad y reinicio | Pruebas locales superadas. Falta continuidad real con el mismo proveedor y entre proveedores |
| 13 Control de gastos | Controles preventivos. No se garantiza la política de facturación externa |
| 14 Límites visibles | UI y documentación. Consultar SEGURIDAD.md |

Para continuar, validar en un Mac con perfil de prueba y gastos extra desactivados. Comparar porcentajes, grupos, reinicios y modelos con las pantallas de cada CLI. Autorizar una tarea mínima en un Git desechable y comprobar resultado, interrupción, reanudación y transmisión de contexto. Verificar permisos y revocación MCP desde los dos clientes. Repetir en Windows. Antes de producción resolver los avisos transitivos, firmar y notarizar, mejorar recuperación de huérfanos y auditar la frontera de permisos con repositorios no confiables.

0.5.1 — Respuestas parciales de agy y diagnóstico de relevo. 16 pruebas y E2E Linux empaquetado con CLI simuladas, incluido test/number.cjs (4 + 2 como fragmentos de 42). Pendiente validar con sesiones reales en macOS y Windows.
