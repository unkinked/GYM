# TRUE Gym — Licencias y Fuentes de Recursos Visuales (RC2)

Última actualización: 2026-12-14

Este documento registra la procedencia, autoría, licencia, permisos de modificación/redistribución y estado de revisión técnica de todos los recursos anatómicos y multimedia utilizados en `frontend/public/anatomy/` y `frontend/public/media/`.

---

## 1. Investigación de fuentes externas evaluadas (y descartadas)

Antes de generar recursos propios para TRUE Gym, se evaluaron alternativas open source y públicas:

| Fuente evaluada | Licencia encontrada | Decisión | Motivo |
|---|---|---|---|
| **yuhonas/free-exercise-db** (GitHub) | JSON bajo *The Unlicense*; **imágenes explícitamente NO cubiertas por The Unlicense** (origen web sin limpieza de copyright confirmada). | **Descartada** | Riesgo legal de redistribución de imágenes sin licencia verificada. |
| **wger Workout Manager** (`wger-project/wger`) | Código bajo AGPL-3.0; SVGs/medios bajo CC BY-SA 3.0 / 4.0 (copyleft *ShareAlike*). | **Descartada** | Cláusula ShareAlike incompatible con distribución cerrada y estilo vectorial médico plano inconsistente con la estética oscura 3D de TRUE Gym. |
| **Wikimedia Commons** (`Muscles front and back.svg`) | CC BY-SA 4.0. | **Descartada** | Estilo plano médico y requisito ShareAlike. |
| **Apps comerciales** (MuscleWiki, Hevy, Strong, Muscle & Motion, JEFIT) | Propietarias / todos los derechos reservados. | **Descartada** | Prohibido copiar, descargar o hacer hotlinking. |

---

## 2. Recursos originales integrados en TRUE Gym RC2

Todos los recursos rasterizados y máscaras anatómicas de TRUE Gym RC2 son **obras originales generadas a medida para el proyecto TRUE Gym** (estética Performance Dark 3D en grafito `#343B43` y acento lima `#C4FF43`), sin dependencias externas ni hotlinking, 100 % disponibles offline dentro de la aplicación.

### 2.1 Anatomía humana base 3D (`frontend/public/anatomy/`)

| Archivo | Descripción | Autor / Herramienta | Licencia | Uso y redistribución | Revisión |
|---|---|---|---|---|---|
| `anatomy/front/male-athletic-front.webp` | Figura anatómica masculina atlética 3D vista frontal (fondo transparente RGBA, 540×960 WebP). | TRUE Gym (generado con Nano Banana + procesado local con Pillow) | Propiedad del proyecto TRUE Gym (uso libre dentro de la app y distribuciones autorizadas). | Permitida modificación y empaquetado offline en APK. Sin atribución de terceros requerida. | Revisado visualmente en RC2. |
| `anatomy/back/male-athletic-back.webp` | Figura anatómica masculina atlética 3D vista posterior (fondo transparente RGBA, 540×960 WebP). | TRUE Gym (generado con Nano Banana + procesado local con Pillow) | Propiedad del proyecto TRUE Gym. | Permitida modificación y empaquetado offline en APK. | Revisado visualmente en RC2. |
| `anatomy/side/male-athletic-side.webp` | Figura anatómica masculina atlética 3D vista lateral perfil derecho (fondo transparente RGBA, 540×960 WebP). | TRUE Gym (generado con Nano Banana + procesado local con Pillow) | Propiedad del proyecto TRUE Gym. | Permitida modificación y empaquetado offline en APK. | Revisado visualmente en RC2. |
| `src/components/anatomy/anatomyRegions.ts` | Máscaras SVG vectoriales anatómicas calibradas por coordenadas para 20 grupos musculares (frontal, posterior y lateral) y 14 zonas de medición corporal con cinta métrica curva. | TRUE Gym (diseño original calibrado pixel a pixel sobre las figuras 3D) | Propiedad del proyecto TRUE Gym. | Permitida modificación y redistribución en la app. | Calibrado sobre cuadrícula de referencia y verificado en capturas RC2. |

### 2.2 Secuencias ilustradas multifase de ejercicios (`frontend/public/media/exercises/`)

Cada secuencia incluye 3 fotogramas clave (`phase-1.webp` posición inicial, `phase-2.webp` recorrido medio / máxima tensión, `phase-3.webp` posición final), una animación WebP en bucle (`sequence.webp`) y una miniatura (`media/thumbnails/<slug>.webp`).

| Slug / Ejercicio | Contenido real | Autor / Herramienta | Licencia | Estado de revisión técnica |
|---|---|---|---|---|
| `press-inclinado-mancuernas` (Press inclinado con mancuernas) | Secuencia ilustrada de 3 fases + WebP animado (no es video MP4 grabado). | TRUE Gym (Nano Banana + Pillow) | Propiedad del proyecto TRUE Gym | `visual_reviewed` (revisado visualmente; **sin validación biomecánica clínica formal**). |
| `press-plano-barra` (Press plano con barra) | Secuencia ilustrada de 3 fases + WebP animado. | TRUE Gym (Nano Banana + Pillow) | Propiedad del proyecto TRUE Gym | `visual_reviewed` (revisado visualmente; sin validación biomecánica clínica). |
| `press-hombro-mancuernas` (Press de hombro con mancuernas) | Secuencia ilustrada de 3 fases + WebP animado. | TRUE Gym (Nano Banana + Pillow) | Propiedad del proyecto TRUE Gym | `visual_reviewed` (revisado visualmente; sin validación biomecánica clínica). |
| `elevaciones-laterales` (Elevaciones laterales) | Secuencia ilustrada de 3 fases + WebP animado. | TRUE Gym (Nano Banana + Pillow) | Propiedad del proyecto TRUE Gym | `visual_reviewed` (revisado visualmente; sin validación biomecánica clínica). |
| `jalon-pecho` (Jalón al pecho en polea) | Secuencia ilustrada de 3 fases + WebP animado. | TRUE Gym (Nano Banana + Pillow) | Propiedad del proyecto TRUE Gym | `visual_reviewed` (revisado visualmente; sin validación biomecánica clínica). |

### 2.3 Secuencias ilustradas de calentamiento (`frontend/public/media/warmups/`)

| Slug / Movimiento | Contenido real | Autor / Herramienta | Licencia | Estado de revisión técnica |
|---|---|---|---|---|
| `wu-shoulder-circles` (Círculos de hombros / movilidad tren superior) | Secuencia ilustrada de 3 fases + WebP animado. | TRUE Gym (Nano Banana + Pillow) | Propiedad del proyecto TRUE Gym | `visual_reviewed` (no sustituye indicación médica). |
| `wu-hip-mobility` (Movilidad dinámica de cadera y piernas / zancada con apertura) | Secuencia ilustrada de 3 fases + WebP animado. | TRUE Gym (Nano Banana + Pillow) | Propiedad del proyecto TRUE Gym | `visual_reviewed` (no sustituye indicación médica). |

---

## 3. Tipografía e iconografía (heredado de RC1, verificado offline)

| Recurso | Paquete | Licencia | Atribución |
|---|---|---|---|
| **Space Grotesk** | `@fontsource/space-grotesk` | SIL Open Font License 1.1 (OFL-1.1) | Florian Karsten |
| **Manrope** | `@fontsource/manrope` | SIL Open Font License 1.1 (OFL-1.1) | Mikhail Sharanda |
| **Lucide Icons** | `lucide-react` | ISC License | Lucide Contributors |

---

## 4. Pipeline del Avatar 3D Propio y Clips Piloto (Post-RC3 · 2026-12-15)

Conforme a la decisión definitiva del usuario (**cero vídeos de personas reales**; todas las demostraciones las protagoniza el avatar anatómico 3D propio de TRUE Gym), se auditaron por separado las licencias de herramienta, malla base, esqueleto, texturas/materiales, equipamiento y animaciones:

| Componente | Recurso / Herramienta | Versión / Fecha | URL oficial verificada | Autor | Licencia exacta (verificada) | Redistribución en app | Atribución requerida |
|---|---|---|---|---|---|---|---|
| **Motor de modelado, rigging y render** | **Blender** (portátil) | `4.2.9 LTS` (2025-04-15, hash `a10f621e649a`) | https://download.blender.org/release/Blender4.2/blender-4.2.9-windows-x64.zip | Blender Foundation | **GPL v3** para el ejecutable. Los renders MP4, WebP, GLB y `.blend` creados pertenecen al autor y **no** heredan GPL. | Sí (sin restricción copyleft sobre salidas) | No |
| **Malla base humana y esqueleto** | **MPFB2** (MakeHuman Plugin for Blender — `game_engine` 53 huesos) | Build `20261010` / tag `v2.0.18` (2026-10-11), verificado 2026-12-15 | https://github.com/makehumancommunity/mpfb2 (`LICENSE.ASSETS.md` y `LICENSE.CODE.md`) y https://extensions.blender.org/add-ons/mpfb | MakeHuman Community | Código del complemento: **GPL v3**. **Malla base, targets y esqueletos del núcleo (`LICENSE.ASSETS.md`): Creative Commons CC0 1.0 Universal** (renuncia completa de derechos, verificada en fuente primaria). | Sí (malla derivada GLB, esqueleto y renders redistribuibles libremente) | No |
| **Materiales y zonas musculares** | Shaders PBR procedurales TRUE Gym (`#3A3D40`, `#14181C`, `#C4FF43`, `#3F6B16`) | v1 (2026-12-15) | `frontend/avatar-pipeline/build_avatar_pilots.py` | TRUE Gym Studio | **`TRUEGYM-OWN`** (obra propia generada por script reproducible). | Sí | No |
| **Equipamiento 3D** | `dumbbell-v1`, `incline-bench-v1`, `barbell-olympic-v1`, `plate-20kg-v1`, `squat-rack-v1` | v1 (2026-12-15) | `frontend/avatar-pipeline/build_avatar_pilots.py` | TRUE Gym Studio | **`TRUEGYM-OWN`** (modelado procedural propio en Blender sin marcas comerciales). | Sí | No |
| **Animaciones y clips piloto MP4/GLB** | `press-inclinado-mancuernas`, `curl-mancuernas`, `sentadilla-barra` | v1 (2026-12-15) | `frontend/avatar-pipeline/build_avatar_pilots.py` | TRUE Gym Studio | **`TRUEGYM-OWN`** (fotogramas clave biomecánicos originales con solver analítico IK de 2 huesos). | Sí | No |

### Fuentes 3D descartadas (y motivos registrados)
- **Mixamo (Adobe):** descartado por requerir cuenta Adobe y prohibir redistribuir recursos individuales.
- **Z-Anatomy:** descartado para la malla del avatar por cláusula **CC BY-SA 4.0** (ShareAlike).
- **Modelos de equipamiento de Sketchfab:** descartados porque la descarga requiere crear cuenta y conlleva atribución CC BY de terceros; se modeló equipamiento propio limpio en Blender.
- **Vídeos de personas reales (Wikimedia Commons):** descartados por decisión explícita del usuario; los 11 archivos del ensayo anterior permanecen aislados y sin publicar en `backend/data/media-quarantine/`.

### Estado de revisión técnica
- Los 3 clips piloto generados (`press-inclinado-mancuernas`, `curl-mancuernas`, `sentadilla-barra`) incluyen `extra.needsVisualReview: true` y entran al backend como `technical_ok` **sin publicar** hasta que el usuario los apruebe visualmente en `http://localhost:3000/server` (no se presentan como técnica certificada ni como cobertura publicada hasta su aprobación explícita).
- Los binarios pesados generados (`.mp4`, `.glb`, `.webp`) se mantienen fuera de Git (`frontend/avatar-pipeline/.gitignore` ignora `out/`) y pueden reproducirse en cualquier momento ejecutando `frontend/avatar-pipeline/run-pilots.ps1`.

---

## 5. Demostraciones 3D dentro de la app (2026-12-23)

| Componente | Archivo | Autor | Licencia | Atribución requerida |
|---|---|---|---|---|
| **Maniquí articulado** | `frontend/public/models/mannequin.bin`, generado por `frontend/mannequin/build_mannequin.py` | TRUE Gym | **`TRUEGYM-OWN`**: malla calculada con fórmulas propias, sin modelos, escaneos ni texturas de terceros. | No |
| **Movimientos y equipo** | `frontend/src/motion/` | TRUE Gym | **`TRUEGYM-OWN`**: posturas escritas a mano, sin captura de movimiento. | No |
| **Three.js** | `three` 0.180 (npm) | mrdoob y colaboradores | **MIT** | Conservar el aviso de licencia |

Las animaciones son orientativas y no están revisadas por un profesional.
