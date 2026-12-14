# TRUE Gym — Requisitos de Backend para Recursos Multimedia (RC2)

Este documento especifica los endpoints y contratos adicionales que el backend personal (`backend/`, mantenido por Claude) puede implementar para servir paquetes multimedia descargables (videos MP4 H.264 / WebM y secuencias ilustradas adicionales) sin aumentar el tamaño base de la APK.

> **Nota:** El frontend ya funciona 100 % offline con la anatomía 3D base y las secuencias empaquetadas localmente, y ya incluye la infraestructura cliente (`mediaService.ts`, `mediaManifest.ts`, `ExerciseMediaPlayer.tsx`) lista para consumir estos endpoints cuando existan.

---

## 1. Endpoints propuestos (API v1.2, aditivos)

### `GET /api/v1/media/manifest`
Devuelve el catálogo de paquetes y recursos multimedia disponibles en el servidor personal.

- **Query opcionales:** `kind=exercise|warmup|cooldown`, `quality=sd|hd`, `sinceVersion=<number>`.
- **Respuesta `200 OK`:**
```json
{
  "data": {
    "manifestVersion": 1,
    "packs": [
      {
        "id": "pack-rutina-personal-sd",
        "name": "Rutina personal (Calidad estándar)",
        "description": "Videos MP4 H.264 optimizados para la rutina semanal activa.",
        "quality": "sd",
        "itemCount": 38,
        "totalBytes": 42500000,
        "sha256": "<hex>",
        "updatedAt": "2026-12-14T18:00:00.000Z"
      }
    ],
    "items": [
      {
        "id": "media-press-inclinado-front-sd",
        "targetKind": "exercise",
        "exerciseId": "db305d9d-8507-4b6b-8712-e020d319f5bc",
        "movementSlug": null,
        "contentType": "video/mp4",
        "codec": "h264",
        "angle": "front_3_4",
        "quality": "sd",
        "resolution": "720x720",
        "durationSeconds": 6,
        "sizeBytes": 980000,
        "sha256": "<hex>",
        "version": 1,
        "author": "TRUE Gym",
        "license": "Proprietary-Personal",
        "source": "local-server",
        "reviewStatus": "visual_reviewed",
        "url": "/api/v1/media/files/media-press-inclinado-front-sd",
        "thumbnailUrl": "/api/v1/media/files/media-press-inclinado-front-sd/thumb"
      }
    ]
  },
  "meta": {}
}
```

### `GET /api/v1/media/files/:mediaId`
Sirve el archivo multimedia binario (`video/mp4`, `video/webm`, `image/webp`) con soporte obligatorio de:
- Cabeceras `Accept-Ranges: bytes` y `206 Partial Content` (necesario para búsqueda/seeking fluido en Android WebView).
- `ETag` y `Cache-Control: private, max-age=31536000, immutable` cuando está versionado.
- Autenticación Bearer igual que el resto de rutas protegidas.

### `GET /api/v1/media/packs/:packId/download`
Opcionalmente permite descargar un paquete comprimido (`.zip` o descarga secuencial por lote de `items`) con verificación `sha256` por archivo para evitar descargas corruptas o duplicadas.

---

## 2. Requisitos técnicos para compatibilidad Android

1. **Formato preferido de video:** MP4 con códec **H.264 (AVC Baseline/Main profile, yuv420p)** y átomo `moov` al inicio (`-movflags +faststart`), sin pista de audio (reproducción silenciosa por defecto y menor tamaño).
2. **Resolución recomendada:**
   - `sd` (por defecto móvil): `540p` o `640×640`, 24–30 fps, ~500 KB–1.2 MB por clip de 4–6 segundos en bucle.
   - `hd` (opcional bajo Wi-Fi): `720p`–`1080p`, ~1.5–3 MB por clip.
3. **Integridad:** Cada archivo debe exponer `sha256` y `version` para que `mediaService.ts` evite descargas duplicadas y detecte actualizaciones.
4. **Identificadores compartidos:** Usar los mismos `exerciseId` UUID de `backend/src/seed/catalog.ts` y `movementSlug` de `shared/data/mobility-movements.ts`.
5. **Privacidad y consumo:** Sin CDN externo obligatorio; el servidor local en el PC del usuario sirve los archivos únicamente cuando la app está vinculada y respeta la preferencia "Solo descargar con Wi-Fi".
