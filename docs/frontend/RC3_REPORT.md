# TRUE Gym — Informe Final Release Candidate 3 (RC3)

**Fecha:** 2026-12-14  
**Responsabilidad:** Frontend, UX móvil, multimedia offline, sincronización PC y APK Android (`/frontend`, `/docs/frontend`).  
**Contrato integrado:** `shared/RC3_CONTRACT.md` (v1.2.0) + `shared/RELEASE_1_CONTRACT.md` (v1.1.0) + `shared/types.ts`.

---

## 1. Métricas reales y estado de cobertura (sin inflación)

| Indicador | Valor real verificado |
|---|---:|
| **Ejercicios activos de la rutina personal** (deduplicados Lunes–Viernes, Farmer Walk excluido) | **36** (41 en catálogo seed local) |
| **Videos reales (MP4/WebM) empaquetados en la APK** | **0** |
| **Animaciones 3D continuas originales (MP4/WebM)** | **0** |
| **Secuencias ilustradas 3D de 3 fases empaquetadas (`phase_sequence`)** | **5 ejercicios** |
| **Ejercicios activos pendientes de video continuo MP4/WebM** | **36** (31 sin secuencia multifase) |
| **Porcentaje real de cobertura de video continuo local** | **0,0 %** (13,9 % con secuencia multifase 3D; 100 % con anatomía 3D + instrucciones técnicas) |
| **Calentamientos con movimiento empaquetado** | **2 secuencias WebP** (mapeadas a 13 movimientos de movilidad; 0 MP4/WebM empaquetados) |
| **Estiramientos / Vuelta a la calma con video continuo** | **0** (todos muestran anatomía 3D de relajación e instrucciones) |
| **Tamaño total de biblioteca multimedia empaquetada** | **700.392 bytes (~684 KB)** en 38 archivos WebP |
| **Tamaño de la APK RC3** | **27.077.367 bytes (25,82 MB)** (+521 KB respecto a RC2) |

> Ver desglose completo por día y UUID compartido en [`docs/frontend/RC3_VIDEO_COVERAGE.md`](RC3_VIDEO_COVERAGE.md).

---

## 2. Evolución de la APK y verificación Android

Todas las APK anteriores se conservaron sin sobrescribirse:

| Versión | Archivo | `versionCode` | `versionName` | Tamaño (bytes) | Tamaño (MB) |
|---|---|---:|---|---:|---:|
| 1.0 base | `TRUE-Gym-1.0-debug.apk` | 1 | `1.0` | 25.352.043 | 24,18 MB |
| RC1 | `frontend/TRUE-Gym-1.0-RC1-debug.apk` | 2 | `1.0-RC1` | 25.797.496 | 24,60 MB |
| RC2 | `frontend/TRUE-Gym-1.0-RC2-debug.apk` | 3 | `1.0-RC2` | 26.544.063 | 25,31 MB |
| **RC3** | **`frontend/TRUE-Gym-1.0-RC3-debug.apk`** | **4** | **`1.0-RC3`** | **27.077.367** | **25,82 MB** |

### Verificación con `apksigner` y `aapt2`

- **Application ID:** `com.truegym.app` (conservado).
- **SDK:** `minSdkVersion 23`, `targetSdkVersion 35`, `compileSdkVersion 35`.
- **Firma (`apksigner verify --print-certs`):**
  - `SHA-256`: `4a40c1469331a3d5f016039def95b544891451546c98f350ae9c1b8167356d69` (idéntica a RC1 y RC2 → actualización compatible sin pérdida de datos locales).
  - `frontend/android/app/build.gradle` soporta firma definitiva `release` mediante variables de entorno (`TRUEGYM_KEYSTORE_*`) o `frontend/android/keystore.properties` (ignorado en `.gitignore` junto con `*.jks` y `*.keystore`), acompañado de los asistentes [`frontend/scripts/setup-release-signing.ps1`](../../frontend/scripts/setup-release-signing.ps1) y [`frontend/scripts/build-release-apk.ps1`](../../frontend/scripts/build-release-apk.ps1) para que la primera instalación en tu celular pueda hacerse ya con firma definitiva sin futuras desinstalaciones.
- **Permisos declarados (`aapt2 dump badging`):** `INTERNET`, `ACCESS_NETWORK_STATE`, `VIBRATE`, `POST_NOTIFICATIONS`, `SCHEDULE_EXACT_ALARM`, `WAKE_LOCK`, `CAMERA` (`required="false"`), `RECEIVE_BOOT_COMPLETED`, `USE_BIOMETRIC`, `USE_FINGERPRINT`.
- **Plugins nativos Capacitor sincronizados (10):**
  - `@capacitor-community/sqlite@7.0.3`
  - `@capacitor/app@7.1.2`
  - `@capacitor/filesystem@7.1.9` *(nuevo en RC3)*
  - `@capacitor/haptics@7.0.5`
  - `@capacitor/keyboard@7.0.6`
  - `@capacitor/local-notifications@7.0.7`
  - `@capacitor/network@7.0.4`
  - `@capacitor/preferences@7.0.4`
  - `@capacitor/splash-screen@7.0.5`
  - `@capacitor/status-bar@7.0.6`

---

## 3. Funcionalidades implementadas en RC3

### 3.1 Reproductor multimedia premium (`ExerciseMediaPlayer.tsx` y `WarmupIllustration.tsx`)
- Cámara lenta real **0.25x · 0.5x · 0.75x · 1x** para videos HTML5 (`<video muted playsInline loop>`) y secuencias de fases.
- Barra de progreso interactiva con tiempo real, controles **Inicio · Anterior · Reproducir/Pausa · Siguiente · Final · Reiniciar · Bucle**.
- Cambio de ángulo real cuando el recurso incluye más de un ángulo.
- Botón **Minimizar** durante el entrenamiento (no detiene la sesión activa ni el temporizador de descanso) y **Pantalla completa** en portal (`z-[85]`).
- Pestañas inferiores **Técnica | Músculos | Historial** (consulta el historial real local del ejercicio).
- Gestión local en ficha (**Guardar offline** / **Borrar** + badge de estado del archivo) y **atribución de licencia obligatoria** (`media.attribution`, requisito CC-BY / CC-BY-SA de `RC3_CONTRACT.md` §5.1).
- Vista previa integrada también en el selector de sustitución (`ExerciseSwapSheet.tsx`) y bucle sincronizado con pausa en calentamientos (`WarmupIllustration.tsx`).

### 3.2 Descargas y almacenamiento persistente (`DownloadsStorageScreen.tsx` + `mediaService.ts`)
- Nueva sección accesible desde **Perfil → Descargas y almacenamiento** y **Mi servidor → DESCARGAR MI RUTINA**.
- Almacenamiento persistente Android en **`Directory.Data/truegym-media/`** vía `@capacitor/filesystem` + `Capacitor.convertFileSrc` (nunca `localStorage`; sobrevive actualizaciones de APK).
- Verificación **SHA-256** (`computeSha256Hex`) + confirmación `POST /api/v1/media/downloads` (v1.2.0).
- Confirmación previa a la descarga con cantidad de recursos, tamaño total aproximado, espacio disponible y tipo de conexión.
- Cola por lotes con **Pausar**, **Reanudar** y **Cancelar**, además de eliminación individual y limpieza de caché multimedia.
- Preferencias configurables: solo Wi-Fi, descarga automática al conectar con PC, autorización explícita de datos móviles y calidad preferida (`SD 480p` / `HD 720p`).
- Tabla en vivo de cobertura sobre los **36 ejercicios activos** de la rutina semanal.

### 3.3 Vinculación segura por QR, «Mi servidor» y recuperación Hevy (`qrPairing.ts`, `QrScannerModal.tsx`, `SettingsSyncScreen.tsx`, `apiClient.ts`)
- **Escáner QR real offline** con `getUserMedia` + `jsqr`: solicita cámara únicamente al abrir el escáner, incluye fallback claro y entrada manual de QR/código.
- **Compatibilidad total con `shared/RC3_CONTRACT.md` v1.2.0:**
  - Parsea el formato JSON oficial `{"t":"truegym-pair","v":1,"serverId":...,"name":...,"urls":{"lan":...,"remote":...},"code":...,"exp":...,"tls":{"caSha256":...,"certSha256":...}}` (además de `truegym://pair?...` y JSON plano v1.1).
  - Rechaza versiones `v > 1`, discriminadores `t` inválidos, códigos vencidos (`exp`), esquemas peligrosos (`javascript:`, `file:`), credenciales en URL y **`localhost`/`127.0.0.1` en Android nativo**.
  - Verifica identidad con `GET /api/v1/server/info` (y respaldo `/health` en v1.1) comprobando `serverId` y huella `tls.caSha256` antes de enviar cualquier token.
- **Vista previa de recuperación de historial Hevy:** consulta `GET /api/v1/sync/initial/summary` y muestra conteos reales del PC frente al dispositivo antes de combinar, sin borrar datos locales ni duplicar sesiones; además `HevyImportScreen.tsx` avisa si el historial Hevy ya fue sincronizado desde el PC.
- **Pantalla «Mi servidor»:** muestra estado real (`Conectado por LAN`, `Conectado remotamente`, `PC no disponible`, `Sin internet`, `Sincronizando...`, `Cambios pendientes`, `Conflicto pendiente`, `Sesión expirada`, `Error de autenticación`) y respeta `GET /api/v1/sync/status` (`complete: false` bloquea el estado de sincronización completa).

### 3.4 Experiencia de instalación limpia de primer inicio (`OnboardingScreen.tsx`)
Dado que el usuario todavía no ha instalado ninguna versión en su teléfono Android y su historial real de Hevy vive en el PC:
- **Paso 1 (Bienvenida — Instalación limpia):** presenta como acción principal **`Vincular con mi PC (QR)`**, junto con **`Código manual`** y **`Sin conexión`**.
- **Paso 2 (Vincular con mi PC):** escáner QR offline o IP LAN + código temporal, sin prellenar `localhost` en Android nativo, con verificación previa de identidad (`GET /api/v1/server/info`, `serverId` y huella `tls.caSha256`) y confirmación explícita.
- **Paso 3 (Recuperar mis datos existentes):** consulta `GET /api/v1/sync/initial/summary` y ejecuta la recuperación completa desde cursor vacío para traer íntegramente el historial de Hevy del PC (sin duplicados y conservando fechas y unidades `lb`/`kg`).
- **Paso 4 (Configurar perfil personal):** precarga los datos existentes del PC y permite confirmar/editar perfil sin inventar peso exacto, edad ni grasa corporal.
- **Paso 5 (Confirmar rutina):** muestra la rutina activa recuperada del PC (con conteo por día y Farmer Walk excluido) sin duplicar rutinas.
- **Paso 6 (Descargar biblioteca multimedia):** consulta el manifiesto del PC, muestra videos disponibles, espacio libre y opción *Solo Wi-Fi*, permitiendo descargar con SHA-256 o continuar offline.

### 3.5 Correcciones visuales y de usabilidad detectadas durante la auditoría RC3
- **`RestTimerOverlay.tsx`:** se oculta automáticamente al entrar en `cooldown` o `workout-summary` para evitar que tape el botón principal de estiramientos tras completar la última serie.
- **`frontend/tsconfig.json`:** se excluyó `src/test/*pc.integration.test.ts` de la compilación TypeScript del frontend (manteniéndolos activos en Vitest) para evitar que el compilador del frontend falle por ediciones simultáneas en `backend/src/`.

---

## 4. Pruebas ejecutadas y verificación visual

### 4.1 Compilación y pruebas automatizadas
- `npm --prefix frontend run typecheck` (`tsc --noEmit`): **0 errores**.
- `npm --prefix frontend run build` (`tsc -b && vite build`): **OK (9,30 s)**.
- `npx cap sync android`: **OK (10 plugins sincronizados, 0,68 s)**.
- `.\gradlew.bat assembleDebug --no-daemon`: **BUILD SUCCESSFUL (21 s)**.
- `npm --prefix frontend test` (`vitest run`): **9/9 archivos de prueba, 32/32 tests aprobados**, incluyendo:
  - `src/test/ui.test.tsx`: flujo completo de **instalación limpia** (Bienvenida → QR/Código manual → verificación `/server/info` con `caSha256` → recuperación de 41 entrenamientos / 704 series / 6.830 reps vía `/sync/initial/summary` → Perfil sin datos inventados → Confirmar rutina → Biblioteca multimedia) + flujo completo **Sin conexión** (9 pasos).
  - `src/test/rc3-offline-pc.integration.test.ts`: escenario obligatorio completo en base SQLite aislada real (PC apagado → entrenamiento con `kg` y `lb` → cierre/reapertura → PC encendido → validación QR + `/health` + `POST /auth/pair` → sincronización bidireccional → verificado **1 solo entrenamiento**, **0 series perdidas**, **0 duplicados** al repetir sincronización).
  - `src/test/rc3-ui-media.test.tsx`: validación de seguridad QR (incluyendo contrato v1.2.0 `t`/`v`/`exp`/`serverId`/`caSha256`), `ExerciseMediaPlayer` (`0.25x`, pestañas, minimizar), cobertura exacta de 36 ejercicios (Farmer Walk excluido), SHA-256, `DownloadsStorageScreen` y `SettingsSyncScreen`.
  - `src/test/pc.integration.test.ts` (Codex): regresión de sincronización de mediciones y entrenamientos contra SQLite real.
  - `src/test/rc2-anatomy.test.tsx`, `src/test/release1.test.tsx`, `src/test/e2e-flows.test.tsx`, `src/test/offline.test.ts`, `src/test/weights.test.ts`, `src/test/ui.test.tsx`.

### 4.2 Auditoría visual RC3 (`docs/frontend/screenshots-release-3/`)
13 capturas reales inspeccionadas en `360x800`, `390x844` y `430x932` con **0 desbordamientos horizontales (`overflowX = 0`)** y **0 imágenes rotas (`brokenImgs = 0`)**, conservando la anatomía deportiva 3D de RC2 sin muñecos geométricos:
1. `01-player-slowmo-025x-390x844.png`
2. `02-player-fullscreen-390x844.png`
3. `03-warmup-animated-390x844.png`
4. `04-cooldown-stretches-390x844.png`
5. `05-exercise-library-390x844.png`
6. `06-downloads-storage-390x844.png`
7. `07-connect-pc-unpaired-390x844.png`
8. `08-qr-scanner-modal-390x844.png`
9. `09-workout-offline-360x800.png`
10. `10-workout-summary-430x932.png`
11. `11-hevy-import-390x844.png`
12. `12-clean-install-welcome-390x844.png` *(Bienvenida de instalación limpia: QR + Código manual + Sin conexión)*
13. `13-clean-install-pc-pair-390x844.png` *(Paso 2: Vinculación segura LAN / QR con escape offline)*

---

## 5. Limitaciones reales pendientes (transparencia total)

1. **Biblioteca de videos MP4/WebM en el servidor del PC:** Al cierre de esta compilación RC3, `backend/data/media/` aún no contiene archivos de video publicados en disco, y este PC no dispone de `ffmpeg` ni `blender` instalados localmente para renderizar clips 3D continuos. Por ello, los 36 ejercicios activos muestran hoy sus 5 secuencias 3D WebP + anatomía deportiva 3D offline, mientras que el reproductor y *Descargas y almacenamiento* quedan listos para descargar y reproducir los clips WebM/MP4 apenas Claude complete la ingesta en el PC.
2. **Fijación nativa de CA local HTTPS en Android WebView:** El frontend ya valida `serverId` y `tls.caSha256` en el QR y contra `/api/v1/server/info`, pero Android WebView no confía automáticamente en una CA autoemitida hasta que se importe `ca.pem` en Android o se implemente un `TrustManager` nativo en Java/Kotlin en la capa Capacitor. Para pruebas inmediatas en red LAN privada, el servidor soporta `LAN_HTTP_LEGACY=true`.
3. **Prueba en dispositivo físico Android:** Las pruebas de integración se ejecutaron contra una instancia aislada real del backend Fastify + SQLite y Chromium móvil (Playwright), sin tocar `backend/data/true-gym.db`. Queda pendiente instalar `TRUE-Gym-1.0-RC3-debug.apk` en tu teléfono físico Android para validar el escaneo real con cámara y la vinculación Wi-Fi real contra este PC (ver guía en [`docs/frontend/RC3_ANDROID_CONNECTION.md`](RC3_ANDROID_CONNECTION.md)).
