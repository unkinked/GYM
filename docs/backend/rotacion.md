# Rotación inteligente y rutina personal

## Rutina personal inicial

`POST /api/v1/routines/templates/personal` (o `npm run import:routine`) crea la plantilla a partir del texto original del usuario, con estos criterios:

- Lunes a domingo según la distribución indicada. El viernes tiene `intensity: light` y RIR objetivo 2. El sábado es `optional` (cardio o movilidad de 20–30 min). El domingo es `rest`.
- Se respetan ejercicios, orden, rangos de series y repeticiones, y alternativas. Por ejemplo, "Press inclinado con barra o mancuernas" queda con la barra como principal y las mancuernas como alternativa. Cada ejercicio guarda su `originalText`.
- Descanso de 180 s en ejercicios pesados (rango de 120–180) y de 90 s en el resto (rango de 60–90). Los rangos completos y el calentamiento de 5–10 min están en `routine.settings`.
- La biserie de antebrazo del martes (curl de muñeca + curl inverso) va en el mismo `supersetGroup`.
- **Farmer walk** se conserva para trazabilidad, pero con `isActive: false`, el motivo indicado y la preferencia `excluded`. En su lugar va el **sostén estático con mancuernas**: mismo formato de 3 × 30–45 s y trabajo de agarre, sin desplazamiento. Sus alternativas son colgarse de la barra y el curl de muñeca inverso. Es una propuesta y se puede editar.

## Algoritmo de rotación (`domain/rotation.ts`)

Es determinista: con la misma rutina, preferencias, `seed`, `variant` y fecha produce el mismo plan. El plan generado se guarda en `rotation_plans`, de modo que al volver a abrir la app se ve el mismo ciclo (`GET /rotations/current`).

1. **Clasificación**: se usa la preferencia del usuario si la hay. Si no, el primer ejercicio de cada sección del día es `fixed` (principal) y los demás son `rotating`.
2. **Candidatos compatibles**: las alternativas declaradas en la rutina, más los ejercicios con el **mismo patrón de movimiento y el mismo músculo principal**. Se descartan:
   - los excluidos,
   - los que necesitan equipamiento no disponible (`availableEquipmentIds`),
   - los que ya están en el día,
   - en días ligeros, el cambio de un ejercicio no-barra por uno con barra o Smith.
3. **Proporción**: cada semana varía `round(totalHuecos × (100 − stablePercent)%)` huecos (70/30 por defecto), elegidos con un barajado determinista entre los elegibles, y como mucho la mitad de los elegibles. Un hueco no repite cambio hasta que hayan rotado los demás, para que las semanas sean distintas (con 0 % estable no se aplica ninguno de los dos límites). El resto se mantiene.
4. **Volumen**: el número de series se conserva. Un hueco `combinable` reparte sus series originales entre dos ejercicios (4 → 2+2), nunca las suma.
5. **Regenerar**: se cambia `variant` o `seed`. La propuesta anterior sin aplicar se descarta y aplicar una nueva descarta la aplicada antes en ese ciclo.
6. Ciclo de `cycleWeeks` (4 por defecto) con rotación semanal. Ambos valores se configuran en `preferences.rotation`.

## Aplicación a la sesión (2026-12-15)

`POST /workouts/start` con `routineDayId` (`domain/rotation-apply.ts`) busca el plan `applied` de la rutina con `cycleStart <= fecha` más reciente. Usa la **fecha local** del usuario (`preferences.timezone`, por defecto America/Bogota). Semana = `floor(días desde cycleStart / 7) + 1`; fuera de `1..weeks` no hay rotación.

Para cada hueco del día en esa semana:
- `stable`: se registra el ejercicio original.
- `rotated`: se registra el ejercicio del plan.
- `combined`: se registran los dos ejercicios, consecutivos y con el mismo `routineExerciseId` y `supersetGroup`.
- `excluded`: no se programa.

`routineExerciseId` siempre apunta al hueco original. `applyRotation: false` inicia la rutina original (volver al original sólo hoy). Sin plan aplicado o fuera de ciclo, la sesión es la de siempre.

`GET /workouts/{id}/full` marca cada ejercicio que vino del plan con `rotation { week, kind, originalExerciseId, plannedSets, reason }`. Si el usuario lo cambió a mano, la marca desaparece.

El historial, los récords y las estadísticas siguen calculándose por `exerciseId` real: un ejercicio rotado tiene su propio historial y no hereda el del original. Lo comprueba `test/rotation-session.test.ts`, con una sesión offline sincronizada dos veces y unidades kg/lb conservadas.

## Sustitución puntual

`POST /rotations/substitute` recibe `{ exerciseId, reason }`. Los motivos posibles son: aburrimiento, equipo ocupado, ejercicio no deseado, equipo no disponible, molestia y probar algo nuevo.

- Con equipo ocupado o no disponible, se priorizan los candidatos con otro equipamiento.
- Con **molestia** (`discomfort`), la respuesta trae `autoRecommended: false` y una advertencia. La lista sólo muestra ejercicios de patrón similar y no los presenta como seguros desde el punto de vista médico.

## Rotación 2.0 (Release 1)

- **`varietyPercent`** (0–100) en `POST /rotations/generate`: es la alternativa a `stablePercent` (`stable = 100 − variety`). Se guarda en `config.varietyPercent`.
- **Valoraciones** (`exercise-ratings`: `like`, `neutral`, `dislike`): se usa la más reciente de cada ejercicio.
  - Al elegir candidatos, `like` va primero y `dislike` va al final: un ejercicio que no gusta sólo se usa si no hay otra alternativa compatible.
  - El empate se resuelve a favor del ejercicio menos usado en las últimas 12 semanas, y después con la semilla determinista.
- **Ejercicios inactivos** de la rutina (p. ej. Farmer walk): nunca se proponen como sustitutos. Sus huecos quedan como `kind:'excluded'`.
- **Semanas:**
  - `POST /rotations/{id}/weeks/{week}/lock` `{ locked }` bloquea o desbloquea una semana (`lockedWeeks`).
  - `POST /rotations/{id}/weeks/{week}/regenerate` regenera **sólo** esa semana, si no está bloqueada, y registra la variante en `plan.regenerated`. Las demás semanas no cambian.
- **Uso:** `GET /rotations/usage` devuelve, por ejercicio, las veces usado, la última vez y la valoración vigente.
- **Sustitución puntual** (`POST /rotations/substitute`, con los motivos `equipment_busy`, `equipment_unavailable`, `boredom`, `unwanted`, `discomfort` y `try_new`): también aplica valoraciones y uso.
- **Garantías comprobadas en las pruebas** (`test/release1.test.ts`, `test/routines-rotation.test.ts`):
  - La rutina original no se modifica.
  - Las series se conservan al combinar variantes.
  - Farmer walk sigue excluido.
  - Un plan regenerado con la misma semilla es idéntico.
