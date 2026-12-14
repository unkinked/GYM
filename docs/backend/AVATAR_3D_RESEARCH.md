# Avatar 3D de TRUE Gym: recursos reutilizables y capacidad de este PC

**Fecha:** 2026-12-14. **Autor:** backend (RC3).
**Objetivo:** que el avatar anatómico actual de TRUE Gym (grafito, músculos lima y verde oscuro, fondo oscuro) haga los ejercicios con movimiento continuo, usando sólo recursos **gratuitos y legalmente reutilizables**. Sin cuentas, sin compras y sin APIs de pago.

> **Cómo se verificaron las licencias.**
> - Se leyeron las páginas oficiales.
> - Algunas bloquean a los lectores automáticos: blender.org (Cloudflare), la FAQ de Mixamo de Adobe (403) y la FAQ de CMU (error TLS). En esos casos se usó el extracto del buscador y se marca **«vía buscador»**.
> - Nada de esto es asesoría legal. Antes de publicar el APK fuera del uso personal, conviene revisar de nuevo las licencias de terceros.

## 1. Recursos analizados

| Recurso | Licencia (según la fuente oficial) | ¿Uso en la app? | Atribución | Notas | Fuente |
|---|---|---|---|---|---|
| **Blender** | GPL para el programa. El manual dice que la GPL no se aplica a lo que se crea con él. | Sí: renders, GLB y .blend son del autor | No | Incluye exportador glTF/GLB y codificación MP4 H.264 propia (no hace falta FFmpeg aparte para renderizar). | docs.blender.org/manual/…/about/license.html; blender.org/support/faq (vía buscador) |
| **MakeHuman 1.x** | Código AGPL. Assets del núcleo en **CC0** desde 2020. | Sí (sólo assets del núcleo) | No | Los assets de la comunidad (ropa, pieles) pueden tener otras licencias: usar sólo los del núcleo. | static.makehumancommunity.org/about/license.html |
| **MPFB2** (MakeHuman para Blender) | Código GPLv3. Assets **CC0 1.0**. | Sí | No | Necesita Blender ≥ 4.2. Rigs: Default, **Game engine** (apto para motores), CMU MB, Mixamo, Rigify. Deslizadores de musculatura y peso: base ideal del avatar atlético. | github.com/makehumancommunity/mpfb2 (LICENSE.CODE.md, LICENSE.ASSETS.md) |
| **Rigify** | GPL (complemento incluido en Blender) | Sí: el rig y las animaciones son obra propia | No | El rig de control no se exporta: hay que «hornear» la animación en los huesos DEF o en el rig de juego antes del GLB. | docs.blender.org/manual/…/rigify (vía buscador) |
| **CMU Motion Capture Database** | Uso libre, también dentro de productos comerciales, pero no se pueden revender los datos en bruto. | Sí, dentro del producto | Sólo se pide en publicaciones | Hay pocos ejercicios de gimnasio y los datos tienen ruido. **Evitar** la conversión FBX de 4TU (CC BY‑NC 4.0). | mocap.cs.cmu.edu (vía buscador, TLS fallido) |
| **Mixamo** | Gratuito con cuenta Adobe | — | — | **Descartado:** exige crear una cuenta Adobe y no permite redistribuir los archivos sueltos. | helpx.adobe.com (403, vía buscador) |
| **Quaternius** (Universal Animation Library) | La página del paquete dice «CC0», pero su página de licencia es propia: permite uso comercial dentro de un producto y prohíbe redistribuir los assets sueltos. | Con cautela | No | Contradicción sin resolver: hay que seguir la página de licencia. No incluye ejercicios de gimnasio. Sirve sólo como referencia de locomoción (p. ej. caminar). | quaternius.com/license.html |
| **Kenney** | CC0 | Sí | No | No tiene equipamiento de gimnasio. | kenney.nl/support |
| **Poly Haven** / **ambientCG** | CC0 | Sí | No | Texturas de metal, goma y suelo útiles para el equipamiento. No hay modelos de gimnasio en Poly Haven. | polyhaven.com/license; docs.ambientcg.com/license |
| **Z‑Anatomy** | CC BY‑SA 4.0 | **No para la malla del avatar** | Sí, y obliga a compartir igual | Cualquier malla derivada debería publicarse con CC BY‑SA y podría extraerse del APK. | github.com/LluisV/Z-Anatomy |
| **BodyParts3D** | CC BY 4.0 (página actual; la antigua decía CC BY‑SA 2.1 JP) | Sí, sólo como referencia visual | Sí, si se usa geometría | Preferible pintar las zonas musculares sobre la malla CC0 de MPFB. | dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html |
| **glTF** (Khronos) / **three.js** / **model-viewer** | Apache‑2.0 / MIT / Apache‑2.0 | Sí | Avisos de licencia en «Créditos» | Visor 3D offline dentro del APK, sin CDN. | KhronosGroup/glTF LICENSE; mrdoob/three.js LICENSE; google/model-viewer LICENSE |

### Equipamiento de gimnasio

| Modelo | Autor | Licencia mostrada | Página |
|---|---|---|---|
| Weight Bench (≈5,3 k triángulos) | Kroko.blend | CC BY 4.0 | sketchfab.com/3d-models/weight-bench-7d3f36991a0c41daa7b142a82fc10a3c |
| Weight Room Set 3 (barra y discos) | Tytan | CC BY 4.0 | sketchfab.com/3d-models/weight-room-set-3-8bfa29f8961b40258d5d1dc63d19c9a2 |
| Weight Lifting Plates | Dakota.Hinkle | CC BY 4.0 | sketchfab.com/3d-models/weight-lifting-plates-f26c89d6991542af9ab37970b4683fb9 |
| Dumbbell weights set | FrodoUndead | CC BY 4.0 | sketchfab.com/3d-models/dumbbell-weights-set-430d454ebedf4886aa363f18182cc480 |
| Kettlebell | vulcanstrength | CC BY 4.0 | sketchfab.com/3d-models/kettlebell-e2290ee386634b19aaebfcf8d912bdde |

- Sketchfab suele pedir cuenta para descargar (no verificado en esta sesión). Eso choca con «no crear cuentas».
- **Recomendación:** modelar el equipamiento en Blender (barra, discos, mancuerna hexagonal, banco ajustable, rack, poleas). Son formas simples, evitan atribuciones y quedan con la estética de TRUE Gym.
- Los packs CC0 de itch.io («PSX Dumbbells & Kettlebell», «Polytoon Gym») quedaron **sin verificar** por un error TLS.

## 2. Canal de producción recomendado

1. **Malla base:** MPFB2 en Blender (assets CC0): hombre adulto atlético, deslizadores de músculo y grasa, pantalón corto. Sin rasgos de una persona real.
2. **Zonas musculares:** un material o grupo de vértices por músculo del catálogo (`muscle_pecho`, `muscle_cuadriceps`…; ver `shared/AVATAR_MEDIA_CONTRACT.md` §5).
   - Cuerpo grafito `#3A3D40`, principal `#C4FF43`, secundario `#3F6B16`.
   - Se toma como referencia visual las ilustraciones actuales (`frontend/public/anatomy/`).
3. **Esqueleto:** MPFB «Game engine», un único `skeleton/truegym-rig-v1` para todos los ejercicios. Rigify sólo para animar, horneando el resultado en ese rig.
4. **Animación:**
   - Fotogramas clave a mano para los ejercicios de fuerza: más limpio y fiel que la captura de movimiento disponible.
   - CMU sólo como referencia de locomoción (caminata suave).
   - Clip `main` de 1–3 repeticiones en bucle, a 30 fps.
5. **Equipamiento:** GLB reutilizables (`equipment/*`), unidos a los huesos de las manos o animados en su propia pista.
6. **Exportación:**
   - Un GLB por ejercicio, sólo con la animación (el esqueleto y el avatar se descargan una vez), con meshopt o Draco.
   - MP4 H.264 en 720×720 desde Eevee, o desde Cycles en CPU.
   - Miniatura WebP.
7. **Entrega:** paquete `avatar-package.json` → `npm run media:import` en el PC → revisión visual en el panel → publicar → la app lo descarga por LAN.

**Pilotos:** press inclinado con mancuernas, curl con mancuernas y sentadilla con barra (contrato §11).

## 3. Capacidad de este PC (consulta en modo lectura, 2026-12-14)

| Componente | Valor detectado | Requisito de Blender (vía buscador; blender.org bloqueó la lectura) | Valoración |
|---|---|---|---|
| CPU | Intel Core i7‑10700, 8 núcleos / 16 hilos, 2,9 GHz | Mín. 4 núcleos con SSE4.2; recomendado 8 | ✅ Cumple el recomendado |
| RAM | 15,8 GB (≈4,2 GB libres en el momento de la consulta, con otras apps abiertas) | Mín. 8 GB; recomendado 32 GB | ⚠️ Suficiente para un personaje y clips cortos. Cerrar otras apps al renderizar. |
| GPU | Intel UHD Graphics 630 integrada, memoria compartida. WMI informa 1 GB (dato poco fiable en gráficas integradas). Driver 31.0.101.2140. | Mín. 2 GB de VRAM, OpenGL 4.3 / Vulkan 1.3 | ⚠️ No hay GPU dedicada ni NVIDIA (`nvidia-smi` no existe). **Cycles por GPU no está disponible**: exige CUDA/OptiX, HIP o Intel Arc. Eevee y la vista 3D dependen de la integrada: **compatibilidad sin verificar** hasta probar Blender. |
| Disco | C: 143 GB libres | — | ✅ Sobrado |
| Sistema | Windows 11 Pro | Windows 8.1+ 64 bits | ✅ |
| Blender | **No instalado** | — | — |
| FFmpeg | **No instalado** | — | No hace falta para renderizar MP4 desde Blender. Sí haría falta para convertir o recortar vídeos aparte. |

**Conclusión:** este PC **sirve como estación de render ligera**, con estas condiciones:

- Modelado, rigging y animación de un solo personaje: viable con la CPU de 8 núcleos y 16 GB de RAM.
- Render de clips cortos (4–12 s, 720×720, 30 fps):
  - con **Eevee**, si la UHD 630 lo soporta (sin verificar);
  - si no, con **Cycles en CPU**, que es más lento.
  - El tiempo por clip **no se ha medido**: requiere una prueba real.
- Render en HD masivo o con muchos ángulos: será lento, y la vista 3D puede ir justa con la gráfica integrada.

**No se ha instalado nada.** Para comprobarlo hace falta instalar Blender (versión estable actual; necesita ≥ 4.2 para MPFB2; descarga de unos cientos de MB). Es software pesado, así que necesita tu autorización. Lo coherente es que lo instale y use Antigravity en su entorno. Si se quiere renderizar en este PC, se haría después de una prueba de un clip piloto.

## 4. Lo que el backend ya ofrece a Antigravity

- Biblioteca en `backend/data/media/{avatars,skeletons,animations,equipment,textures,materials,rendered,thumbnails,manifests,licenses,incoming}`, fuera de SQLite.
- Modelo de datos (`media_assets`, `exercise_media`, `media_dependencies`) con:
  - tipo de recurso, formato, ángulo, calidad, duración, fps y repeticiones;
  - bucle, músculos, equipamiento, materiales, hash, versión, revisión y publicación.
- Importador validado (`npm run media:import`), revisión y publicación desde el panel.
- API de distribución con Range, ETag y SHA‑256, y planes de descarga que bajan las dependencias compartidas una sola vez.
- Cobertura real en `shared/RC3_MEDIA_COVERAGE.json`. **Hoy: 0 animaciones del avatar disponibles.**
