# TRUE Gym RC3 — Guía de Instalación, Vinculación con tu PC y Sincronización Android

**Contrato integrado:** `shared/RC3_CONTRACT.md` (v1.2.0) + `shared/RELEASE_1_CONTRACT.md` (v1.1.0).

---

## 1. Instalación limpia y firma definitiva en Android

> **Estado actual:** Todavía no existe ninguna instalación previa de TRUE Gym en tu dispositivo Android (las APK `1.0`, `RC1`, `RC2` y `RC3-debug` se conservan en este computador como respaldo de desarrollo).

| Parámetro | Valor verificado |
|---|---|
| APK de desarrollo disponible | `frontend/TRUE-Gym-1.0-RC3-debug.apk` |
| APK definitiva recomendada para primera instalación | `frontend/TRUE-Gym-1.0-RC3-release.apk` (generada con tu keystore propio vía `setup-release-signing.ps1` + `build-release-apk.ps1`) |
| Application ID | `com.truegym.app` (fijo para todas las futuras actualizaciones) |
| `versionCode` | **4** (`versionName: 1.0-RC3`) |
| Conservación de historial | El historial real de Hevy (41 entrenamientos, 704 series, 6.830 repeticiones) vive íntegro en el servidor del PC (`backend/data/true-gym.db`) y no existen entrenamientos locales del teléfono por migrar |

### ¿Por qué firmar con tu keystore definitivo antes de instalar?
Si tu **primera instalación en el teléfono** ya usa `TRUE-Gym-1.0-RC3-release.apk` firmada con tu keystore personal (`%USERPROFILE%\TrueGymKeys\truegym-release.jks`), nunca tendrás que desinstalar la app al publicar futuras versiones (RC4, 1.1, etc.) ni perderás tus descargas locales en `Directory.Data`. Consulta los dos comandos exactos en [`docs/frontend/ANDROID_BUILD.md`](ANDROID_BUILD.md).

---

## 1.1 Flujo guiado de primer inicio (Instalación limpia)

Al abrir TRUE Gym por primera vez en tu teléfono Android verás el asistente de **Instalación limpia** (`OnboardingScreen`):

1. **Bienvenida (Paso 1):**
   - **Vincular con mi PC (QR)** *(acción principal)* — abre el escáner QR offline.
   - **Código manual** — permite conectar sin cámara indicando la IP LAN del PC y el código temporal.
   - **Sin conexión** — inicia la configuración completa offline si tu PC no está encendido en ese momento.
2. **Vincular con mi PC (Paso 2):** valida el QR (`t`, `v`, `exp`, bloqueo de `localhost`), verifica la identidad con `GET /api/v1/server/info` (`serverId` + huella `tls.caSha256`) y solicita confirmación antes de autenticar.
3. **Recuperar datos del PC (Paso 3):** consulta `GET /api/v1/sync/initial/summary` y descarga íntegramente tu historial real de Hevy desde cursor vacío respetando dependencias, fechas originales y correcciones lb/kg (sin duplicados).
4. **Configurar perfil personal (Paso 4):** precarga cualquier campo existente en el PC y permite editar altura, unidad principal (`kg`/`lb`) y etapa de Definición Enero 2027 sin inventar peso exacto, edad ni grasa corporal.
5. **Confirmar rutina (Paso 5):** muestra la rutina activa recuperada del PC (con conteo por día y Farmer Walk excluido) sin crear una segunda rutina duplicada.
6. **Descargar biblioteca multimedia (Paso 6):** consulta el manifiesto del PC, muestra videos disponibles, espacio libre y opción *Solo Wi-Fi*, y permite descargar con verificación SHA-256 o entrar directamente a la app.

---

## 2. Encender el servidor TRUE Gym en este PC

1. Abre una terminal en `C:\TRUE\backend`.
2. Inicia el servidor personal:
   ```powershell
   npm run serve
   ```
   (o `npm run start` si ejecutas el proceso directamente).
3. El servidor expone según `shared/RC3_CONTRACT.md` §1:
   - **Panel local (solo en este PC):** `http://localhost:3000/server` (ábrible con `Open-TrueGymPanel.ps1`).
   - **Red Wi-Fi local (LAN) para tu Android:** `https://<IP-LAN-DEL-PC>:3443/api/v1` (o `http://<IP-LAN-DEL-PC>:3000/api/v1` si se habilita `LAN_HTTP_LEGACY=true`).
4. Asegúrate de que tu teléfono Android y este PC estén conectados a la **misma red Wi-Fi privada**.

> **Importante sobre `localhost`:** Desde un teléfono Android físico, `localhost` o `127.0.0.1` apunta al propio celular, **nunca** a tu PC. Por seguridad y claridad, TRUE Gym Android bloquea automáticamente URLs `localhost` al vincular desde Android nativo y solicita la IP LAN del PC.

---

## 3. Vinculación mediante QR o código manual

### Opción A — Código QR (recomendada)

1. En el panel local del PC (`http://localhost:3000/server`), pulsa **«Vincular teléfono»** (o ejecuta `npm run pair` en `/backend`).
2. En tu Android abre **TRUE Gym → Perfil → Conectar mi PC** (o el paso 9 del Onboarding).
3. Pulsa **«Escanear código QR»**.
   - El permiso `android.permission.CAMERA` **solo se solicita en este momento**, nunca al abrir la app ni para entrenar.
4. Apunta la cámara al QR de tu PC. La app valida localmente:
   - Discriminador `t === "truegym-pair"` y versión `v <= 1` (rechaza versiones mayores o QRs ajenos).
   - Caducidad `exp` (rechaza códigos vencidos antes de enviar nada).
   - Seguridad de URL (solo `http://` o `https://`, sin credenciales incrustadas, sin `localhost` en Android).
5. La app consulta **`GET /api/v1/server/info`** (público, sin datos personales) y verifica que `serverId` y `tls.caSha256` coincidan exactamente con el QR. Si no coinciden, aborta y **no envía credenciales**.
6. Se muestra la hoja **«Confirmar servidor»** con nombre del equipo, versión, URL y huella. Al pulsar **Confirmar y vincular**, se ejecuta `POST /api/v1/auth/pair` con código de un solo uso y `deviceId` persistente.

### Opción B — Código manual

Si prefieres no usar la cámara o no concedes el permiso:
1. Introduce manualmente la URL LAN del PC (p. ej. `https://192.168.1.25:3443/api/v1` o `http://192.168.1.25:3000/api/v1`).
2. Introduce el código temporal de un solo uso (`XXXX-XXXX`).
3. Pulsa **«Verificar y vincular PC»** y confirma la identidad del servidor.

---

## 4. Recuperación segura del historial real de Hevy (sin duplicados)

Tu PC ya contiene en `backend/data/true-gym.db` el historial importado de Hevy (41 entrenamientos, 704 series, 6.830 repeticiones, mediciones y correcciones de unidades lb/kg):

1. Inmediatamente después de autenticar el dispositivo, la app consulta **`GET /api/v1/sync/initial/summary`** (con respaldo a `/stats/overview` en v1.1) y muestra una **vista previa antes de combinar**:
   - Entrenamientos y series encontrados en el PC.
   - Entrenamientos, series y mediciones existentes en Android.
   - Cambios pendientes en cola local y conflictos detectados.
2. Al pulsar **«Sincronizar y combinar ahora»**:
   - No se borran registros locales existentes.
   - No se duplican entrenamientos ni series (idempotencia por `opId` y UUID compartidos).
   - Se conservan las fechas originales, los valores en `lb` y `kg`, y las correcciones históricas aplicadas en el PC.
3. Si abres la pantalla **Importar desde Hevy** cuando ya tienes entrenamientos sincronizados (`source === 'hevy_import'`), TRUE Gym te avisa con un banner informativo para evitar reimportar CSV innecesariamente.

---

## 5. Pantalla «Mi servidor» y estados reales

Una vez vinculado, **Perfil → Mi servidor** muestra datos obtenidos de la API real (nunca valores simulados):

- **Estados mostrados:** `Conectado por LAN`, `Conectado remotamente`, `PC no disponible`, `Sin internet`, `Sincronizando...`, `Cambios pendientes`, `Conflicto pendiente`, `Sesión expirada`, `Error de autenticación`.
- **Regla de veracidad:** La app **nunca** reporta sincronización completa si existen conflictos abiertos, operaciones rechazadas en `syncOutbox`, o si `GET /api/v1/sync/status` devuelve `complete: false`.
- **Acciones disponibles:** `SINCRONIZAR AHORA`, `DESCARGAR MI RUTINA` (abre *Descargas y almacenamiento*), `Comprobar conexión`, `Backup en PC` y `Desvincular dispositivo`.

---

## 6. Escenario offline obligatorio (PC apagado → entrenamiento → PC encendido)

1. Empiezas y completas todo tu entrenamiento en el gimnasio con el PC apagado y sin internet.
2. Cada serie se guarda automáticamente en almacenamiento local (IndexedDB + cola persistente `syncOutbox` y SQLite nativo en Android).
3. Puedes cerrar por completo la aplicación o reiniciar el teléfono: el entrenamiento permanece guardado localmente y se marca como **«Guardado local / Pendiente de sincronización»** (nunca como confirmado por el servidor).
4. Al llegar a casa y encender el PC, abres TRUE Gym y pulsas **Sincronizar ahora** (o se activa al recuperar conectividad).
5. La sesión se sube respetando el orden de dependencias (`workouts → workout-exercises → workout-sets`) con `opId` idempotente: aparece **una sola vez** en el PC y **no se pierde ninguna serie**.

---

## 7. Seguridad y permisos Android

- **Permisos declarados en `AndroidManifest.xml`:**
  - `INTERNET`, `ACCESS_NETWORK_STATE` (sincronización LAN/remota).
  - `VIBRATE`, `POST_NOTIFICATIONS`, `SCHEDULE_EXACT_ALARM` (temporizador de descanso).
  - `CAMERA` con `android.hardware.camera` `required="false"` (solicitado en tiempo de ejecución únicamente al abrir el escáner QR).
- **Credenciales:** El QR nunca contiene contraseñas ni JWT permanentes; los tokens (`accessToken` de 15 min y `refreshToken` rotativo) se almacenan mediante el servicio seguro de almacenamiento local y nunca se transmiten a un servidor cuya identidad (`serverId` / huella TLS) no haya sido verificada.
- **Limitación actual de TLS con CA local propia en Android WebView:** Si tu PC utiliza la superficie HTTPS LAN con la CA local autoemitida (`https://<IP>:3443`), Android WebView requiere instalar el certificado público `GET /api/v1/server/ca.pem` en los certificados de usuario del teléfono o añadir un `TrustManager` / `network_security_config.xml` con fijación de huella nativa. Mientras no esté instalada la CA en el dispositivo, el backend permite opcionalmente `LAN_HTTP_LEGACY=true` en red local privada para pruebas inmediatas.
