# AgentBridge 0.4 · Responder a una tarea

Sal de AgentBridge desde la bandeja y sustituye la aplicación en su ubicación actual. Abre Tareas, incluidas las cerradas, y selecciona la tarea original. En Responder en esta tarea elige Codex o Antigravity y escribe la instrucción. Revisa el diálogo de autorización antes de enviar.

La autorización cubre una ejecución gestionada por AgentBridge con la cuenta del proveedor elegido. Puede consumir cuota y compartir el último resultado, instrucciones, archivos y contexto de la tarea. No crea una conversación automática entre proveedores. Si quieres que Codex revise la contestación de Google, espera a que termine el turno y selecciona Codex para el siguiente mensaje.

El historial local conserva hasta 40 entradas de intercambio además del último resultado. AgentBridge intenta recuperar el identificador de sesión de cada CLI al volver a ella. Si falta, usa el contexto disponible y la misma carpeta de trabajo. Una autorización interrumpida requiere revisión antes de reanudar.

Para dar acceso al MCP de AgentBridge durante una respuesta a Codex, activa MCP en Proyectos y marca la casilla de lectura en la tarea. Se incluyen herramientas de consulta del proyecto y las cuotas. La casilla controla la configuración que AgentBridge añade a Codex. No revoca permisos independientes de las CLI ni garantiza aislamiento del sistema. El agente no debe ejecutar la CLI del otro proveedor ni copiar credenciales.

Pruebas en Linux con perfiles aislados y respuestas simuladas. Se comprobó la interpretación de la configuración con codex mcp list. El acceso desde un turno real autenticado y los paquetes en sus sistemas nativos quedan por verificar.
