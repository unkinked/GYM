# TRUE Gym — Contrato multimedia del avatar 3D (v1)

**Estado:** vigente desde RC3 (2026-12-14). Contrato de API 1.2.0.
**Partes:** Antigravity (avatar, animaciones, renders) ↔ backend del PC (almacenamiento, distribución, sincronización) ↔ app Android (descarga offline y reproducción).

Decisión del usuario: **todas las demostraciones las protagoniza el avatar anatómico 3D propio de TRUE Gym**. No se usan vídeos de personas reales. Los clips descargados durante el ensayo están en `backend/data/media-quarantine/` sin publicar.

> Hoy **no hay ninguna animación del avatar disponible**. Este contrato define cómo entregarlas. La cobertura real está en `shared/RC3_MEDIA_COVERAGE.json`.

---

## 1. Identidad visual (obligatoria y común a todos los recursos)

Se toma de las ilustraciones actuales: `frontend/public/anatomy/*/male-athletic-*.webp`, `docs/frontend/screenshots-release-2/09-demo-press-inclinado…png` y el tema `--tg-*` del frontend.

| Elemento | Valor |
|---|---|
| Figura | Hombre adulto, atlético y proporcionado, musculatura definida, sin rasgos de una persona real reconocible. Pantalón corto oscuro, pies descalzos (como las ilustraciones actuales). |
| Cuerpo | Gris grafito `#3A3D40` (rango admitido `#33363A`–`#4A4E53`), acabado satinado. |
| Músculos principales | Verde lima `#C4FF43` (= `--tg-accent`), con emisión suave opcional. |
| Músculos secundarios | Verde oscuro `#3F6B16`. |
| Fondo | Oscuro `#080A0C` (= `--tg-bg`) con viñeta suave; en GLB, fondo transparente (lo pone la app). |
| Equipamiento | Metal oscuro y goma negra (`#1A1F24`–`#2A3036`), sin marcas comerciales. |
| Movimiento | Continuo y articulado; tempo controlado (≈ 1–2 s concéntrica, 2 s excéntrica), sin saltos ni deslizamiento de pies. |

Los colores de los músculos no se queman en la textura del avatar base: se aplican como **materiales configurables** (§5), para resaltar distintos músculos en cada ejercicio con el mismo avatar.

## 2. Identificadores

| Recurso | Clave (`key`) | Ejemplo |
|---|---|---|
| Avatar base | `avatar/<nombre>-v<n>` | `avatar/athlete-v1` |
| Esqueleto | `skeleton/<nombre>-v<n>` | `skeleton/truegym-rig-v1` |
| Equipamiento | `equipment/<slug>-v<n>` | `equipment/dumbbell-v1`, `equipment/incline-bench-v1`, `equipment/barbell-olympic-v1`, `equipment/plate-20kg-v1`, `equipment/squat-rack-v1` |
| Textura | `texture/<nombre>` | `texture/athlete-normal-2k` |
| Material | `material/<nombre>` | `material/muscle-highlight-v1` |
| Animación | `anim/<slug-ejercicio>[/<variante>]` | `anim/sentadilla-barra` |
| Vídeo renderizado | `render/<slug>/<ángulo>/<calidad>` | `render/sentadilla-barra/side/sd` |

- `<slug-ejercicio>` es el **slug del catálogo del backend** (`backend/src/seed/catalog.ts`); para calentamiento y estiramientos, el slug del movimiento (`shared/data/mobility-movements.ts`).
- El backend deriva el id público (UUID) así: `mediaId = stableUuid("media:avatar:" + key)`. La misma clave conserva el mismo id entre versiones.
- El `exerciseId` es el del catálogo y **no cambia**.

## 3. Formatos

| Tipo (`type`) | Carpeta en el PC | Formatos | Content-Type | Notas |
|---|---|---|---|---|
| `rendered_video` | `rendered/` | **MP4 H.264** (recomendado) o WebM VP9 | `video/mp4`, `video/webm` | H.264 High/Main, `yuv420p`, `+faststart`, sin audio, 30 fps. |
| `animation` | `animations/` | **GLB** (recomendado) o glTF | `model/gltf-binary` | Sólo la animación esquelética: sin malla del avatar ni texturas. |
| `avatar` | `avatars/` | GLB | `model/gltf-binary` | Malla + skin + materiales base. Se descarga **una vez**. |
| `skeleton` | `skeletons/` | GLB | `model/gltf-binary` | Jerarquía de huesos de referencia (bind pose). |
| `equipment` | `equipment/` | GLB | `model/gltf-binary` | Reutilizable entre ejercicios. |
| `texture` | `textures/` | WebP, PNG, JPG, KTX2 | `image/*` | Preferible KTX2 o WebP. |
| `material` | `materials/` | JSON | `application/json` | Definición de materiales musculares (§5). |
| `thumbnail` | `thumbnails/` | **WebP** (recomendado), JPG, PNG | `image/webp` | 480×480 a 720×720. |

- **glTF separado** (`.gltf` + `.bin` + texturas): sólo con buffers e imágenes embebidos (data URI). Si no, entregar GLB.
- **Compresión 3D:** `EXT_meshopt_compression` o `KHR_draco_mesh_compression`, declarándolo en `extra.compression`. El lector de la app debe soportarlo.

### Vídeo prerenderizado

| Calidad | Resolución | Bitrate orientativo | Uso |
|---|---|---|---|
| `sd` | 720×720 (1:1) o 720×900 (4:5) | ≤ 2 Mbps | Descarga offline por defecto |
| `hd` | 1080×1080 o 1080×1350 | ≤ 5 Mbps | Pantalla completa / Wi‑Fi |

- Duración: 4–12 s con 1–3 repeticiones; bucle sin corte (`loopable: true`) cuando el ejercicio lo permite.
- Cámara fija por clip, sin cortes. Avatar centrado, ocupando 70–85 % de la altura.

## 4. Esqueleto y animaciones

- **Un único esqueleto compartido** (`skeleton/truegym-rig-v1`) para todos los ejercicios. Base recomendada: MPFB2 rig «Game engine» (assets CC0), ver `docs/backend/AVATAR_3D_RESEARCH.md`.
- Unidades: metros. Eje Y arriba (glTF). Personaje mirando a +Z. Raíz en el suelo, entre los pies.
- Nombres de huesos estables. Una animación es válida sólo si usa **exactamente** los huesos del esqueleto declarado (dependencia `skeleton`). Cambiar la jerarquía implica una versión nueva: `skeleton/truegym-rig-v2` y re-exportar las animaciones.
- Cada GLB de animación contiene uno o más clips glTF. El primero se llama `main`; opcionales: `slow` (tempo ×0,5), `start_pose` (1 fotograma) y `errors_*` (errores comunes, marcados en `extra.clips`).
- Equipamiento animado (barra que sube, mancuerna en la mano): nodo hijo del hueso de la mano (`hand_l`/`hand_r`) o pista propia en el mismo GLB. Se declara en `extra.attachments`: `[{ "equipment": "dumbbell-v1", "bone": "hand_r" }]`.
- **Metadatos del clip** en el manifiesto: `durationSeconds`, `frameRate` (30), `repetitions`, `loopable`, `extra.tempo` (p. ej. `"2-0-1-0"`) y `extra.rangeOfMotion` (texto breve).

## 5. Músculos y materiales

- `muscles.primary` y `muscles.secondary` usan los **ids de músculo del catálogo del backend**. El importador rechaza cualquier otro: `pecho`, `deltoide_anterior`, `deltoide_lateral`, `deltoide_posterior`, `triceps`, `biceps`, `braquial`, `braquiorradial`, `flexores_antebrazo`, `extensores_antebrazo`, `dorsal_ancho`, `trapecio`, `romboides`, `erectores`, `cuadriceps`, `isquiotibiales`, `gluteos`, `aductores`, `abductores`, `pantorrillas`, `abdomen`, `cardiovascular`, `cuerpo_completo`.
- El avatar base expone **un material por grupo muscular**, con el mismo id como nombre (`muscle_pecho`, `muscle_cuadriceps`…), o grupos de vértices equivalentes. Así la app puede resaltar cualquier músculo sin otra malla.
- `materials` (en cada recurso, o en un recurso `material/*`):

  ```json
  { "body": "#3A3D40", "primary": "#C4FF43", "secondary": "#3F6B16", "equipment": "#1F2429", "background": "#080A0C" }
  ```

- En los vídeos renderizados, el resaltado ya va «quemado» según `muscles`.

## 6. Ángulos de cámara

`angle` ∈ `front` · `side` · `back` · `three_quarter` · `top` · `orbit`. Mínimo recomendado por ejercicio: `three_quarter` o `side`, más uno complementario. Las secuencias actuales usan una vista ¾ lateral.

## 7. Paquete de entrega (Antigravity → PC)

Una carpeta con `avatar-package.json` y los archivos en sus carpetas:

```
paquete-2026-12-20/
  avatar-package.json
  avatars/athlete-v1.glb
  skeletons/truegym-rig-v1.glb
  equipment/dumbbell-v1.glb
  animations/press-inclinado-mancuernas.glb
  rendered/press-inclinado-mancuernas--three_quarter--sd.mp4
  thumbnails/press-inclinado-mancuernas--three_quarter.webp
```

```json
{
  "format": "truegym-avatar-package",
  "version": 1,
  "packageId": "avatar-2026-12-20",
  "producer": "Antigravity",
  "licenses": [],
  "assets": [
    { "key": "skeleton/truegym-rig-v1", "type": "skeleton", "kind": "shared", "file": "skeletons/truegym-rig-v1.glb", "format": "glb", "title": "Esqueleto base", "quality": "lod0" },
    { "key": "avatar/athlete-v1", "type": "avatar", "kind": "shared", "file": "avatars/athlete-v1.glb", "format": "glb", "title": "Avatar atlético", "quality": "lod0",
      "materials": { "body": "#3A3D40", "primary": "#C4FF43", "secondary": "#3F6B16" },
      "dependencies": [ { "key": "skeleton/truegym-rig-v1", "role": "skeleton" } ] },
    { "key": "equipment/dumbbell-v1", "type": "equipment", "kind": "shared", "file": "equipment/dumbbell-v1.glb", "format": "glb", "title": "Mancuerna hexagonal" },
    { "key": "anim/press-inclinado-mancuernas", "type": "animation", "kind": "exercise", "exercise": "press-inclinado-mancuernas",
      "file": "animations/press-inclinado-mancuernas.glb", "format": "glb", "title": "Press inclinado con mancuernas",
      "durationSeconds": 8, "frameRate": 30, "repetitions": 2, "loopable": true,
      "muscles": { "primary": ["pecho"], "secondary": ["deltoide_anterior", "triceps"] },
      "equipment": ["dumbbell-v1", "incline-bench-v1"],
      "extra": { "tempo": "2-0-1-0", "clips": ["main", "slow"], "attachments": [ { "equipment": "dumbbell-v1", "bone": "hand_r" }, { "equipment": "dumbbell-v1", "bone": "hand_l" } ] },
      "dependencies": [ { "key": "skeleton/truegym-rig-v1", "role": "skeleton" }, { "key": "avatar/athlete-v1", "role": "avatar" }, { "key": "equipment/dumbbell-v1", "role": "equipment" } ] },
    { "key": "render/press-inclinado-mancuernas/three_quarter/sd", "type": "rendered_video", "kind": "exercise", "exercise": "press-inclinado-mancuernas",
      "file": "rendered/press-inclinado-mancuernas--three_quarter--sd.mp4", "format": "mp4", "codec": "avc1.64001f",
      "title": "Press inclinado con mancuernas (¾)", "angle": "three_quarter", "quality": "sd", "width": 720, "height": 720,
      "durationSeconds": 8, "frameRate": 30, "repetitions": 2, "loopable": true, "hasAudio": false,
      "muscles": { "primary": ["pecho"], "secondary": ["deltoide_anterior", "triceps"] },
      "thumbnail": "thumbnails/press-inclinado-mancuernas--three_quarter.webp",
      "dependencies": [ { "key": "anim/press-inclinado-mancuernas", "role": "rendered_from", "required": false } ] }
  ]
}
```

**Campos por recurso:**

- **Obligatorios:** `key`, `type`, `kind` (`exercise`|`warmup`|`cooldown`|`shared`), `file`, `format`, `title`. Además, `exercise` si `kind=exercise` y `movement` si `kind` es `warmup` o `cooldown`.
- **Opcionales:**
  - `sha256` (el importador lo verifica si viene), `description`, `variant`, `angle`, `quality` (`sd`|`hd`|`lod0`|`lod1`|`lod2`) y `codec`.
  - `durationSeconds`, `frameRate`, `repetitions`, `loopable`, `width`, `height` y `hasAudio`.
  - `muscles`, `equipment`, `materials`, `extra`, `thumbnail` y `alsoShows` (otros ejercicios que el mismo clip muestra de forma explícita).
  - `dependencies` (`role`: `avatar`|`skeleton`|`equipment`|`texture`|`material`|`rendered_from`).
  - `license` (por defecto `TRUEGYM-OWN`), `author`, `sourceUrl` y `attribution`.
- **Recursos de terceros** (p. ej. equipamiento CC BY): se declaran en `licenses[]` con `code`, `name`, `url`, `attributionRequired` y `shareAlike`, y cada recurso lleva su `attribution`. No se aceptan licencias propietarias, ShareAlike sobre la malla del avatar, ni NC.

**Importación en el PC:**

```powershell
cd ".\backend"
npm run media:import -- "C:\ruta\paquete-2026-12-20" --dry-run
npm run media:import -- "C:\ruta\paquete-2026-12-20"
```

El importador:

- valida el esquema, las carpetas, la extensión, la firma del archivo (GLB `glTF`, MP4 `ftyp`, WebM EBML, WebP `RIFF/WEBP`), el SHA‑256, los slugs de ejercicio, movimiento y músculo, las licencias y las dependencias (sin ciclos);
- rechaza el paquete completo ante cualquier error, sin copiar nada;
- copia sólo lo que cambió (mismo SHA‑256 ⇒ no copia ni versiona); un contenido nuevo sube `version`;
- **nunca borra** archivos;
- registra los recursos como `reviewStatus: technical_ok` y **sin publicar**.

### 7.1 Comprobaciones automáticas añadidas el 2026-12-15

- **MP4 sin `+faststart`** (Blender deja `moov` al final): el importador lo reordena al copiarlo, sin recodificar, y lo avisa. El SHA‑256 publicado es el del archivo servido, no el del paquete.
- **GLB:** una animación debe contener al menos una animación y sus pistas sólo pueden apuntar a nodos de su esqueleto (error si no). Avatar y esqueleto deben tener `skin`. Aviso si una animación incluye mallas, o si se usa Draco/meshopt sin `extra.compression`.
- **Validar sin tocar el PC:** desde `backend`, `npm run media:validate -- "RUTA_DEL_PAQUETE"` importa en una base temporal en memoria, publica allí y muestra el manifiesto y los planes de descarga (completo 3D y sólo vídeo) de los pilotos. No escribe en `backend/data`.

## 8. Revisión y publicación

| Estado | Significado | ¿Visible en la app? |
|---|---|---|
| `technical_ok` + sin publicar | Importado y validado automáticamente | No |
| `visual_reviewed` + publicado | El usuario lo vio en el panel y lo aprobó | **Sí** |
| `rejected` | Rechazado (motivo en `reviewNotes`) | No |

La publicación se hace en `http://localhost:3000/server` → Biblioteca multimedia → «Aprobar y publicar», o con `POST /server/api/media/{id}/review` (sólo en local, con clave de administración). No se publica lo pendiente ni lo rechazado. Retirar un recurso lo envía en `removed` del manifiesto incremental.

El botón **«Ver»** del panel reproduce el MP4 (en bucle, con velocidad de 0,25×, 0,5× o 1×) o muestra la miniatura antes de aprobar. Usa `GET /server/api/media/{id}/preview[?thumb=1]`, que sólo responde en localhost, con la clave de administración, e incluye lo no publicado. La API de la app sigue sin servir nada que no esté publicado.

`npm run media:import` sin `--dry-run` valida primero el paquete entero y, sólo si no hay errores, crea y verifica una copia de seguridad de la base (`…-pre-importacion-avatar`) antes de escribir. Si la copia no se verifica, no importa.

## 9. Distribución a Android (API `/api/v1/media/*`, contrato 1.2.0)

- **`GET /media/manifest`** devuelve sólo lo **disponible y publicado**. Campos nuevos de cada `MediaItem`:
  - `assetType`, `origin` (`avatar_3d`|`third_party`) y `format`;
  - `frameRate`, `repetitions`, `loopable`, `muscles`, `equipment`, `materials` y `extra`;
  - `avatarAssetId`, `skeletonAssetId`, `dependencies[]` y `published`.
- **`POST /media/download-plan`:**
  - añade las **dependencias compartidas** (avatar, esqueleto, equipamiento…) **una sola vez** y **antes** de lo que las usa;
  - sólo sigue dependencias `required: true` y en orden topológico (esqueleto → avatar → equipamiento → animación → vídeo);
  - `assetTypes` opcional: una app sin visor 3D pide `["rendered_video","thumbnail"]` y no baja el avatar (≈10 MB en el piloto);
  - lo que el teléfono ya tiene con el mismo SHA‑256 queda en `keep`;
  - `unavailableDependencies` lista las dependencias obligatorias aún no publicadas: la app no debe ofrecer la animación 3D si falta alguna, aunque sí el vídeo prerenderizado.
- **`GET /media/files/{id}`:** Range/206, `ETag` = SHA‑256, `If-Range` y `X-Content-SHA256`. Content-Type según el formato (`model/gltf-binary`, `video/mp4`…).
- **`GET /media/thumbnails/{id}`:** WebP, JPEG o PNG según el archivo.
- **`POST /media/downloads`:** la app confirma cada archivo verificado por SHA‑256. La sincronización no se declara completa con archivos pendientes.
- **Offline:** la app guarda archivos y manifiesto localmente. Reproduce el MP4 si existe y, si no, la animación GLB con el avatar y el esqueleto ya descargados.
- **Visor 3D sugerido:** model-viewer (Apache‑2.0) o three.js (MIT), incluidos en el APK, sin CDN.

## 10. Versionado

- Contenido distinto con la misma `key` ⇒ `version + 1` y nuevo `sha256`. La app compara el SHA‑256, no la versión.
- Un cambio incompatible del esqueleto o del avatar exige una `key` nueva (`-v2`). Los recursos `-v1` siguen servidos hasta que se retiren desde el panel.
- `manifestVersion` sube con cada alta, cambio, publicación o retirada. `GET /media/manifest?sinceVersion=N` devuelve los cambios y los `removed`.

## 11. Ejercicios piloto

| # | Ejercicio | Slug / exerciseId | Día en la rutina | Músculos (catálogo) | Equipamiento |
|---|---|---|---|---|---|
| 1 | Press inclinado con mancuernas | `press-inclinado-mancuernas` | Viernes | pecho · deltoide_anterior, triceps | `dumbbell-v1`, `incline-bench-v1` |
| 2 | Curl de bíceps con mancuernas | `curl-mancuernas` | Martes | biceps · braquial | `dumbbell-v1` |
| 3 | Sentadilla con barra | `sentadilla-barra` | Miércoles | cuadriceps · gluteos, aductores, erectores | `barbell-olympic-v1`, `plate-20kg-v1`, `squat-rack-v1` |

Los `exerciseId` exactos están en `shared/RC3_MEDIA_COVERAGE.json` (`items[].id`). El resto de la rutina se cubre después, en el orden que marque esa cobertura (`needsAnimation: true`).
