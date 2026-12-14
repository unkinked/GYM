# TRUE Gym RC3 — Cobertura Real de Videos y Demostraciones

**Fecha:** 2026-12-14  
**Ámbito:** Frontend y APK Android (`frontend/TRUE-Gym-1.0-RC3-debug.apk`) + integración con contrato compartido `shared/RC3_CONTRACT.md` (v1.2.0).

> **Política de veracidad estricta:** Ninguna secuencia ilustrada de 3 fases (`phase_sequence`) ni silueta anatómica estática se contabiliza como video MP4/WebM real. Tampoco se simula movimiento mediante zoom/CSS ni se incluyen figuras de palitos.

---

## 1. Resumen cuantitativo exacto

| Métrica | Valor real | Porcentaje / Nota |
|---|---:|---|
| Ejercicios activos en la rutina personal (deduplicados, Lunes–Viernes) | **36** | 100 % del plan semanal activo (**Farmer Walk excluido**) |
| Ejercicios totales en el catálogo seed local offline | **41** | Incluye variantes y movimientos complementarios |
| **Videos reales (MP4 H.264 / WebM VP8-VP9) empaquetados en la APK** | **0** | **0,0 %** empaquetado (diseñado para descarga bajo demanda desde el PC vía `GET /api/v1/media/manifest`) |
| **Animaciones 3D continuas originales (MP4/WebM)** | **0** | **0,0 %** (Blender y FFmpeg no están instalados en este equipo) |
| **Secuencias ilustradas 3D de 3 fases empaquetadas (`phase_sequence` + WebP animado)** | **5 ejercicios** | **13,9 %** de los 36 ejercicios activos (Inicio · Recorrido · Final) |
| **Ejercicios activos pendientes de video continuo (MP4/WebM)** | **36** (31 sin secuencia multifase) | Los 36 cuentan con anatomía deportiva 3D + instrucciones por fases offline |
| **Calentamientos con secuencia animada empaquetada (`phase_sequence`)** | **2 secuencias** | Mapeadas a **13** movimientos de movilidad del catálogo (`wu-shoulder-circles`, `wu-hip-mobility` y afines); **0** videos MP4/WebM empaquetados |
| **Estiramientos / Vuelta a la calma con video continuo** | **0** | Todos muestran anatomía 3D de relajación (azul) e indicaciones técnicas |
| **Tamaño total de biblioteca multimedia empaquetada en APK** | **700.392 bytes (~684 KB)** | **38 archivos WebP** (`anatomy/` + `media/exercises/` + `media/warmups/` + `media/thumbnails/`) |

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
