# Motor de progresión (Release 1)

**Código:** `shared/logic/progression.ts` (lógica pura, compartida con la app), `backend/src/domain/progression.ts` (recogida de datos) y `backend/src/domain/r1-common.ts` (historial, escalas, etapa y fatiga).
**Versión de reglas:** `PROGRESSION_RULES_VERSION = 1`. Cada sugerencia lleva `rulesVersion`.

## Qué es y qué no es

- Es una **doble progresión**: primero repeticiones dentro del rango de la rutina y después carga.
- Es **local y explicable**: cada sugerencia trae `reasons[]` en español, con los datos que la justifican (series, repeticiones, carga y número de sesiones).
- **Nunca se aplica sola** (`requiresAcceptance: true`). El usuario la acepta, la rechaza o la pospone con `progression-decisions`, que se sincroniza.
- **No es una recomendación médica.** Ante una molestia registrada no se sugiere nada y no se emite ningún diagnóstico.

## Datos de entrada

| Dato | Origen |
|---|---|
| Historial | Últimas 24 sesiones **terminadas** del ejercicio (`exerciseHistory`) |
| Equivalencia | Mismo ejercicio, **misma máquina** (`machineId`; `null` = sin máquina) y misma clase de intensidad (día `light` frente a normal). Nunca se comparan máquinas distintas ni un día ligero con uno normal |
| Rango objetivo | `routine_exercises`: `sets_min`, `reps_min`, `reps_max`, `rir_target` |
| Escala disponible | La escala de la máquina; si no hay, la escala de mancuernas (para ejercicios con mancuerna); si no, barra + pares del disco más pequeño. Sin nada registrado, no se propone ningún peso concreto |
| Etapa | `training-phases` vigente hoy (`definicion` / `volumen` …) |
| Fatiga | `recovery-logs.fatigue` de hoy (1–10) |
| Preferencias | `preferences.progression`: `enabled`, `mode` (`standard`/`conservative`), `minRir` (1), `maxRpe` (9), `reviewAfterSessions` (2), `fatigueThreshold` (8), `cutPriority` (`maintain_performance`), `bulkPriority` (`progress`) |

Series que cuentan:
- **Sí:** las efectivas (`normal`, `failure` y `drop`), completadas, verificadas, con repeticiones > 0 y carga conocida.
- **No:**
  - el calentamiento y la aproximación;
  - los intentos fallidos, que tampoco cuentan como récord;
  - las series omitidas;
  - las sospechosas.

## Reglas, en orden (la primera que se cumple decide)

1. Progresión desactivada en preferencias → `NO_RECOMMENDATION`.
2. Carga no medible (banda, tiempo o distancia, desconocida, o niveles sin escala) → `NO_RECOMMENDATION`.
3. No hay sesiones equivalentes → `INSUFFICIENT_DATA`.
4. Molestia registrada (`workouts.discomfort` o `workout-exercises.discomfort`) en la última sesión equivalente → `NO_RECOMMENDATION`, sin diagnóstico. El texto sugiere consultar a un profesional si la molestia persiste.
5. No hay series efectivas verificadas o falta el rango objetivo → `INSUFFICIENT_DATA`.
6. Hubo un intento fallido con la carga actual → `MAINTAIN_WEIGHT`.
7. Durante `reviewAfterSessions` sesiones equivalentes seguidas, con la misma carga, alguna serie quedó por debajo del mínimo del rango → `REVIEW_LOAD`. Como `option` se ofrece el valor inferior disponible. No se baja nada automáticamente.
8. Todas las series objetivo llegaron al **máximo** del rango, con un esfuerzo compatible (RIR ≥ `minRir` o RPE ≤ `maxRpe` cuando se registraron) y sin fatiga alta (< `fatigueThreshold`):
   - **Subida:** se propone el **siguiente valor de la escala** (`INCREASE_WEIGHT`), con `repsTarget` = mínimo del rango. Sin escala, `INCREASE_WEIGHT` sin peso concreto.
   - **Escala al máximo:** si no hay un valor mayor, `INCREASE_REPS`.
   - **Definición** con `cutPriority = maintain_performance`: `MAINTAIN_WEIGHT`, y la subida queda en `option`.
   - **Modo conservador:** exige 2 sesiones equivalentes seguidas en el máximo.
9. Todas las series están dentro del rango (≥ mínimo) → `INCREASE_REPS`: +1 repetición en las series por debajo del máximo.
10. En cualquier otro caso → `MAINTAIN_WEIGHT`.

## Endpoints

- `GET /api/v1/progression/suggestions?routineDayId=<uuid>`: una sugerencia por ejercicio activo del día.
- `GET /api/v1/progression/exercises/<exerciseId>?routineExerciseId=&machineId=&intensity=`: `machineId=none` fuerza «sin máquina». Si no se indica, se usa la última máquina con la que se hizo el ejercicio.
- `POST /api/v1/progression-decisions`: registra la decisión del usuario (CRUD y sincronización).

## Resultados reales sobre una copia de los datos importados (no la base real)

Lunes de la rutina personal, sobre la copia migrada en el scratchpad:

| Ejercicio | Resultado | Motivo |
|---|---|---|
| Press inclinado con barra | `REVIEW_LOAD` | 6 sesiones equivalentes seguidas por debajo de 8 repeticiones con la misma carga |
| Press de banca con barra | `REVIEW_LOAD` | 3 sesiones seguidas por debajo de 8 |
| Aperturas en polea | `INSUFFICIENT_DATA` | Sin sesiones equivalentes verificadas |
| Press de hombro con mancuernas | `INCREASE_REPS` | Dentro del rango 8–12; buscar +1 repetición |
| Elevaciones laterales | `REVIEW_LOAD` | Rango de la rutina 12–15; historial con 11–12 repeticiones |

`suggested` queda en `null` en las barras porque todavía no hay barra ni discos registrados en «Mi gimnasio»: el motor no inventa cargas.

## Pruebas

`backend/test/release1.test.ts` («progresión explicable») cubre:
- datos insuficientes;
- subida al siguiente valor de barra + discos (60 → 62,5 kg);
- que un intento fallido no es récord;
- que una molestia da `NO_RECOMMENDATION`;
- que otra máquina no se compara;
- que en definición se mantiene la carga y la subida va como opción.
