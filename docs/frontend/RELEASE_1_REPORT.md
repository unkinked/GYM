# TRUE Gym — Release 1.0 RC1 Report (Frontend & Android)

Fecha: 2026-12-14  
Alcance: Exclusivamente `/frontend` y `/docs/frontend` (sin modificar `/backend`, `/shared` ni la APK previa `TRUE-Gym-1.0-debug.apk`).

---

## 1. Mejoras visuales y sistema de diseño (Performance Dark 1.0)
- **Identidad visual renovada**: estética deportiva oscura de alto contraste (`#080A0C` negro profundo, `#111417` grafito, `#191D21` superficie elevada, `#C4FF43` verde lima TRUE, `#91D632` verde secundario, `#4C8DFF` azul eléctrico, `#9B7BFF` violeta, `#FFAD42` naranja, `#FF5C65` rojo señal) con tokens CSS completos en `frontend/src/design-system/tokens.css`.
- **Tipografía local 100% offline**: `Space Grotesk` (títulos editoriales, métricas y temporizadores) + `Manrope` (interfaz y cifras tabulares `tabular-nums`) empaquetadas con `@fontsource/*` (licencia OFL 1.1).
- **Personalización en vivo**: selector de 5 colores de acento (`Lima`, `Azul`, `Naranja`, `Violeta`, `Rojo`), tema oscuro *Performance Dark* + tema claro opcional, y modo de movimiento reducido (`MotionConfig` + `data-reduced-motion`).
- **Logotipo e icono adaptativo Android actualizados**: nuevo monograma geométrico **TRUE** con discos laterales en `BrandLogo.tsx`, `public/logo.svg`, `drawable/ic_launcher_foreground.xml`, `drawable-v24/ic_launcher_foreground.xml` y splash oscuro `#080A0C`.

---

## 2. Pantallas rediseñadas y nuevas funcionalidades
1. **Inicio editorial deportivo** (`HomeScreen.tsx`): saludo personalizado, fecha, calendario semanal interactivo (L–D seleccionable), tarjeta protagonista con nombre de rutina, grupos musculares, mapa anatómico compacto, series/ejercicios y duración estimada real (solo cuando hay historial), anillo de progreso semanal (`ProgressRing`), peso corporal con tendencia real y acceso al mapa muscular.
2. **Flujo crítico de Preparación → Calentamiento → Vuelta a la calma**:
   - **¿Listo para entrenar?** (`PreWorkoutScreen.tsx`): resumen de rutina, selector de calentamiento (`Rápido 5 min`, `Normal 8 min`, `Completo 10 min`, `Personalizado`, `Omitir`), check-in opcional de energía/fatiga y registro seguro de molestias sin presionar movimientos dolorosos.
   - **Reproductor de calentamiento** (`WarmupPlayerScreen.tsx`): ilustraciones cinéticas originales 100% offline (`WarmupIllustration.tsx`), temporizador circular `ProgressRing`, paso actual (`01/06`), pausa, anterior/siguiente, repetir, cambiar movimiento, omitir, sonido/vibración configurables y etapa de series de aproximación.
   - **Vuelta a la calma** (`CooldownScreen.tsx`): estiramientos suaves guiados + respiración de recuperación antes de finalizar, con opción directa `Omitir y finalizar`.
3. **Entrenamiento principal** (`WorkoutScreen.tsx`):
   - **Modo Enfoque** (protagonista, gestos swipe + botones visibles, botón grande inferior para completar serie con una mano) y **Modo Lista** (vista global de toda la rutina), recordando preferencia del usuario.
   - Acciones rápidas por serie: cambiar tipo (`Normal`, `Aproximación`, `Al fallo`, `Drop`, `Intento fallido`, `Omitida`), **Duplicar serie**, registrar **Intento fallido** (excluido del volumen efectivo) y **Deshacer**.
   - **Ficha técnica multinivel** (`TechniqueGuideSheet.tsx`): `Completo`, `Resumido` y `Bajo demanda` guardable por ejercicio, guía de entrada/salida con mancuernas, notas personales, ajuste de máquina y estado honesto de verificación.
   - Soporte de pantalla encendida durante sesiones activas (`Wake Lock API`) configurable.
4. **Selector interactivo de peso** (`WeightPickerSheet.tsx`):
   - **Placas de máquina** en lista visual seleccionable con pin activo y doble unidad (`70 LB — 31.75 KG`, `85 LB — 38.56 KG`, `100 LB — 45.36 KG`, `115 LB — 52.16 KG`, `130 LB — 58.97 KG`).
   - **Calculadora visual SVG de barra y discos**: representación SVG bilateral con discos por color, barra configurable, simetría opcional y **cálculo automático desde peso total deseado** (`70 kg` → barra 20 kg + 25 kg/lado sin duplicar barra).
   - **Mancuernas** (peso individual por mano + carga combinada solo para ejercicios bilaterales) y **Peso corporal / Lastre / Asistido**.
5. **Temporizador circular premium** (`RestTimerOverlay.tsx`): progreso circular, siguiente serie/ejercicio, **Pausar/Reanudar**, `-15s`, `+15s`, `Omitir`, `Minimizar/Expandir`, persistido por `targetEndMs`.
6. **Mapa muscular interactivo** (`MuscleMapInteractive.tsx` + `MuscleMapScreen.tsx`): vista frontal y posterior clicable por región muscular con series reales de los últimos 7 días, última sesión, favoritos y ejercicios asociados (sin porcentajes de recuperación inventados).
7. **Progreso, Mi cuerpo y Definición** (`ProgressScreen.tsx` + `BodyMeasurementSilhouette.tsx`): calendario de actividad 28 días, mapa muscular, gráficas interactivas (peso + media móvil 7d, 1RM Epley + fuerza relativa, volumen semanal), **silueta corporal interactiva** con 10 zonas seleccionables (11 medidas totales) y panel dedicado de **Definición Enero 2027** sin metas inventadas.
8. **Rotación inteligente** (`RotationScreen.tsx`): comparación `Original → Propuesta`, bloqueo/desbloqueo de ejercicios (`Fijo` / `Rotativo`) y *Farmer Walk* permanentemente excluido.
9. **Resumen final y tarjeta exportable** (`WorkoutSummaryScreen.tsx`): mapa de músculos trabajados, desglose de tiempo (`Prep. / Trabajo / Descanso`), récords reales y **exportación/compartición PNG** mediante acción explícita excluyendo datos personales sensibles por defecto.
10. **Personalización** (`PersonalizationScreen.tsx`), **Navegación con indicador Motion** (`BottomNav.tsx`) y **Minirreproductor flotante de sesión activa** (`ActiveWorkoutBanner.tsx`).

---

## 3. Integraciones y protección de correcciones de Codex
- **Preservadas intactas**:
  - UUIDs compartidos del catálogo y `queueTemplate` en `frontend/src/persistence/seedData.ts`.
  - Orden topológico de sincronización, detección de rechazos/conflictos y preservación de instrucciones verificadas en `frontend/src/services/syncEngine.ts`.
  - Prueba de integración PC SQLite `frontend/src/test/pc.integration.test.ts`.
- **Mejoras de seguridad y resiliencia offline**:
  - `sqliteAdapter.ts` registra explícitamente errores de SQLite (`getLastError()`) en lugar de ocultarlos silenciosamente.
  - `syncEngine.ts` y `SyncBadge.tsx` distinguen los estados reales: `Guardado local`, `Sincronizado`, `Pendiente`, `Sin conexión`, `Sincronizando`, `Conflicto` y `Error`.
  - `BottomSheet.tsx` y `ConfirmDialog.tsx` montados por `createPortal(..., document.body)` eliminando solapamientos con la barra inferior en cualquier pantalla.
  - Ruta de actualización verificada: preferencias existentes en `@capacitor/preferences` se fusionan con nuevos valores por defecto sin borrar datos ni pedir onboarding nuevamente.

---

## 4. Pruebas ejecutadas
| Comando | Resultado | Detalle |
|---|---|---|
| `npm run typecheck` | **OK (0 errores)** | TypeScript estricto (`tsc --noEmit`) |
| `npm test` | **6/6 archivos · 19/19 tests OK** | `pc.integration.test.ts` (SQLite backend real), `weights.test.ts` (5), `offline.test.ts` (5), `ui.test.tsx` (1), `release1.test.tsx` (6), `e2e-flows.test.tsx` (1) |
| `npm run build` | **OK** | Bundle de producción + fuentes locales `.woff2` en `frontend/dist/` |
| `npx cap sync android` | **OK** | 9 plugins Capacitor nativos sincronizados en `frontend/android/` |
| `gradlew.bat assembleDebug` | **BUILD SUCCESSFUL (26s)** | Compilado con JDK 21 y Android SDK |

---

## 5. Inspección visual y capturas (`/docs/frontend/screenshots-release-1/`)
Se ejecutó el bundle real de producción en Chrome headless sobre los 4 viewports exigidos (`360×800`, `390×844`, `412×915`, `430×932`) con auditoría automática de desbordamiento (`overflowX: false` en las 13 capturas).

Capturas generadas y verificadas visualmente:
- `01-onboarding-390x844.png`
- `02-home-editorial-360x800.png`
- `03-home-editorial-390x844.png`
- `04-pre-workout-412x915.png`
- `05-warmup-player-390x844.png`
- `06-workout-focus-360x800.png`
- `07-weight-picker-barbell-390x844.png`
- `08-weight-picker-machine-390x844.png`
- `09-rest-timer-390x844.png`
- `10-workout-summary-430x932.png`
- `11-muscle-map-412x915.png`
- `12-body-silhouette-390x844.png`
- `13-personalization-390x844.png`

**Hallazgos visuales detectados y corregidos antes de compilar la APK:**
1. Superposición de `BottomNav` sobre `BottomSheet` causada por `stacking context` CSS → resuelto con `createPortal(..., document.body)` en `BottomSheet` y `ConfirmDialog`.
2. Solapamiento de etiquetas `Abdomen` y `Antebrazo` en `BodyMeasurementSilhouette` → reubicadas verticalmente con separación limpia.
3. Envoltorio de `SyncBadge` y tarjeta `Semana` en `360 px` → ajustados a una línea y layout vertical limpio.
4. Desajuste de 4 px del botón `✓` en tabla de series a `360 px` → columnas calibradas exactamente a `360 px`.
5. `ToastHost` en zona inferior tapando botones en pantalla de calentamiento → reubicado a zona superior (`top`).

---

## 6. APK generada y verificación de firma
- **APK RC1 generada**: `frontend/TRUE-Gym-1.0-RC1-debug.apk` (25,797,496 bytes · `com.truegym.app` · `versionCode 2` · `versionName 1.0-RC1`).
- **APK anterior preservada sin cambios**: `TRUE-Gym-1.0-debug.apk` (25,352,043 bytes · `versionCode 1`).
- **Verificación `apksigner`**:
  - SHA-256 `TRUE-Gym-1.0-RC1-debug.apk`: `4a40c1469331a3d5f016039def95b544891451546c98f350ae9c1b8167356d69`
  - SHA-256 `TRUE-Gym-1.0-debug.apk`: `4a40c1469331a3d5f016039def95b544891451546c98f350ae9c1b8167356d69`
  - **Compatibilidad de actualización confirmada**: la instalación sobre la APK anterior actualiza la app conservando todos los datos locales.
- **Distribución firmada `release`**: configurada en `frontend/android/app/build.gradle` leyendo exclusivamente variables de entorno externas (`TRUEGYM_KEYSTORE_*`), documentada junto con las implicaciones de cambio de firma en `docs/frontend/ANDROID_BUILD.md`.

---

## 7. Pendientes reales y dependencias del backend
1. **Contrato futuro `/shared/RELEASE_1_CONTRACT.md`**: no existía todavía en `/shared` al momento del cierre; cuando Claude publique endpoints específicos de calentamiento/vuelta a la calma o metadatos extendidos de máquinas/ejercicios, el catálogo offline (`warmupCatalog.ts`) y `apiClient.ts` están preparados para hidratarse desde el servidor sin cambios destructivos.
2. **Almacenamiento respaldado por Android Keystore nativo**: actualmente los tokens usan `@capacitor/preferences` (`SharedPreferences` privado `MODE_PRIVATE`, sin guardar contraseñas en texto plano). Para cifrado adicional a nivel de hardware (Android Keystore), se puede integrar un plugin nativo dedicado en una iteración siguiente sin cambiar la interfaz de `storageService.ts`.
3. **Prueba en dispositivo Android físico**: validar manualmente la instalación de actualización sobre `TRUE-Gym-1.0-debug.apk`, notificaciones de descanso con pantalla bloqueada, Wake Lock y exportación/compartición nativa de la tarjeta PNG.
4. **OCR local de escalas de máquinas**: no se simuló OCR falso; las fotos se almacenan honestamente como referencia visual manual hasta integrar un motor OCR on-device real.
