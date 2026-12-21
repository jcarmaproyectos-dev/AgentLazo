# AgentBridge 0.3 · Guía de actualización

## Actualizar sin perder el historial

1. Espera a que terminen las tareas y cierra las sesiones de Codex y Antigravity. En el menú de AgentBridge elige Salir. Cerrar solo la ventana deja la app en segundo plano.
2. Guarda una copia de la carpeta de datos indicada en Proyectos → Datos técnicos. En Mac suele ser ~/Library/Application Support/AgentBridge. Conserva los repositorios y las carpetas de trabajo en sus ubicaciones.
3. En Mac descomprime el ZIP de tu arquitectura y sustituye AgentBridge.app en Aplicaciones. En Windows ejecuta el instalador sobre la instalación anterior para el mismo usuario. No hace falta desinstalar ni borrar la configuración.
4. Abre AgentBridge y revisa Proyectos. La versión 0.3 reutiliza la base de datos de 0.2 y crea dos índices SQLite. Si cambiaste de ubicación la aplicación o el registro de MCP falla, vuelve a pulsar Conectar Codex y Antigravity.

## Encontrar una incidencia

Abre Historial, elige el período y pulsa Incidencias. Prueba con un texto como «503», un objetivo, una referencia de tarea o un modelo. Ver tarea abre su estado actual. Las filas de ejecución muestran el resultado, duración y tokens que se registraron en ese intento. La versión anterior puede carecer de detalles como la referencia Git de un checkpoint o el error exacto.

La vista muestra hasta 30 eventos por tanda. Mostrar más carga los siguientes dentro del intervalo elegido. Solo aparecen cambios de porcentaje o de fecha de renovación, no una fila por actualización. Cambiar la fecha anunciada no implica necesariamente que la cuota se haya restablecido. El filtro de proyecto excluye las lecturas generales de cuenta.

## Interpretar Analíticas

- Elige 24 horas, 7, 30 o 90 días. Se usan las muestras locales de ese período, sin reconstruir datos anteriores a la primera lectura. El menú superior resume por proveedor la ventana con menor porcentaje disponible. Pulsa una línea para abrir Analíticas.
- En Todos los proyectos selecciona un límite de cuenta y mueve el puntero por la curva. Las tarjetas muestran la última lectura del período. La línea conecta observaciones y puede cruzar horas en las que la aplicación estuvo cerrada. Los cálculos usan todas las lecturas válidas aunque la gráfica reduzca los puntos visibles.
- El descenso acumulado suma las caídas de porcentaje observadas, sin sumar aumentos ni unir ventanas con distintas fechas de renovación. Bajar de 90 % a 80 % son 10 puntos. Varias renovaciones pueden producir una suma superior a 100. No es una medida de tokens ni de coste. Un cambio de cuenta no identificado por las CLI puede afectar a la comparación.
- La cuota puede incluir actividad externa. La tabla de ejecuciones incluye solo intentos registrados por AgentBridge. Reanudar una tarea puede generar varios intentos. Un resultado completado indica que el proceso informó de éxito, sin certificar la calidad del trabajo.
- Filtra por proyecto o agrupa por proveedor, modelo y proyecto. Si una CLI omite el modelo o los tokens, se indica Predeterminado o la cobertura disponible. No se asigna el consumo de toda la cuenta a una tarea concreta.

La verificación del escritorio se realizó en Linux. Windows carece de firma Authenticode y los paquetes Mac llevan firma ad hoc sin notarización de Apple.
