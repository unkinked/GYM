# RC3 — Fuentes y licencias multimedia

**Fecha:** 2026-12-14.

## 1. Estrategia vigente: avatar 3D propio

El usuario decidió que **todas las demostraciones las protagonizará el avatar anatómico 3D de TRUE Gym**, creado por Antigravity. No se usarán vídeos de personas reales.

- Las animaciones y los renders del avatar se registran con la licencia **`TRUEGYM-OWN`**: obra propia, uso interno de la app, sin obligación de atribución.
- Cada paquete importado puede declarar recursos de terceros (p. ej. equipamiento CC BY 4.0) en `licenses[]`. Cada uno lleva su `attribution`, que la app muestra en «Créditos». No se aceptan licencias propietarias, NC (no comercial), ni ShareAlike sobre la malla del avatar (ver `docs/backend/AVATAR_3D_RESEARCH.md`).
- Componentes de software de terceros que la app puede incluir para reproducir GLB: three.js (MIT) y model-viewer (Apache‑2.0). Hay que conservar sus avisos de licencia.
- **Estado de la biblioteca de producción:** 0 recursos publicados. No existe todavía ninguna animación del avatar.

## 2. Vídeos de personas reales: en cuarentena, NO publicados

Antes del cambio de estrategia, el ensayo de RC3 descargó 11 vídeos de Wikimedia Commons en una base aislada de pruebas. Se comprobó en la API de Commons que su licencia es libre.

- **No** están en la base real.
- **No** aparecen en el manifiesto.
- **No** se sirven a la app.
- **No** entran en las copias de seguridad.

Se conservan, sin borrar, en `backend/data/media-quarantine/real-person-videos/`: 18 MB, con miniaturas, `quarantine.json` (SHA‑256 por archivo) y `README.md`. Para eliminarlos, borra esa carpeta. Hace falta tu autorización: no se ha borrado nada.

| Archivo en cuarentena | Ejercicio | Obra original (Wikimedia Commons) | Autor | Licencia | Bytes |
|---|---|---|---|---|---|
| `press-banca-barra--bench-press-exercise-demonstration-video.webm` | press-banca-barra | [Bench press - exercise demonstration video](https://commons.wikimedia.org/wiki/File:Bench_press_-_exercise_demonstration_video.webm) | FitnessScape | CC BY 3.0 | 389 315 |
| `press-banca-barra--barbell-bench-press-exercise-demonstration.webm` | press-banca-barra | [Barbell bench press exercise demonstration](https://commons.wikimedia.org/wiki/File:Barbell_bench_press_exercise_demonstration.webm) | Your Move | CC BY‑SA 4.0 | 544 274 |
| `press-inclinado-barra--incline-press-exercise-demonstration-video.webm` | press-inclinado-barra | [Incline press - exercise demonstration video](https://commons.wikimedia.org/wiki/File:Incline_press_-_exercise_demonstration_video.webm) | FitnessScape | CC BY 3.0 | 442 648 |
| `press-militar-barra--shoulder-press-exercise-demonstration-video.webm` | press-militar-barra | [Shoulder press - exercise demonstration video](https://commons.wikimedia.org/wiki/File:Shoulder_press_-_exercise_demonstration_video.webm) | FitnessScape | CC BY 3.0 | 463 728 |
| `sentadilla-barra--squat-exercise-demonstration-video.webm` | sentadilla-barra | [Squat - exercise demonstration video](https://commons.wikimedia.org/wiki/File:Squat_-_exercise_demonstration_video.webm) | FitnessScape | CC BY 3.0 | 564 942 |
| `sentadilla-barra--barbell-back-squat-exercise-demonstration.webm` | sentadilla-barra | [Barbell back squat exercise demonstration](https://commons.wikimedia.org/wiki/File:Barbell_back_squat_exercise_demonstration.webm) | Your Move | CC BY‑SA 4.0 | 1 107 327 |
| `remo-barra--bent-over-row-exercise-demonstration-video.webm` | remo-barra | [Bent-over row - exercise demonstration video](https://commons.wikimedia.org/wiki/File:Bent-over_row_-_exercise_demonstration_video.webm) | FitnessScape | CC BY 3.0 | 376 097 |
| `jalon-pecho-polea--lat-pulldown-exercise-demonstration.webm` | jalon-pecho-polea | [Lat pulldown exercise demonstration](https://commons.wikimedia.org/wiki/File:Lat_pulldown_exercise_demonstration.webm) | Your Move | CC BY‑SA 4.0 | 1 900 707 |
| `jalon-pecho-polea--common-lat-pulldown-mistakes.webm` | jalon-pecho-polea (errores) | [Common Lat Pulldown Mistakes](https://commons.wikimedia.org/wiki/File:Common_Lat_Pulldown_Mistakes.webm) | Andrew Kwong | CC BY 3.0 | 3 713 960 |
| `extension-cuadriceps--leg-extension-exercise-demonstration.webm` | extension-cuadriceps | [Leg extension exercise demonstration](https://commons.wikimedia.org/wiki/File:Leg_extension_exercise_demonstration.webm) | Your Move | CC BY‑SA 4.0 | 2 725 880 |
| `extension-cuadriceps--muscle-strengthening-at-the-gym-leg-extension.webm` | extension-cuadriceps | [Muscle Strengthening at the Gym - Leg Extension](https://commons.wikimedia.org/wiki/File:Muscle_Strengthening_at_the_Gym_-_Leg_Extension.webm) | CDC (gobierno de EE. UU.) | Dominio público | 5 869 377 |

**Si alguna vez se usaran como referencia de movimiento para animar el avatar:**

- Las licencias CC BY exigen citar al autor.
- Las CC BY‑SA obligan a publicar con la misma licencia cualquier obra *derivada*. Una animación hecha a mano, viendo el vídeo sólo como referencia, normalmente no es una obra derivada, pero no se ha verificado legalmente.

### Candidatos registrados pero no descargados

La descarga se detuvo por la nueva decisión. Están en `backend/media-sources/rc3-sources.json`, con licencias comprobadas en Commons:

- CDC (dominio público): curl femoral sentado, prensa sentada, press de hombro en máquina, remo en máquina, curl con mancuernas en casa, elevación de talones y media sentadilla.
- FitnessScape (CC BY 3.0): prensa 45°.
- Colossus Fitness (CC BY 3.0): press de hombro con mancuernas y curl EZ.
- MariaMilagrosPérez (CC BY‑SA 4.0): animación «CURL BÍCEPS».
- Gantner626 (CC BY‑SA 4.0): press plano e inclinado con mancuernas.

El script `npm run media:fetch` queda **suspendido**: termina con un aviso y no descarga nada.

### Descartados durante la búsqueda

- «Fit walking»: escaleras, no es caminata suave.
- «Squats» de Wikipedia: sólo muestra un fotograma de zapatillas.
- Estiramientos coreanos de 8–12 min: charlas largas.
- Vídeos de ejercicios que no están en el catálogo.
- Plataformas sin permiso de reutilización (Hevy, MuscleWiki, YouTube): no se consultaron para descargar.
