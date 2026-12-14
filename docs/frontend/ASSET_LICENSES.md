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

## 4. Transparencia sobre recursos pendientes

- **Videos MP4 H.264 / WebM:** Actualmente existen **0 videos MP4/WebM empaquetados dentro de la APK** para mantener el peso controlado y porque no se incluyeron grabaciones de terceros sin licencia verificada. El componente `ExerciseMediaPlayer` y el servicio `mediaService.ts` están completamente preparados para reproducir y almacenar en caché paquetes MP4/WebM descargados desde el servidor personal del usuario (ver `docs/frontend/MEDIA_BACKEND_REQUIREMENTS.md`).
- **Ejercicios y calentamientos sin secuencia multifase dedicada:** Muestran una vista anatómica 3D profesional con resaltado de músculos principales y secundarios en vivo (`AnatomyViewer` / `ExerciseMusclePreview`) junto con las instrucciones técnicas disponibles, sin figuras de palitos ni reproductores vacíos.
