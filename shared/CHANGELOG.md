# Cambios del contrato

## RC6.6 · 2026-12-23 (compatible, aditivo)
- `POST /auth/sign-in` con usuario y contraseña (se crean en el panel). Cinco fallos bloquean ese usuario 15 minutos. Cambiar la contraseña cierra las sesiones abiertas con ella.
- Los códigos y QR sólo vinculan teléfonos del dueño del servidor; las demás personas entran con su cuenta.

## RC6.5 · 2026-12-23 (compatible, aditivo)
- Recursos sincronizables `sensation-reports` (músculos sentidos por ejercicio) y `app-feedback` (sugerencias).
- `shared/logic/load-advisor.ts`: `planLoad` recomienda el peso de la próxima serie o el de inicio, con opciones reales según la escala.
- `POST /coach/ai/load` (Groq sólo elige entre las opciones de `planLoad`) y `POST /coach/ai/chat` (pregunta abierta). Requieren el permiso `training` de `PUT /coach/ai/consent`, distinto del de `/explain`.
- Hasta 3 personas por servidor: el código de vinculación pertenece a una persona. La API no cambia para el teléfono.

## RC6 · TRUE Coach · 2026-12-21 (compatible, aditivo)
- Lógica pura en `shared/logic/progression.ts`: `planNextSession` (próxima sesión equivalente) y `suggestNextSet` (próxima serie), `COACH_RULES_VERSION = 2`, códigos `CoachCode`, `observedEffort`, `dedupeHistory`, `localExplanation`. `suggestProgression` (v1) no cambia.
- `ProgressionSet` admite `id?` (deduplicación) y `effortSource?` (`'prefilled'` no cuenta como esfuerzo observado).
- Rutas autenticadas: `POST /coach/next-session`, `POST /coach/next-set`, `GET /coach/ai/status`, `PUT /coach/ai/consent`, `POST /coach/ai/explain`. Ninguna modifica datos; el panel no tiene rutas del coach.
- IA (Groq) opcional y desactivada por defecto. Detalle y garantías en `docs/backend/RC6_COACH.md`.

## v1.2.0 · adición del 2026-12-15 (compatible, el servidor sigue anunciando 1.2.0)
- **Rotación aplicada a la sesión:** `POST /workouts/start` con `routineDayId` usa el plan de rotación aplicado y vigente: `rotated` registra el ejercicio del plan; `combined`, los dos ejercicios con el mismo `routineExerciseId`; `excluded` no se programa. `applyRotation: false` inicia la rutina original. Sin plan aplicado, nada cambia.
- `workoutFull` añade a cada ejercicio rotado `rotation { planId, week, kind, originalExerciseId, plannedSets, reason }`. Es sólo de lectura y no se sincroniza.
- `GET /rotations/current` calcula la semana con la **fecha local del usuario** (antes, UTC: el domingo por la noche saltaba de semana) y acepta `?date=YYYY-MM-DD`; `meta.date` indica la fecha usada.
- `POST /media/download-plan` acepta `assetTypes` opcional. Sin él, nada cambia.
- El plan sólo sigue dependencias obligatorias y las ordena topológicamente (antes, la dependencia opcional de un vídeo arrastraba el avatar 3D).
- Importador del avatar: faststart automático de MP4, validación estructural de GLB (animaciones, skin, huesos del esqueleto) y comando `npm run media:validate`.

## v1.2.0 — 2026-12-14 (RC3: servidor real en el PC, compatible con 1.1.0)
Todo es aditivo: no se elimina ni se renombra nada. `/api/v1` y los `exerciseId` no cambian. Detalle, formato exacto del QR, flujo de primera instalación y estrategia de firma en `RC3_CONTRACT.md`.

- **Superficies de red:**
  - `local`: HTTP en 127.0.0.1:3000, con panel `/server`.
  - `lan`: HTTPS en la IP LAN:3443 con CA local, limitada a la subred privada.
  - `remote`: opcional y apagada; ngrok lo inicia el usuario a mano. Sin `/auth/pair`, sin panel y sin vídeos salvo `REMOTE_MEDIA=true`.
- **Servidor:** `GET /server/info` y `GET /server/ca.pem`, ambos públicos y sin secretos.
- **Vinculación:**
  - QR JSON `truegym-pair` v1: `serverId`, URL LAN, código de un solo uso, caducidad y huellas TLS.
  - Caducidad configurable (5 min por defecto). Límite de fallos que invalida los códigos activos.
  - Re-vincular un dispositivo revoca sus refresh tokens anteriores.
- **Sincronización inicial:**
  - `GET /sync/initial/summary` y `POST /sync/initial/plan`.
  - El plan clasifica cada registro como `same`, `pc_newer`, `phone_newer`, `conflict`, `duplicate`, `phone_only` o `incompatible`, con `remap` por claves naturales. No escribe nada.
- **`GET /sync/status`** añade `complete`, `blocking` (pendientes, conflictos, rechazados del último push y vídeos pendientes), `lastPullAt` y `lastPushSummary`.
- **Multimedia:**
  - Rutas `/media/manifest`, `/media/exercises/{id}`, `/media/movements/{slug}`, `/media/files/{id}` (Range/206/416, ETag sha256, 304, If-Range, `?access_token=`), `/media/thumbnails/{id}` (alias `/media/files/{id}/thumb`), `/media/status`, `POST /media/download-plan` y `POST /media/downloads`.
  - Formato de `items` alineado con `docs/frontend/MEDIA_BACKEND_REQUIREMENTS.md`: `contentType` es MIME, `license`/`source`/`author` son texto y se añaden `licenseInfo`, `attribution`, `exerciseIds` y `segments`.
- **Multimedia = avatar 3D propio** (decisión del usuario, mismo día). No se usan vídeos de personas reales. Detalle en `AVATAR_MEDIA_CONTRACT.md`.
  - `MediaItem` añade `assetType` (`rendered_video`, `animation`, `avatar`, `skeleton`, `equipment`, `texture`, `material`, `thumbnail`), `origin`, `format`, `frameRate`, `repetitions`, `loopable`, `muscles`, `equipment`, `materials`, `extra`, `avatarAssetId`, `skeletonAssetId`, `dependencies` y `published`.
  - `targetKind` admite `shared` y `quality` admite `lod0`/`lod1`/`lod2`.
  - El manifiesto sólo contiene recursos publicados (revisados en el panel).
  - `download-plan` añade las dependencias compartidas una sola vez y antes de lo que las usa, e informa `unavailableDependencies`.
  - `/media/status` añade `pendingReview` y `byType`.
  - Formatos: MP4 H.264, WebM, GLB/glTF, WebP/PNG/JPG/KTX2 y JSON de materiales.
- **Código de error nuevo:** `MEDIA_LAN_ONLY` (403).
- **Tipos nuevos en `types.ts`:** `PairingQrPayload`, `ServerInfo`, `ServerStatus`, `BackupStatus`, `InitialSync*`, `SyncCompleteness`, `Media*`.

## v1.1.0 — 2026-12-14 (Release 1, compatible con la APK 1.0)
Todos los cambios son aditivos: no se elimina ni se renombra nada, y los campos nuevos son opcionales con valor por defecto en el servidor. Reglas y ejemplos en `RELEASE_1_CONTRACT.md`.

- **Recursos nuevos** (CRUD genérico y sincronización): `mobility-movements`, `warmup-plans`, `warmup-sessions`, `exercise-ratings`, `machine-settings`, `scale-captures` y `progression-decisions`.
- **Campos nuevos:**
  - `workouts`: `warmupSeconds`, `cooldownSeconds`, `discomfort`, `discomfortNotes`.
  - `workout-exercises`: `discomfort`, `machineSettingId`.
  - `workout-sets`: `warmupKind` (`general`/`approach`), `side`, `restSeconds`.
  - `bars`: `kind`, `weightVerified`, `notes`. `weight-scales`: `kind`, `notes`.
  - `preferences`: `warmup` (con `approach`) y `progression`. `rotation-plans`: `lockedWeeks`.
- **`SetType` sin cambios:** una serie de aproximación es `setType:'warmup'` con `warmupKind:'approach'`.
- **`WorkoutSummary`** (`rulesVersion: 2`) gana `timing`, `effectiveSets`, `warmupSets`, `approachSets`, `dropSets`, `excludedVolumeKg`, `notes` y `discomfort`. Los récords y kg se publican redondeados a 2 decimales.
- **Rutas nuevas:**
  - Calentamiento: `/warmups/generate`, `/warmups/day/{routineDayId}`, `/warmup-sessions/start|active`, `/warmup-sessions/{id}/steps/{stepId}|pause|resume|finish|skip`, `/approach-sets`.
  - Progresión: `/progression/suggestions`, `/progression/exercises/{exerciseId}`.
  - Rotación: `/rotations/{id}/weeks/{week}/regenerate|lock`, `/rotations/usage`.
  - Gimnasio: `/machines/{id}/history`, `/scale-captures/{id}/file`.
  - Estadísticas: `/stats/body|compare|muscle-sets|frequency|recovery`, `/stats/relative-strength/{exerciseId}`.
  - Resumen y datos: `/workouts/{id}/summary`, `/backups/{name}/verify`, `/export/json`, `/export/csv`.
  - `PATCH /preferences` (fusión parcial; equivale a `PUT`).
- **Peticiones ampliadas:**
  - `POST /workouts/{id}/finish` acepta `discomfort`, `discomfortNotes`, `warmupSeconds` y `cooldownSeconds`.
  - `POST /rotations/generate` acepta `varietyPercent`.
  - `POST /backups` acepta `label` e incluye fotos y manifiesto.
- **`POST /sync/push`:**
  - Responde también con `summary` (`applied`, `duplicate`, `conflict`, `rejected`, `allApplied`).
  - Reordena cada lote por dependencias; `results` mantiene el orden de envío.
- **Seguridad:**
  - Los registros del catálogo global son de sólo lectura (`403 FORBIDDEN`).
  - Límites de cuerpo por ruta.
  - Las imágenes se validan por su firma, no sólo por `Content-Type`.
  - `GET /backups` ya no expone rutas absolutas del sistema.
- **Lógica compartida:** `logic/summary.ts`, `logic/warmup.ts`, `logic/approach.ts` y `logic/progression.ts`, más el catálogo `data/mobility-movements.ts` y los casos verificables `fixtures/summary.cases.json`.

## v1.0.0 — 2026-12-14
- Contrato inicial publicado.
- `ImportIssue.resolution` incluye `as_lb`, que reinterpreta el valor original como libras sin perderlo.
- `GET /credits` público: créditos y atribuciones (RepDB).
