# TRUE Gym: contrato de la Release 1 (API v1.1)

**Estado:** publicado el 2026-12-14. Es aditivo y compatible con la APK 1.0: no se elimina ni se renombra nada.
**Fuentes de verdad:** `shared/types.ts` (tipos), `shared/openapi.yaml` (rutas) y este documento (reglas).
**Lógica compartida:** `shared/logic/*.ts` y `shared/data/*.ts` son TypeScript puro, sin dependencias. El frontend los importa con `@shared/logic/...` para calcular lo mismo que el servidor sin conexión.

## 0. Compatibilidad

| Cambio | Efecto en la APK 1.0 |
|---|---|
| Campos nuevos en `workouts`, `workout-sets`, `workout-exercises`, `bars`, `weight-scales` y `preferences` | Son opcionales y tienen valor por defecto en el servidor. Si la APK no los envía, el servidor conserva el valor almacenado. |
| Recursos nuevos en sync (`mobility-movements`, `warmup-plans`, …) | `syncEngine.applyServerChange` ignora las entidades que no conoce (`RESOURCE_TABLE_MAP`). |
| `SetType` | **Sin cambios.** La aproximación se expresa con `setType:'warmup'` + `warmupKind:'approach'`. |
| `WorkoutSummary` | Campos nuevos opcionales (`timing`, `effectiveSets`, …); `rulesVersion: 2`. |
| `POST /sync/push` | Añade `summary` a la respuesta. `results` no cambia. |

Orden de dependencias para el push (el servidor también reordena cada lote de forma estable):
`profiles → preferences → body-measurements → training-phases → recovery-logs → progress-photos → notes → muscles → equipment → exercises → exercise-* → gyms → weight-scales → machines → bars → plates → machine-settings → routines → routine-days → routine-exercises → workouts → workout-exercises → workout-sets → personal-records → rotation-plans → mobility-movements → warmup-plans → warmup-sessions → exercise-ratings → scale-captures → progression-decisions`.

## 1. Clasificación de series (`SetRole`)

| setType | warmupKind | Rol | ¿Volumen o récords? |
|---|---|---|---|
| `warmup` | `null` / `general` | calentamiento | no |
| `warmup` | `approach` | aproximación | no |
| `normal`, `failure` | — | efectiva | sí, si está completada, verificada, con reps > 0 y carga conocida |
| `drop` | — | descendente (efectiva) | sí |
| `failed_attempt` | — | intento fallido | **nunca** (ni récord) |
| `skipped` | — | omitida | no |

Funciones: `setRole`, `isEffectiveSet`, `isValidForStats`, `bestRecords` y `summarizeWorkout`, en `shared/logic/summary.ts`.

## 2. Calentamiento y movilidad

### Modelos
- **`MobilityMovement`**, recurso `mobility-movements`. Catálogo global (`user_id NULL`) de 38 movimientos con slug estable; se admiten movimientos propios (`isCustom:true`).
  - Datos: `shared/data/mobility-movements.ts`.
  - Los slugs `wu-*` y `cd-*` coinciden con `frontend/src/data/warmupCatalog.ts`.
  - `mediaPath: "diagram:<WarmupDiagramKind>"` apunta a la ilustración local del frontend. `null` significa que el movimiento aún no tiene ilustración.
  - `contentStatus:'pending'`: textos sin revisión profesional. Las fuentes de cada movimiento están en `sources`.
- **`WarmupPlan`**, recurso `warmup-plans`. `kind:'warmup'|'cooldown'`. `CooldownPlan` es el mismo modelo con `kind:'cooldown'`.
- **`WarmupStep`**: va dentro del plan. Fases `general | mobility | specific | approach | cooldown | stretch`.
- **`WarmupSession`**, recurso `warmup-sessions`. Guarda una copia de los pasos y el estado de cada uno (`stepStates`). `CooldownSession` es el mismo modelo con `kind:'cooldown'`.
- **`WarmupPreferences`**: `preferences.warmup`. Valores por defecto en `DEFAULT_WARMUP_PREFERENCES`.

### Reglas
- **Modos:** `quick` 300 s, `normal` 480 s, `complete` 600 s, `custom` entre 120 y 1800 s. Los mismos valores que el `WarmupPreset` del frontend; `skip` es un estado de la sesión.
- **Reparto del tiempo:** 30 % general, 45 % movilidad dinámica, 25 % preparación específica (estructura RAMP). Es una decisión de diseño: la fuente no fija duraciones.
- **Antes de fuerza nunca hay estiramientos estáticos.** Sólo aparecen en la vuelta a la calma, si `includeStaticStretching` está activo, y como máximo 60 s por estiramiento (por defecto 30 s).
- **Enfoque del día:** se deriva de los músculos de los ejercicios del día (`dayFocus`).

| Día | Enfoque y articulaciones |
|---|---|
| Lunes | empuje: hombro, escápula, codo |
| Martes | brazos y agarre: codo, muñeca |
| Miércoles | pierna: tobillo, rodilla, cadera |
| Jueves | tracción y agarre |
| Viernes (ligero) | día ligero: aproximaciones limitadas a 1 |
| Sábado (`optional`) | movilidad general o recuperación activa |
| Domingo (`rest`) | plan vacío, sin obligaciones |

- **Aproximaciones:** se generan con `generateApproachSets` (§3) para el primer ejercicio de cada sección, y siempre son `optional:true`.
- **Separación de tiempos:** el tiempo de una sesión de calentamiento o de vuelta a la calma con `workoutId` se guarda en `workouts.warmupSeconds` y `workouts.cooldownSeconds`.
  - Nunca cuenta como volumen ni como récord.
  - El resumen lo descuenta en `timing.workSeconds`.

### Endpoints
| Método | Ruta | Descripción |
|---|---|---|
| GET | `/mobility-movements` | Catálogo (CRUD genérico; los propios se crean con POST) |
| POST | `/warmups/generate` | `WarmupGenerateRequest` → `WarmupPlan`. Sólo vista previa, salvo `save:true` |
| GET | `/warmups/day/:routineDayId?mode=&kind=` | Atajo: vista previa del plan para un día de rutina |
| POST | `/warmup-sessions/start` | `{ id?, planId?, plan?, kind?, workoutId? }` → `WarmupSession` (idempotente por `id`) |
| GET | `/warmup-sessions/active?kind=warmup` | Sesión interrumpida que se puede recuperar, o `null` |
| POST | `/warmup-sessions/:id/steps/:stepId` | `{ action: 'done'\|'skip'\|'replace'\|'repeat'\|'undo', replacementSlug? }` |
| POST | `/warmup-sessions/:id/pause` · `/resume` | Pausar o reanudar |
| POST | `/warmup-sessions/:id/finish` | `{ status?: 'completed'\|'partial' }`. Por defecto es `partial` si quedan pasos `pending` |
| POST | `/warmup-sessions/:id/skip` | Omitir el calentamiento entero (`status:'skipped'`, `activeSeconds:0`) |
| PATCH | `/preferences` | `{ warmup: { defaultMode:'quick' } }`: fusión parcial (también vale `PUT`) |

Ejemplo de `POST /warmups/generate`:

```json
{ "routineDayId": "<uuid lunes>", "mode": "normal" }
```

```json
{ "data": { "kind": "warmup", "mode": "normal", "targetSeconds": 480, "estimatedSeconds": 485, "dayType": "training",
  "focus": ["push","arms"], "joints": ["hombro","escapula","codo","muneca"],
  "steps": [
    { "id": "general-1-general-march", "phase": "general", "movementSlug": "general-march", "name": "Marcha en el sitio con braceo", "durationSeconds": 144, "reps": null, "sets": 1, "side": "alternating", "optional": false, "alternatives": ["general-bike","general-walk"], "reason": "Elevar temperatura y pulso de forma progresiva" },
    { "id": "mobility-2-wu-shoulder-circles", "phase": "mobility", "movementSlug": "wu-shoulder-circles", "durationSeconds": 40, "...": "..." },
    { "id": "approach-6-1b2c3d4e", "phase": "approach", "movementSlug": null, "name": "Aproximación: Press inclinado con barra", "sets": 3, "optional": true,
      "exerciseId": "<uuid>", "approachSets": [ { "index": 0, "percentOfWorking": 50, "weightValue": 30, "weightUnit": "kg", "weightKg": 30, "reps": 8, "available": true } ] }
  ], "generatorVersion": 1, "notes": null } }
```

**Estados de `WarmupSession`:** `in_progress → paused ↔ in_progress → completed | partial`. También puede pasar a `skipped`; `abandoned` se asigna al iniciar otra sesión del mismo `kind` con una anterior abierta.

## 3. Series de aproximación

`POST /approach-sets` con `ApproachRequest` devuelve `ApproachResult`. Equivale a la función local `generateApproachSets` de `shared/logic/approach.ts`.

- **Esquema por defecto:** 50 %×8, 70 %×4 y 85 %×2. Es una convención práctica configurable en `preferences.warmup.approach`.
- **Número de series:**
  - Como máximo `maxSets` (3 por defecto).
  - 2 si la carga es menor de 40 kg o el nivel es `principiante`.
  - Una menos si el músculo ya trabajó en la sesión.
  - 1 en días ligeros.
- **Cargas:**
  - Se ajustan **hacia abajo** a los valores disponibles: la escala de la máquina, la escala de mancuernas o la barra más el par de discos más pequeño.
  - Sin escala registrada, se redondean hacia abajo (2,5 kg / 5 lb) con `available:false`.
  - Nunca son ≥ que la carga de trabajo.
- **Sin aproximaciones** en ejercicios con peso corporal, asistidos, con banda, por niveles sin escala o con carga desconocida.
- **Registro:** en el entrenamiento se anotan como `setType:'warmup', warmupKind:'approach'`.

## 4. Progresión de cargas

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/progression/suggestions?routineDayId=` | `ProgressionSuggestion[]` para los ejercicios activos del día |
| GET | `/progression/exercises/:exerciseId?machineId=&intensity=normal\|light&routineExerciseId=` | Una sugerencia |
| POST | `/progression-decisions` | El usuario acepta, rechaza o pospone (CRUD genérico + sync) |

- **Resultados posibles:** `INCREASE_WEIGHT | MAINTAIN_WEIGHT | INCREASE_REPS | REVIEW_LOAD | INSUFFICIENT_DATA | NO_RECOMMENDATION`.
- **Reglas** (en orden): las documenta la cabecera de `shared/logic/progression.ts` y [docs/backend/progresion.md](../docs/backend/progresion.md).
- **Garantías:**
  - Nunca se aplica sola (`requiresAcceptance: true`).
  - Sólo compara sesiones **equivalentes**: mismo ejercicio, misma máquina (`machineId`, `null` = sin máquina) y misma clase de intensidad (día `light` frente a normal).
  - No se sugiere nada con molestias registradas (`workouts.discomfort` o `workout-exercises.discomfort`).
  - Nunca propone un valor que no exista en la escala.
  - Durante la definición mantiene por defecto, y la subida queda en `option`.

Ejemplo de respuesta:

```json
{ "outcome": "INCREASE_WEIGHT",
  "reasons": ["Completaste 4 serie(s) en el máximo del rango (12 reps) con 20 kg.", "Siguiente valor disponible: 22.5 kg; vuelve a 8 reps y progresa en repeticiones."],
  "current": { "weightValue": 20, "weightUnit": "kg", "weightKg": 20, "repsBySet": [12,12,12,12] },
  "suggested": { "weightValue": 22.5, "weightUnit": "kg", "weightKg": 22.5, "repsTarget": 8 },
  "option": null, "requiresAcceptance": true, "rulesVersion": 1 }
```

## 5. Rotación 2.0

- `POST /rotations/generate`: añade `varietyPercent`, que es igual a 100 − `stablePercent` (por defecto 4 semanas).
  - Tiene en cuenta las valoraciones (`exercise-ratings`): `dislike` va al final y sólo se usa si no hay otra opción; `like` tiene prioridad.
  - Usa el historial de uso para no repetir alternativas: elige la que menos se ha usado.
  - No modifica la rutina original y conserva las series (los combinados reparten las series programadas).
  - Los ejercicios inactivos de la rutina (Farmer Walk) **nunca** se programan ni se usan como sustituto.
- `POST /rotations/:id/weeks/:week/regenerate` `{ variant? }` regenera una semana no bloqueada.
- `POST /rotations/:id/weeks/:week/lock` `{ locked: true|false }`: `lockedWeeks` en el plan.
- `GET /rotations/usage?routineId=` devuelve `RotationUsage[]` (veces usado, última vez y valoración).
- `POST /rotations/substitute` `{ exerciseId, reason }`. Motivos:
  - `equipment_busy`: máquina ocupada.
  - `boredom`: aburrimiento.
  - `equipment_unavailable`: falta de equipo.
  - `discomfort`: `autoRecommended:false` + advertencia.
  - Orden de las alternativas: valoración, luego uso, luego compatibilidad.
- CRUD `/exercise-ratings` `{ exerciseId, rating: 'like'|'neutral'|'dislike', workoutId?, ratedAt }`. La valoración vigente es la última.

## 6. Mi gimnasio y unidades

- **`bars`:** `kind` (`smith` = barra guiada; `weightValue` es su resistencia inicial y puede ser 0) y `weightVerified`.
- **`weight-scales`:** `kind` (`machine | dumbbell | plates | kettlebell | other`). Una escala compartida es una escala a la que apuntan varias máquinas mediante `weightScaleId`.
- **`machine-settings`:** asiento, respaldo y `other` (clave/valor) por máquina y ejercicio. `workout-exercises.machineSettingId` registra la configuración usada.
- **`workout-sets`:**
  - Ya existentes: `weightValue`/`weightUnit` (valor y unidad originales), `weightKg` (equivalencia exacta, 1 lb = 0,45359237 kg), `weightEntryMode` (`per_hand`, `per_side`), `assistKg`, `addedKg` (lastre) y `loadType:'unknown'` (resistencia desconocida).
  - Nuevos: `side` y `restSeconds`.
- **`GET /machines/:id/history`:** series realizadas con esa máquina concreta.
- **`scale-captures` (preparación de OCR):** foto de la escala (`PUT/GET /scale-captures/:id/file`, JPEG/PNG/WebP de hasta 8 MB) y valores propuestos.
  - **No hay OCR implementado:** `ocrStatus` siempre vale `'not_available'`.
  - `status` pasa de `pending_review` a `verified | rejected` sólo por acción del usuario.

## 7. Estadísticas

| Ruta | Contenido |
|---|---|
| `GET /stats/body?from=&to=` | `BodyStats`: peso, media móvil de 7 días, nº de mediciones, variación semanal, cintura, primera y última medida |
| `GET /stats/compare?period=&from=&to=&workoutId=` | `PeriodComparison`; períodos: `last_equivalent`, `previous_week`, `last_30_days`, `last_90_days`, `phase_start`, `custom` |
| `GET /stats/muscle-sets?weeks=12` | Series efectivas por grupo muscular (primario) y semana |
| `GET /stats/frequency?weeks=12` | Sesiones por semana y cumplimiento medio |
| `GET /stats/recovery?from=&to=` | Sueño, energía, fatiga y estrés declarados |
| `GET /stats/relative-strength/:exerciseId` | 1RM estimado ÷ peso corporal más cercano (sólo si hay medición en ±7 días) |

Reglas:
- Si falta un dato se devuelve `null` y una nota explicativa; nunca se interpola.
- La fuerza sólo se compara con el mismo ejercicio y la misma máquina.
- Siempre se incluye esta nota: *mantener la fuerza no demuestra por sí solo que se conserve la masa muscular*.
- No hay objetivos automáticos de pérdida de peso, dietas ni diagnósticos.

## 8. Resumen de entrenamiento

- **Endpoints:**
  - `POST /workouts/:id/finish` acepta además `discomfort`, `discomfortNotes`, `warmupSeconds` y `cooldownSeconds`.
  - `GET /workouts/:id/summary` devuelve el resumen almacenado, o `null` si el entrenamiento no ha terminado (`meta.status`).
  - `POST /workouts/:id/recalculate` lo recalcula.
- **Cálculo:** `summarizeWorkout` (`rulesVersion: 2`).
- **Casos verificables:** `shared/fixtures/summary.cases.json`. El backend los ejecuta en sus pruebas y el frontend puede ejecutar los mismos.

**Diferencias con el cálculo actual del frontend 1.0, a alinear:**
1. `completedSets` = sólo series **efectivas** (sin calentamiento ni aproximación, con reps > 0).
2. `routineCompliance` = efectivas ÷ suma de `setsMin` de la rutina; no el número de filas de series.
3. El 1RM (Epley) sólo cuenta series de 1 a 12 repeticiones.
4. `max_weight` usa `weightKg`, salvo en asistidos, donde usa la carga neta.
5. Redondeo a 2 decimales.

## 9. Sincronización

- **`POST /sync/push`** responde `{ results, cursor, summary: { applied, duplicate, conflict, rejected, allApplied } }`.
  - **Una respuesta HTTP 200 no implica que todo se haya aplicado:** hay que revisar `summary.rejected`.
  - Los rechazos por validación no se memorizan: se puede corregir y reintentar con el mismo `opId`.
- **Reintentos:** si se reenvía un `opId` ya aplicado, la respuesta es `duplicate` con el mismo resultado.
- **Orden:** el servidor reordena cada lote según el orden de dependencias del §0. `machine-settings` va antes de `workouts`, porque `workout-exercises.machineSettingId` lo referencia.
- **Límites:** 500 operaciones y 10 MB por lote.

## 10. Copias y exportación

| Ruta | Descripción |
|---|---|
| `POST /backups` | Copia consistente (`VACUUM INTO`) + fotos privadas + `manifest.json` con sha256 y comprobación de integridad |
| `GET /backups` | Lista de copias |
| `POST /backups/:name/verify` | Verifica la integridad de una copia |
| `GET /export/json` | Exportación completa de los datos del usuario |
| `GET /export/csv?type=sets\|workouts\|measurements` | Exportación en CSV |

La restauración sólo se hace desde la consola (`npm run restore`): la base actual se conserva como `.before-restore-*`.
