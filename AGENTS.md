# TRUE Gym · Guía para la próxima IA

**Antigravity:** continúa con la [orden de Android y avatar 3D](ANTIGRAVITY.md).

Actualización del 15 de diciembre de 2026, Post-RC3 (`1.0-RC4`, `versionCode 5`). Lee este archivo antes de cambiar código. Consulta el [informe Post-RC3 de Antigravity](docs/frontend/POST_RC3_REPORT.md) y la [revisión de pilotos](docs/backend/AVATAR_PILOTS_REVIEW.md). El primer objetivo físico pendiente es instalar en el teléfono Android (instalación limpia confirmada), vincular por QR HTTPS y recuperar el historial desde el PC; en paralelo el paquete de 3 pilotos del avatar 3D ya está producido y validado con 0 errores a espera de revisión visual e importación.

## Acuerdos del proyecto

- Un solo repositorio en main. Abre la raíz completa. Claude trabajó en backend, shared y server-tools. Antigravity trabajó en frontend y Android. Si trabajan en paralelo, coordina los cambios de contrato antes de modificar ambos lados.
- Interfaz en español. Android debe poder registrar entrenamientos con el PC apagado y sincronizar después. Servidor Windows personal con SQLite, sin suscripción, dominio comprado ni VPN en el teléfono.
- El usuario indicó que aún no había instalado la aplicación en el móvil. Confirma si esto cambió antes de decidir cómo actualizar. Conserva el paquete com.truegym.app y la clave de distribución una vez elegida.
- Nunca uses videos de personas reales. La decisión final del usuario sustituyó la búsqueda inicial de grabaciones. Mantén desactivado el descargador antiguo y fuera de publicación cualquier recurso en cuarentena. Farmer Walk continúa excluido.
- Conserva kg y lb originales, distinción por máquina y variante, peso por mano y carga total de barra. Evita sumar dos veces la barra. El viernes ligero se compara con sesiones equivalentes.

## Antes de trabajar

1. Comprueba la rama, los cambios locales y el historial con git status -sb y git log -5 --oneline. No sobrescribas cambios de otro agente.
2. Sigue el [README](README.md) para instalar dependencias en ambas carpetas. Un clon limpio no contiene la base personal, archivos de Hevy, videos, claves ni APK. En otro PC, empezar con una base vacía es normal.
3. En el PC original, verifica el estado del servidor existente antes de iniciar otra instancia. No reemplaces .env ni regeneres certificados o claves de una instalación existente. Usa bases temporales para pruebas. Antes de migrar datos reales, crea y comprueba una copia consistente y ensaya la restauración en otra carpeta.
4. No subas datos personales, fotos, CSV, bases, respaldos, certificados privados, tokens, contraseñas ni claves de firma a Git. No publiques el panel administrativo en la red.

## P0 · Android y sincronización real

Consulta el [informe de Claude](docs/backend/RC3_SERVER_REPORT.md), la [guía del servidor](docs/backend/RC3_CONNECTION_GUIDE.md), el [contrato RC3](shared/RC3_CONTRACT.md) y la [guía Android](docs/frontend/RC3_ANDROID_CONNECTION.md). Los informes describen una ejecución pasada. Vuelve a medir en el equipo actual.

- [ ] Comprobar el panel local en http://localhost:3000/server y la dirección LAN que muestra. No copiar una IP de los informes. La configuración prevista utiliza HTTPS en el puerto 3443.
- [x] Resolver la confianza de la CA local en Android antes del primer intercambio autenticado (`TrueGymSecurityPlugin.java`: Keystore AES-256-GCM + `pinCaAndVerify` por huella QR `tls.caSha256` + `pinnedFetch` sin desactivar TLS ni enviar credenciales por HTTP; cubierto por pruebas unitarias y compilado en APK v5). Falta verificación en teléfono físico contra certificado real e incorrecto.
- [ ] Verificar si hace falta una regla de firewall. Solicitar permiso antes de aplicarla y limitarla a la red privada. El inicio automático y el acceso remoto siguen siendo opcionales.
- [ ] Preparar la firma de distribución fuera del repositorio y verificar la APK. Compilada `frontend/TRUE-Gym-1.0-RC4-debug.apk` (`com.truegym.app`, `versionCode 5`, 25.55 MB, `apksigner` OK); listas `setup-release-signing.ps1` y `build-release-apk.ps1` para generar la clave definitiva fuera de Git antes de la primera instalación física.
- [ ] En Android físico, escanear el QR, confirmar en el PC, revisar la vista previa y comprobar que el historial aparece sin volver a importar Hevy ni duplicar la rutina. Contrastar cantidades con el servidor actual.
- [ ] Apagar el PC, registrar una sesión offline, cerrar y reabrir la app, reconectar y sincronizar dos veces. Verificar una única sesión, todas las series, unidades y cero rechazos ocultos. Probar el temporizador con pantalla bloqueada.

## Demostraciones 3D en la app (23 de diciembre de 2026)

- Los ejercicios y calentamientos se muestran con un maniquí propio animado con Three.js, sin internet ni descargas. Orden del reproductor: vídeo del PC, animación 3D, fotos por fases y cuerpo fijo.
- Los movimientos están en `frontend/src/motion/motions.ts` y la relación nombre → movimiento en `motionLookup.ts`. Un ejercicio nuevo del catálogo necesita su regla: `motion.test.ts` falla si falta y también si una postura salta o atraviesa el suelo.
- El modelo se regenera con `python frontend/mannequin/build_mannequin.py` (requiere numpy).
- Son guías orientativas, sin revisión técnica profesional. Falta medir fluidez y batería en un Android físico.

## P1 · Investigación y producción del avatar

Empieza con la [investigación de Blender, MPFB2, modelos y licencias](docs/backend/AVATAR_3D_RESEARCH.md). Revisa el [contrato del avatar](shared/AVATAR_MEDIA_CONTRACT.md), las [licencias del servidor](docs/backend/RC3_MEDIA_LICENSES.md) y las [fuentes visuales](docs/frontend/ASSET_LICENSES.md). Algunas fuentes se consultaron solo mediante extractos. Verifica la licencia del recurso concreto y la redistribución de mallas, texturas, esqueletos y movimientos por separado. Registra URL, autor, versión, fecha, permisos, atribución y motivos de descarte.

- [x] Conciliar por UUID, variante y día los 31 ejercicios activos del [inventario del servidor](shared/RC3_MEDIA_COVERAGE.json) y los 36 del [informe Android](docs/frontend/RC3_VIDEO_COVERAGE.md). Corregidos 5 UUID provisionales en `frontend/src/persistence/seedData.ts` y alineado `mediaManifest.ts` (`31 + 7 variantes/sustituciones − 2 principales omitidos = 36`; Farmer Walk excluido).
- [x] El inventario inicial registra cero animaciones continuas publicadas. Instalados con autorización del usuario **Blender 4.2.9 LTS** portátil y **MPFB2** (assets CC0 1.0 Universal, documentado en [ASSET_LICENSES.md](docs/frontend/ASSET_LICENSES.md)).
- [x] Producido el avatar atlético adulto único en grafito (`#3A3D40`, pantalón `#14181C`, primario `#C4FF43`, secundario `#3F6B16`) y los 3 primeros pilotos (`press-inclinado-mancuernas`, `curl-mancuernas`, `sentadilla-barra`) con `frontend/avatar-pipeline/build_avatar_pilots.py`. Corregidos agarre con puños cerrados, barra sobre trapecio, máscaras suaves y tamaño de `athlete-v1.glb` (215 KB Draco). MP4s: 319 KB, 379 KB y 553 KB (~3.3–4.3 min/clip).
- [ ] Revisar con el usuario los 3 pilotos (fotogramas en `docs/frontend/screenshots-post-rc3/07`–`09`, decisión sobre estilo maniquí/pies descalzos) y las instrucciones de los 38 movimientos de movilidad. No presentar movimientos pendientes de revisión como técnica certificada.
- [ ] Paquete validado con 0 errores (`media:validate`: 13/13 recursos; `media:import --dry-run`: 0 errores, BD real intacta). Falta importar sin `--dry-run` tras aprobación del usuario, aprobar/publicar en `http://localhost:3000/server` y regenerar cobertura con `npm run media:coverage`.
- [ ] Probar reproducción en Android físico, pausa, velocidad, descarga por Wi-Fi (`download-plan` con `assetTypes: ["rendered_video", "thumbnail"]`, reanudación `Range` + `If-Range` y verificación SHA-256 ya cubiertos en pruebas automatizadas) y reproducción en modo avión. Ampliar luego a los 28 ejercicios activos restantes, variantes y 38 movimientos de movilidad.

- [ ] Producir los 28 ejercicios restantes siguiendo [AVATAR_PRODUCTION_PLAN.json](shared/AVATAR_PRODUCTION_PLAN.json) (generado con npm run media:plan; músculos y equipo del catálogo, técnica por definir). Orden sugerido: 12 con mancuernas o barra ya modeladas; después polea (7), máquina (6), barra Z (2) y soporte para fondos (1).

## P1b · Rotación semanal

- [x] Servidor: `POST /workouts/start` aplica el plan de rotación vigente con la fecha local del usuario (ver [rotacion.md](docs/backend/rotacion.md) y `backend/test/rotation-session.test.ts`).
- [ ] App: aplicar el plan al iniciar la sesión, también sin conexión, e igualar la lógica local a la del servidor (orden para Antigravity del 15-12-2026).

## Verificación y relevo

Desde la raíz, con ambas instalaciones de dependencias disponibles, ejecutar en un entorno de pruebas:

~~~powershell
foreach ($part in 'backend','frontend') {
  npm.cmd run typecheck --prefix $part
  npm.cmd test --prefix $part
  npm.cmd run build --prefix $part
}
~~~

La prueba con CSV personales es opcional y requiere HEVY_DIR explícito. Para Android consulta [compilación](docs/frontend/ANDROID_BUILD.md). Distingue las pruebas automatizadas de la validación física. Actualiza este documento al terminar con resultados verificables, pendientes, decisiones del usuario y enlaces a la investigación nueva. Evita incluir direcciones privadas o secretos.

Verificación del 15 de diciembre de 2026 (Post-RC3, detalles en [POST_RC3_REPORT.md](docs/frontend/POST_RC3_REPORT.md)):
- **Automatizadas (PC):** TypeScript (`typecheck`) y `build` correctos en `backend` y `frontend`; **76 pruebas del backend** (1 omitida: CSV privados) y **37 pruebas del frontend** (10/10 archivos) aprobadas; `npx cap sync android` y `gradlew assembleDebug` OK (`frontend/TRUE-Gym-1.0-RC4-debug.apk`, `versionCode 5`, 25.55 MB, `apksigner` OK); `media:validate` y `media:import --dry-run` OK con **13/13 recursos y 0 errores** (sin tocar `backend/data/true-gym.db`).
- **Decisiones del usuario:** confirmó que todavía no había instalado ninguna APK en el teléfono (instalación limpia) y autorizó instalar Blender 4.2.9 LTS + MPFB2 CC0.
- **Pendiente físico:** validación real en teléfono Android (firma release definitiva, regla de firewall privada si hace falta, QR HTTPS real, recuperación de Hevy, sesión offline con PC apagado y temporizador con pantalla bloqueada), más aprobación visual e importación/publicación de los 3 pilotos en el servidor.

## 21 de diciembre de 2026 · Primera distribución personal

Se confirmó instalación limpia pendiente y uso en redes distintas. RC5 release, versionCode 6, compilación Android y firma verificadas. Conservar la clave externa ya creada y su contraseña protegida por Windows. No regenerarla. El panel local respondió y SQLite pasó la comprobación de integridad sin migraciones pendientes. Se añadieron QR remoto de dos minutos autorizado desde el panel y soporte de ngrok. Pasaron 12 pruebas del servidor y 10 del frontend seleccionadas. Queda configurar la cuenta y el dominio de ngrok, probar el túnel sobre el puerto remoto 3001 y vincular el teléfono físico. Mantener privado el panel del puerto 3000. Videos aplazados.

## 21 diciembre · RC6 en desarrollo
Usuario confirmó instalación Android. Túnel Tailscale Funnel hacia 3001 configurado, 3000 privado. Falta confirmar vinculación física. Codex implementó carga reciente estimada por músculo y registro opcional de sueño y energía en frontend, sin RIR precargado en series nuevas. 47 pruebas frontend aprobadas. Falta APK actualizada, recomendaciones y conexión opcional de IA. Ver [encargo de Claude](CLAUDE_RC6.md).

Claude terminó backend y shared de TRUE Coach. Ver el [contrato RC6](docs/backend/RC6_COACH.md). `planNextSession` y `suggestNextSet` están en `shared/logic/progression.ts`; nunca se aplican solas y no sugieren subir sin RIR fiable. Rutas `/coach/*` autenticadas. IA Groq opcional, desactivada por defecto, con consentimiento y respuesta local. Pasaron 110 pruebas del backend con proveedor simulado y sin red. No se reinició el servidor real ni se cambió `.env`. Codex continúa la integración en la app.

## RC6 · Android preparado para prueba física
El usuario confirmó instalación de RC5. [Guía de TRUE Coach](docs/frontend/RC6_COACH_ANDROID.md). RC6 release, versionCode 7, mismo paquete y firma comprobados. Copia verificada en Descargas. Frontend con mapa de carga, RIR opcional, sugerencia de serie y próxima sesión, selección de máquina y explicaciones con consentimiento. Typecheck y build correctos en ambos componentes. Frontend 51 pruebas aprobadas, backend 110 aprobadas y una omitida. En la prueba de sincronización se usó SyncChange.record según el contrato. No se reinició ni reconfiguró el servidor de la oficina. Falta validación física y prueba consentida con proveedor real. Groq opcional, sin clave en la APK.

### Configuración opcional de Groq
[Configurador Windows](docs/backend/RC6_COACH.md) con DPAPI, modelo openai/gpt-oss-20b y clave fuera de Git. Prueba aislada de guardado y lectura con credencial simulada correcta, typecheck y build de backend correctos, 22 pruebas del entrenador aprobadas. Pendiente configurar la cuenta real y verificar la primera explicación con consentimiento en Android. No registrar claves en la conversación.
RC6.1 versionCode 8. Tendencias locales por ejercicio en Enfoque y resumen, documentadas en docs/frontend/RC6_COACH_ANDROID.md. 54 pruebas frontend aprobadas, typecheck, build y firma compatibles con RC5. APK en Descargas. Pendiente prueba física.

## 21 de diciembre de 2026 · Recuperación del servidor
HP After Power Loss verificado en Power On. Tailscale en modo desatendido y Funnel hacia 3001. Tarea de Windows TRUE Gym Watch al arrancar y cada minuto con la cuenta del usuario y privilegios limitados. Si cambia su contraseña, actualizar la tarea con server-tools/Enable-TrueGymBoot.ps1 desde Windows PowerShell elevado y -Account con la cuenta original. Watch-TrueGym.ps1 escribe en backend/data/logs/watch.log. TrueGym-Stop.cmd pausa la supervisión hasta TrueGym-Start.cmd, incluso tras reiniciar. Copias existentes cada 24 horas, retención configurada en 14. Abrir el panel con server-tools/TrueGym-Panel.cmd para evitar 401. Verificados dos ciclos locales y remotos y respuestas de sincronización correctas. Pendientes pruebas físicas de apagón, reinicio y desconexión prolongada.

## 22 de diciembre de 2026 · Correcciones de QA
Rama `fix/qa-sync-gym-scale-groq`. Hallazgos, estado y pruebas en [INFORME_QA.md](INFORME_QA.md). El usuario pidió la escala de su polea (1,25 a 48,75 kg por agarradera) y revisar Groq: el modelo por defecto estaba retirado. Backend 134 pruebas aprobadas y una omitida, frontend 107, typecheck y build correctos. Pendiente: actualizar el servidor de la oficina **antes** de instalar la APK nueva, generar esa APK (sin cambio de versionCode todavía), y validar en Android físico y con Groq real. No se tocó el servidor real, su `.env` ni su base.

## 23 de diciembre de 2026 · Cambio de PC y firma nueva
El teléfono pasó a sincronizar con un servidor nuevo. Se aceptan registros con referencias opcionales que faltan (`sync_missing_refs`) y se apartan los que dependen de algo ausente o son de un tipo desconocido (`sync_parked_operations`), que se reintentan en cada envío. Migraciones numeradas desde 0101 para no chocar con las del PC del trabajo. Backend 147 pruebas aprobadas y una omitida.
La app se firma con una clave nueva: ver [FIRMA_ANDROID.md](docs/frontend/FIRMA_ANDROID.md). RC6.2, versionCode 9. **Pendiente:** el código de comidas y sensaciones sólo existe en el PC del trabajo; hay que subirlo a una rama antes de actualizar ese PC. La clave y su contraseña nunca van en este repositorio, que es público.

## 23 de diciembre de 2026 · RC6.5
versionCode 12, migración `0103`. Peso recomendado tras cada serie y para la semana siguiente, entrenador con preguntas abiertas, avatar de músculos sentidos (rehecho aquí, no es el código del PC del trabajo), cambio de ejercicio con explicación y confirmación, definición por peso en lugar de fecha, barra inferior oculta con el teclado, sugerencias y hasta 3 personas por servidor (`backend/src/modules/people.ts`). Backend 158 pruebas aprobadas y una omitida, frontend 133. Falta probar en Android físico y con Groq real. **Al unir el código del PC del trabajo:** no traer los apartados que el usuario pidió quitar (preguntarle cuáles) y resolver la entidad `sensation-reports` a favor de esta rama.

## 23 de diciembre de 2026 · RC6.6
versionCode 13, migración `0104`. Las personas añadidas entran con usuario y contraseña (`AccountSignIn.tsx`, `/auth/sign-in`), no con QR. La dirección del servidor se incluye al compilar con `VITE_SERVER_URL` en `frontend/.env.production.local`, fuera de Git porque el repositorio es público; sin ella, la app pide la dirección. Backend 160 pruebas aprobadas y una omitida, frontend 135.
