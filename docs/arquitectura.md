# Arquitectura de QUIMICA

## Objetivo y alcance

QUIMICA recibe documentos, extrae su contenido, lo normaliza y genera análisis asistidos por IA. La arquitectura debe admitir PDF, Word, Excel, CSV, JPG/PNG y formatos adicionales mediante adaptadores, sin hacer depender la API del proveedor de IA ni de un parser concreto.

El repositorio hoy es un prototipo: `server.js` sirve la interfaz y la API en un solo proceso; extrae PDF con texto, DOCX, hojas de cálculo y CSV, y envía el texto a un endpoint compatible con OpenAI. La página `aula.html` permite importar sílabos PDF/DOCX/TXT/MD, ver el curso generado por semanas y hacer autoevaluaciones formativas. El perfil, los cursos y el progreso solo persisten en el almacenamiento local del navegador: no hay cuentas autenticadas, sincronización entre dispositivos, notas docentes, OCR de imágenes, almacenamiento documental permanente, cola de trabajos ni base de datos. El diseño siguiente describe cómo evolucionar este prototipo a producción.

### Alcance y límites del MVP del aula

- Se conserva el orden semanal entregado por el generador de sílabos; se muestra teoría, ejemplos, objetivos y preguntas que ya están presentes en su respuesta.
- La siguiente semana se desbloquea con una autoevaluación de al menos 80%. El estudiante compara su respuesta con la solución modelo y selecciona su propio nivel; el resultado es formativo, no una calificación objetiva o institucional.
- El curso y avance se guardan por navegador y pueden perderse al limpiar los datos del sitio. No usar para registros académicos oficiales ni datos personales reales hasta implementar autenticación y persistencia de servidor.
- Para importar sílabos se requiere `AI_API_KEY`; la API actual admite PDF, DOCX, TXT y MD hasta 10 MB. Los demás formatos documentales siguen en la hoja de ruta de extracción.

## Vista general

```mermaid
flowchart LR
    U[Usuario] --> UI[Frontend web]
    UI -->|1. solicita carga| API[API de documentos]
    API -->|2. URL firmada| UI
    UI -->|3. carga directa| OBJ[(Almacenamiento de objetos S3 compatible)]
    UI -->|4. crea análisis| API
    API --> DB[(Render PostgreSQL)]
    API --> Q[(Render Key Value / Redis)]
    Q --> W[Worker de procesamiento]
    W -->|descarga temporal| OBJ
    W --> X[Registro de extractores]
    X --> P[PDF / DOCX / XLSX / CSV]
    X --> O[OCR de PDF escaneado e imágenes]
    P --> N[Normalización y segmentación]
    O --> N
    N --> AI[Proveedor de IA compatible]
    AI --> V[Validación de salida]
    V --> DB
    UI -->|consulta estado/resultado| API
```

El almacenamiento de objetos es externo a Render (por ejemplo, un proveedor S3 compatible). El disco del servicio Render es efímero y no debe usarse como almacenamiento permanente. La API y el worker se comunican mediante Redis; PostgreSQL conserva el estado duradero del trabajo y sus resultados.

## Componentes y responsabilidades

| Componente | Responsabilidad |
| --- | --- |
| Frontend | Selección de formato, progreso, estado del análisis, resultados y errores. No contiene claves de IA. |
| API web | Autenticación y autorización, límites de carga, creación de URL firmada, validación de metadatos, creación de trabajos y consulta de estado. No hace OCR ni espera a que termine el análisis. |
| Almacenamiento de objetos | Contenido original con cifrado, acceso privado, retención y eliminación controladas. La carga directa evita pasar archivos grandes por la API. |
| Cola Redis | Entrega de trabajos al worker, reintentos limitados y recuperación de trabajos pendientes. No es la fuente de verdad del estado. |
| Worker | Descarga temporal, detección de formato, extracción, OCR cuando proceda, normalización, análisis IA y persistencia de resultados. El proceso es idempotente. |
| PostgreSQL | Usuarios/tenants, metadatos, estados, errores públicos, resultados y auditoría mínima. No almacena los binarios. |
| Proveedor de IA | Resumen, temas, palabras clave, clasificación y extracción estructurada. Accedido únicamente desde el backend con límites de tiempo y tamaño. |

Mantener API y worker como procesos independientes permite escalar el trabajo pesado sin bloquear cargas ni lecturas de la interfaz. El primer despliegue puede mantener el frontend estático y la API web separados; el servidor actual también puede seguir sirviendo la página durante la transición.

## Flujo de procesamiento

1. La API valida identidad, permisos, extensión/MIME, tamaño máximo y cuota; crea un registro `uploaded` y devuelve una URL firmada de corta duración.
2. El navegador carga el archivo directamente al almacenamiento privado. La API verifica que la carga se completó y registra tamaño, tipo detectado y checksum.
3. La API cambia el trabajo a `queued`, publica su identificador en Redis y devuelve `202 Accepted` con `jobId` y una URL para consultar estado.
4. El worker obtiene el trabajo, comprueba estado y límites, descarga el objeto a un directorio temporal aislado y selecciona el adaptador por formato detectado. No confiar solo en el nombre o MIME declarado.
5. El adaptador extrae texto y estructura disponible (páginas, encabezados, tablas, hojas). En PDF se intenta extracción nativa primero; si no hay texto suficiente, se aplica OCR a páginas dentro de límites configurados.
6. La normalización elimina bytes nulos, conserva separaciones útiles, identifica idioma y divide el contenido en fragmentos con referencias a página/hoja. Se rechazan documentos vacíos o no legibles con un error accionable.
7. El orquestador prepara la solicitud de análisis con instrucciones que tratan el documento como entrada no confiable. Para documentos largos, analiza fragmentos y consolida resultados sin exceder el contexto del modelo.
8. La salida se valida contra un esquema versionado, se persiste y el trabajo termina en `succeeded`. Errores definitivos terminan en `failed`; errores temporales se reintentan con backoff y máximo de intentos.
9. El frontend consulta el estado (polling con espera incremental, o SSE más adelante) y recupera el análisis. Al expirar la retención, se borran el binario, el texto extraído y los resultados según la política.

Estados sugeridos: `uploaded`, `queued`, `processing`, `succeeded`, `failed`, `expired`. Cada transición debe ser condicional para que un reintento no duplique resultados ni sobrescriba un trabajo terminal.

## Adaptadores de extracción

Una interfaz común evita acoplar la API y el análisis a bibliotecas específicas:

```text
extract(buffer, metadata) -> {
  text,
  sections: [{ locator, text }],
  metadata: { detectedType, pages?, sheets?, ocrUsed }
}
```

| Formato | Estrategia inicial |
| --- | --- |
| PDF con texto | `pdfjs-dist`; extraer por página. |
| PDF escaneado | Detectar páginas sin texto y ejecutar OCR solo en ellas; imponer límite de páginas y tiempo. |
| DOCX | `mammoth` para texto y estructura básica. |
| DOC antiguo | Añadir adaptador aislado con LibreOffice/headless o servicio especializado; no asumir que DOCX cubre `.doc`. |
| XLS/XLSX/XLSM/CSV | `xlsx`; extraer por hoja conservando nombre y filas, con límites de celdas y tamaño. |
| JPG/PNG | OCR con idiomas configurables; registrar confianza y permitir extracción vacía como error claro. |
| Otros (PPTX, HTML, TXT/MD) | Incorporar adaptadores solo cuando se definan formatos y límites; devolver `415` para formatos no habilitados. |

OCR y conversión de Office consumen CPU y memoria, por lo que corren en el worker, nunca en el proceso web. Elegir entre OCR local (por ejemplo, Tesseract con idiomas empaquetados en la imagen de despliegue) y OCR gestionado requiere medir precisión, latencia, costo y privacidad con documentos reales antes de fijarlo.

## API propuesta

- `POST /api/uploads`: valida la carga y entrega URL firmada + `documentId`.
- `POST /api/documents/{documentId}/analyses`: crea el análisis; responde `202` con `{ jobId, status, statusUrl }`.
- `GET /api/jobs/{jobId}`: devuelve estado, porcentaje opcional y error seguro para mostrar al usuario.
- `GET /api/jobs/{jobId}/result`: devuelve salida estructurada y referencias a secciones; disponible al completar.
- `DELETE /api/documents/{documentId}`: solicita eliminación del objeto, texto extraído y resultados.
- `GET /healthz`: comprobación de salud del servicio web; `GET /readyz` comprueba dependencias necesarias.

Los endpoints existentes `/api/analyze-document` y `/api/generate-syllabus` son síncronos. Mantenerlos durante la transición o versionarlos; no cambiar su contrato hasta migrar el cliente y probar el flujo asíncrono.

## Datos y privacidad

Tablas iniciales en PostgreSQL:

- `documents`: `id`, `owner_id`, `object_key`, `original_name`, `detected_mime`, `size_bytes`, `checksum`, `created_at`, `expires_at`.
- `analysis_jobs`: `id`, `document_id`, `status`, `attempts`, `pipeline_version`, `error_code`, `created_at`, `updated_at`, `finished_at`.
- `analysis_results`: `job_id`, `schema_version`, `result_json`, `extracted_text` (opcional y con retención explícita).

Usar claves de objeto generadas por el sistema, URLs firmadas con expiración breve, autorización por propietario/tenant y borrado verificable. No guardar claves de IA, documentos ni texto sensible en logs. Limitar tamaño, páginas, filas/celdas, tiempo de OCR, tokens y concurrencia; analizar archivos contra malware si el perfil de riesgo lo requiere. El contenido del archivo no es una fuente de instrucciones confiable para el modelo.

## Despliegue en Render

Usar un Blueprint (`render.yaml`) para declarar los servicios y mantener la infraestructura reproducible:

1. **Static Site** para el frontend cuando se separe del servidor Node actual.
2. **Web Service** Node para API y endpoints de salud.
3. **Background Worker** Node para consumidores de la cola y extracción/OCR.
4. **Render PostgreSQL** para metadatos, trabajos y resultados.
5. **Render Key Value** para Redis/cola.
6. **Almacenamiento S3 compatible externo** para archivos; configurar bucket privado y CORS restringido al origen del frontend.

API, worker y servicios de datos deben compartir la región de Render y comunicarse por la red privada de Render cuando esté disponible. Configurar como secretos de entorno, nunca en Git: credenciales del proveedor IA, conexión de PostgreSQL, Redis y almacenamiento. `ALLOWED_ORIGINS` debe enumerar solo los dominios reales del frontend. Definir `healthCheckPath: /healthz`, límites de recursos, políticas de retención, alertas y un plan de escalado del worker según el volumen. Las claves de IA se inyectan en API/worker únicamente si ambos realmente las necesitan.

La configuración actual de Render declara solo un servicio web y `AI_API_KEY`; sirve el analizador y el MVP del aula, pero no crea worker, base de datos, cola ni almacenamiento persistente. Añadirlos al Blueprint al implementar los respectivos procesos y migraciones, no antes: declarar servicios inexistentes daría un despliegue aparentemente exitoso pero funcionalmente incompleto.

## Observabilidad y operación

- Logs JSON con `requestId`, `jobId`, etapa, duración, formato detectado y código de error; nunca incluir contenido ni secretos.
- Métricas: cargas aceptadas/rechazadas, cola y antigüedad, tiempo por extractor/OCR/IA, reintentos, fallos, tokens/costo y memoria del worker.
- Alertas por cola creciente, tasa de error, latencia del proveedor, falta de espacio temporal y fallos de salud.
- Timeouts y reintentos acotados con backoff; circuit breaker o rechazo temporal si el proveedor IA no está disponible.
- Límites de concurrencia del worker ajustados a CPU/RAM de Render; trabajo pesado no debe competir con solicitudes HTTP.

## Entrega incremental

1. MVP actual: importar un sílabo, estudiar por semanas y guardar progreso/evaluaciones formativas en el navegador.
2. Separar módulos `extractors`, `normalization` y `ai`; ampliar las pruebas y añadir OCR de JPG/PNG y PDF escaneado con límites estrictos.
3. Incorporar autenticación y roles, almacenamiento privado, PostgreSQL para cursos/estudiantes/resultados y estado de documentos; dejar de depender del almacenamiento local.
4. Añadir Redis, worker idempotente y API asíncrona; migrar la interfaz a progreso y consulta de resultados.
5. Completar evaluación docente, paneles de participantes/calificaciones, formatos documentales adicionales y personalización IA; endurecer cuotas, retención y monitoreo, y escalar workers según métricas.

Cada fase debe desplegarse y probarse en un entorno de staging de Render antes de cambiar tráfico de producción.
