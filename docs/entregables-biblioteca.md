# Biblioteca de archivos del grupo (propuesta 3)

Diseño aprobado por Raúl el 30/12/2026: una pestaña independiente **Archivos** junto a Conversación. El chat no se modifica. Buscador, filtros, agrupación por agente, detalle, abrir, guardar y volver al mensaje de origen.

- La fuente inicial son archivos nuevos o modificados (comparados con el Git base) en el worktree de una tarea CLI de grupo cuyo vínculo y estado Completada se verifican. No se escanea el proyecto original ni se aceptan rutas de la respuesta del modelo. Los archivos permanecen en su worktree; si se modifican o desaparecen, hay que refrescar. La biblioteca no es una copia de seguridad.
- Solo formatos de documentos e imágenes aprobados, sin ficheros ejecutables, enlaces simbólicos, secretos explícitos en nombres ni archivos ajenos. Los modelos locales conservan sus permisos actuales de lectura; no se promete generación de archivos o imágenes sin una herramienta compatible y autorización.
- El proceso principal emite identificadores opacos, comprueba el recibo, raíz, estado, identidad del archivo y límites antes de cada lectura; nunca abre URLs del modelo. Imágenes raster con vista previa acotada; documentos de Office y PDF con icono y metadatos, apertura explícita en la aplicación del sistema. Texto breve en vista previa. Guardar usa el diálogo nativo y no sobreescribe.
- No se cambia la integración de proveedores, cuotas, ejecución de los agentes, ni permisos. No hay publicación automática. Se preserva el tema Claro/Fusión.

## Plan de implementación

- [x] Prueba negativa y positiva del catálogo con worktree Git sintético, tareas completada/ajena, cambios, enlaces y rutas no válidas.
- [x] Módulo de catálogo y lectura acotada; IPC de listar, vista previa, guardar y abrir explícito.
- [x] Pestaña Archivos, filtros, agrupación, detalle y salto al mensaje. Prueba renderer headless con datos ficticios.
- [x] Compilación y suite existente; verificar sin agentes de pago y sin tocar la pantalla del Mac.

## Verificación local

- Catálogo: 2 pruebas, incluido recibo real SQLite + Git local sintético, rechazo de enlace duro y recibo alterado. Prueba UI headless: filtros, guardar simulado, detalle y mensaje de origen. También pasan gestión de conversaciones y selector CLI. Compilación correcta. Suite completa previa: 368/370 tests Node aprobados, 2 omitidos, 0 fallos; segunda prueba del catálogo añadida y verificada por separado. Sin proveedores externos ni publicación.
- Abrir y Guardar se han conectado a IPC nativo; la prueba UI usa una simulación y no abre documentos reales. La copia de Mac no se cambia mientras el usuario trabaja.
