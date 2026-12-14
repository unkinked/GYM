# Contrato compartido TRUE Gym (API v1, contrato 1.1)

Archivos:

- `openapi.yaml`: contrato OpenAPI 3.1, la fuente de verdad. Se puede ver en `http://localhost:3000/docs` con el servidor en marcha.
- `types.ts`: tipos TypeScript escritos a mano y alineados con el contrato. Se pueden importar desde el frontend.
- `CHANGELOG.md`: historial de cambios del contrato.
- `RELEASE_1_CONTRACT.md`: reglas, modelos y ejemplos de la Release 1 (calentamiento, aproximación, progresión, rotación 2.0, gimnasio, estadísticas, resumen, sincronización y copias).
- `logic/*.ts` y `data/*.ts`: lógica pura sin dependencias, compartida por servidor y app (`@shared/logic/...`). El cliente puede calcular lo mismo sin conexión.
- `fixtures/summary.cases.json`: casos verificables del resumen; los ejecutan las pruebas del backend.

Base URL: `http://localhost:3000/api/v1`. En el teléfono se usa la IP LAN del PC (`http://192.168.x.x:3000/api/v1`) o una URL de ngrok que el usuario configure a mano.

## Convenciones

| Tema | Regla |
|---|---|
| Formato | JSON, propiedades en **camelCase** |
| IDs | UUID generados **en el cliente** (v4 o v7). Enviar el mismo id dos veces es idempotente |
| Fechas | ISO 8601. Los timestamps van en UTC (`2026-12-14T13:40:00.000Z`). Las fechas de calendario van como `YYYY-MM-DD` |
| Zona horaria | Está en `preferences.timezone` (por defecto `America/Bogota`). La conversión para mostrar la hace el cliente |
| Pesos | Se guardan `weightValue` y `weightUnit` (`kg`/`lb`) tal como se escribieron. `weightKg` es la normalización exacta (1 lb = 0.45359237 kg), sin redondeo. Sólo se redondea en la UI |
| Distancia / duración | Metros / segundos |
| Éxito | `{ "data": ..., "meta": {...} }`. En las listas, `meta = { count, nextCursor }` |
| Error | `{ "error": { "code", "message", "details": [] } }` |
| Borrado | Lógico (`deletedAt`). Los registros borrados siguen llegando por `/sync/pull` |
| Concurrencia | Cada registro tiene `version`. `PATCH` acepta `If-Match: <version>` y responde `409 VERSION_CONFLICT` si ya cambió |

Códigos de error: `VALIDATION_ERROR` (400), `UNAUTHORIZED` (401), `FORBIDDEN`, `NOT_FOUND` (404), `CONFLICT` / `VERSION_CONFLICT` / `DUPLICATE_IMPORT` / `INVALID_STATE` (409), `RATE_LIMITED` (429), `INTERNAL_ERROR` (500).

## Autenticación y vinculación

1. En el PC se ejecuta `npm run pair`, que muestra un código de un solo uso válido 10 minutos (p. ej. `K7Q2-M9XA`).
2. La app llama a `POST /auth/pair` con `{ pairingCode, deviceId, deviceName }`, donde `deviceId` es un UUID que la app genera y guarda.
3. La respuesta trae `accessToken` (15 min) y `refreshToken` (60 días, rotativo).
4. Las peticiones llevan `Authorization: Bearer <accessToken>`. Cuando se recibe un 401 se llama a `POST /auth/refresh`. Cada refresh devuelve un refresh token nuevo y anula el anterior. Si se reutiliza un token anulado, se revoca el dispositivo.
5. La contraseña es opcional: `PUT /auth/password` la define y `POST /auth/login` permite volver a obtener tokens.

Rutas públicas: `/health`, `/auth/pair`, `/auth/login`, `/auth/refresh` y `/credits`.

## Recursos CRUD genéricos

`GET|POST /{resource}` y `GET|PATCH|DELETE /{resource}/{id}` para: `profiles, preferences*, body-measurements, training-phases, muscles, equipment, exercises, exercise-muscles, exercise-variants, exercise-substitutions, exercise-preferences, gyms, machines, weight-scales, bars, plates, routines, routine-days, routine-exercises, workouts, workout-exercises, workout-sets, personal-records, notes, progress-photos, recovery-logs, rotation-plans`.
Nuevos en 1.1: `mobility-movements, warmup-plans, warmup-sessions, exercise-ratings, machine-settings, scale-captures, progression-decisions`.
Los registros del catálogo global (`userId: null`) son de sólo lectura: `PATCH`/`DELETE` → `403 FORBIDDEN`.

\* `preferences` se lee y escribe con `GET/PUT /preferences`.

Listados: `?limit=100&cursor=...&updatedSince=ISO&includeDeleted=true&filter[routineId]=<uuid>`. Los campos calculados (`weightKg`, `effectiveLoadKg`, `summary`, `importId`) son de sólo lectura.

## Endpoints específicos (resumen)

- Perfil: `GET/PUT /profile` (onboarding; ningún dato personal es obligatorio; `currentWeightKg` crea una medición), `GET/PUT /preferences`.
- Catálogo: `GET /exercises/search?q=`, `GET /exercises/{id}/detail`.
- Rutinas: `POST /routines/templates/personal`, `GET /routines/{id}/full`, `POST /routines/{id}/duplicate`, `POST /routines/{id}/reorder`.
- Entrenamiento: `POST /workouts/start`, `GET /workouts/active` (para recuperar una sesión interrumpida), `GET /workouts/{id}/full`, `POST /workouts/{id}/pause|resume|finish|recalculate`.
- Pesos: `POST /weights/convert|barbell|load|suggest`.
- Estadísticas: `GET /stats/overview|records|weekly-volume|bodyweight|phases`, `GET /stats/exercises/{id}`.
- Importación de Hevy: `POST /imports/hevy/preview` → `PUT /imports/{id}/mapping` → `POST /imports/{id}/commit`. También `/cancel` y `/undo`.
- Sincronización: `POST /sync/push`, `GET /sync/pull`, `GET /sync/status`, `GET /sync/conflicts`, `POST /sync/conflicts/{id}/resolve`.
- Rotación: `POST /rotations/generate`, `POST /rotations/{id}/apply`, `GET /rotations/current?routineId=`, `POST /rotations/substitute`.
- Fotos: `PUT /progress-photos/{id}/file` (cuerpo `image/jpeg|png|webp`), `GET /progress-photos/{id}/file`.
- Copias: `GET/POST /backups`, `POST /backups/{name}/verify`.
- **Nuevo en 1.1:**
  - Calentamiento: `POST /warmups/generate`, `GET /warmups/day/{routineDayId}`, `/warmup-sessions/...` y `POST /approach-sets`.
  - Progresión: `GET /progression/suggestions?routineDayId=` y `GET /progression/exercises/{id}`.
  - Rotación: `POST /rotations/{id}/weeks/{week}/regenerate|lock`, `GET /rotations/usage`.
  - Gimnasio: `GET /machines/{id}/history`, `PUT|GET /scale-captures/{id}/file`.
  - Estadísticas: `GET /stats/body|compare|muscle-sets|frequency|recovery`, `GET /stats/relative-strength/{id}`.
  - Resumen y exportación: `GET /workouts/{id}/summary`, `GET /export/json`, `GET /export/csv?type=sets|workouts|measurements`.

## Reglas de pesos que debe respetar la UI

- **Mancuernas**: se registra el peso de **una** mancuerna (`weightEntryMode: per_hand`). Si el ejercicio es bilateral simultáneo, el servidor calcula `effectiveLoadKg = 2 × mano` (26 kg → 52 kg). En ejercicios alternos o unilaterales no se duplica.
- **Barra**: el valor es el **total**, con la barra incluida (70 kg = barra de 20 + 25 por lado). `POST /weights/barbell` hace el cálculo.
- **Asistido**: `assistKg` es la asistencia. La carga se calcula como peso corporal − asistencia, usando la última medición. Si no hay peso corporal, la carga queda como desconocida (`null`).
- **Máquinas por nivel** (`loadType: machine_level`): se guarda `machineLevel` y no se suma volumen en kg.
- Las sugerencias usan sólo valores de `weight-scales` cuando hay una escala configurada.
- Volumen y récords cuentan sólo series de trabajo completadas, con repeticiones > 0 y `verificationStatus = verified`. Quedan fuera:
  - los calentamientos y las aproximaciones (`warmupKind: approach`);
  - los intentos fallidos;
  - las series omitidas;
  - las series sospechosas.

## Protocolo de sincronización

Ver `docs/backend/sync.md`. En resumen:

1. Cada cambio local va a una cola: `{ opId: uuid, entity, entityId, op: upsert|delete, baseVersion, data }`. `baseVersion` es la última versión del servidor que vio el cliente; vale `null` si el registro es nuevo.
2. `POST /sync/push` admite hasta 500 operaciones. Para cada una se responde `applied | duplicate | conflict | rejected`.
   - `duplicate`: el `opId` ya se procesó antes. Reintentar con el mismo opId es seguro.
   - `rejected`: no se memoriza; se puede corregir y reintentar con el mismo opId.
   - Desde la 1.1 la respuesta trae `summary`. Un HTTP 200 **no** significa que todo se aplicara: revisa `summary.rejected` y `summary.conflict`. El servidor reordena cada lote por dependencias, de padres a hijos, y devuelve `results` en el orden de envío.
   - `conflict`: devuelve `serverRecord` y `conflictId`. Si los campos que cambiaron no se solapan, el servidor los fusiona y responde `applied` con `merged: true`.
3. `GET /sync/pull?cursor=<último cursor>` devuelve `changes[]` con el registro completo, más `cursor` y `hasMore`. Se repite mientras `hasMore` sea `true`.
4. El cliente aplica `record` cuando su versión local es menor o igual a `record.version`.
