# TRUE Gym — Arquitectura Frontend y Sistema de Diseño (Release 1.0)

## 1. Dirección artística — Performance Dark 1.0
- **Identidad visual**: estética deportiva de alto contraste (`#080A0C` negro profundo, `#111417` grafito, `#191D21` superficie elevada, `#C4FF43` verde lima TRUE principal, `#91D632` verde secundario, `#4C8DFF` azul eléctrico, `#9B7BFF` violeta, `#FFAD42` naranja, `#FF5C65` rojo señal) con personalización en vivo de color de acento y tema claro opcional (`data-accent`, `data-theme`, `data-reduced-motion`).
- **Tipografía local 100% offline**: `Space Grotesk` (títulos editoriales, métricas y temporizadores) + `Manrope` (interfaz y cifras tabulares `tabular-nums`), empaquetadas localmente con `@fontsource/*` (licencia OFL 1.1).
- **Animaciones y microinteracciones**: `motion` para React (`MotionConfig` respetando preferencia del sistema y ajuste manual de movimiento reducido), anillos de progreso SVG (`ProgressRing`), indicador deslizante de pestaña activa y feedback háptico nativo.

## 2. Arquitectura de módulos (`/frontend/src`)
- `design-system/`: tokens CSS (`tokens.css`), `BrandLogo`, `Button`, `Card` (incl. superficie heroica editorial), `Badge`, `Input`, `BottomSheet` (Portal `document.body` z-80), `ConfirmDialog` (Portal `document.body` z-90), `SegmentedControl`, `EmptyState`, `ProgressRing`, `ExerciseIllustration`, `WarmupIllustration`.
- `components/`:
  - `MuscleMapInteractive.tsx`: mapa anatómico frontal y posterior 100% SVG interactivo.
  - `BodyMeasurementSilhouette.tsx`: silueta corporal interactiva con 10 zonas tocables.
  - `WeightPickerSheet.tsx`: selector interactivo de placas de máquina, calculadora SVG de barra con cálculo inverso desde peso objetivo, mancuernas por mano/combinada y carga corporal/asistida.
  - `RestTimerOverlay.tsx`: temporizador circular pausable basado en timestamp real (`targetEndMs`).
  - `TechniqueGuideSheet.tsx`: guía técnica multinivel (`Completo` / `Resumido` / `Bajo demanda`) persistible por ejercicio.
  - `ExerciseSwapSheet.tsx`, `SyncBadge.tsx`, `ToastHost.tsx`.
- `data/`: `warmupCatalog.ts` (secuencias offline de calentamiento dinámico, movilidad específica, series de aproximación y vuelta a la calma).
- `persistence/`: `db.ts` (Dexie IndexedDB), `sqliteAdapter.ts` (SQLite Android nativo con reporte explícito de errores sin ocultar fallos), `seedData.ts` (UUIDs sincronizados con el catálogo de backend y `queueTemplate` preservados de Codex).
- `services/`: `apiClient.ts`, `syncEngine.ts` (orden topológico, detección de rechazos y conflictos, estados reales `local_saved | synced | pending | offline | syncing | conflict | error`), `storageService.ts`.
- `repositories/`: `baseRepo`, `profileRepo`, `catalogRepo`, `routineRepo`, `workoutRepo`, `gymRepo`, `rotationRepo`.
- `navigation/`: `AppRouter`, `BottomNav` (5 destinos con botón central Entrenar destacado), `ActiveWorkoutBanner` (minirreproductor flotante con barra de progreso y pausa rápida).
- `screens/`: `OnboardingScreen`, `HomeScreen`, `PreWorkoutScreen`, `WarmupPlayerScreen`, `WorkoutScreen` (Modo Enfoque + Modo Lista), `CooldownScreen`, `WorkoutSummaryScreen` (tarjeta PNG exportable sin datos personales), `WorkoutDetailScreen`, `RoutinesScreen`, `RoutineEditorScreen`, `ExerciseLibraryScreen`, `MuscleMapScreen`, `ProgressScreen`, `MyGymScreen`, `RotationScreen`, `HevyImportScreen`, `ProfileScreen`, `PersonalizationScreen`, `SettingsSyncScreen`.
