# AgentBridge 0.5 · Chat y trabajo compartido

Cierra la aplicación desde Salir, conserva una copia del directorio de datos y sustituye la app anterior en su ubicación habitual. Se reutilizan las tareas y los proyectos existentes. Las dos CLI deben tener una sesión activa y cuota suficiente. No necesitas registrar MCP otra vez para intercambiar mensajes.

En Tareas abre la conversación, incluso si figura como completada. Elige el primer proveedor y el modo de envío. Escribe una instrucción concreta para el equipo y confirma el diálogo.

- Un turno. Responde solo el proveedor elegido. En Codex puedes solicitar MCP si lo autorizaste en Proyectos. La CLI podría pedir una aprobación interactiva que no admite este modo.
- Pasar trabajo. El primer agente realiza su parte y deja instrucciones o preguntas al segundo, que recibe su respuesta y termina el trabajo.
- Ida y vuelta. El primer agente recibe también la respuesta del segundo y cierra el intercambio. Por ejemplo, selecciona Codex y escribe «Codex, pregunta a Antigravity si ha recibido este mensaje. Antigravity, responde con una frase. Codex, cita la respuesta recibida. No editéis archivos».

La app usa las CLI oficiales de forma secuencial. Cada ejecución puede consumir cuota, leer la carpeta y utilizar herramientas. La autorización cubre el número indicado de turnos, no conversaciones futuras. En los modos de equipo AgentBridge envía los mensajes automáticamente sin exigir llamadas MCP. No cambia la política de aprobación de los proveedores. Las configuraciones externas de cada CLI siguen aplicándose.

La rama y la carpeta de la tarea se conservan. Se registra un checkpoint entre turnos y se comparte el último resultado, la referencia Git y los cambios observados. Los archivos sin seguimiento permanecen en la carpeta. El segundo proveedor puede recibir información del proyecto y de la conversación. Usa solo proyectos de confianza. El historial local del chat conserva hasta 40 entradas previas además del objetivo y la respuesta actual.

Para interrumpir, usa Detener todo o las acciones del detalle. Si falla una CLI, no hay respuesta, falta cuota o no se guarda el checkpoint, el ciclo se detiene. Comprueba el estado antes de iniciar otro intercambio. Si se cierra la aplicación no se reanuda automáticamente.
