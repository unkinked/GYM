# RC3 — Informe del servidor real (backend)

**Fecha:** 2026-12-14. **Versión:** backend 1.2.0, contrato 1.2.0, esquema de base v4.
**Alcance:** `/backend`, `/shared`, `/docs/backend`, `/server-tools`. `/frontend` sólo se consultó, en modo lectura.

## 1. Estado actual

| Elemento | Estado |
|---|---|
| Servidor | **En marcha** en este PC, iniciado con `server-tools\Start-TrueGym.ps1` (proceso oculto, sin servicio ni tarea programada). |
| Superficie local | `http://localhost:3000`, sólo en loopback. Panel en `http://localhost:3000/server`. |
| Superficie LAN | `https://192.168.1.50:3443`. Adaptador «Ethernet» (Intel I219‑LM), subred /25, perfil de red **Privado**. Certificado emitido por la CA local de TRUE Gym (P‑256), válido hasta 2029‑03‑18. |
| Superficie remota | **Desactivada** (`REMOTE_ENABLED=false`). No se ha abierto ningún túnel. |
| Firewall de Windows | **Sin cambios.** La regla mínima está preparada pero **no aplicada** (necesita tu autorización y permisos de administrador). Sin ella, el teléfono no podrá conectar. |
| Inicio automático | **No activado.** El script está preparado. |
| Teléfono | **Sin probar desde Android.** Todas las pruebas se hicieron desde este PC. |

## 2. Datos personales: protección y migraciones

Secuencia seguida en cada migración:

1. copia previa verificada;
2. ensayo en una copia aislada;
3. verificación;
4. aplicación a la base real;
5. nueva verificación.

| Paso | Resultado |
|---|---|
| Copia inicial RC3 | `true-gym-2026-12-14T19-15-07-749Z-pre-rc3` (verificada) |
| 0002 + 0003 (servidor, vinculación, multimedia) | Ensayada en copia y aplicada a la base real. Copia previa automática `…19-41-17-276Z-pre-migracion-0002`. |
| 0004 (biblioteca del avatar 3D: tipos de recurso, dependencias, publicación) | Ensayada en copia (`rc3-rehearsal4`) y aplicada a la base real. Copia previa automática `…20-14-01-515Z-pre-migracion-0004`. |
| Copia manual posterior | `…20-25-34-531Z-manual`. Verificada: integridad ok, SHA‑256 ok. |
| Prueba de restauración | La última copia se restauró en un directorio aislado: integridad ok, 0 claves foráneas rotas, recuentos idénticos. |

**Recuentos de la base real, antes y después de todo RC3 (idénticos):**

| Dato | Valor |
|---|---|
| Entrenamientos | **41** |
| Series | **704** |
| Repeticiones | **6830** |
| Series corregidas a 21,75 kg (antes 217,5) | **2**, se conservan |
| Integridad / claves foráneas rotas | ok / 0 |
| Rutina semanal personal | 1 (se conserva) |
| Historial Hevy | completo, sin reimportar |

No se borró, reinicializó, reemplazó ni reimportó nada. Las pruebas usan bases en memoria y directorios temporales.

## 3. Lo implementado

- **Servidor multi‑superficie** (`src/index.ts`):
  - superficie local para el panel; superficie LAN con HTTPS y filtro por subred; superficie remota opcional;
  - detección automática del adaptador LAN (descarta adaptadores virtuales y elige el perfil Privado);
  - CA y certificado locales generados con openssl;
  - `running.json` y parada ordenada.
- **Panel** `/server`, tema oscuro y lima. Sólo con Host local, clave de administración en el fragmento `#k=` y CSP estricta. Secciones:
  - servidor, direcciones, base de datos y copias;
  - vinculación por QR con cuenta atrás y confirmación del teléfono vinculado;
  - dispositivos (con revocación), biblioteca multimedia (revisión, publicación, retirada y rechazo), errores y conectividad.
- **Vinculación QR** `truegym-pair` v1:
  - el QR no lleva contraseñas, tokens, claves ni credenciales de ngrok;
  - código de un solo uso con caducidad de 5 min;
  - 10 fallos en 10 min invalidan todos los códigos;
  - re‑vincular revoca los tokens anteriores; código manual alternativo; huellas TLS para fijar el servidor.
- **Sincronización inicial:** `/sync/initial/summary` y `/sync/initial/plan`, que clasifica por claves naturales sin escribir. `/sync/status.complete` sólo es verdadero sin cambios pendientes, conflictos, rechazos ni archivos multimedia pendientes.
- **Biblioteca multimedia del avatar 3D** (cambio de estrategia del usuario):
  - carpetas `avatars, skeletons, animations, equipment, textures, materials, rendered, thumbnails, manifests, licenses, incoming`;
  - avatar, esqueleto y equipamiento compartidos como dependencias, descargados una sola vez;
  - importador validado `npm run media:import`;
  - publicación sólo tras revisión;
  - Range/206/416, ETag = SHA‑256, 304, If‑Range y planes de descarga sin duplicados.
- **Vídeos de personas reales:** suspendidos. Los 11 descargados durante el ensayo están en cuarentena, sin publicar (`RC3_MEDIA_LICENSES.md`). `media:fetch` está deshabilitado.
- **Copias:** automáticas cada 24 h con el servidor en marcha y 14 conservadas; manuales. Incluyen la base, las fotos, el manifiesto multimedia (sin duplicar archivos pesados) y la identidad del servidor. Las claves TLS y la clave del panel no se copian.
- **`/server-tools`:**
  - scripts Start, Stop, Restart, Status, Backup y Open‑Panel, más lanzadores `.cmd`;
  - firewall, inicio automático y accesos directos preparados pero no ejecutados;
  - funcionan con rutas con espacios y están guardados en UTF‑8 con BOM para PowerShell 5.1.

## 4. Errores encontrados y corregidos durante la verificación real

1. **Clave del panel perezosa:** sólo se creaba con la primera petición al panel, y los scripts no podían pedir el estado ni la parada ordenada. Ahora se crea al arrancar.
2. **Acentos rotos en PowerShell 5.1:** los `.ps1` sin BOM se leían como ANSI. Se añadió el BOM.
3. **«Rutina activa» vacía:** la rutina semanal personal se guarda como plantilla del usuario y RC3 sólo buscaba rutinas no plantilla. La cobertura salía 0/0 y el resumen inicial no tenía rutina activa. Ahora la regla es la rutina propia más reciente o, si no hay, la plantilla personal. Resultado: **0/31** ejercicios con animación. Tiene prueba de regresión.
4. **Carrera al invalidar códigos de vinculación:** un código invalidado seguía siendo válido durante el mismo milisegundo. Ahora la caducidad se fija en el pasado y la comparación es inclusiva.

## 5. Pruebas

**Backend: `npm test` → 12 archivos, 74 superadas, 1 omitida, 0 fallos.** La omitida sólo se ejecuta con `HEVY_DIR` apuntando a los CSV reales, y en modo lectura. `tsc --noEmit`: sin errores.

| Requisito | Dónde se cubre | Resultado |
|---|---|---|
| Info pública sin secretos; panel con Host local, clave y Origin | `rc3.test.ts` | ✅ |
| QR: formato, un solo uso, confirmación en el panel, rotación, revocación | `rc3.test.ts` | ✅ |
| Caducidad, invalidación manual, bloqueo por fallos | `rc3.test.ts` | ✅ |
| LAN sólo en la subred; remoto sin vinculación ni vídeos | `rc3.test.ts` | ✅ |
| TLS real con CA fijada (sin la CA falla) | `rc3.test.ts` y verificación en vivo | ✅ |
| Plan de sincronización inicial y completitud | `rc3.test.ts` | ✅ |
| Range/206/416, ETag/304, If‑Range, HEAD, `access_token`, rutas seguras, archivos faltantes, versionado | `rc3.test.ts` | ✅ |
| Copias con manifiesto multimedia y restauración aislada | `rc3.test.ts` y prueba real | ✅ |
| Avatar 3D: importación sin publicar, publicación tras revisión, dependencias una vez y primero, `keep` por hash, GLB/WebP servidos, retirada en el manifiesto incremental | `avatar-media.test.ts` | ✅ |
| No publicar pendientes ni rechazados; reimportar sin copiar; cambio real ⇒ nueva versión | `avatar-media.test.ts` | ✅ |
| Paquetes inválidos (path traversal, SHA‑256, firma, ejercicio, músculo, carpeta, dependencia, licencia) rechazados sin efectos | `avatar-media.test.ts` | ✅ |
| Rutina personal en plantilla = rutina activa (regresión) | `avatar-media.test.ts` | ✅ |
| Contrato `openapi.yaml` 1.2.0 válido; rutas RC3 documentadas | `contract.test.ts` | ✅ |
| Funcionalidad de Release 1 (sincronización, Hevy, progresión, copias…) | resto de archivos | ✅ |

**Verificación en vivo desde este PC con el servidor real:**

- `/api/v1/health` responde ok.
- Panel: 200 con Host local; 401 sin clave; 403 con un Host ajeno.
- HTTPS LAN con la CA fijada: 200. Sin la CA: rechazado (`UNABLE_TO_VERIFY_LEAF_SIGNATURE`). `/server` en LAN: 404. API sin token: 401.
- QR generado: 8 campos, sin secretos, URL LAN y huellas TLS. Se invalidó inmediatamente.
- La prueba de conectividad confirma que **no existe la regla de firewall**.

> **Una prueba en localhost o desde este PC no es una prueba desde el teléfono Android.** La conexión real del teléfono queda pendiente de: aplicar la regla de firewall, instalar un APK firmado y estar en la misma red.

**No ejecutado:** la prueba `pc.integration` del frontend. La carpeta es de sólo lectura para el backend y ejecutar sus pruebas podría escribir cachés en ella.

## 6. Multimedia: situación real

- **Animaciones del avatar disponibles: 0.** **Vídeos publicados: 0.**
- Cobertura en `shared/RC3_MEDIA_COVERAGE.json`: 101 elementos.
  - Ejercicios: 63 entradas (37 de la rutina por día, 5 variantes, 21 sustituciones), 31 ejercicios activos distintos. Movimientos: 38.
  - Estados: `illustration_only` 16 (las 5 secuencias de 3 fases del frontend y 10 movimientos de calentamiento ilustrados), `pending_source` 84 (pendientes de animación), `unavailable` 1 (Farmer Walk).
- Pilotos para Antigravity: press inclinado con mancuernas, curl con mancuernas y sentadilla con barra (`shared/AVATAR_MEDIA_CONTRACT.md` §11).
- Capacidad del PC para renderizar: `AVATAR_3D_RESEARCH.md` §3.
  - i7‑10700 de 8 núcleos y 16 GB de RAM.
  - Sólo gráfica integrada UHD 630: Cycles por GPU no disponible; Eevee sin verificar.
  - Blender y FFmpeg no están instalados; no se instaló nada.

## 7. Firma del APK

Estrategia en `shared/RC3_CONTRACT.md` §9:

- un keystore de release fuera del repositorio;
- `applicationId com.truegym.app` fijo;
- el primer APK instalado en el teléfono ya debe ser de release;
- `TRUE-Gym-1.0-debug.apk` se conserva sólo como respaldo de desarrollo.

Generar el keystore y compilar el APK le corresponde al frontend o al usuario. El backend no lo ha hecho.

## 8. Pasos que requieren al usuario

1. **Autorizar y aplicar la regla de firewall.** PowerShell como administrador: `server-tools\Add-TrueGymFirewallRule.ps1` (primero con `-WhatIf`).
2. **Conectar el teléfono a la misma red que el PC.** El PC está en una subred /25 por cable; si esa red aísla el Wi‑Fi, usar la red de casa.
3. **Crear el keystore de release** e instalar el primer APK firmado con él.
4. **Vincular el teléfono** con el QR del panel y confirmarlo allí.
5. **Opcional:** activar el inicio automático (`Enable-TrueGymAutostart.ps1`).
6. **Opcional:** autorizar la instalación de Blender, si se quiere renderizar en este PC.
7. **Opcional:** ngrok (cuenta y token propios; ver la guía de conexión).
8. **Decidir** si borrar la cuarentena de vídeos (`backend/data/media-quarantine/`).
