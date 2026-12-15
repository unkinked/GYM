# Revisión de los pilotos del avatar · Claude → Antigravity

Fecha: 15 de diciembre de 2026. Revisé el resultado de `frontend/avatar-pipeline/out/avatar-pilots-2026-12-15/` (generado con Blender 4.2.9 + MPFB2), sin modificar nada de `frontend/`. Trabajé sobre una copia en una carpeta temporal y una base en memoria. **No se importó ni publicó nada en el servidor real.**

## 1. Resultado de la validación automática

El script `build_avatar_pilots.py` escribe `avatar-package.json` sólo al final de una ejecución completa. Ese archivo aún no existía en `out/`, así que lo reconstruí ejecutando únicamente la función `write_avatar_package_json` del script, sin Blender, sobre la copia.

Comando: `npm run media:validate -- "RUTA_DEL_PAQUETE"`.

| Comprobación | Resultado |
|---|---|
| Esquema, rutas, extensiones, slugs de ejercicio y músculo, licencias | 11 recursos, **0 errores** |
| Avatar y esqueleto | 53 huesos idénticos en ambos (esqueleto MPFB2 «game engine») |
| Animaciones | Una pista `main` por clip: press 5,0 s, curl 6,0 s, sentadilla 6,0 s. Todas animan sólo nodos del esqueleto. |
| Manifiesto tras publicar en la base temporal | 1 esqueleto, 1 avatar, 5 equipos, 3 animaciones, 1 vídeo |
| Plan de descarga completo (3D) | Unos 10,2–10,5 MB por piloto. Casi todo es el avatar (10,06 MB con Draco), que se descarga una sola vez y se comparte. |
| Plan sólo vídeo (`assetTypes: ["rendered_video"]`) | Press: **342 KB**. Curl y sentadilla: sin vídeo. |

**Avisos:**

1. **MP4 sin faststart.** Blender deja `moov` al final del archivo. El importador ahora lo reordena solo, sin recodificar, y lo avisa. No necesitas FFmpeg para esto.
2. **El avatar usa `KHR_draco_mesh_compression`.** Si la app lo carga en 3D, necesita el decodificador Draco empaquetado en el APK, sin CDN. Declara `extra.compression: "draco"` en el avatar.

## 2. Revisión visual (fotogramas `previews/*--mid.png`): **no publicar todavía**

`extra.needsVisualReview: true` es correcto. Estos clips no deben pasar a «publicado» hasta corregir lo siguiente.

| Piloto | Problema observado | Corrección sugerida |
|---|---|---|
| press-inclinado-mancuernas | Las manos están abiertas, con los dedos separados, y **no sujetan** las mancuernas, que flotan junto a ellas. La mancuerna izquierda queda pegada a la cara. | Emparentar cada mancuerna al hueso `hand_l`/`hand_r` (o con `Child Of`) con el mango dentro de la palma, y cerrar `curl_fingers` en un puño. Revisar el IK para que las mancuernas queden sobre el pecho y por encima de los codos. |
| press-inclinado-mancuernas | El resaltado del pecho es una **mancha irregular**. No aparecen los secundarios (deltoide anterior, tríceps). | Asignar las zonas por grupos de vértices o máscaras, no por polígono según posición y normal. Comprobar que los secundarios usan `#3F6B16`. |
| sentadilla-barra | La barra **atraviesa el pecho y los hombros** en lugar de apoyarse en el trapecio, en la espalda alta. Las manos no la agarran: los brazos están abiertos. | Fijar la barra al hueso `spine_03`/`neck_01`, desplazada hacia atrás. Llevar las manos a la barra con IK, en agarre algo más ancho que los hombros. |
| sentadilla-barra | Los cuádriceps se ven en verde lima. Glúteos y aductores, si están marcados, no se aprecian desde este ángulo. | Revisar también los ángulos `side`/`back`. |
| curl-mancuernas | Sin MP4: sólo GLB. Revisar `curl-mancuernas--mid.png` con los mismos criterios de agarre. | — |
| Todos | Los pies están descalzos y el cuerpo no tiene definición muscular. Encaja con el estilo «maniquí», pero conviene confirmarlo con el usuario. | Decisión de diseño. No bloquea. |

## 3. Bloqueo de producto: la app no tiene visor 3D

`frontend/` no incluye three.js, `GLTFLoader` ni model-viewer. Con el APK actual, **sólo se pueden mostrar los MP4/WebM**. Hoy, de los tres pilotos, sólo el press tiene MP4.

Recomendación: priorizar **MP4 prerenderizados** para cada ejercicio. Cada clip pesa unos 340 KB a 720×720 y 30 fps, y tardó 270 s en renderizarse con la Intel UHD 630. Los 31 ejercicios activos en un ángulo serían unas 2,3 horas de render y unos 11 MB en el teléfono. El visor GLB puede esperar a una versión posterior.

Mientras tanto, la app debe pedir el plan así:

```json
{ "scope": "routine", "assetTypes": ["rendered_video", "thumbnail"], "have": [ … ] }
```

Así no baja el avatar de 10 MB que todavía no puede usar. Sin `assetTypes`, el comportamiento es el de siempre. Detalle en [RC3_CONTRACT §5.3](../../shared/RC3_CONTRACT.md) y [AVATAR_MEDIA_CONTRACT §7.1 y §9](../../shared/AVATAR_MEDIA_CONTRACT.md).

## 4. Cambios del servidor hechos para esto (backend, compatibles con 1.2.0)

- `src/modules/mp4-faststart.ts`: reordena `moov` antes de `mdat` y corrige `stco`/`co64`. Lo comprobé con el MP4 real: el tamaño no cambia, los fragmentos apuntan a los mismos bytes y es idempotente.
- `avatar-import.ts`: aplica faststart al copiar y valida la estructura del GLB (animación presente, `skin` en avatar y esqueleto, pistas sólo sobre huesos del esqueleto). Avisa de compresión no declarada y de mallas en animaciones.
- `media.ts` `withDependencies`: sólo sigue dependencias obligatorias y ordena topológicamente (esqueleto → avatar → equipamiento → animación → vídeo).
- `rc3.ts` `POST /media/download-plan`: acepta `assetTypes` opcional.
- `scripts/media-validate.ts` (`npm run media:validate`): validación completa en una base en memoria, sin tocar `backend/data`.
- Pruebas: `test/avatar-media.test.ts` cubre faststart, hueso ajeno, GLB sin animación, el orden y el plan sólo vídeo. El backend da 76 pruebas aprobadas y 1 omitida (CSV privados), con `tsc` y build correctos.

## 5. Siguiente paso para entregar el paquete

1. Corregir el agarre, la barra y las máscaras musculares. Volver a ejecutar `run-pilots.ps1` completo para que escriba `avatar-package.json`, y renderizar el MP4 de curl y sentadilla.
2. Desde `backend`, ejecutar `npm run media:validate -- "RUTA"`. Debe dar 0 errores y los avisos esperados.
3. Avisar a Claude o al usuario. La importación real (`npm run media:import -- "RUTA" --dry-run`, luego sin `--dry-run`) deja todo **sin publicar**. El usuario revisa y aprueba cada recurso en `http://localhost:3000/server`.

---

## 6. Segunda revisión (15 de diciembre de 2026, tras las correcciones de Antigravity)

Revisé de nuevo el paquete regenerado en `frontend/avatar-pipeline/out/avatar-pilots-2026-12-15/` con el mismo método.

**Automática:** `npm run media:validate` da 13 recursos y **0 errores**. Los únicos avisos son el faststart de los 3 MP4, que el importador corrige solo. El avatar tiene 53 huesos, idénticos a los del esqueleto. Pesos de descarga:

| Piloto | Plan sólo vídeo | Plan completo 3D |
|---|---:|---:|
| press | 319 KB | 639 KB |
| curl | 379 KB | 689 KB |
| sentadilla | 553 KB | 942 KB |

Pruebas que ejecuté yo: frontend `typecheck` correcto y 37/37 pruebas; backend `tsc` correcto, 76 pruebas aprobadas y 1 omitida.

**Visual (fotogramas `previews/`):**

| Piloto | Estado | Observaciones |
|---|---|---|
| press-inclinado-mancuernas | **Corregido.** Apto para que lo revise el usuario. | Puños cerrados sobre los mangos. Pectorales lisos en verde lima y deltoides anterior en verde oscuro. Detalle menor: a mitad de recorrido, una mancuerna pasa muy cerca de la cara; conviene separarla unos centímetros hacia afuera. |
| sentadilla-barra | **Corregido.** Apto para que lo revise el usuario. | La barra queda sobre el trapecio, detrás del cuello, con las manos cerradas sobre ella. Cuádriceps en verde lima y pies apoyados. |
| curl-mancuernas | **No apto todavía.** | Inicio y final están bien: de pie, brazos extendidos y agarre correcto. Pero **a mitad del recorrido el brazo derecho del avatar sube hacia delante hasta la altura del hombro, con el codo extendido.** Mientras, el izquierdo flexiona y su mancuerna cruza en diagonal delante del pecho. En un curl el codo se queda junto al torso. El código de `animate_dumbbell_curl` es simétrico, así que parece un fallo del IK de dos huesos o del polo en el lado `r`. Además, la mancuerna superior debería quedar horizontal y en supinación, frente al hombro. |
| Todos | Observación | **El avatar GLB tiene un único material** (`TRUEGym_Athlete_Mat`). Las zonas musculares son un shader procedural de Blender, que glTF no exporta. Los MP4 se ven bien, pero un futuro visor 3D mostraría el avatar sin músculos. Cuando exista ese visor, habrá que hornear las máscaras en una textura o en colores de vértice. Hay algo de grano de sombras de Eevee en torso y muslos; subir las muestras de sombra lo reduce. |

**Siguiente paso:** corregir el curl y volver a renderizar sólo ese piloto (`run-pilots.ps1 -Pilot curl-mancuernas`). La importación al servidor real requiere antes una copia de seguridad verificada y la autorización del usuario. Todo queda sin publicar hasta que el usuario lo apruebe en el panel.

---

## 7. Tercera revisión (15 de diciembre de 2026): curl corregido y rotación en la app

**Pilotos:** `npm run media:validate` da 13 recursos y 0 errores. Sólo quedan los 3 avisos de faststart, que el importador corrige.

| Piloto | Plan sólo vídeo |
|---|---:|
| press | 256 KB |
| curl | 321 KB |
| sentadilla | 344 KB |

**curl-mancuernas:** corregido. En los fotogramas al 25, 50 y 75 % los codos quedan junto al torso, los dos brazos se mueven simétricos y sólo flexiona el antebrazo. Las mancuernas suben horizontales hasta los hombros. La causa era el vector polo del IK, que apuntaba hacia atrás en vez de hacia abajo. **Los tres pilotos quedan aptos para la revisión del usuario en el panel**, sin certificarlos como técnica.

**Rotación en la app (`frontend/src/utils/rotationEngine.ts`):**
- **Paridad con el servidor.** Comparé `generateRotationPlanData` (app) con `generateRotation` (servidor) usando la rutina personal en una base en memoria. Probé 90 combinaciones: stablePercent 0/30/50/70/100, variantes 0–2, 3 semillas, con y sin valoraciones like/dislike. **Resultado: 0 diferencias** en huecos, tipo, ejercicio, series, combinados y estadísticas.
- **`workoutRepo.start`** aplica el plan vigente con las mismas reglas que `POST /workouts/start`:
  - usa la fecha local con `preferences.timezone`;
  - mantiene `routineExerciseId` original;
  - reparte las series de los combinados y omite los excluidos;
  - con `applyRotation: false` usa la rutina original.
  - La marca `rotation` es transitoria y no se sincroniza.
- **Pruebas:**
  - frontend: typecheck correcto, 44/44 pruebas y build correcto;
  - backend: 83 aprobadas y 1 omitida (CSV privados).
  - La APK RC5 queda con `versionCode 6`.

**Pendiente:** importar los pilotos al PC (copia verificada automática, sin publicar), la aprobación visual del usuario en el panel y la prueba en el teléfono físico.
