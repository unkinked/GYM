# TRUE Gym — Reporte Técnico y Artístico RC2 (Anatomía Humana y Demostraciones)

Fecha: 2026-12-14  
Alcance: Exclusivamente `/frontend` y `/docs/frontend` (sin modificar `/backend` ni `/shared`).

---

## 1. Resumen ejecutivo

La fase **RC2** elimina por completo los muñecos geométricos, siluetas planas y figuras de palitos de RC1, sustituyéndolos por:

1. **Sistema anatómico humano 3D de estudio (`frontend/src/components/anatomy/`)** en grafito oscuro (`#343B43` / `#171C22` / `#68737F`) con vistas **frontal, posterior y lateral**, 20 regiones musculares independientes alineadas con el catálogo de Claude y máscaras orgánicas calibradas sobre cuadrícula que preservan 100 % el volumen y el sombreado 3D mediante `mix-blend-mode: color` + realce sutil `screen`.
2. **Anatomía 3D de mediciones corporales (`BodyMeasurementSilhouette.tsx`)** con vistas frontal y posterior, **14 zonas medibles** (incluyendo bilateral izquierdo/derecho), **cinta métrica virtual curva con perspectiva 3D** y marcas graduadas que siguen la curvatura corporal, zoom automático a la zona, instrucciones de medición, variación histórica y guardado rápido en línea.
3. **Reproductor `ExerciseMediaPlayer` + `mediaService.ts` + `mediaManifest.ts`** preparado para videos locales/descargados MP4 H.264 / WebM y secuencias ilustradas multifase (Inicio · Medio · Final) con controles reales (`Reproducir/Pausa`, `Repetir`, `Bucle`, `0.5x / 0.75x / 1x`, `Inicio / Final`, avance/retroceso por fase, alternar mapa muscular 3D, pantalla completa en Portal y pestañas `[Preparación] [Ejecución] [Errores]`).
4. **Integración del contrato compartido de Claude (`RELEASE_1_CONTRACT.md` v1.1)**:
   - Lógica canónica reutilizada directamente desde `@shared/logic/summary.ts` (`rulesVersion: 2`), `@shared/logic/warmup.ts`, `@shared/logic/approach.ts`, `@shared/logic/progression.ts` y `@shared/data/mobility-movements.ts`.
   - Migración no destructiva Dexie `version(2)` + soporte en `syncEngine.ts` para las 7 nuevas entidades de sincronización (`mobility-movements`, `warmup-plans`, `warmup-sessions`, `exercise-ratings`, `machine-settings`, `scale-captures`, `progression-decisions`).
5. **Correcciones visuales de RC1 y UX**:
   - `ToastHost` reposicionado sobre la barra inferior con botón de cierre para no tapar nunca cabeceras ni barras de progreso.
   - `ActiveWorkoutBanner` ocultado en subvistas de flujo completo (`cooldown`, `warmup`, `pre-workout`, `workout-summary`) corrigiendo un bloqueo real de clics en *Vuelta a la calma* detectado por Playwright.
   - Chips de etapa en `HomeScreen` con envoltura limpia sin recorte y píldoras de ejercicios en `WorkoutScreen` sin cortes a mitad de palabra.

---

## 2. Inventario real y honesto de recursos visuales

> **Política de honestidad estricta:** No se reportan videos MP4 donde solo existen secuencias ilustradas, ni se afirma validación biomecánica clínica formal no realizada.

| Categoría | Cantidad real | Detalle técnico |
|---|---|---|
| **Anatomía humana 3D base (frontal, posterior, lateral)** | **3 renders 3D WebP RGBA** (`540×960`, fondo transparente) | `male-athletic-front.webp` (51 KB), `male-athletic-back.webp` (44 KB), `male-athletic-side.webp` (25 KB). |
| **Regiones musculares independientes calibradas** | **20 regiones** | Pectoral mayor, pectoral superior, deltoide anterior/lateral/posterior, bíceps, tríceps, antebrazo, trapecio, dorsal ancho, romboides, erectores espinales, abdomen, oblicuos, glúteos, cuádriceps, isquiotibiales, aductores, abductores, pantorrillas. |
| **Zonas de medición corporal con cinta curva 3D** | **14 zonas** | Cuello, hombros, pecho, brazo izq/der, antebrazo izq/der, cintura, abdomen, cadera, muslo izq/der, pantorrilla izq/der. |
| **Videos MP4 H.264 / WebM empaquetados en APK** | **0 videos** | `ExerciseMediaPlayer` y `mediaService.ts` soportan `<video>` MP4/WebM local/descargado, pero no se incluyeron grabaciones de terceros sin licencia verificada. Contrato de servidor documentado en `docs/frontend/MEDIA_BACKEND_REQUIREMENTS.md`. |
| **Secuencias animadas multifase 3D de ejercicios** (`phase_sequence`: 3 fases + WebP animado + miniatura) | **5 ejercicios** | `press-inclinado-mancuernas`, `press-plano-barra`, `press-hombro-mancuernas`, `elevaciones-laterales`, `jalon-pecho`. |
| **Ejercicios del catálogo con ilustración anatómica 3D dedicada (sin secuencia multifase aún)** | **36 ejercicios** (de 41 en semilla local) | Muestran `AnatomyViewer` / `ExerciseMusclePreview` 3D de estudio con vistas frontal/posterior/lateral + guía por fases. **Ningún ejercicio queda con muñecos geométricos ni reproductor vacío.** |
| **Ejercicios sin demostración visual alguna** | **0** (todos cuentan al menos con anatomía 3D de estudio; **36** están pendientes de secuencia multifase o video MP4 descargable). | Farmer Walk permanece excluido de la programación activa. |
| **Secuencias animadas multifase 3D de calentamiento** | **2 secuencias principales** (mapeadas a 13 slugs compatibles de movilidad de hombros/escápula y cadera/piernas) | `wu-shoulder-circles` (hombros/escápula) y `wu-hip-mobility` (zancada dinámica, apertura de cadera y movilidad de tren inferior). |
| **Vuelta a la calma / estiramientos con anatomía 3D** | **Todos los movimientos de `COOLDOWN_MOVEMENTS`** | Resaltado anatómico 3D en tono frío (`#4C8DFF`) sin muñecos de palitos. |

**Revisión técnica:** Todas las ilustraciones fueron revisadas visualmente (`visual_reviewed`), **sin validación biomecánica clínica formal**.  
**Fuentes y licencias:** Documentadas íntegramente en [ASSET_LICENSES.md](./ASSET_LICENSES.md). Todas las imágenes 3D son originales de TRUE Gym (`TRUE-Gym-Original`); fuentes externas como `free-exercise-db` (imágenes sin licencia clara) y `wger` (CC BY-SA / estilo médico plano) fueron evaluadas y descartadas.

---

## 3. Tecnologías y arquitectura multimedia

- **Enfoque anatómico 2.5D/3D pre-renderizado + máscaras SVG mezcladas (`mix-blend-mode: color`):** elegido frente a Three.js / GLB en tiempo real para garantizar **60 fps instantáneos en Android de gama media**, cero consumo excesivo de WebGL/GPU en WebView y un incremento mínimo de APK (**+0.75 MB** totales frente a 15–30 MB típicos de modelos GLB).
- **Estructura creada:**
  - `frontend/public/anatomy/{front,back,side,masks}/`
  - `frontend/public/media/{exercises,warmups,cooldowns,thumbnails}/`
  - `frontend/src/components/anatomy/` (`AnatomyViewer`, `MuscleMap`, `MuscleRegion`, `MuscleHighlight`, `BodyOrientationSelector`, `MuscleInformationSheet`, `ExerciseMusclePreview`, `anatomyRegions`)
  - `frontend/src/components/exercise-media/ExerciseMediaPlayer.tsx`
  - `frontend/src/services/mediaService.ts`
  - `frontend/src/data/mediaManifest.ts`
- **Almacenamiento offline:** panel integrado en `SettingsSyncScreen.tsx` con espacio real ocupado, interruptor *"Descargar paquetes solo con Wi-Fi"*, *"Reproducción automática silenciosa"*, calidad preferida (`SD / HD`) y borrado de caché sin afectar los recursos base offline.

---

## 4. Validación artística y capturas reales (17/17)

Todas las capturas fueron generadas contra el build de producción real (`frontend/dist`) en Chrome headless (Playwright) y revisadas visualmente una por una. Resultado de auditoría automática: **0 desbordamientos horizontales (`overflowX: false`) y 0 imágenes rotas (`brokenImgs: 0`)** en los viewports `360×800`, `390×844`, `412×915` y `430×932`.

Ubicación: `docs/frontend/screenshots-release-2/`

1. `01-home-pecho-hombro-360x800.png` — Inicio Lunes (pecho y hombro, vista frontal 3D)
2. `02-home-pierna-390x844.png` — Inicio Miércoles (pierna completa, alternador frontal/posterior)
3. `03-home-espalda-390x844.png` — Inicio Jueves (espalda y antebrazo, vista posterior automática)
4. `04-muscle-map-front-412x915.png` — Mapa muscular anatómico frontal (20 regiones)
5. `05-muscle-map-back-412x915.png` — Mapa muscular anatómico posterior
6. `06-muscle-selected-sheet-390x844.png` — Ficha detallada de músculo (`Dorsal ancho`, datos reales y próxima rutina)
7. `07-body-measurement-waist-390x844.png` — Medición de cintura (zoom + cinta métrica curva 3D)
8. `08-body-measurement-arm-390x844.png` — Medición de brazo derecho (zoom + cinta métrica curva 3D)
9. `09-demo-press-inclinado-390x844.png` — Demostración multifase 3D de press inclinado con mancuernas
10. `10-demo-sentadilla-390x844.png` — Demostración anatómica 3D de sentadilla libre + pestañas técnicas
11. `11-demo-remo-390x844.png` — Demostración anatómica 3D posterior de remo en polea baja
12. `12-warmup-hombros-390x844.png` — Calentamiento guiado de hombros (secuencia 3 fases 3D)
13. `13-warmup-pierna-390x844.png` — Calentamiento guiado de pierna/cadera (secuencia 3 fases 3D)
14. `14-cooldown-stretches-390x844.png` — Vuelta a la calma y estiramientos finales (anatomía 3D azul)
15. `15-media-player-workout-360x800.png` — Reproductor desplegado en entrenamiento (360×800)
16. `16-exercise-library-390x844.png` — Biblioteca de ejercicios con miniaturas anatómicas 3D
17. `17-workout-summary-430x932.png` — Resumen de entrenamiento con anatomía 3D trabajada y métricas reales

---

## 5. Resultados de pruebas y compilación Android

### Comandos ejecutados y resultados

| Comando | Resultado | Detalle |
|---|---|---|
| `npm --prefix frontend run typecheck` | **PASS (0 errores)** | Incluye `../shared/**/*.ts` en TypeScript estricto. |
| `npm --prefix frontend test` | **PASS (7/7 archivos, 26/26 tests)** | Incluye `pc.integration.test.ts` (sync real contra SQLite del backend), `release1.test.tsx`, `rc2-anatomy.test.tsx`, `e2e-flows.test.tsx`, `offline.test.ts`, `weights.test.ts`, `ui.test.tsx`. |
| `npm --prefix frontend run build` | **PASS (8.37 s)** | Bundle de producción limpio en `frontend/dist`. |
| `npx cap sync android` | **PASS (0.72 s)** | 9 plugins Capacitor sincronizados + activos 3D y WebP copiados a `android/app/src/main/assets/public`. |
| `.\gradlew.bat assembleDebug --no-daemon` | **PASS (37 s)** | JDK 21 + Android SDK 35. |

### Comparativa de APK y verificación de actualización

| Versión | Ruta | Tamaño exacto | `versionCode` | `versionName` | SHA-256 firma |
|---|---|---|---|---|---|
| 1.0 Dev | `TRUE-Gym-1.0-debug.apk` | 25,352,043 B (25.35 MB) | `1` | `1.0` | `4a40c146...356d69` |
| 1.0 RC1 | `frontend/TRUE-Gym-1.0-RC1-debug.apk` | 25,797,496 B (25.80 MB) | `2` | `1.0-RC1` | `4a40c146...356d69` |
| **1.0 RC2** | **`frontend/TRUE-Gym-1.0-RC2-debug.apk`** | **26,544,063 B (26.54 MB)** | **`3`** | **`1.0-RC2`** | **`4a40c146...356d69`** |

- **`applicationId` preservado:** `com.truegym.app`.
- **Diferencia RC1 → RC2:** solo **+746 KB (+0.75 MB)** incorporando anatomía 3D completa y 7 secuencias multifase animadas.
- **Compatibilidad de actualización:** misma firma digital `apksigner verify` y `versionCode` ascendente (`2 → 3`), más migración Dexie aditiva `v1 → v2`, por lo que se instala sobre RC1 sin perder historial ni preferencias. Las APK anteriores permanecen intactas.

---

## 6. Pendientes reales y bloqueos

1. **Secuencias visuales / videos MP4 adicionales para los 36 ejercicios restantes y estiramientos específicos:** la cuota del generador de imágenes (`gemini-nano-banana-3`) alcanzó su límite diario (`HTTP 429 RESOURCE_EXHAUSTED`, reinicio ~5h) tras generar las 3 figuras anatómicas base y 7 tiras multifase (5 ejercicios prioritarios + 2 calentamientos). En la siguiente ventana de cuota o mediante paquetes descargables servidos por el PC personal se pueden añadir secuencias para Sentadilla, Remo, Hip Thrust, Curl, Tríceps y Estiramientos sin cambios de arquitectura (solo añadiendo entradas a `mediaManifest.ts` o sirviendo el manifiesto remoto).
2. **Endpoints multimedia en el servidor personal (dependiente de backend / Claude):** documentados en [MEDIA_BACKEND_REQUIREMENTS.md](./MEDIA_BACKEND_REQUIREMENTS.md) (`GET /media/manifest`, `GET /media/files/:id` con `Accept-Ranges`).
3. **Validación biomecánica profesional:** las descripciones técnicas y las secuencias visuales tienen revisión visual, pero no validación clínica ni fisioterapéutica formal.
4. **Firma de producción (release keystore):** continúa configurada mediante variables de entorno externas (`TRUEGYM_KEYSTORE_*`) para que el usuario firme su versión de distribución sin almacenar claves en código.
