# Directorio de skills de AgentLazo

El directorio contiene 95 recursos: 82 skills, 7 plugins y 6 conectores, seleccionados de repositorios públicos y documentación de proveedores. La ampliación del 30/12/2026 comprobó los 31 nuevos archivos SKILL.md y sus metadatos de origen. Se contrastó el ranking de https://www.skills.sh/ los días 29 y 30/12/2026. Las cifras de instalaciones son aproximadas y fechadas; no acreditan calidad, seguridad ni eficacia. La selección combina guías de programación, diseño, pruebas, animación, Three.js, bases de datos, documentos y servicios. Las filas enlazan a carpetas concretas, no instalan todo un repositorio. No se redistribuye el código de las skills: solo títulos, descripciones propias, enlaces y recursos visuales revisados con sus avisos independientes.

## Uso

- Biblioteca → Explorar skills. Filtra por categoría o busca por nombre, tecnología o autor. Mis skills conserva los paquetes ya instalados. Las 82 skills se agrupan en 27 tarjetas por repositorio exacto: 16 colecciones desplegables y 11 skills individuales. Los 13 plugins/conectores se muestran individualmente y se pueden filtrar por tipo. Desplegar una colección no instala ni ejecuta nada. Cada skill conserva su ficha, permisos, origen y revisión individual. Los filtros y búsquedas se aplican a las skills, mostrando directamente el resultado cuando solo coincide una.
- Ver y descargar prepara la URL en el importador existente. Ver vista previa realiza una consulta anónima y acotada a GitHub, fija el commit y verifica los blobs; la instalación es una segunda acción con autorización nativa. Los scripts, permisos, metadatos desconocidos y archivos activos quedan bloqueados para uso nativo. Los paquetes que exceden los límites o no cumplen el formato no se importan. La vista previa nunca ejecuta instrucciones.
- Ver origen abre solamente una URL de GitHub incluida en el catálogo, validada por el proceso principal. Para paquetes problemáticos se muestra solo la fuente, sin prometer que puedan descargarse dentro de AgentLazo.
- Conectar cuenta abre la documentación de autenticación correspondiente, mediante el identificador de proveedor permitido por el proceso principal. No inicia OAuth por sí solo ni lee o almacena credenciales. Firebase tiene un panel de conexión y verificación de cuenta de solo lectura (ver [conectores](service-connectors.md)); Gmail, Drive, Calendar, Docs, Sheets, Supabase remoto y las herramientas de los agentes todavía no están integrados. La cuenta, los ámbitos OAuth, las operaciones de lectura/escritura, el despliegue y los costes requieren permisos separados. La CLI comunitaria Google Workspace requiere también sus propias dependencias y OAuth; no se instala automáticamente.
- El catálogo no cambia los permisos de agentes locales ni de los CLI. No se ejecutan scripts de terceros ni se modifican archivos del usuario al navegar.

## Plugins y conectores (30/12/2026)

La biblioteca permite descubrirlos junto a las skills, pero no instala plugins, no registra MCP ni inicia OAuth. El botón Abrir origen oficial lleva al manifiesto/repositorio del proveedor; Guía oficial abre la documentación de conexión. Son referencias hasta que AgentLazo implemente y valide un instalador de plugins y un motor de conectores con permisos individuales. Enlaces visibles no equivalen a compatibilidad, cuenta conectada o permiso para acceder a datos.

## Comprobaciones reales de importación (29 y 30/12/2026)

| Skill | Resultado |
| --- | --- |
| GitHub · Crear README | Vista previa real de 1 archivo, commit ea868734db309b254d2aad21a2e6bc04b71f2304; verificador admite uso nativo. Licencia no declarada en la ficha; no se instaló. |
| Flutter · Diseño adaptable | Vista previa real de 1 archivo, commit 4525385100af3536abbe04230bcf2fea265ae56d; bloqueada para uso nativo, inerte. |
| Cloudflare · Rendimiento web | Vista previa real de 2 archivos, commit 632f781b4a1f889050af7dbf70e83375135ba1ad; verificador admite uso nativo. Licencia no declarada en ficha; no se instaló. |
| GSAP Core | Vista previa real de 1 archivo, MIT, commit aed9cfd3277740755f6bfc1155c7aa645403b760; controles de documentación pasan. No se instaló ni ejecutó. |
| Web Design Guidelines | Vista previa real de 2 archivos, commit 18e8440f8e9eebe072fe1617bf19af957e942a97; bloqueada para uso nativo por metadatos/extensiones. No se instaló. |
| Frontend Design | La consulta superó el límite de respuesta; solo enlace al origen. No se amplió el límite ni se reintentó. |

El resto de entradas apunta a una fuente verificada por búsqueda/índice del mantenedor, pero no se ha probado su descarga ni la eficacia con modelos. Los paquetes de carpetas ocultas actualmente no compatibles figuran como solo origen. No hay un sello de seguridad global; cada descarga se comprueba de nuevo y nunca se activa al instalar.

## Identidad visual de las skills

Todas las tarjetas y las versiones instaladas muestran un icono local. La selección se basa en el ID del directorio o en la procedencia exacta de una versión instalada (URL y carpeta); una skill ajena no puede suplantar marcas mediante su nombre ni elegir una URL de imagen. 42 skills muestran imágenes originales de Superpowers y Playwright, o logos originales de React, Firebase, Vite, Vitest, Supabase, Three.js, Flutter, Hugging Face, Figma y GSAP. Doce archivos locales, con fuente y hash SHA-256 en `core/skill-artwork.json`, se empaquetan sin modificaciones y sus avisos/licencias se conservan en `public/skill-artwork-notice*.txt`. Las imágenes se seleccionan exclusivamente del catálogo revisado, no de contenido controlado por skills. No se consulta ninguna CDN. Los símbolos vectoriales restantes también son locales. Las demás usan símbolos Lucide según la función. El texto sigue identificando cada skill y el icono es decorativo para lectores de pantalla.

Los ocho identificadores de marca de Simple Icons 16.0.0 (Firebase, GitHub, React, Vite, Vitest, Supabase, Three.js y GSAP) están documentados en `public/skill-icons-notice.txt`, junto con licencia, advertencias, fuentes y marcas. La licencia del código de AgentLazo no se extiende a las marcas de terceros. Vue usa símbolo funcional por su licencia no comercial; las herramientas de Google Workspace muestran símbolos funcionales diferenciados hasta revisar los permisos de marca de sus futuras integraciones. Los iconos no indican certificación, afiliación, acceso a una cuenta ni compatibilidad operativa.
