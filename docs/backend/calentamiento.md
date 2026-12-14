# Calentamiento, movilidad, aproximación y vuelta a la calma (Release 1)

**Código:**
- `shared/logic/warmup.ts`: generador puro y determinista (`WARMUP_GENERATOR_VERSION = 1`).
- `shared/logic/approach.ts`: series de aproximación.
- `shared/data/mobility-movements.ts`: catálogo de 38 movimientos.
- `backend/src/domain/warmups.ts`: datos, sesiones y tiempos.

**Contrato:** `shared/RELEASE_1_CONTRACT.md` §2–§3.

## Estado del contenido

Los textos de cada movimiento (pasos, respiración, errores comunes y advertencias) son **borradores** con `contentStatus: 'pending'`. Antes de presentarlos como definitivos debe revisarlos una persona cualificada.

- **Advertencia común:** todos llevan esta advertencia: «Detente si aparece dolor. Esta guía no sustituye la valoración de un profesional de la salud».
- **Imágenes:** no hay fotos ni vídeos propios. `mediaPath` apunta a los diagramas que ya dibuja el frontend (`diagram:<tipo>`) cuando existe uno equivalente; si no, queda `null`.
- **Identificadores:** son UUID estables derivados del slug (`stableUuid('mobility:' + slug)`). Los slugs que ya usa el frontend (`wu-shoulder-circles`, `cd-breathing`, …) se conservan.

## Fuentes y cómo se usan

| Fuente | Uso en TRUE Gym |
|---|---|
| Jeffreys 2007, método RAMP (UKSCA) | Estructura en fases: general → movilidad/activación → específico. **RAMP no fija duraciones**: el reparto 30/45/25 % es una decisión de diseño |
| Behm et al. 2016, doi 10.1139/apnm-2015-0235 | Antes de fuerza no hay estiramiento estático. En la vuelta a la calma, los estáticos son opcionales, de ≤ 60 s y van desactivados por defecto |
| Behm & Chaouachi 2011, doi 10.1007/s00421-011-1879-2 | Orden: aeróbico suave → dinámico de gran amplitud → específico |
| ACSM, Guidelines for Exercise Testing and Prescription | Referencia general de 5–10 min. **La redacción exacta no está verificada** con la edición vigente |
| Van Hooren & Peake 2018, doi 10.1007/s40279-018-0916-2 | La vuelta a la calma activa apenas influye en la recuperación o las lesiones: por eso es breve y opcional |
| Esquema 50 %×8 / 70 %×4 / 85 %×2 | **Convención práctica**, sin una fuente académica que lo prescriba. Configurable en `preferences.warmup.approach` |

## Generación

- **Modos:**

  | Modo | Duración |
  |---|---|
  | `quick` | ≈ 300 s |
  | `normal` | ≈ 480 s |
  | `complete` | ≈ 600 s |
  | `custom` | 120–1800 s |

- **Enfoque del día:** se deduce de los músculos de los ejercicios de la rutina (`dayFocus`), no del nombre del día:
  - lunes: empuje (hombro, escápula);
  - martes: brazos y agarre (codo, muñeca);
  - miércoles: pierna;
  - jueves: tracción y agarre;
  - viernes: ligero, con una sola aproximación;
  - sábado (`optional`): movilidad general;
  - domingo (`rest`): plan vacío.
- **Aproximaciones:** sólo para el primer ejercicio de cada sección. Se generan cuando se conoce la carga de trabajo, ya sea porque la envía el cliente en `workingLoads` o porque está la última sesión equivalente con la misma máquina e intensidad. Son pasos opcionales que no suman a `estimatedSeconds`.
- **Determinista:** con la misma rutina y el mismo modo se obtiene el mismo plan, con una semilla por día de rutina.

Duraciones estimadas con la rutina real (copia aislada, modo `normal`, objetivo 480 s):

| Día | Lun | Mar | Mié | Jue | Vie | Sáb | Dom |
|---|---|---|---|---|---|---|---|
| Segundos | 474 | 459 | 494 | 459 | 474 | 492 | 0 |

## Sesiones

- **Estados:** `in_progress ⇄ paused → completed | partial | skipped`. Al iniciar otra sesión del mismo tipo, la abierta pasa a `abandoned`.
- **Acciones por paso:** `done`, `skip`, `replace` (sólo por un movimiento del catálogo), `repeat` y `undo`.
- **Recuperación:** `GET /warmup-sessions/active` devuelve la sesión abierta tras cerrar la app.
- **Tiempo:** `activeSeconds` = duración − pausas.
  - Si la sesión tiene `workoutId`, la suma de sus sesiones completadas o parciales se guarda en `workouts.warmupSeconds` / `cooldownSeconds`.
  - El resumen la descuenta del tiempo de trabajo (`timing.workSeconds`).
  - El calentamiento **nunca** suma volumen ni récords.
- **Idempotencia:** el cliente puede enviar su propio `id` en `start`, y `finish` repetido no cambia nada.

## Series de aproximación (`POST /approach-sets`)

- **Número de series:**
  - como máximo `maxSets` (3);
  - 2 si la carga es menor de 40 kg o el nivel es principiante;
  - una menos si el músculo ya trabajó en la sesión;
  - 1 en días ligeros.
- **Cargas:** se ajustan hacia abajo a los valores **registrados**: escala de la máquina, escala de mancuernas o barra + pares del disco más pequeño. Nunca alcanzan la carga de trabajo. Sin escala, se redondean hacia abajo a 2,5 kg / 5 lb y se marcan con `available:false`.
- **Sin aproximación:** peso corporal, asistidos, banda, niveles sin escala y carga desconocida.
