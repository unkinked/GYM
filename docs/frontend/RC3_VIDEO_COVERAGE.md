# TRUE Gym Post-RC3 — Cobertura Real de Videos, Conciliación (31 vs 36) y Pilotos del Avatar 3D

**Fecha:** 2026-12-15  
**Ámbito:** Conciliación exacta por UUID entre `shared/RC3_MEDIA_COVERAGE.json` (inventario generado del servidor) y `frontend/src/data/mediaManifest.ts`, más estado de los 3 clips piloto generados del avatar 3D propio.

> **Política de veracidad estricta:** Ninguna secuencia ilustrada de 3 fases (`phase_sequence`) ni silueta anatómica estática se contabiliza como video continuo. Además, los clips generados en paquete (`avatar-package.json`) **NO se cuentan como cobertura publicada** hasta que el usuario los importe, revise visualmente y apruebe en `http://localhost:3000/server`.

---

## 0. Conciliación exacta por UUID: 31 del servidor vs 36 de la lista Android RC3

Antes de calcular porcentajes, se conciliaron uno por uno los identificadores UUID de `shared/RC3_MEDIA_COVERAGE.json` frente a la lista RC3 anterior (`ROUTINE_MEDIA_COVERAGE`):

| Concepto | Cantidad | Explicación exacta |
|---|---:|---|
| Entradas `principal` por día en el servidor (`shared/RC3_MEDIA_COVERAGE.json`) | **37** | Incluyen repeticiones entre días (p. ej. Lunes y Viernes) + `farmer-walk` (`unavailable`) |
| Ejercicios `principal` únicos del servidor (Lunes–Sábado) | **32** | 37 filas menos 5 repeticiones en varios días |
| **Ejercicios `principal` activos del servidor (sin Farmer Walk)** | **31** | **Base oficial de cobertura activa del servidor (`activeRoutineWithAvatarMedia: 0/31`)** |
| **Lista Android RC3 anterior** | **36** | `31 principales activos` **+ 7 variantes/sustituciones mezcladas** **− 2 principales omitidos** = `36` |
| **Lista Android conciliada ahora (`ROUTINE_MEDIA_COVERAGE`)** | **38** | Separada explícitamente en **`31` principales (`category: 'principal'`)** + **`7` variantes/sustituciones (`category: 'variante' | 'sustitucion'`)**; **Farmer Walk excluido** |

### Diferencias exactas encontradas y corregidas
1. **7 variantes/sustituciones** que la lista RC3 contaba dentro de los 36 y que en `shared/RC3_MEDIA_COVERAGE.json` figuran en su categoría real:
   - `press-banca-mancuernas` (`7e8e5ef9-088b-4d80-9008-f95ebb063947`) → `sustitucion` de `press-banca-barra`
   - `peck-deck` (`142037f8-2067-4a69-ae91-1e154373e2c3`) → `sustitucion` de `aperturas-polea`
   - `press-militar-barra` (`bcbe1c9e-8fe4-450d-ba72-56e6f8165cf2`) → `sustitucion` de `press-hombro-mancuernas`
   - `elevaciones-laterales-polea` (`94e1080b-ddd1-46df-935f-3f192c5125ed`) → `sustitucion` de `elevaciones-laterales-mancuernas`
   - `posterior-maquina` (`4d3299a1-9025-45c7-a564-9b4db7a9aead`) → `sustitucion` de `pajaritos-mancuernas`
   - `sentadilla-smith` (`82698af9-eefe-4593-ba2c-121fc8e39e58`) → `variante` de `sentadilla-barra`
   - `remo-maquina` (`3e09266c-e217-4a53-bad3-73eda1da722b`) → `sustitucion` de `remo-polea-baja`
2. **2 ejercicios `principal` activos del servidor** que faltaban en la lista RC3 y ya quedaron integrados con su UUID exacto:
   - `sosten-estatico-mancuernas` (`165194f4-76d3-4aab-8c0f-e96fcfd984ec`, Jueves)
   - `caminata` (`72ec2ec1-5202-47ce-bcce-67bc1297a8b4`, Sábado)
3. **5 UUIDs provisionales (`30000000-...`) corregidos en `frontend/src/persistence/seedData.ts`** para coincidir exactamente con el catálogo del servidor:
   - `press-frances-barra` → `5f0e3bd3-a9e3-4ce9-a41a-2e25d20a6f1c`
   - `extension-triceps-overhead-polea` → `f1a72a62-8517-414a-a600-a36c54c7f7d7`
   - `curl-muneca-barra` → `a892db05-b618-4b01-a3db-045e838efe37`
   - `curl-inverso-barra-z` → `5e754c47-9a2a-47ef-98e0-1f2406b3f624`
   - `curl-femoral-acostado` → `9eac98b5-5a17-47da-8c2d-e7ff2a76c94a`

---

## 1. Resumen cuantitativo exacto (separando publicado, generado pendiente de revisión, ilustrado y pendiente)

| Métrica | Valor real | Porcentaje / Nota |
|---|---:|---|
| Ejercicios principales activos (conciliados con `shared/RC3_MEDIA_COVERAGE.json`, sin Farmer Walk) | **31** | + 26 variantes/sustituciones + 38 movimientos de movilidad = **101** elementos en inventario |
| **Clips del avatar 3D publicados en el servidor del PC** | **0 / 31** | **0,0 % publicado** (no se publican sin revisión visual del usuario) |
| **Clips continuos del avatar 3D producidos en paquete (`avatar-package.json`, pendientes de importación y revisión visual)** | **3 / 31** | **9,7 % producidos** (pilotos: `press-inclinado-mancuernas`, `curl-mancuernas`, `sentadilla-barra`: MP4 H.264 720×720 30 fps + GLB esquelético + WebP) |
| **Secuencias ilustradas 3D de 3 fases empaquetadas (`illustration_only`)** | **5 ejercicios** + **10 movimientos de movilidad** | No cuentan como video continuo |
| **Ejercicios principales activos aún pendientes de producir animación 3D** | **28 / 31** | Todos cuentan con anatomía deportiva 3D e instrucciones offline |
| **Calentamientos y estiramientos con clip continuo del avatar** | **0 / 38** | 10 con secuencia ilustrada (`illustration_only`), 28 pendientes de animación 3D |
| **Tamaño de recursos base empaquetados en APK** | **700.392 bytes (~684 KB)** | 38 archivos WebP (`anatomy/` + `media/`). Los MP4/GLB del avatar permanecen fuera de Git y se sirven desde el PC por LAN |

---

## 2. Cobertura por día y ejercicio (36 activos deduplicados)

Un ejercicio que aparece en varios días (p. ej. Lunes y Viernes) se lista una sola vez sin duplicar archivos multimedia.

### Lunes y Viernes — Pecho (6 ejercicios)

| # | Ejercicio | Días | ID compartido (UUID) | Recurso empaquetado en RC3 | Video continuo MP4/WebM |
|---|---|---|---|---|---|
| 1 | Press inclinado con barra | Lunes | `SEED_IDS.exercises.pressInclinadoBarra` | Anatomía 3D + guía técnica (alias visual disponible) | Pendiente en servidor PC |
| 2 | Press inclinado con mancuernas | Lunes, Viernes | `SEED_IDS.exercises.pressInclinadoMancuernas` | **Secuencia 3 fases 3D WebP** (`86,7 KB`) | Pendiente en servidor PC |
| 3 | Press plano con barra | Lunes | `SEED_IDS.exercises.pressPlanoBarra` | **Secuencia 3 fases 3D WebP** (`74,8 KB`) | Pendiente en servidor PC |
| 4 | Press plano con mancuernas | Lunes | `SEED_IDS.exercises.pressPlanoMancuernas` | Anatomía 3D + guía técnica | Pendiente en servidor PC |
| 5 | Aperturas en polea | Lunes, Viernes | `SEED_IDS.exercises.aperturasPolea` | Anatomía 3D + guía técnica | Pendiente en servidor PC |
| 6 | Mariposa (Pec Deck) | Viernes | `SEED_IDS.exercises.pecDeck` | Anatomía 3D + guía técnica | Pendiente en servidor PC |

### Lunes y Viernes — Hombro (6 ejercicios)

| # | Ejercicio | Días | ID compartido (UUID) | Recurso empaquetado en RC3 | Video continuo MP4/WebM |
|---|---|---|---|---|---|
| 7 | Press militar con barra | Lunes | `SEED_IDS.exercises.pressMilitarBarra` | Anatomía 3D + guía técnica | Pendiente en servidor PC |
| 8 | Press de hombro con mancuernas | Lunes | `SEED_IDS.exercises.pressMilitarMancuernas` | **Secuencia 3 fases 3D WebP** (`93,4 KB`) | Pendiente en servidor PC |
| 9 | Elevaciones laterales | Lunes, Viernes | `SEED_IDS.exercises.elevacionesLaterales` | **Secuencia 3 fases 3D WebP** (`73,7 KB`) | Pendiente en servidor PC |
| 10 | Elevación lateral en polea | Lunes, Viernes | `SEED_IDS.exercises.elevacionesLateralesPolea` | Anatomía 3D + guía técnica | Pendiente en servidor PC |
| 11 | Pajaritos / Elevaciones posteriores | Lunes, Viernes | `SEED_IDS.exercises.pajaritosPosteriores` | Anatomía 3D + guía técnica | Pendiente en servidor PC |
| 12 | Posterior en máquina | Viernes | `SEED_IDS.exercises.posteriorMaquina` | Anatomía 3D + guía técnica | Pendiente en servidor PC |

### Martes y Viernes — Tríceps, Bíceps y Antebrazo (9 ejercicios)

| # | Ejercicio | Días | ID compartido (UUID) | Recurso empaquetado en RC3 | Video continuo MP4/WebM |
|---|---|---|---|---|---|
| 13 | Press francés | Martes | `SEED_IDS.exercises.pressFrances` | Anatomía 3D + guía técnica | Pendiente en servidor PC |
| 14 | Push down en polea | Martes, Viernes | `SEED_IDS.exercises.pushDownPolea` | Anatomía 3D + guía técnica | Pendiente en servidor PC |
| 15 | Fondos para tríceps | Martes | `SEED_IDS.exercises.fondosTriceps` | Anatomía 3D + guía técnica | Pendiente en servidor PC |
| 16 | Extensión de tríceps sobre la cabeza | Viernes | `SEED_IDS.exercises.extensionTricepsCabeza` | Anatomía 3D + guía técnica | Pendiente en servidor PC |
| 17 | Curl de bíceps en polea | Martes | `SEED_IDS.exercises.curlPolea` | Anatomía 3D + guía técnica | Pendiente en servidor PC |
| 18 | Curl con mancuernas | Martes | `SEED_IDS.exercises.curlMancuernas` | Anatomía 3D + guía técnica | Pendiente en servidor PC |
| 19 | Curl martillo | Martes | `SEED_IDS.exercises.curlMartillo` | Anatomía 3D + guía técnica | Pendiente en servidor PC |
| 20 | Curl de muñeca | Martes | `SEED_IDS.exercises.curlMuneca` | Anatomía 3D + guía técnica | Pendiente en servidor PC |
| 21 | Curl inverso | Martes, Jueves | `SEED_IDS.exercises.curlInverso` | Anatomía 3D + guía técnica | Pendiente en servidor PC |

### Miércoles — Pierna completa (10 ejercicios)

| # | Ejercicio | Días | ID compartido (UUID) | Recurso empaquetado en RC3 | Video continuo MP4/WebM |
|---|---|---|---|---|---|
| 22 | Sentadilla libre | Miércoles | `SEED_IDS.exercises.sentadillaLibre` | Anatomía 3D + guía técnica | Pendiente en servidor PC |
| 23 | Sentadilla Smith | Miércoles | `SEED_IDS.exercises.sentadillaSmith` | Anatomía 3D + guía técnica | Pendiente en servidor PC |
| 24 | Hip thrust | Miércoles | `SEED_IDS.exercises.hipThrust` | Anatomía 3D + guía técnica | Pendiente en servidor PC |
| 25 | Peso muerto rumano | Miércoles | `SEED_IDS.exercises.pesoMuertoRumano` | Anatomía 3D + guía técnica | Pendiente en servidor PC |
| 26 | Prensa de pierna | Miércoles | `SEED_IDS.exercises.prensaPierna` | Anatomía 3D + guía técnica | Pendiente en servidor PC |
| 27 | Extensión de cuádriceps | Miércoles | `SEED_IDS.exercises.extensionCuadriceps` | Anatomía 3D + guía técnica | Pendiente en servidor PC |
| 28 | Curl femoral | Miércoles | `SEED_IDS.exercises.curlFemoral` | Anatomía 3D + guía técnica | Pendiente en servidor PC |
| 29 | Abducción de cadera | Miércoles | `SEED_IDS.exercises.abduccionCadera` | Anatomía 3D + guía técnica | Pendiente en servidor PC |
| 30 | Aducción de cadera | Miércoles | `SEED_IDS.exercises.aduccionCadera` | Anatomía 3D + guía técnica | Pendiente en servidor PC |
| 31 | Elevación de pantorrilla | Miércoles | `SEED_IDS.exercises.elevacionPantorrilla` | Anatomía 3D + guía técnica | Pendiente en servidor PC |

### Jueves — Espalda (5 ejercicios)

| # | Ejercicio | Días | ID compartido (UUID) | Recurso empaquetado en RC3 | Video continuo MP4/WebM |
|---|---|---|---|---|---|
| 32 | Jalón al pecho en polea | Jueves | `SEED_IDS.exercises.jalonPecho` | **Secuencia 3 fases 3D WebP** (`98,8 KB`) | Pendiente en servidor PC |
| 33 | Remo en polea baja (agarre cerrado) | Jueves | `SEED_IDS.exercises.remoPoleaBaja` | Anatomía 3D + guía técnica | Pendiente en servidor PC |
| 34 | Remo con barra | Jueves | `SEED_IDS.exercises.remoBarra` | Anatomía 3D + guía técnica | Pendiente en servidor PC |
| 35 | Remo en máquina | Jueves | `SEED_IDS.exercises.remoMaquina` | Anatomía 3D + guía técnica | Pendiente en servidor PC |
| 36 | Face pull | Jueves | `SEED_IDS.exercises.facePull` | Anatomía 3D + guía técnica | Pendiente en servidor PC |

### Exclusión verificada

- **Farmer Walk** (`farmer-walk`): **excluido explícitamente** de `ROUTINE_MEDIA_COVERAGE` y de la programación semanal activa (verificado por test automatizado en `frontend/src/test/rc3-ui-media.test.tsx`).

---

## 3. Calentamientos y Vuelta a la calma

| Categoría | Recurso empaquetado | Movimientos cubiertos por secuencia WebP | Video MP4/WebM empaquetado |
|---|---|---|---|
| Movilidad de hombros y escápulas | `wu-shoulder-circles` (`81,0 KB`, 3 fases) | `wu-shoulder-circles`, `arm-swings`, `wall-slides`, `wu-scap-control`, `wu-band-pull` | 0 (soporta reproducción en bucle desde PC al descargarse) |
| Movilidad de cadera, rodillas, tobillos y piernas | `wu-hip-mobility` (`71,4 KB`, 3 fases) | `wu-hip-opener`, `wu-hip-mobility`, `wu-leg-swing`, `wu-squat-pry`, `wu-lunge-reach`, `wu-bodyweight-squat`, `wu-ankle-mob`, `hip-circles`, `leg-swings`, `glute-bridge`, `general-march` | 0 (soporta reproducción en bucle desde PC al descargarse) |
| Vuelta a la calma y estiramientos finales | Anatomía 3D de relajación (tono azul) | Todos los estiramientos del catálogo (`shared/data/mobility-movements.ts`) | 0 (listo para reproducir WebM/MP4 cuando el PC los publique) |

---

## 4. Preparación del reproductor y descargas para el servidor de videos del PC (v1.2.0)

Cuando el servidor personal del PC (`backend/data/media/`) publique los clips WebM/MP4 con licencias verificadas (CC-BY / CC0 / originales) conforme a `shared/RC3_CONTRACT.md` §5:

1. `mediaService.fetchServerMediaManifest()` consume `GET /api/v1/media/manifest` y lista paquetes y videos reales disponibles en el PC.
2. `DownloadsStorageScreen` (`Perfil → Descargas y almacenamiento` o desde `Mi servidor → DESCARGAR MI RUTINA`) permite descargar por **Rutina completa**, **Ejercicios de hoy**, **Toda la semana**, **Calentamientos**, **Estiramientos** o **Favoritos**, con diálogo previo de confirmación (cantidad, peso aproximado, espacio libre, tipo de conexión), pausa, reanudación y cancelación.
3. Cada archivo se verifica mediante **SHA-256** (`computeSha256Hex`), se confirma al PC mediante `POST /api/v1/media/downloads`, y se almacena de forma persistente en Android (`Directory.Data/truegym-media/` vía `@capacitor/filesystem`, nunca en `localStorage`) para sobrevivir actualizaciones de APK y reproducirse sin internet.
4. `ExerciseMediaPlayer` reproduce automáticamente el video local descargado (`<video muted playsInline loop>`) con cámara lenta **0.25x / 0.5x / 0.75x / 1x**, barra de progreso interactiva, inicio/final, bucle, cambio de ángulo real (si existe), pantalla completa, minimizar durante el entrenamiento, pestañas **Técnica | Músculos | Historial** y línea de **atribución de licencia obligatoria** (`media.attribution`).
