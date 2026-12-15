# Contrato RC3 — Servidor real en el PC, vinculación, sincronización inicial y multimedia

**Versión del contrato:** 1.2.0 (aditiva sobre 1.1.0). **Prefijo:** `/api/v1` (sin cambios). **Identificadores de ejercicios:** sin cambios (`exerciseId(slug)` de `backend/src/seed/catalog.ts`); `movementSlug` de `shared/data/mobility-movements.ts`.

Tipos TypeScript en `shared/types.ts` (sección «RC3»). Esquemas en `shared/openapi.yaml`. Todas las respuestas usan el sobre `{ data, meta }`, y los errores usan `{ error: { code, message, details } }`.

---

## 1. Superficies de red del servidor

El mismo proceso escucha en varias superficies. Todas comparten la misma base de datos.

| Superficie | Dirección | Qué expone | Para qué |
|---|---|---|---|
| **local** | `http://127.0.0.1:3000` (y `http://localhost:3000`) | API completa + panel `/server` + API de administración `/server/api/*` | Este PC |
| **lan** | `https://<IP-LAN>:3443` (TLS con CA local propia) | API `/api/v1/*` (sin panel ni administración) | Teléfono en la misma red privada |
| **remote** (opcional, apagada por defecto) | `http://127.0.0.1:3001`, publicada sólo si el usuario arranca un túnel ngrok a mano | API `/api/v1/*` restringida (ver §7) | Fuera de casa |

- La superficie **lan** rechaza (`403 FORBIDDEN`) toda petición cuyo origen no esté en la subred del adaptador LAN.
- No hay HTTP sin cifrar en la LAN. `LAN_HTTP_LEGACY=true` lo reactiva sólo para APK antiguas; está desactivado por defecto.
- El panel y `/server/api/*` sólo responden en la superficie local. Exigen que `Host` sea `localhost`/`127.0.0.1` (protección contra *DNS rebinding*) y una clave de administración (§3).

### 1.1 Confianza TLS (sin desactivar validaciones globales)

El servidor genera en el PC una **CA local** ("TRUE Gym Local CA", EC P‑256, 10 años) y un **certificado de servidor** firmado por ella. El certificado de servidor cubre lo siguiente:

- SAN: `IP:<IP-LAN>`, `IP:127.0.0.1`, `DNS:localhost` y `DNS:<nombre-del-equipo>`.
- Validez: 825 días.
- Se renueva solo si cambia la IP o faltan menos de 30 días para que caduque. La CA no cambia al renovarlo.

Las claves privadas viven en `backend/data/server/tls/` y nunca se sirven.

La app verifica la identidad del servidor con **fijación por huella** (*pinning*), sin desactivar la validación TLS de todo el WebView:

1. El QR (§2) trae `tls.caSha256` (huella SHA‑256 de la CA) y `tls.certSha256` (huella del certificado actual).
2. La app guarda `caSha256` como ancla de confianza del servidor `serverId`. Hay dos vías equivalentes:
   - **Recomendada:** un *network security config* o `TrustManager` propio que acepte **sólo** cadenas que terminan en esa CA y **sólo** para la URL LAN de ese servidor. El PEM público de la CA está en `GET /api/v1/server/ca.pem`. Esa descarga se valida comparando su SHA‑256 con `caSha256` del QR antes de usarla.
   - **Alternativa:** comparar la huella del certificado hoja con `certSha256`. Tras una renovación, la huella nueva se obtiene por `GET /api/v1/server/info` (autenticado y verificado contra la CA).
3. Si la huella no coincide, la app **no envía credenciales**, muestra «Servidor no verificado» y ofrece volver a vincular.

Formato de huella: hexadecimal en mayúsculas separado por `:` (el que muestra `openssl x509 -fingerprint -sha256`), p. ej. `AB:CD:…`.

---

## 2. Vinculación del teléfono (QR y código manual)

### 2.1 Contenido exacto del QR

El QR es **texto JSON UTF‑8 compacto**, versión 1:

```json
{"t":"truegym-pair","v":1,"serverId":"6f1c…-uuid","name":"TRUE Gym (MI-PC)","urls":{"lan":"https://192.168.1.50:3443/api/v1","local":null,"remote":null},"code":"K7QF-2M9X","exp":"2026-12-14T20:05:00.000Z","tls":{"caSha256":"AB:CD:…","certSha256":"12:34:…"}}
```

| Campo | Tipo | Notas |
|---|---|---|
| `t` | `"truegym-pair"` | Discriminador. La app ignora cualquier QR con otro valor. |
| `v` | `1` | Versión del formato. La app rechaza versiones mayores con «Actualiza la app». |
| `serverId` | UUID | Identidad estable del servidor (`backend/data/server/identity.json`). |
| `name` | string ≤ 60 | Nombre visible. |
| `urls.lan` | URL \| null | Base de la API en la LAN (HTTPS). |
| `urls.remote` | URL \| null | Base remota sólo si el usuario configuró un dominio ngrok. |
| `code` | string | Código de un solo uso, formato `XXXX-XXXX` (alfabeto sin `0 O 1 I L`). |
| `exp` | ISO 8601 | Caducidad (por defecto 5 min, `PAIRING_TTL_MINUTES`). |
| `tls.caSha256`, `tls.certSha256` | string | Huellas para la fijación (§1.1). |

El QR **nunca** contiene contraseñas, JWT, refresh tokens, claves privadas ni credenciales de ngrok.

### 2.2 Flujo

1. **Panel (PC):** se pulsa «Vincular teléfono». El panel llama a `POST /server/api/pairing` y muestra el QR, el código manual y una cuenta atrás.
2. **App:** escanea el QR, o se teclea la URL y el código si no hay cámara. Verifica `t`, `v` y `exp`. Conecta a `urls.lan` validando TLS (§1.1).
3. **App:** `GET {lan}/server/info` (público) confirma que `serverId` coincide con el del QR. Si no coincide, aborta.
4. **App:** `POST {lan}/auth/pair` con `{ pairingCode, deviceId, deviceName, platform }`. `deviceId` es un UUID generado una sola vez en la instalación y guardado de forma persistente. Respuesta `201` con `accessToken` (15 min) y `refreshToken` (60 días, rotativo).
5. **Panel:** consulta `GET /server/api/pairing/{id}` hasta ver `status:"paired"` y el nombre del dispositivo. Así el usuario **confirma** en el PC que es su teléfono; si no lo reconoce, pulsa «Revocar».

### 2.3 Reglas

| Regla | Comportamiento |
|---|---|
| Un solo uso | El segundo intento con el mismo código recibe `401 UNAUTHORIZED`. |
| Caducidad | Configurable de 1 a 60 min (por defecto 5). Pasada, `401`. |
| Intentos | Máximo 10 peticiones/min por IP en `/auth/pair`. Con `PAIRING_MAX_FAILURES` fallos en 10 min (por defecto 10) se invalidan **todos** los códigos activos. |
| Revocación de código | `DELETE /server/api/pairing` invalida los códigos activos. |
| Revocación de dispositivo | `POST /server/api/devices/{id}/revoke`: sus tokens dejan de valer al instante (`401 "Dispositivo revocado"`). |
| Rotación | Re‑vincular el mismo `deviceId` revoca sus refresh tokens anteriores. Reusar un refresh token ya rotado revoca toda la cadena del dispositivo. |
| Código manual | El mismo código del QR, legible: `K7QF-2M9X`. Se aceptan minúsculas y sin guion. |

### 2.4 `GET /api/v1/server/info` (público, sin datos personales)

```json
{ "data": { "serverId": "…", "name": "TRUE Gym (MI-PC)", "apiVersion": "v1", "version": "1.2.0", "contractVersion": "1.2.0",
  "surface": "lan", "tls": { "caSha256": "…", "certSha256": "…", "validTo": "…" }, "pairingRequired": true,
  "features": { "media": true, "initialSync": true, "remote": false }, "serverTime": "…" } }
```

---

## 3. Panel local `http://localhost:3000/server` y API de administración

- El panel es una página servida por el backend (tema oscuro, verde lima).
- La primera vez se abre con `Open-TrueGymPanel.ps1`, que pasa la clave de administración en el **fragmento** de la URL (`/server#k=…`; el fragmento no viaja al servidor ni a los logs). La página la guarda en `sessionStorage` y la envía en la cabecera `X-Admin-Key`.
- La clave está en `backend/data/server/admin.key` y sólo se lee desde este PC.
- Todas las rutas `/server/api/*` exigen: superficie local, `Host` local, `X-Admin-Key` válida y, en métodos de escritura, `Origin` ausente o local.

| Método y ruta | Función |
|---|---|
| `GET /server/api/status` | Estado completo (`ServerStatus`, §8). |
| `POST /server/api/pairing` | Crea un código. Devuelve `{ id, code, expiresAt, qrPayload, qrSvg }`. |
| `GET /server/api/pairing/{id}` | Estado: `pending`/`paired`/`expired`. |
| `DELETE /server/api/pairing` | Invalida los códigos activos. |
| `GET /server/api/devices` | Dispositivos vinculados. |
| `POST /server/api/devices/{id}/revoke` | Revoca un dispositivo. |
| `GET /server/api/backups` · `POST /server/api/backups` · `POST /server/api/backups/{name}/verify` | Listar, crear y verificar copias. |
| `GET /server/api/media` · `POST /server/api/media/scan` | Biblioteca completa, incluido lo no publicado, y reinventario (recalcula SHA‑256). |
| `POST /server/api/media/{id}/review` | `{ reviewStatus?, reviewNotes?, published? }`: aprobar y publicar, retirar o rechazar un recurso del avatar. Sólo se publica lo disponible con revisión `technical_ok` o `visual_reviewed` (si no, `409 INVALID_STATE`). |
| `GET /server/api/events?level=error` | Errores recientes, sin datos personales. |
| `POST /server/api/connectivity` | Autodiagnóstico: puertos, IP LAN, TLS, perfil de red, regla de firewall. |

---

## 4. Primera instalación del APK y sincronización inicial

### 4.1 Flujo de primer arranque (la app aún no está instalada en el teléfono)

| Paso | Pantalla | Acción |
|---|---|---|
| 1 | **Bienvenida** | Opciones: «Vincular con mi PC (QR)» (principal), «Código manual» y «Continuar sin conexión». |
| 2 | **Vincular** | §2.2. |
| 3 | **Recuperar datos del servidor** | `GET /sync/initial/summary` muestra lo que hay en el PC: entrenamientos, series, rutina, rango de fechas y recursos del avatar disponibles. Botón «Recuperar». |
| 4 | **Descarga del historial** | `GET /sync/pull?cursor=` desde cero, en páginas de 500, hasta `hasMore:false`. Respeta el orden de dependencias (catálogo → rutina → entrenamientos → series). |
| 5 | **Perfil** | Sólo si `GET /profile` devuelve `null` o campos vacíos. Nunca se inventan edad, grasa corporal ni datos nutricionales. |
| 6 | **Confirmar rutina** | Muestra la rutina activa recuperada (`GET /routines`; la activa es la rutina propia no archivada más reciente o, si no hay ninguna, la plantilla personal del usuario (así se guarda la rutina semanal importada); es la misma que devuelve `/sync/initial/summary.activeRoutine`). Si el usuario edita algo, se hace con push normal. |
| 7 | **Biblioteca multimedia** | `POST /media/download-plan` con `scope:"routine"`. Muestra tamaño total y descarga sólo por Wi‑Fi si la preferencia lo pide. |
| 8 | **Listo** | Si el PC no está disponible, la app funciona sin conexión con lo descargado y sincroniza al volver. |

En una instalación limpia el teléfono **no tiene entrenamientos**. El plan inicial (§4.2) devolverá en la práctica `phone_only = 0`. Aun así es obligatorio: protege una reinstalación futura o un teléfono que entrenó sin conexión antes de vincular.

### 4.2 `POST /api/v1/sync/initial/plan` — clasificación antes de mezclar

**Petición.** El teléfono envía **resúmenes**, no el contenido completo:

```json
{ "deviceId": "…", "lastSyncAt": null,
  "records": [ { "entity": "workouts", "id": "…", "version": 1, "updatedAt": "…", "deletedAt": null,
                 "naturalKey": { "startedAt": "2026-12-10T22:00:00.000Z", "title": "Pecho y hombro" } } ] }
```

**Respuesta** (`InitialSyncPlan`):

```json
{ "data": { "planId": "…", "generatedAt": "…",
  "summary": { "pcOnly": 2911, "phoneOnly": 0, "same": 0, "duplicates": 0, "incompatible": 0, "conflicts": 0, "phoneNewer": 0, "pcNewer": 0 },
  "pcOnlyByEntity": { "workouts": 41, "workout-sets": 704, "routines": 1 },
  "items": [ { "entity": "workouts", "localId": "…", "classification": "duplicate", "action": "remap", "serverId": "…", "reason": "Mismo inicio (±2 min) que un entrenamiento importado de Hevy" } ],
  "remap": { "<localId>": "<serverId>" }, "blocking": false } }
```

**Clasificaciones** (`classification` → `action`):

| Clasificación | Cuándo | Acción |
|---|---|---|
| `same` | Mismo id y mismo `version`/`updatedAt` | `none` |
| `pc_newer` | Mismo id; el servidor es más reciente | `pull` |
| `phone_newer` | Mismo id; el teléfono es más reciente y el servidor no cambió desde `lastSyncAt` | `push` (update con `baseVersion` = versión del servidor) |
| `conflict` | Mismo id; ambos cambiaron | `resolve` (`/sync/conflicts`) |
| `duplicate` | Id distinto, misma clave natural | `remap`: la app reemplaza su id local por `serverId` y **no** sube el registro |
| `phone_only` | No existe en el servidor | `push` (create) |
| `incompatible` | Entidad desconocida, o registro global del catálogo que el teléfono no puede crear | `skip`, con motivo |

**Claves naturales anti‑duplicados:**

| Entidad | Clave natural |
|---|---|
| `exercises` | Nombre normalizado (minúsculas, sin acentos). Los del catálogo global son siempre `duplicate` → id global. |
| `routines` | Nombre normalizado. **Nunca** se crea una segunda rutina por defecto. |
| `routine-days` | (`routineId` remapeado, `weekday`). |
| `workouts` | `startedAt` ±2 min. Cubre los entrenamientos importados de Hevy: el mismo entrenamiento nunca se duplica. |
| `workout-exercises` | (`workoutId` y `exerciseId` remapeados, `position`). |
| `workout-sets` | (`workoutExerciseId` remapeado, `position`). |
| `body-measurements` | (`measuredAt` mismo día, `weightKg`). |

**Reglas:**

- Nunca se sobrescribe una sesión más nueva del teléfono con una versión más antigua del PC. Eso se clasifica `phone_newer` o `conflict`, nunca `pc_newer`.
- Las correcciones lb/kg del PC (p. ej. 21,75 kg) se conservan: viven en el servidor con su `version` y sólo cambian por un push con `baseVersion` correcta.
- `blocking: true` cuando hay `conflict` o `incompatible` que requieren decisión del usuario.

### 4.3 Estado de sincronización completa

`GET /sync/status` añade estos campos:

```json
{ "complete": false,
  "blocking": { "pendingChangesForDevice": 0, "openConflicts": 1, "lastPushRejected": 0, "pendingMediaFiles": 12 },
  "lastPullAt": "…", "lastPushSummary": { "applied": 10, "duplicate": 0, "conflict": 1, "rejected": 0 } }
```

`complete` es `true` **sólo** si los cuatro contadores de `blocking` son 0. La app no debe mostrar «Sincronización completa» en otro caso.

Además:

- `GET /sync/initial/summary` devuelve `{ workouts, sets, reps, routines, activeRoutine, firstWorkoutAt, lastWorkoutAt, bodyMeasurements, mediaAvailable, mediaBytes }`.
- La sincronización incremental (`/sync/pull` con cursor, `/sync/push` idempotente por `opId`, versiones con `baseVersion`, orden por dependencias) **no cambia** respecto a 1.1.0. Ver `RELEASE_1_CONTRACT.md` y `docs/backend/sync.md`.

---

## 5. Biblioteca multimedia (avatar 3D propio)

> **Cambio de estrategia (2026-12-14):** todas las demostraciones las protagoniza el **avatar anatómico 3D de TRUE Gym**, producido por Antigravity. **No se usan vídeos de personas reales.** Los descargados en el ensayo están en `backend/data/media-quarantine/`, sin publicar ni servir. Formatos, identificadores, esqueleto, músculos, materiales, ángulos y el paquete de entrega se definen en **`shared/AVATAR_MEDIA_CONTRACT.md`**.

Los archivos están en `backend/data/media/{avatars,skeletons,animations,equipment,textures,materials,rendered,thumbnails,manifests,licenses,incoming}`. Los metadatos están en SQLite (sin Base64). El avatar, el esqueleto y el equipamiento se guardan **una vez** y se referencian como dependencias.

### 5.1 `GET /api/v1/media/manifest`

- **Query:** `kind=exercise|warmup|cooldown|shared`, `quality=sd|hd|lod0|lod1|lod2`, `sinceVersion=<n>`.
- **Respuesta** (`MediaManifest`). Ejemplo de un vídeo renderizado del avatar:

```json
{ "data": { "manifestVersion": 12, "generatedAt": "…",
  "packs": [ { "id": "pack-rutina", "name": "Rutina activa", "quality": "sd", "itemCount": 9, "totalBytes": 9500000, "sha256": "…", "updatedAt": "…", "itemIds": ["…"] } ],
  "items": [ { "id": "uuid", "assetType": "rendered_video", "origin": "avatar_3d", "format": "mp4", "targetKind": "exercise",
               "exerciseId": "uuid", "exerciseIds": ["uuid"], "movementSlug": null, "movementSlugs": [], "segments": [],
               "title": "Press inclinado con mancuernas (¾)", "angle": "three_quarter", "quality": "sd",
               "contentType": "video/mp4", "codec": "avc1.64001f", "width": 720, "height": 720, "resolution": "720x720", "orientation": "square",
               "durationSeconds": 8, "frameRate": 30, "repetitions": 2, "loopable": true, "hasAudio": false,
               "muscles": { "primary": ["pecho"], "secondary": ["deltoide_anterior", "triceps"] }, "equipment": ["dumbbell-v1", "incline-bench-v1"],
               "materials": null, "extra": null, "avatarAssetId": null, "skeletonAssetId": null,
               "dependencies": [ { "assetId": "uuid-anim", "role": "rendered_from", "required": false } ],
               "sizeBytes": 1450000, "sha256": "hex", "version": 1, "availability": "available", "published": true, "reviewStatus": "visual_reviewed",
               "author": "Antigravity (TRUE Gym)", "license": "TRUEGYM-OWN", "licenseInfo": { "code": "TRUEGYM-OWN", "name": "Obra propia de TRUE Gym…", "url": null, "attributionRequired": false, "shareAlike": false },
               "attribution": "", "source": "Antigravity · avatar-2026-12-20", "sourceUrl": "",
               "url": "/api/v1/media/files/uuid", "thumbnailUrl": "/api/v1/media/thumbnails/uuid", "updatedAt": "…" } ],
  "removed": [] }, "meta": { "count": 1 } }
```

**Notas:**

- `items` sólo incluye recursos **disponibles, publicados** (aprobados en el panel) y no rechazados. Hoy no hay ninguno.
- Las animaciones (`assetType:"animation"`, GLB) declaran en `dependencies` su esqueleto, su avatar y su equipamiento. La app los descarga una sola vez.
- `exerciseIds` lista todos los ejercicios que muestra el recurso; `segments` describe los adicionales (`alsoShows`).
- Con `sinceVersion`, `items` trae lo cambiado y `removed` los ids retirados (borrados, rechazados, sin archivo o despublicados).
- Si un recurso de terceros (p. ej. equipamiento CC BY) trae `attribution`, la app debe mostrarla en los créditos.

### 5.2 Rutas

| Ruta | Descripción |
|---|---|
| `GET /media/manifest` | §5.1 |
| `GET /media/exercises/{exerciseId}` | Recursos de un ejercicio (`[]` si no hay). |
| `GET /media/movements/{movementSlug}` | Recursos de un movimiento de calentamiento/vuelta a la calma. |
| `GET` / `HEAD /media/files/{id}` | Binario. `Accept-Ranges: bytes`, `206` + `Content-Range`, `416` fuera de rango, `ETag: "<sha256>"`, `If-None-Match` → `304`, `If-Range`, `X-Content-SHA256`, `Cache-Control: private, max-age=31536000, immutable`. |
| `GET /media/files/{id}/thumb` = `GET /media/thumbnails/{id}` | Miniatura (WebP, JPEG o PNG, según el archivo). |
| `GET /media/status` | `{ manifestVersion, available, missing, pendingReview, totalBytes, byKind, byType, coverage }` |
| `POST /media/download-plan` | §5.3 |
| `POST /media/downloads` | Confirma descargas verificadas: `{ items: [{ id, sha256 }] }`. Si el SHA‑256 no coincide → `rejected`. |

- **Autenticación:** Bearer, como el resto, también en `/media/files`.
- **Reproductores que no pueden poner cabeceras** (`<video src>`): usar `?access_token=<accessToken>` sólo en `/media/files` y `/media/thumbnails`. El valor se oculta en los logs.

### 5.3 `POST /media/download-plan`

**Petición:**

```json
{ "scope": "routine", "routineDayId": null, "exerciseIds": [], "quality": "sd", "include": { "warmups": true },
  "have": [ { "id": "uuid", "sha256": "hex", "version": 1 } ] }
```

`scope` admite:

- `routine`: todos los ejercicios de la rutina activa, sus variantes y sustituciones.
- `day`: un `routineDayId`.
- `week`: los días de la semana actual.
- `warmups`: calentamientos y vuelta a la calma.
- `favorites`: ejercicios valorados `like`.
- `exercises`: lista explícita.
- `missing`: todo lo que el teléfono no tiene.
- `updated`: sólo lo que cambió.
- `all`.

`assetTypes` (opcional, añadido el 2026-12-15): limita el plan a esos tipos más sus dependencias **obligatorias**. Una app sin visor 3D envía `"assetTypes": ["rendered_video", "thumbnail"]` y no descarga avatar, esqueleto ni GLB. Sin `assetTypes` el plan es el de siempre.

**Respuesta:** `{ items: [{ id, action: "download"|"update"|"keep", assetType, url, sha256, sizeBytes, version, reason }], counts, totalBytes, downloadBytes, surface, lanPreferred, missingExerciseIds, unavailableDependencies }`.

**Reglas:**

- Un archivo con el mismo `sha256` es siempre `keep`: nunca se vuelve a descargar.
- **Dependencias compartidas:** el plan sigue sólo las dependencias con `required: true` (la opcional `rendered_from` de un vídeo no arrastra su animación) y las ordena topológicamente: esqueleto → avatar → equipamiento → animación → vídeo. Añade una sola vez, y antes de lo que las usa, el avatar, el esqueleto, el equipamiento y las texturas de las animaciones seleccionadas. `unavailableDependencies` lista las obligatorias aún no publicadas: en ese caso la app no ofrece la animación 3D, pero sí el vídeo prerenderizado si existe.
- `missingExerciseIds`: ejercicios del ámbito sin vídeo ni animación del avatar publicados. Con `assetTypes`, sólo cuentan los tipos pedidos: si se pide `rendered_video`, un ejercicio con GLB pero sin MP4 aparece aquí.
- **Reanudar:** la app pide `Range: bytes=<recibidos>-` con `If-Range: "<sha256>"`. Si el archivo cambió, el servidor responde `200` completo.
- **Integridad:** la app calcula el SHA‑256 del archivo completo. Si no coincide, lo descarta y lo reintenta una vez.
- **Preferir LAN:** si la petición llega por `remote` y `REMOTE_MEDIA=false`, el plan marca `lanPreferred: true` y `/media/files` responde `403 MEDIA_LAN_ONLY`.

---

## 6. Copias de seguridad

`GET /server/api/backups` y `GET /api/v1/backups` (autenticado) devuelven `BackupStatus`:

```json
{ "last": { "name": "…", "createdAt": "…", "sizeBytes": 1503701, "verified": true }, "count": 5, "keep": 14, "intervalHours": 24, "nextAutoAt": "…", "dir": "backups" }
```

Cada copia es una carpeta con:

- `true-gym.db` (VACUUM INTO);
- `photos/`;
- `media-manifest.json` (inventario con SHA‑256; **no** se duplican los archivos multimedia pesados);
- `manifest.json` con hashes.

---

## 7. Acceso remoto opcional (ngrok)

- Apagado por defecto. El servidor **no** abre túneles por sí mismo.
- Si el usuario lo activa (`REMOTE_ENABLED=true`, `PUBLIC_URL=https://<su-dominio>.ngrok-free.app`) y arranca `ngrok http 3001` a mano, la superficie remota:
  - expone sólo `/api/v1/*` con autenticación obligatoria (salvo `/health`, `/server/info`, `/auth/refresh`);
  - **no** expone `/auth/pair`: la vinculación sólo se hace en casa;
  - no expone `/server/*`, `/docs` ni `/media/files`, salvo `REMOTE_MEDIA=true`.
- La app usa `urls.remote` sólo si `urls.lan` no responde en 3 s.

---

## 8. `ServerStatus` (panel)

Contiene:

- servidor: versión, PID, *uptime*, superficies y URLs;
- red: IP LAN, adaptador y perfil;
- TLS: huellas y caducidad;
- base de datos: tamaño, versión de esquema, integridad y conteos (entrenamientos, series, repeticiones);
- multimedia: recursos del avatar publicados, pendientes de revisión o faltantes, bytes en disco, cobertura;
- dispositivos: total, activos y última sincronización;
- copias: la última y el número total;
- remoto: configurado y alcanzable;
- errores recientes.

Sin tokens ni secretos.

---

## 9. Firma definitiva del APK (para Antigravity)

Para no tener que desinstalar en el futuro ni perder datos locales:

1. Generar **una sola vez** un keystore de release:

   ```
   keytool -genkeypair -v -keystore truegym-release.jks -alias truegym -keyalg RSA -keysize 4096 -validity 10000
   ```

   - Lo hace el usuario: la contraseña la elige él y no se escribe en el repositorio.
   - Guardarlo **fuera del repositorio** (p. ej. `%USERPROFILE%\TrueGymKeys\`) y hacer copia en un medio externo. Si se pierde, la app no podrá actualizarse sin desinstalar.
2. `frontend/android` lee `TRUEGYM_KEYSTORE_PATH`, `TRUEGYM_KEYSTORE_PASSWORD`, `TRUEGYM_KEY_ALIAS` y `TRUEGYM_KEY_PASSWORD` de variables de entorno o de `keystore.properties` (ignorado por git). Ver `docs/frontend/ANDROID_BUILD.md`.
3. Mantener fijo `applicationId "com.truegym.app"`. Subir siempre `versionCode`.
4. El primer APK instalado en el teléfono debe ser **ya** el firmado con release. Como el usuario aún no ha instalado ninguno, no hay migración desde debug.
5. Las APK anteriores (debug) se conservan en el PC sólo como respaldo de desarrollo y **no** deben instalarse en el teléfono: comparten `applicationId` con otra firma, y Android obligaría a desinstalar.
6. Los datos de la app viven en el servidor del PC. Una reinstalación se recupera con el flujo §4.1, sin pérdida.
