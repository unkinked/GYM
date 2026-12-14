# TRUE Gym — Compilación, Firma Definitiva y Distribución Android (RC3)

## 1. Herramientas del entorno local
- **JDK 21**: `%LOCALAPPDATA%\TrueGymTools\jdk-21`
- **Android SDK**: `%LOCALAPPDATA%\Android\Sdk`
- **Proyecto Android**: `/frontend/android` (`applicationId`: `com.truegym.app`, `versionCode`: `4`, `versionName`: `1.0-RC3`).

---

## 2. Estrategia de firma definitiva (recomendada para tu primera instalación limpia)

Dado que **todavía no has instalado ninguna APK en tu dispositivo Android**, lo más recomendable es instalar directamente tu primera APK firmada con tu **keystore definitivo de Release** para no tener que desinstalar ni perder datos locales en futuras actualizaciones:

### Paso 1 — Generar el keystore definitivo (una sola vez)
Ejecuta el asistente interactivo (fuera del repositorio, nunca versionado):
```powershell
.\frontend\scripts\setup-release-signing.ps1
```
Esto ejecuta `keytool` (RSA 4096 bits, validez 10.000 días, alias `truegym`) y crea:
- `%USERPROFILE%\TrueGymKeys\truegym-release.jks`

> [!IMPORTANT]
> Guarda una copia de respaldo externa (USB o nube cifrada) de `%USERPROFILE%\TrueGymKeys\truegym-release.jks` y recuerda su contraseña. Si ese archivo se pierde, Android exigirá desinstalar la aplicación antes de poder instalar futuras versiones.

### Paso 2 — Compilar y verificar `TRUE-Gym-1.0-RC3-release.apk`
Configura las credenciales en tu sesión actual (o en `frontend/android/keystore.properties`, que está explícitamente ignorado por `.gitignore`):
```powershell
$env:TRUEGYM_KEYSTORE_PATH     = "$env:USERPROFILE\TrueGymKeys\truegym-release.jks"
$env:TRUEGYM_KEY_ALIAS         = "truegym"
$env:TRUEGYM_KEYSTORE_PASSWORD = "<tu-contraseña>"
$env:TRUEGYM_KEY_PASSWORD      = "<tu-contraseña>"

.\frontend\scripts\build-release-apk.ps1
```
El script ejecuta `typecheck`, `test`, `build`, `cap sync android`, compila `assembleRelease`, verifica firma con `apksigner` + `aapt2`, y exporta **`frontend/TRUE-Gym-1.0-RC3-release.apk`** sin sobrescribir ninguna APK de desarrollo.

---

## 3. Respaldo de APKs de desarrollo (`debug`)
Las APK anteriores se conservan intactas en el computador como respaldo histórico de desarrollo y **no** deben mezclarse con la APK `release` en el teléfono (comparten `applicationId "com.truegym.app"` con distinta firma):

- `TRUE-Gym-1.0-debug.apk` (`versionCode 1`)
- `frontend/TRUE-Gym-1.0-RC1-debug.apk` (`versionCode 2`)
- `frontend/TRUE-Gym-1.0-RC2-debug.apk` (`versionCode 3`)
- `frontend/TRUE-Gym-1.0-RC3-debug.apk` (`versionCode 4`)

Para compilar manualmente la variante `debug`:
```powershell
npm --prefix frontend run typecheck
npm --prefix frontend test
npm --prefix frontend run build
Set-Location frontend
npx cap sync android
$env:JAVA_HOME = "$env:LOCALAPPDATA\TrueGymTools\jdk-21"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
Set-Location android
.\gradlew.bat assembleDebug --no-daemon
```

---

## 4. Seguridad de claves y actualizaciones futuras
- `frontend/android/.gitignore` bloquea explícitamente `*.jks`, `*.keystore` y `keystore.properties`.
- `frontend/android/app/build.gradle` lee firma `release` únicamente desde variables de entorno (`TRUEGYM_KEYSTORE_*`) o `keystore.properties` externo.
- Mantener fijo `applicationId "com.truegym.app"` e incrementar siempre `versionCode` (4 → 5 → 6…) con el mismo keystore garantiza actualizaciones directas conservando SQLite, IndexedDB y descargas multimedia (`Directory.Data/truegym-media/`).
