# RC6 · TRUE Coach · Contrato de integración (backend y shared)

Fecha: 21 de diciembre de 2026. Autor: Claude (backend y shared). Integración en la app y Android: Codex.

Este documento describe lo que el servidor y la lógica compartida ofrecen al frontend. **Nada de esto modifica datos por sí solo**: todas las sugerencias llevan `requiresAcceptance: true` y `autoApply: false`, y las propuestas de la IA solo se aplican si la app las confirma con el usuario.

No se reinició el servidor real, no se modificó `backend/.env` y no se tocó la base personal. Las pruebas usan SQLite en memoria y carpetas temporales.

---

## 1. Lógica pura compartida (`shared/logic/progression.ts`)

La app puede usarla **sin conexión** importando `@shared/logic/progression`. El servidor usa exactamente las mismas funciones. `suggestProgression` (reglas v1) **no cambia**: las funciones nuevas la envuelven con salvaguardas adicionales (`COACH_RULES_VERSION = 2`).

### 1.1 Cambios en `ProgressionSet` (compatibles)

| Campo | Tipo | Significado |
|---|---|---|
| `id?` | `string \| null` | Identificador de la serie. Si llega dos veces (sincronización repetida), cuenta una sola vez. |
| `effortSource?` | `'user' \| 'prefilled' \| 'imported' \| null` | Origen del RIR/RPE. **`'prefilled'` no cuenta como esfuerzo observado.** Si falta, se considera introducido por el usuario (compatibilidad con datos anteriores). |

La app debe enviar `effortSource: 'prefilled'` cuando el RIR venga copiado de otra serie y el usuario no lo haya confirmado. Desde RC6, la app no precarga el RIR en series nuevas. Así una sugerencia de subida nunca se apoya en un número que el usuario no escribió.

### 1.2 `planNextSession(input: CoachSessionInput): CoachSessionPlan`

Calcula el **inicio de la próxima sesión equivalente**: mismo ejercicio, misma máquina y misma clase de intensidad (los días ligeros solo se comparan con días ligeros).

Entrada: es `ProgressionInput`, igual que en v1, con tres campos opcionales más:

```ts
recentLoad?: RecentMuscleLoad[] | null;  // salida de recentLoad() en frontend/src/services/recentTraining.ts
primaryMuscleSlug?: string | null;        // músculo principal del ejercicio (para cruzar con recentLoad)
maxJumpPercent?: number;                  // por defecto 10 (%); tolerancia de 0,1 puntos por redondeo kg↔lb
```

Salvaguardas sobre v1, en este orden:

1. **Duplicados.** Se descartan las sesiones con el mismo `workoutId` y las series con el mismo `id`. Se añade el código `DUPLICATES_IGNORED`. Sin esto, una sesión sincronizada dos veces contaba como la segunda confirmación del modo conservador.
2. **Esfuerzo fiable.** Si v1 sugiere `INCREASE_WEIGHT` pero no todas las series evaluadas tienen RIR o RPE introducido por el usuario, el resultado pasa a `MAINTAIN_WEIGHT`. La subida queda como `option` y se añade `NO_RELIABLE_EFFORT` con incertidumbre `high`.
3. **Salto de carga.** Si el siguiente valor disponible supera `maxJumpPercent` respecto a la carga actual (comparando en kg), el resultado pasa a `INCREASE_REPS` con repeticiones objetivo `repsMax + 1`. La subida queda como `option` y se añade `LOAD_JUMP_LARGE`.
4. **Carga reciente estimada.** Es solo contexto y se trata de forma separada de la fatiga declarada:
   - Nunca provoca una subida ni la bloquea. El nivel `Alta` añade `RECENT_LOAD_HIGH`, un texto que indica que es un indicador aproximado y no una medición, y más incertidumbre.
   - Los demás niveles añaden `RECENT_LOAD_CONTEXT`.
   - La **fatiga declarada** del registro de recuperación sí bloquea la subida (umbral de las preferencias), como en v1.
5. **Unidades.** Las comparaciones se hacen en kg y los valores sugeridos se dan en la unidad de la escala real. Si la sesión anterior usó otra unidad, o mezcló kg y lb, se añade `MIXED_UNITS`. Los valores originales (`current.weightValue` y `weightUnit`) se conservan tal cual.

Salida (`CoachSessionPlan`), con los campos más relevantes para la interfaz:

```jsonc
{
  "kind": "next_session", "rulesVersion": 2,
  "outcome": "MAINTAIN_WEIGHT",                 // ProgressionOutcome
  "current":   { "weightValue": 60, "weightUnit": "kg", "weightKg": 60, "repsBySet": [12, 12, 12] },
  "suggested": { "weightValue": 60, "weightUnit": "kg", "weightKg": 60, "repsTarget": 12 },
  "option":    { "outcome": "INCREASE_WEIGHT", "weightValue": 62.5, "weightUnit": "kg", "weightKg": 62.5 },
  "codes": ["TOP_OF_RANGE", "SINGLE_SESSION", "NO_RELIABLE_EFFORT"],
  "reasons": ["Completaste 3 serie(s) en el máximo del rango…", "Sin RIR/RPE registrado en las series: no se sugiere subir carga…"],
  "uncertainty": "high",
  "uncertaintyReasons": ["Sin esfuerzo observado fiable.", "Sólo hay una sesión equivalente para comparar."],
  "effort": {
    "observed": { "rir": null, "rpe": null, "source": "none", "setsEvaluated": 3, "setsWithEffort": 0, "reliable": false },
    "target":   { "rir": 2 }                    // objetivo de la rutina, separado de lo observado
  },
  "context": { "declaredFatigue": null, "recentLoad": null },  // null = no registrado (nunca 0)
  "basedOnWorkoutIds": ["…"],
  "base": { /* ProgressionSuggestion v1 sin modificar, para trazabilidad */ },
  "requiresAcceptance": true, "autoApply": false
}
```

### 1.3 `suggestNextSet(input: NextSetInput): NextSetSuggestion`

Sugiere la **próxima serie** dentro del entrenamiento en curso.

Entrada:
- `todaySets`: las series de hoy en este ejercicio, en orden.
- `plannedLoad`: opcional, la carga de un plan de sesión ya aceptado.
- `discomfortNow`: molestias declaradas en este ejercicio.
- `scale`, `target`, `currentFatigue`, `prefs` y `maxJumpPercent`, como en la sugerencia de sesión.

Acciones posibles (`action`):

| Acción | Cuándo |
|---|---|
| `REPEAT` | Por defecto: mantener la carga. Las repeticiones objetivo se ajustan al rango. |
| `REDUCE_LOAD` | Intento fallido, o repeticiones por debajo del mínimo al límite del esfuerzo (RIR 0 o RPE 10) o con 3 o más repeticiones de déficit. Se sugiere el **valor disponible inmediatamente inferior** de la escala, en su unidad. |
| `TARGET_REACHED` | Ya se completaron las series objetivo. |
| `NO_RECOMMENDATION` | Sugerencias desactivadas, carga no medible, molestias declaradas, o primera serie sin carga prevista. |

Durante la sesión **nunca se sugiere subir**. Subir aparece solo como `option`, y únicamente si la última serie superó el rango **y** tiene RIR introducido por el usuario al menos 2 puntos por encima del objetivo. Sin RIR fiable no hay opción de subida.

### 1.4 Códigos de regla (`CoachCode`) y explicación local

`COACH_CODES` es la lista cerrada de códigos. Se pueden añadir nuevos, pero nunca cambiar el significado de uno existente. `COACH_CODE_TEXT[code]` da una frase fija en español y `localExplanation(codes)` las encadena. Esa es la explicación **sin IA**, que siempre está disponible y también sin conexión.

Códigos: `DISABLED`, `UNMEASURABLE_LOAD`, `NO_EQUIVALENT_SESSIONS`, `NO_TARGET_RANGE`, `DISCOMFORT_REPORTED`, `FAILED_ATTEMPT`, `BELOW_MIN_REPEATED`, `BELOW_MIN`, `WITHIN_RANGE`, `TOP_OF_RANGE`, `ABOVE_RANGE`, `NO_RELIABLE_EFFORT`, `EFFORT_NEAR_LIMIT`, `EFFORT_ABOVE_TARGET`, `HIGH_DECLARED_FATIGUE`, `RECENT_LOAD_HIGH`, `RECENT_LOAD_CONTEXT`, `LIGHT_DAY`, `CUT_MAINTAIN`, `CONSERVATIVE_CONFIRM`, `SCALE_MAX`, `NO_SCALE`, `LOAD_JUMP_LARGE`, `BODYWEIGHT`, `DUPLICATES_IGNORED`, `MIXED_UNITS`, `NO_SETS_TODAY`, `TARGET_SETS_DONE` y `SINGLE_SESSION`.

Molestias: no hay diagnóstico. El texto recomienda detenerse si el dolor aumenta y consultar a un profesional de la salud si persiste.

---

## 2. Rutas del servidor (`/api/v1/coach/…`)

Todas exigen el token de la app con el mismo mecanismo de autenticación que el resto de `/api/v1`; sin token responden 401. No hay rutas del coach en el panel `/server`, y el puerto 3000 sigue siendo privado. Los cuerpos son **estrictos**: un campo desconocido, por ejemplo `notes`, devuelve 400.

| Método y ruta | Uso |
|---|---|
| `POST /coach/next-session` | `{ routineDayId }` devuelve la lista del día. `{ exerciseId, routineExerciseId?, machineId?, intensity? }` devuelve un objeto. Opcionales: `recentLoad` (máximo 80, `hours` entre 0 y 72) y `maxJumpPercent`. El servidor completa el contexto con el historial real, la escala, la etapa, la fatiga declarada de hoy y las preferencias. |
| `POST /coach/next-set` | `{ workoutExerciseId }` lee las series del entrenamiento en curso ya sincronizado. También admite `{ exerciseId, todaySets }` cuando la app va por delante sin conexión; `todaySets` tiene prioridad. Opcionales: `plannedLoad`, `discomfortNow` y `maxJumpPercent`. |
| `GET /coach/ai/status` | `{ enabled, configured, consent, consentAt, available, provider, model, limits { perMinute, perDay, usedToday, timeoutMs }, cooldownUntil, sends[], neverSends[] }`. **Nunca incluye la clave.** |
| `PUT /coach/ai/consent` | `{ consent: boolean }`. Revocable. Se guarda en `SERVER_DATA_DIR/coach-ai.json`, fuera de Git, y se comparte entre las superficies local, LAN y remota. |
| `POST /coach/ai/explain` | Ver §3. Siempre responde 200 con una explicación, de la IA o local. |

Recomendación para la app: trabajar **sin conexión** con las funciones compartidas (§1) y usar las rutas `next-*` solo como comprobación cuando haya conexión, o desde otros clientes. Con los mismos datos, ambos caminos dan el mismo resultado.

---

## 3. IA opcional (Groq)

Implementación: `backend/src/modules/coach-ai.ts`. Su único uso es **explicar reglas ya calculadas** y **proponer ajustes de preferencias**. No calcula cargas ni ejecuta reglas generadas.

### 3.1 Activación (la hace el usuario, en el PC)

La IA solo funciona si se cumplen las tres condiciones:
1. `COACH_AI_ENABLED=true` en `backend/.env`. Por defecto es `false`.
2. `GROQ_API_KEY=…` en `backend/.env`. La clave solo vive en el servidor, nunca en la app ni en Git.
3. El usuario aceptó en la app (`PUT /coach/ai/consent { consent: true }`).

Otras variables, con sus valores por defecto, en `backend/.env.example`:

| Variable | Valor por defecto |
|---|---|
| `COACH_AI_MODEL` | `openai/gpt-oss-20b` (el anterior, `llama-3.1-8b-instant`, fue retirado por Groq el 16-08-2026; si sigue en `.env`, el servidor usa el nuevo) |
| `COACH_AI_TIMEOUT_MS` | 15000 |
| `COACH_AI_PER_MINUTE` | 4 |
| `COACH_AI_PER_DAY` | 40 |

Después de cambiar `.env` hay que reiniciar el servidor.

### 3.2 Petición (estricta)

```json
{
  "kind": "next_session",
  "outcome": "MAINTAIN_WEIGHT",
  "codes": ["TOP_OF_RANGE", "NO_RELIABLE_EFFORT"],
  "uncertainty": "high",
  "allowedChanges": ["minRirForIncrease", "bulkPriority"]
}
```

- `codes`: solo valores de `COACH_CODES`; con cualquier otro valor responde 400.
- `allowedChanges`: solo `minRirForIncrease`, `maxRpeForIncrease`, `reviewAfterSessionsBelowMin`, `fatigueBlockThreshold`, `cutPriority` y `bulkPriority`. `enabled` nunca es una opción.
- No se admiten pesos, notas, identificadores ni ningún otro campo (400).

### 3.3 Qué se envía a Groq (exactamente)

El mensaje solo contiene estos campos:
- `tipo`;
- `resultado`;
- `codigos`, cada uno con su significado fijo;
- `incertidumbre`;
- `opcionesPermitidas`: clave, descripción y valor actual de la preferencia.

**Nunca** se envían historial, pesos, repeticiones, identificadores, notas, molestias, medidas ni datos de recuperación. Una prueba verifica que el mensaje no contiene UUID ni cifras con kg o lb.

### 3.4 Respuesta

```jsonc
{
  "source": "ai",                // o "local"
  "provider": "groq",            // null si es local
  "explanation": "…",            // texto de la IA validado, o la explicación local
  "localExplanation": "…",       // siempre presente
  "proposals": [{
    "key": "minRirForIncrease", "value": 2, "current": 1, "reason": "…",
    "apply": { "method": "PATCH", "path": "/api/v1/preferences", "body": { "progression": { "minRirForIncrease": 2 } } }
  }],
  "requiresConfirmation": true,
  "fallbackReason": null,        // disabled | no_key | no_consent | rate_limited | quota | timeout | invalid_response | provider_error
  "cached": false
}
```

**La app solo ejecuta `apply` después de que el usuario confirme la propuesta concreta.** El servidor nunca la aplica por su cuenta.

### 3.5 Validación y fallos

Cualquiera de estos casos produce la explicación local, sin error para el usuario:
- La respuesta no es JSON válido o no trae `explicacion`.
- El texto incluye enlaces, etiquetas HTML o cifras de carga (kg, lb, kilos, libras). La IA no recibió cargas, así que cualquier cifra sería inventada.
- **Cuota agotada (429):** el servidor espera lo que indique `Retry-After` (60 s si no lo indica, como máximo 1 h) sin volver a llamar.
- **Tiempo de espera** agotado, **límite por minuto o por día** alcanzado, clave rechazada (`invalid_key`), modelo no disponible (`model_unavailable`), error de red (`network`) u otro error HTTP. La app muestra el motivo en español y el servidor lo anota en su registro de eventos, sin contenido ni clave.

Una propuesta con una clave no incluida en `allowedChanges`, un valor fuera de rango o un formato incorrecto se descarta sin perder la explicación. Los rangos son los mismos que valida `PATCH /preferences`.

Las propuestas iguales al valor actual o repetidas se descartan. Una petición idéntica dentro de 10 minutos sale de la caché (`cached: true`) y no gasta cuota. Revocar el consentimiento vacía la caché de ese usuario. El registro del servidor no guarda contenido de las peticiones ni de las respuestas.

---

## 4. Carga reciente y recuperación

- **Carga reciente** (`frontend/src/services/recentTraining.ts`): se recibe tal cual (`{ slug, hours, sets, score?, level }`) y queda en `context.recentLoad`. No se convierte en una medición física ni es motivo único de subida. Está separada de la fatiga declarada (`context.declaredFatigue`).
- **`recoveryLogs`:** lo no registrado se guarda como `null`, nunca como 0. Una prueba de sincronización comprueba tres cosas:
  1. Un registro creado solo con `sleepHours` deja `fatigue`, `energy`, `sleepQuality`, `stress`, `discomfort` y `notes` en `null` y `discomfortAreas` en `[]`.
  2. Repetir la misma operación devuelve `duplicate`.
  3. Una actualización parcial posterior con `{ energy }` conserva `sleepHours` y deja el resto en `null`.

  Para borrar un valor, la app debe enviar `null` explícito.

---

## 5. Guía de integración para Codex

1. **Mapear las series** de Dexie a `ProgressionSet`. Incluir `id` y `effortSource` (`'prefilled'` si el RIR se copió y no se confirmó). Excluir las series `suspect` y `rejected` (la lógica ya exige `verificationStatus: 'verified'` para contar una serie como efectiva).
2. **Antes del entrenamiento:**
   - Llamar a `planNextSession` por ejercicio con el historial local, la escala, la etapa, la fatiga declarada de hoy (`null` si no hay registro), `recentLoad` de `loadRecentTraining()` y `primaryMuscleSlug`.
   - Mostrar `suggested` como sugerencia y `option` como alternativa, ambas con aceptación explícita (`progression-decisions`).
   - Mostrar `uncertainty` y `uncertaintyReasons`.
   - Mostrar la carga reciente como «estimación», nunca como «recuperación».
3. **Durante el entrenamiento:** llamar a `suggestNextSet` después de cada serie y pasar `plannedLoad` si el usuario aceptó un plan. Sugerir, nunca rellenar solo.
4. **Explicar:**
   - Mostrar primero `localExplanation(codes)`.
   - Si `GET /coach/ai/status` devuelve `available: true` y hay conexión, ofrecer «Explicar con IA».
   - Pedir el consentimiento una vez, mostrando la lista `sends` y `neverSends`.
5. **Propuestas de la IA:** mostrar cada una como «Cambiar X de A a B: motivo» con los botones Aceptar y Descartar. Solo al aceptar se envía `apply.body` a `PATCH /api/v1/preferences`.
6. **Sin conexión:** todo funciona con la lógica compartida y la explicación local. La IA simplemente no se ofrece.

---

## 6. Pruebas (todas sin red y con SQLite en memoria)

- `backend/test/coach-logic.test.ts` (13): no se sube sin RIR (ausente, parcial o precargado); saltos de carga; kg y lb (100→110 lb no cuenta como salto; historial en kg con escala en lb); duplicados en modo conservador; carga reciente como contexto frente a fatiga declarada; molestias; intento fallido; día ligero; próxima serie (carga prevista, rango, subida solo como opción, bajada al valor inferior, series duplicadas, objetivo cumplido, molestias, carga no medible).
- `backend/test/coach-api.test.ts` (9): rutas y validación estricta; lectura de series del servidor o de la app; autenticación (401); IA desactivada por defecto, sin clave y sin consentimiento; privacidad del mensaje; respuestas inválidas (7 variantes); cuota agotada con espera; tiempo de espera; límite por minuto; caché de duplicados; propuestas que no se aplican solas; `recoveryLogs` sin valores inventados.
- Suite completa del backend: **17 archivos, 110 pruebas aprobadas y 1 omitida** (CSV privados). `tsc` y `build` correctos. El typecheck del frontend también es correcto con los cambios de `shared/`.

## 7. Pendientes

- **Integración en la app (Codex):** pantallas, mapeo de series con `effortSource`, flujo de consentimiento y confirmación de propuestas.
- **Activar Groq (usuario):** crear la clave, verificar el modelo, editar `.env` y reiniciar. No se ha hecho ninguna llamada real a Groq: todo se probó con un proveedor simulado.
- **Fatiga declarada del día:** el servidor busca el registro por la fecha **UTC** (`todayIso`), heredado de v1. Entre las 19:00 y las 24:00 de Bogotá puede no encontrar el registro de hoy. Corregirlo con la zona horaria del usuario, como en la rotación, es un cambio pequeño que conviene hacer junto con la integración.
- **Umbral de salto:** `maxJumpPercent` está fijo en 10 % por defecto. Se puede convertir en preferencia del usuario si la app lo necesita (requiere ampliar `ProgressionPreferences`).

## Configurador Windows para la instalación personal

Ejecutar server-tools/TrueGym-Groq.cmd con la cuenta de Windows que inicia el servidor. Esta vía sustituye la edición manual de backend/.env. Consulta el catálogo de Groq sin datos del usuario, exige openai/gpt-oss-20b, protege la clave con DPAPI fuera del repositorio y reinicia el servidor solo si se guardó. Start-TrueGym.ps1 inyecta la clave en el entorno del proceso, habilita el proveedor y selecciona el modelo. Si ya hay una clave en el entorno del proceso, esta tiene prioridad. No combinar ambas vías.
En la RC6, modo Enfoque → Preguntar al entrenador → Consultar disponibilidad de Groq. Activar el permiso solo si se desea. El botón de explicación hace la consulta individual. Retirar permiso desactiva consultas para el usuario, sin borrar la credencial de Windows. Para invalidarla completamente revocarla en la consola de Groq.
Referencias [modelos](https://console.groq.com/docs/models), [límites](https://console.groq.com/docs/rate-limits), [claves](https://console.groq.com/keys).

## RC6.5 · Peso por serie y preguntas abiertas
`POST /coach/ai/load` y `POST /coach/ai/chat` necesitan el permiso `training`. Se envían a Groq: ejercicio, pesos, repeticiones, RIR, fatiga del día, y en el chat también peso corporal, grasa, altura, sexo, objetivo, etapa y lo que la persona escribe. No se envían nombre, notas, fotos ni molestias registradas. Si Groq falla o no hay permiso, el teléfono recomienda con `planLoad`. El chat no se guarda. Límites por defecto: 10 por minuto y 200 al día (`COACH_AI_PER_MINUTE`, `COACH_AI_PER_DAY`).
