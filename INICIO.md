# AgentBridge 0.3 · Primer inicio

Elige el archivo de tu ordenador. Para saber qué Mac tienes, abre el menú Apple y selecciona Acerca de este Mac. Si aparece «Chip Apple» elige Apple Silicon. Si aparece «Procesador Intel» elige Intel.

## Instalar

- Windows x64. Ejecuta AgentBridge-0.3-Windows-x64.exe. El asistente en español instala en tu perfil, crea accesos en Inicio y Escritorio y ofrece abrir la app. Sin firma Authenticode, Windows puede advertir sobre el editor.
- Mac. Descomprime el ZIP y arrastra AgentBridge.app a Aplicaciones antes de abrirla. La firma es ad hoc y no hay notarización de Apple. Si Gatekeeper bloquea el archivo, no desactives la protección. Puedes compilar la versión local con el código fuente siguiendo README.md.
- Actualización. Sal desde la bandeja de AgentBridge y cierra las sesiones de Codex y Antigravity antes de sustituir la aplicación. Conserva una copia del directorio de datos. Para sustituir un registro que usaba el script antiguo, vuelve a pulsar Conectar Codex y Antigravity.

## Conectar una vez en cada equipo

1. Abre Agentes. Necesitas [Git](https://git-scm.com/downloads), [Codex CLI](https://developers.openai.com/codex/cli/) y [Antigravity CLI](https://antigravity.google/docs/install?tab=cli). Usa los enlaces oficiales de la aplicación para las que falten. Instala las versiones nativas para tu sistema. Los instaladores del proveedor pueden requerir Terminal o PowerShell. No hace falta instalar Node.js para el servidor incluido.
2. Vuelve a abrir AgentBridge. Pulsa Actualizar. Si faltan sesiones, usa Iniciar sesión en cada tarjeta y entra con ChatGPT y Google. Comprueba en las cuentas que el consumo de créditos extra está desactivado. Si la CLI requiere interacción, ejecuta codex login o agy login en Terminal o PowerShell.
3. En Proyectos selecciona Crear equipo local y elige una carpeta donde crear el nuevo repositorio. También puedes vincular una copia Git existente de confianza que tenga al menos un commit.
4. Pulsa Conectar Codex y Antigravity y revisa el permiso de lectura antes de autorizar. El registro es para el usuario local. Las otras sesiones de las CLI podrán leer cuotas, resultados y memoria de ese proyecto. Cada proveedor muestra el resultado del último registro. Si falta uno, instala o actualiza su CLI y vuelve a conectar.
5. Reinicia las sesiones de Codex y Antigravity. Para comprobar el acceso pide a cada uno «Consulta get_project_state y get_pending_tasks de agentbridge para este proyecto. No edites nada». Una lista vacía es normal hasta crear la primera tarea. La comprobación desde el chat puede consumir cuota.
6. Para retirar el acceso usa Revocar acceso MCP en Proyectos. Las entradas de configuración se conservan pero el servidor rechaza las consultas.

## Usarlo en dos ordenadores

La instalación no incluye cuentas ni proyectos personales. Para trabajar sobre el mismo código en dos máquinas vincula en cada una su propia copia del repositorio Git y comparte commits mediante un remoto privado autorizado. Las bases de datos, permisos MCP, cuotas observadas y tareas son locales. No sincronices bridge.sqlite mientras esté en uso.

## Si Google devuelve 503

El mensaje «No capacity available for model» indica falta de capacidad temporal en ese modelo. Puede ocurrir con cuota disponible. Comprueba los cambios antes de reintentar o transferir la tarea. No hace falta volver a registrar MCP por ese error.

## Alcance de las pruebas

La aplicación empaquetada, la creación de proyecto y el registro en ambas CLI se probaron en Linux con perfiles aislados. Se revisó la integridad de los paquetes para Mac y Windows. El arranque, las ventanas de autenticación y las cuentas reales en esas plataformas requieren validación nativa.
