# Modelo de datos y sistema de pesos

## Tablas (migración 0001)

- Identidad y seguridad: `users`, `devices`, `pairing_codes`, `refresh_tokens`.
- Perfil: `profiles`, `preferences`, `body_measurements`, `training_phases`, `recovery_logs` (sueño, energía, fatiga, estrés, molestias), `progress_photos`, `notes`.
- Catálogo: `muscles`, `equipment`, `exercises`, `exercise_muscles` (principal/secundario), `exercise_variants`, `exercise_substitutions`, `exercise_preferences` (favorito/fijo/rotativo/combinable/ocasional/excluido).
- Gimnasio: `gyms`, `machines`, `weight_scales` (unidad, valores, escala secundaria para máquinas de doble escala), `bars`, `plates`.
- Rutinas: `routines`, `routine_days`, `routine_exercises` (sección, superset/biserie, rango de series y repeticiones o tiempo, descanso, RIR, al fallo, alternativas, activo/inactivo con motivo, texto original).
- Entrenamiento: `workouts`, `workout_exercises`, `workout_sets`, `personal_records`.
- Otros: `rotation_plans`, `imports`, `change_log` (historial y sync), `sync_operations` (idempotencia), `sync_conflicts`, `schema_migrations`.

No se guarda ningún dato personal fijo en el código. El perfil se crea vacío y todos sus campos son opcionales. Ni la altura de 178 cm ni el peso se cargan automáticamente: los introduce el usuario en el onboarding.

## Serie (`workout_sets`)

| Campo | Significado |
|---|---|
| `weightValue`, `weightUnit` | Valor y unidad **originales** |
| `weightKg` | Normalización exacta del valor original (sin redondear) |
| `weightEntryMode` | `total`, `per_hand` (cada mancuerna) o `per_side` |
| `loadType` | `barbell`, `dumbbell`, `machine_weight`, `machine_level`, `smith`, `cable`, `band`, `bodyweight`, `bodyweight_plus`, `assisted`, `time_distance`, `external`, `unknown` |
| `machineLevel` | Nivel numérico sin peso conocido |
| `bodyweightKg`, `assistKg`, `addedKg` | Datos para cargas con peso corporal |
| `effectiveLoadKg` | Carga calculada para el volumen (`null` si se desconoce) |
| `setType` | `normal`, `warmup`, `failure`, `drop`, `failed_attempt`, `skipped` |
| `verificationStatus` | `verified`, `unverified`, `suspect`, `rejected` |
| `source` | `user`, `hevy_import`, `template`, `repdb`, `seed`, `calculated` |

Si no se indican `loadType` ni `weightEntryMode`, se heredan del ejercicio. Para cargas con peso corporal se usa la medición más reciente si la serie no trae el dato.

## Reglas de carga

| Caso | effectiveLoadKg |
|---|---|
| Barra/Smith (`total`) | valor total (70 kg = 20 + 2×25) |
| Mancuerna `per_hand` bilateral simultáneo | 2 × mano (26 → 52) |
| Mancuerna `per_hand` alterna o unilateral | 1 × mano |
| `per_side` | valor por lado |
| Máquina/polea | peso **indicado**. No se supone que sea igual a la resistencia mecánica real. `machines.startingResistanceKg` y `resistanceVerified` documentan lo que se sepa |
| Asistido | peso corporal − asistencia (mínimo 0). `null` si falta el peso corporal |
| Lastre | peso corporal + lastre |
| `machine_level`, `time_distance` | `null` (no suma volumen en kg) |

Conversión: `1 lb = 0.45359237 kg`. Nunca se redondea antes de terminar los cálculos.

## Validez para estadísticas

Una serie cuenta para volumen y récords sólo si:

- está completada,
- no es `warmup`, `failed_attempt` ni `skipped`,
- tiene `reps > 0`,
- y su `verificationStatus` es `verified`.

Los intentos fallidos con 0 repeticiones se guardan y se muestran en el resumen, pero no suman. Los récords (`max_weight` sobre el valor por mano o total, `max_reps`, `max_volume_set` y `est_1rm` con Epley para 1–12 repeticiones) se recalculan desde todas las series válidas cada vez que termina o se edita una sesión, o se importa o deshace una importación.

## Catálogo

`seed/catalog.ts` define 23 músculos, 12 tipos de equipamiento y 61 ejercicios, con IDs deterministas. Cada ejercicio trae nombre, alias (incluidos los nombres de Hevy), músculos principal y secundarios, equipamiento, tipo de carga, lateralidad y patrón de movimiento.

**Las instrucciones están vacías y tienen `contentStatus: pending`**: no se inventa contenido técnico. Se pueden rellenar con RepDB (ver más abajo) o a mano (`contentStatus: user`).

### RepDB

Licencia revisada (RepDB Free Tier License v1.0, en `LICENSE-DATA.md` del repositorio):

- Es gratuita para uso dentro de aplicaciones, personales o comerciales.
- Exige atribución visible: "Exercise data by RepDB (repdb.co)". El endpoint `GET /api/v1/credits` devuelve ese texto para la pantalla "Acerca de".
- **Prohíbe redistribuir el dataset**, también en versiones modificadas o como API. Por eso no se incluye en el repositorio. `npm run catalog:repdb -- <carpeta>` lo importa desde una copia local hacia la base de datos, y las imágenes van a `data/exercise-images`, que está fuera de git.
- Las imágenes no pueden usarse para entrenar o alimentar modelos generativos.

Trae 708 ejercicios con nombre, descripción, instrucciones y consejos en español. Los consejos se guardan en `instructions.tips`, sin mezclarlos con errores frecuentes ni seguridad.
