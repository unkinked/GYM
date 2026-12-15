# TRUE Gym · Informe Post-RC3 (Android Seguro + Avatar 3D + 3 Pilotos)

Fecha: 15 de diciembre de 2026  
Responsable: Antigravity (Frontend, Android y Pipeline del Avatar 3D)  
Referencia de orden: `ANTIGRAVITY.md`, `AGENTS.md`, `shared/RC3_CONTRACT.md`, `shared/AVATAR_MEDIA_CONTRACT.md`, `docs/backend/AVATAR_PILOTS_REVIEW.md`

---

## 1. Decisiones confirmadas por el usuario

1. **Estado de instalación en Android:** El usuario confirmó que todavía **no ha instalado ninguna APK** de TRUE Gym en su teléfono físico → instalación limpia disponible; se conserva `com.truegym.app`, se conservan todas las APK previas como respaldo y la firma de distribución definitiva queda lista para generarse fuera del repositorio antes de la primera instalación real.
2. **Instalación de software pesado:** El usuario autorizó explícitamente la instalación de **Blender 4.2.9 LTS** (portátil en `%LOCALAPPDATA%\TrueGymTools\blender-4.2.9\`) y la extensión oficial **MPFB2** (`Build 20261010`, assets bajo **CC0 1.0 Universal**).
3. **Política de contenido multimedia:** Cero vídeos de personas reales. Todas las demostraciones nuevas pertenecen al avatar atlético 3D único de TRUE Gym. `Farmer Walk` continúa excluido de la programación activa.

---

## 2. Entregable 1 — Seguridad Android, CA local por QR y APK `1.0-RC4` (`versionCode 5`)

### 2.1 Confianza TLS de la CA local y almacenamiento seguro de tokens

- **Plugin nativo Android:** `frontend/android/app/src/main/java/com/truegym/app/TrueGymSecurityPlugin.java` (registrado en `MainActivity.java`).
  - **Android Keystore (`AndroidKeyStore`, AES-256-GCM):** cifra `accessToken`, `refreshToken` y secretos de sesión en hardware/sistema (sin dependencias Maven externas, API 23+).
  - **`pinCaAndVerify`:** descarga `GET {baseUrl}/server/ca.pem` por HTTPS, calcula la huella SHA-256 DER con dos puntos y exige coincidencia exacta con `tls.caSha256` del QR antes de enviar cualquier credencial. Valida cadena CA → certificado hoja, vigencia temporal y coincidencia SAN (IP/hostname). Si no coincide, rechaza con `TLS_PIN_MISMATCH` / `TLS_CERT_REJECTED`.
  - **`pinnedFetch`:** ejecuta peticiones HTTPS con un `SSLContext` y `TrustManagerFactory` dedicados exclusivamente a la CA anclada para ese origen + `HostnameVerifier` estricto por SAN. **Nunca desactiva la verificación TLS global** ni transmite tokens por HTTP.
- **Puente TypeScript y servicios actualizados:**
  - `frontend/src/services/nativeSecurity.ts` (`computePemCertSha256Colon`, `assertSecureTransportForCredentials`, `nativeSecurity`).
  - `frontend/src/services/storageService.ts` (persistencia de tokens en Keystore en Android nativo + registro `PinnedServerRecord`).
  - `frontend/src/services/qrPairing.ts` (rechaza URLs HTTP en Android nativo, valida formato v1 y caducidad de QR).
  - `frontend/src/services/apiClient.ts` (`probeServerInfo` ancla la CA antes de autenticar, enruta HTTPS por `pinnedFetch`, bloquea envío de credenciales por HTTP en Android nativo, añade `createMediaDownloadPlan` con `assetTypes`).
  - `frontend/src/screens/OnboardingScreen.tsx` y `frontend/src/screens/SettingsSyncScreen.tsx` (flujo QR HTTPS + indicador de CA verificada).

### 2.2 Compilación y verificación de las APK (`versionCode 5` y `versionCode 6`)

- **APK más reciente (con rotación semanal real aplicada en sesión):** `frontend/TRUE-Gym-1.0-RC5-debug.apk`
  - `package`: `com.truegym.app`
  - `versionCode`: `6`
  - `versionName`: `1.0-RC5`
  - `compileSdkVersion` / `targetSdkVersion`: `35`
  - Tamaño: **26,798,219 bytes (25.56 MB)**
  - Certificado firmante (debug): `4a40c1469331a3d5f016039def95b544891451546c98f350ae9c1b8167356d69` (`apksigner` OK)
- **APK previas conservadas sin sobrescribir:** `TRUE-Gym-1.0-RC1-debug.apk` (25.80 MB), `TRUE-Gym-1.0-RC2-debug.apk` (26.54 MB), `TRUE-Gym-1.0-RC3-debug.apk` (27.08 MB), `TRUE-Gym-1.0-RC4-debug.apk` (25.55 MB, `versionCode 5`).
- **Firma de distribución definitiva (release — pendiente de decisión del usuario):** Antes de la primera instalación en el teléfono físico personal, ejecutar `frontend/scripts/setup-release-signing.ps1` (guarda el keystore fuera de Git) y `frontend/scripts/build-release-apk.ps1` para conservar una ruta de actualización sin desinstalar nunca la app.

---

## 3. Entregable 2 — Conciliación 31 vs 36, Avatar 3D y Paquete de 3 Pilotos

### 3.1 Conciliación matemática 31 (servidor) vs 36 (RC3 Android)

Documentada en detalle en `docs/frontend/RC3_VIDEO_COVERAGE.md`:

- **Servidor (`shared/RC3_MEDIA_COVERAGE.json`):** **31** ejercicios `principal` activos únicos (37 entradas semanales − 5 repeticiones entre días − 1 `Farmer Walk` excluido), además de 5 `variante`, 21 `sustitucion` y 38 movimientos de movilidad (101 recursos totales en inventario).
- **Lista RC3 anterior de Android (36):** mezclaba **7 variantes/sustituciones** (`press-banca-mancuernas`, `peck-deck`, `press-militar-barra`, `elevaciones-laterales-polea`, `posterior-maquina`, `sentadilla-smith`, `remo-maquina`) y omitía **2 principales del servidor** (`sosten-estatico-mancuernas` y `caminata`): `31 + 7 − 2 = 36`.
- **Corrección de UUIDs en `frontend/src/persistence/seedData.ts` y `frontend/src/data/mediaManifest.ts`:** se sustituyeron los 5 UUID provisionales (`30000000-...`) por los UUID reales del catálogo compartido (`pressFrances`, `extensionTricepsCabeza`, `curlMuneca`, `curlInverso`, `curlFemoral`), se alineó `caminata` y se incorporó `sostenEstaticoMancuernas`. `ROUTINE_MEDIA_COVERAGE` ahora distingue explícitamente `principal` (31), `variante` y `sustitucion`.

### 3.2 Pipeline reproducible del Avatar 3D y correcciones tras `AVATAR_PILOTS_REVIEW.md` (1.ª y 2.ª revisión)

- **Scripts reproducibles en Git (sin binarios pesados):**
  - `frontend/avatar-pipeline/build_avatar_pilots.py`
  - `frontend/avatar-pipeline/run-pilots.ps1`
  - `frontend/avatar-pipeline/.gitignore` (excluye `out/`, `*.mp4`, `*.glb`, `*.blend`)
- **Identidad visual aplicada:** avatar masculino atlético adulto grafito (`#3A3D40`), pantalón deportivo corto oscuro (`#14181C`), estudio oscuro (`#080A0C`), músculo principal verde lima (`#C4FF43`), secundarios verde oscuro (`#3F6B16`), iluminación de 3 puntos en Blender Eevee Next (AgX).
- **Correcciones de la 1.ª revisión (`docs/backend/AVATAR_PILOTS_REVIEW.md` §1–§5):**
  1. **Ajuste exacto del rig MPFB2 (`detailed_helpers=True` + `TargetService.bake_targets`):** los 53 huesos del rig `game_engine` (incluidos dedos y muñecas) encajan a `<1.7 cm` de cada articulación real y se eliminaron los 31 morph targets sin uso, reduciendo `avatars/athlete-v1.glb` de **10.06 MB a 215.3 KB (47× más ligero)** con compresión Draco (`extra.compression: "draco"` declarado).
  2. **Agarre real con puños cerrados y barra sobre el trapecio:** puños cerrados alrededor de mancuernas y barra olímpica; en `sentadilla-barra` la barra reposa limpia detrás del cuello sobre la superficie dorsal (`back_nrm * 0.122`) con pies fijos en el suelo (`Z = 0`).
  3. **Máscaras musculares y pantalón 100 % suaves por píxel:** shader procedural evaluado sobre el atributo interpolado `rest_pos` (cero bordes dentados por polígono).
  4. **Plan de descarga `assetTypes: ["rendered_video", "thumbnail"]`:** `frontend/src/services/mediaService.ts` solicita solo vídeos prerenderizados y miniaturas mientras no exista visor 3D GLB en el APK.
- **Correcciones de la 2.ª revisión (`docs/backend/AVATAR_PILOTS_REVIEW.md` §6 — corrección obligatoria del curl y ajustes menores):**
  1. **Causa real del fallo en `curl-mancuernas` (doble origen verificado en Blender):**
     - **Deriva de polo IK:** en `animate_dumbbell_curl`, `solve_two_bone_ik_world` usaba el vector polo `(sx * 0.28, +0.95, -0.10)` (hacia atrás y hacia afuera, no hacia abajo `-Z`). Al subir la muñeca (`u = 1`), el solver abdujo ambos codos hasta `X = ±0.391 m` y `Z = 1.275 m` (~47° de elevación lateral); desde la cámara ¾, el brazo derecho (`-X`) se proyectaba extendido hacia delante a altura del hombro y el izquierdo cruzaba por delante del pecho.
     - **Inclinación diagonal de las mancuernas en `lock_dumbbell_to_fist`:** el mango se alineaba con el vector de nudillos `pinky_01 - index_01`, que por la anatomía del metacarpo en MPFB2 tiene una pendiente natural de ~35° respecto al eje transversal de la palma, inclinando cada mancuerna en diagonal.
  2. **Solución aplicada en `curl-mancuernas` y `lock_dumbbell_to_fist`:**
     - Sustitución del IK por **cinemática directa 100 % simétrica** en ambos lados (`l` y `r`): húmeros fijados junto al torso (`upperarm_dir = (±0.13, -0.02 - 0.11*u, -0.988)`, avance fisiológico ≤7°, cero abducción lateral), flexión pura de antebrazos en plano sagital (`14° → 132°`) con ligero despeje lateral (`±0.05`) para no cruzar la línea media, y supinación progresiva (`palm_supinated = (0, -cos(flex), sin(flex))` perpendicular al antebrazo en `Y-Z`).
     - Alineación del eje del mango en `lock_dumbbell_to_fist` al eje transversal ortogonal de la palma (`hand_mat.col[0]`), dejando las mancuernas estrictamente horizontales (`0°` de inclinación) frente a los hombros en el pico de contracción.
     - Exportación y verificación visual de **5 fotogramas de una repetición completa** (`0 %`, `25 %`, `50 %`, `75 %`, `100 %`) en `previews/curl-mancuernas--{00,25,50,75,100}.png` (copiados a `docs/frontend/screenshots-post-rc3/`).
  3. **Ajustes menores aplicados de forma coherente a los 3 pilotos:**
     - `press-inclinado-mancuernas`: manos separadas hacia afuera y descendiendo sobre el pectoral superior (`hand_x = 0.28 + 0.17*u`, `hand_y = chest_mid_y - 0.30 - 0.04*u`, `hand_z = chest_mid_z + 0.44 - 0.34*u`) con mancuernas horizontales para despejar completamente el rostro en vista ¾, conservando agarre, banco y máscaras intactos.
     - **Reducción de grano de sombras Eevee Next:** `taa_render_samples = 16`, `shadow_ray_count = 2`, `shadow_step_count = 8`, y sombras proyectadas solo desde `KeyLight` (`size = 1.2`, `shadow_filter_radius = 1.8`, sin sombras en `FillLight` ni `RimLight`). Eliminó el ruido en torso y muslos y redujo el tamaño H.264 de los tres MP4 entre un **15 % y un 38 %**.
     - Se regeneraron los **3 pilotos** con `run-pilots.ps1 -Pilot all` para mantener coherencia visual completa.
- **Pendiente anotado para futuro visor 3D (NO bloquea los MP4 actuales):** `avatars/athlete-v1.glb` exporta un único material (`TRUEGym_Athlete_Mat`) porque las máscaras musculares se evalúan mediante un shader procedural de Blender que glTF no exporta. Cuando la app incorpore un visor 3D GLB, habrá que hornear dichas máscaras en textura UV o atributos de color por vértice.

### 3.3 Métricas reales del paquete `avatar-pilots-2026-12-15` (regenerado con 16 TAA samples y sombras limpias, 720×720, 30 fps, 5.0 s, 2 reps en bucle, sin audio)

Ruta local del paquete (fuera de Git): `frontend/avatar-pipeline/out/avatar-pilots-2026-12-15/`

| Recurso | Tipo | Formato | Tiempo render MP4 | Tamaño actual (vs anterior 8 samples) |
|---|---|---|---:|---:|
| `skeleton/truegym-rig-v1` | `skeleton` | GLB (53 huesos) | — | 16,396 B (16.0 KB) |
| `avatar/athlete-v1` | `avatar` | GLB (Draco) | — | 215,300 B (210.3 KB) |
| 5 equipos propios sin marca (`dumbbell`, `incline-bench`, `barbell-olympic`, `plate-20kg`, `squat-rack`) | `equipment` | GLB | — | 79,488 B total (77.6 KB) |
| `press-inclinado-mancuernas` | `animation` + `rendered_video` + `thumbnail` | GLB / MP4 H.264 / WebP | 373.5 s (6m 14s) | 70.1 KB GLB · **256.4 KB MP4** (antes 319.2 KB) · 17.2 KB WebP |
| `curl-mancuernas` | `animation` + `rendered_video` + `thumbnail` | GLB / MP4 H.264 / WebP | 379.2 s (6m 19s) | 69.7 KB GLB · **320.7 KB MP4** (antes 379.4 KB) · 15.2 KB WebP |
| `sentadilla-barra` | `animation` + `rendered_video` + `thumbnail` | GLB / MP4 H.264 / WebP | 373.5 s (6m 14s) | 95.7 KB GLB · **344.3 KB MP4** (antes 553.1 KB) · 20.8 KB WebP |

- **Total de los 3 MP4:** **921.4 KB (< 1 MB)**.
- **Proyección realista de lote (31 ejercicios activos en ángulo ¾, solo MP4, 16 samples limpios):** ~3.2 horas de render en este PC (Intel UHD 630) y **~9.5–11 MB totales** en el teléfono.
- **Validación automática con backend (solo lectura, base en memoria, sin tocar `backend/data/true-gym.db`):**
  - Comando: `npm run media:validate -- "C:\Users\Aprendiz Programador\Documents\TRUE\frontend\avatar-pipeline\out\avatar-pilots-2026-12-15"`
  - Resultado: **exit 0**, **`errors: []`**, **`assets: 13`**, **`registered: 13`**, **`manifestItems: 13`**, **`unavailableDependencies: 0`**, únicos avisos: los 3 avisos informativos esperados de `faststart` (que `mp4-faststart.ts` reordena al importar sin recodificar).
  - Pesos de plan validados por `media:validate`:
    - `press-inclinado-mancuernas`: solo vídeo **256,378 B** · completo 3D **576,154 B**
    - `curl-mancuernas`: solo vídeo **320,743 B** · completo 3D **630,303 B**
    - `sentadilla-barra`: solo vídeo **344,285 B** · completo 3D **733,177 B**
- **Estado de publicación y revisión:** Todos los clips mantienen `extra.needsVisualReview: true` y **NO se han importado ni publicado** en el servidor real ni se declaran como técnica certificada. Quedan a la espera de la nueva revisión de Claude y la aprobación del usuario en `http://localhost:3000/server`.

---

## 4. Entregable 3 — Rotación semanal real aplicada al entrenamiento

### 4.1 Cambios implementados en `frontend/`

1. **Motor determinista local idéntico al servidor (`frontend/src/utils/rotationEngine.ts`):**
   - PRNG Mulberry32 (`seededRandom`), fecha local del usuario (`localDate` con `preferences.timezone`, defecto `America/Bogota`) y cálculo de semana `cycleWeek = floor(días / 7) + 1` acotado a `1..weeks`.
   - Candidatos compatibles: alternativas declaradas + tabla `exercise_substitutions` + ejercicios activos del catálogo con el **mismo patrón de movimiento y mismo músculo principal** (ordenados determinísticamente).
   - Exclusiones: ejercicios inactivos de la rutina (p. ej. `Farmer Walk`), ejercicios con preferencia `excluded`, ejercicios sin equipamiento disponible, ejercicios ya presentes en el mismo día, y en días ligeros (`intensity === 'light'`, viernes) impide cambiar un ejercicio sin barra por uno `barbell` o `smith`.
   - Ranking de candidatos: valoración `like` primero, `dislike` al final (sólo si no hay otra alternativa), empate a favor del menos usado en el ciclo actual y en las últimas 12 semanas (84 días), y desempate final por semilla determinista.
   - Proporción garantizada: `round(totalHuecos × (100 − stablePercent) / 100)` elegidos con barajado determinista Fisher-Yates (sustituye el dado independiente por hueco anterior).
   - Principales (primer ejercicio activo de cada sección), `fixed` y `favorite` nunca rotan.
   - `combined` reparte las series originales (`4 → 2 + 2`, `3 → 2 + 1`), sin sumar nunca series.
2. **Aplicación real al iniciar la sesión (`frontend/src/repositories/workoutRepo.ts`):**
   - `workoutRepo.startWorkout` consulta el plan `status === 'applied'` vigente para la fecha local del usuario (también 100 % offline desde Dexie/SQLite).
   - Aplica `stable`, `rotated`, `combined` (dos `workout_exercises` consecutivos con el mismo `routineExerciseId` y `supersetGroup` repartiendo las series del plan) y omite `excluded` (`Farmer Walk`).
   - Guarda siempre `routineExerciseId = id del hueco original` y `exerciseId = ejercicio real ejecutado` (sin cambiar el contrato ni persistir campos transitorios en sync).
   - El historial, pesos sugeridos y récords se calculan por `exerciseId` real (un ejercicio rotado nunca hereda el peso/historial del original), el viernes ligero sigue comparando sesiones equivalentes y se preservan `kg`/`lb`, peso por mano y carga total de barra.
   - `workoutRepo.getWorkoutFull` enriquece transitoriamente con `rotation { planId, week, kind, originalExerciseId, plannedSets, reason }` (idéntico a `backend/src/domain/services.ts`); al volver al original o cambiar manualmente, la marca desaparece.
3. **Endpoints del servidor + caché offline y protección de conflictos (`apiClient.ts`, `rotationRepo.ts`, `syncEngine.ts`):**
   - Integrados los 7 endpoints: `POST /rotations/generate`, `POST /rotations/:id/apply`, `POST /rotations/:id/weeks/:week/lock`, `POST /rotations/:id/weeks/:week/regenerate`, `GET /rotations/current`, `GET /rotations/usage` y `POST /rotations/substitute`, guardando siempre el resultado localmente para operar sin conexión.
   - En `syncEngine.ts`: un plan local aplicado nunca duplica ni sobrescribe silenciosamente un plan aplicado del servidor para el mismo `(routineId, cycleStart)`; registra un conflicto explícito en `syncConflicts` (`entity: 'rotation-plans'`) y `RotationScreen.tsx` permite al usuario decidir («Usar plan del PC» vs «Mantener local»).
4. **UI de entrenamiento y rotación (`WorkoutScreen.tsx`, `RotationScreen.tsx`):**
   - En `WorkoutScreen.tsx` (Modo Enfoque y Modo Lista): etiqueta discreta **«Rotación semana N · sustituye a X»** (o combinado) y botón **«Volver al original»** sólo para esa sesión (restaura el historial propio del original sin alterar el plan). `ExerciseSwapSheet` («Cambiar») sigue funcionando encima del ejercicio rotado.
   - En `RotationScreen.tsx`: bloqueo/desbloqueo por semana (`Bloquear sem N`), regeneración individual (`Regenerar sem N`) respetando semanas bloqueadas y visualización de reparto combinado (`A (2) + B (2)`).

### 4.2 Paridad con el servidor (`backend/src/domain/rotation.ts` y `rotation-apply.ts`)

- **Reglas 100 % idénticas:** PRNG Mulberry32, cálculo de fecha local y semana del ciclo (`America/Bogota`), clasificación principal/fijo/favorito/rotativo/combinable/excluido, proporción exacta `round(total × (100 − stablePercent)/100)`, reparto de series en `combined`, exclusión de inactivos y duplicados del día, restricción de barra/Smith en viernes ligero, ordenación `like` > menos usado (12 sem) > semilla y `dislike` solo como último recurso, bloqueo/regeneración por semana y aplicación a `workout_exercises`.
- **Única diferencia menor documentada (a favor de la orden 2.2):** `compatibleCandidates` en el cliente amplía el pool base incorporando automáticamente todos los ejercicios activos del catálogo que comparten el mismo `movementPattern` y `primaryMuscleId` (ordenados por `id`), además de `alternatives` y `exercise_substitutions` (el servidor actual construye el pool desde `declaredAlternatives + substitutions` y valida patrón/músculo sobre ese pool). Si se desea que el servidor también incluya automáticamente todo el catálogo del mismo patrón+músculo sin tabla de sustituciones explícita, Claude puede añadir ese mismo filtro en `backend/src/domain/rotation.ts`.

### 4.3 Capturas de la rotación en pantalla (`docs/frontend/screenshots-post-rc3/`)

- `10-rotation-plan-390x844.png`: `RotationScreen` con ciclo aplicado, botones `Bloquear sem 1` / `Regenerar sem 1` y previsualización de alternativas.
- `11-workout-rotated-360x800.png` y `12-workout-rotated-430x932.png`: `WorkoutScreen` con un ejercicio rotado (`Curl predicador`), etiqueta **«Rotación semana 1 · sustituye a Curl con mancuernas»** y botón **«Volver al original»**, inspeccionado sin cortes ni solapamientos en 360×800 y 430×932.

---

## 5. Cobertura real y honesta (sin inflar cifras)

| Categoría | Publicados en servidor | Producidos en paquete piloto (pendiente importación y aprobación) | Solo ilustración / multifase WebP | Pendientes de animación continua |
|---|---:|---:|---:|---:|
| **Ejercicios principales activos (31)** | **0 / 31 (0 %)** | **3 / 31** (`press-inclinado-mancuernas`, `curl-mancuernas`, `sentadilla-barra`) | 5 | 28 / 31 (31 sin publicar aún) |
| **Variantes y sustituciones (26)** | **0 / 26 (0 %)** | 0 | 0 | 26 / 26 |
| **Movilidad: calentamientos y estiramientos (38)** | **0 / 38 (0 %)** | 0 | 10 | 38 / 38 |
| **Excluidos** | — | — | — | `Farmer Walk` (excluido por decisión del usuario) |

---

## 6. Pruebas automatizadas vs Validación física en Android

### 6.1 Verificaciones automatizadas ejecutadas hoy (15 de diciembre de 2026)

| Suite / Comando | Resultado | Notas |
|---|---|---|
| `npm run typecheck --prefix frontend` | **OK (0 errores)** | TypeScript estricto |
| `npm test --prefix frontend` | **12/12 archivos · 44/44 pruebas aprobadas** | Incluye `rotation-weekly.test.ts` (6 pruebas: plan aplicado en sesión + aislamiento de historial, `combined` 4→2+2, `excluded` omitido, fecha local Bogotá, viernes ligero sin barra/Smith, `dislike`/`like` y determinismo, semana bloqueada y detección de conflicto al sincronizar), `rotation-offline-pc.integration.test.ts` (plan aplicado offline → sesión rotada en `kg` y `lb` → reabrir → doble sync contra servidor SQLite aislado → 1 sola sesión, progreso en ejercicio real), más `post-rc3-security-media.test.ts` y `rc3-offline-pc.integration.test.ts`. |
| `npm run build --prefix frontend` | **OK (9.92 s)** | Bundle Vite + fuentes locales |
| `npx cap sync android` | **OK (0.73 s)** | 10 plugins Capacitor sincronizados |
| `.\gradlew.bat assembleDebug --no-daemon` | **OK (54 s)** | Compila `TrueGymSecurityPlugin.java` + APK v6 (`TRUE-Gym-1.0-RC5-debug.apk`, `versionCode 6`, 25.56 MB, `apksigner` OK) |
| `npm run typecheck / test / build --prefix backend` | **OK · 12/12 archivos · 76 aprobadas, 1 omitida (CSV privados)** | Base temporal aislada |
| `media:validate` | **OK (0 errores, 13/13 recursos)** | Base temporal en memoria; BD personal sin modificar |
| Capturas visuales responsivas (`docs/frontend/screenshots-post-rc3/`) | **17 capturas inspeccionadas visualmente** | `360×800`, `390×844`, `430×932` (Instalación limpia, QR HTTPS, Inicio, Descargas, Plan de rotación, Entrenamiento rotado `11`–`12`), 3 fotogramas piloto (`07`–`09`) y secuencia de 5 hitos del curl (`curl-mancuernas--00/25/50/75/100.png`). |

### 6.2 Pendientes que requieren al usuario — Validación física en Android (NO ejecutados)

Las pruebas anteriores son **automatizadas / simuladas en este PC**. **Ni los pilotos del avatar están certificados técnicamente ni la rotación semanal ha sido probada todavía en el teléfono físico.** Queda listo y pendiente para decisión/ejecución del usuario:

1. **Firma release definitiva:** generar el keystore fuera de Git con `frontend/scripts/setup-release-signing.ps1` y compilar la APK release con `frontend/scripts/build-release-apk.ps1` antes de la primera instalación permanente (o instalar primero `TRUE-Gym-1.0-RC5-debug.apk` solo para pruebas).
2. **Regla de firewall en Windows (si hace falta):** comprobar en `http://localhost:3000/server` el puerto HTTPS `3443` y autorizar manualmente una regla limitada exclusivamente a la red **Privada**.
3. **Prueba física en el teléfono Android:** escanear el QR HTTPS real, confirmar en el PC, recuperar íntegramente el historial de Hevy sin duplicar la rutina, probar sesión offline (con rotación aplicada y el PC apagado), cerrar/reabrir la app, sincronizar dos veces, probar temporizador con pantalla bloqueada y reproducción de vídeos en modo avión.
4. **Revisión y publicación de los 3 pilotos:** revisión de Claude sobre el `curl-mancuernas` corregido y aprobación visual del usuario en `http://localhost:3000/server` antes de importar (`npm run media:import` sin `--dry-run`) o publicar cualquier recurso.

---

## 7. Fuentes, licencias y relevo

- Licencias primarias verificadas de herramientas y recursos 3D: `docs/frontend/ASSET_LICENSES.md`.
- Conciliación por UUID de ejercicios: `docs/frontend/RC3_VIDEO_COVERAGE.md`.
- Capturas inspeccionadas: `docs/frontend/screenshots-post-rc3/`.
- **Relevo para Claude:** revisar el `curl-mancuernas` corregido (`frontend/avatar-pipeline/out/avatar-pilots-2026-12-15/previews/curl-mancuernas--{00,25,50,75,100}.png`) y comprobar en el servidor la sincronización y comparación de sesiones con ejercicios rotados.
