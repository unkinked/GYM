# TRUE Gym · Guía para la próxima IA

**Antigravity:** continúa con la [orden de Android y avatar 3D](ANTIGRAVITY.md).

Actualización del 14 de diciembre de 2026, RC3. Lee este archivo antes de cambiar código. El primer objetivo es comprobar una instalación limpia en Android y recuperar el historial desde el PC. En paralelo se puede producir el primer clip del avatar.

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
- [ ] Resolver la confianza de la CA local en Android antes del primer intercambio autenticado. Validar la identidad fuera de banda con el QR. Probar que un certificado incorrecto se rechaza. No desactivar TLS ni pasar credenciales por HTTP.
- [ ] Verificar si hace falta una regla de firewall. Solicitar permiso antes de aplicarla y limitarla a la red privada. El inicio automático y el acceso remoto siguen siendo opcionales.
- [ ] Preparar la firma de distribución fuera del repositorio y verificar la APK. La RC3 anterior era debug con versionCode 4. Confirmar versión y firma actuales antes de compilar.
- [ ] En Android físico, escanear el QR, confirmar en el PC, revisar la vista previa y comprobar que el historial aparece sin volver a importar Hevy ni duplicar la rutina. Contrastar cantidades con el servidor actual.
- [ ] Apagar el PC, registrar una sesión offline, cerrar y reabrir la app, reconectar y sincronizar dos veces. Verificar una única sesión, todas las series, unidades y cero rechazos ocultos. Probar el temporizador con pantalla bloqueada.

## P1 · Investigación y producción del avatar

Empieza con la [investigación de Blender, MPFB2, modelos y licencias](docs/backend/AVATAR_3D_RESEARCH.md). Revisa el [contrato del avatar](shared/AVATAR_MEDIA_CONTRACT.md), las [licencias del servidor](docs/backend/RC3_MEDIA_LICENSES.md) y las [fuentes visuales](docs/frontend/ASSET_LICENSES.md). Algunas fuentes se consultaron solo mediante extractos. Verifica la licencia del recurso concreto y la redistribución de mallas, texturas, esqueletos y movimientos por separado. Registra URL, autor, versión, fecha, permisos, atribución y motivos de descarte.

- [ ] Conciliar por UUID, variante y día los 31 ejercicios activos del [inventario del servidor](shared/RC3_MEDIA_COVERAGE.json) y los 36 del [informe Android](docs/frontend/RC3_VIDEO_COVERAGE.md). Identificar qué cuenta cada lista antes de calcular cobertura. No editar el inventario generado a mano.
- [ ] El inventario inicial registra cero animaciones continuas publicadas. Los WebP actuales sirven de referencia visual. Una ilustración o tres poses no cuentan como video. Hay que obtener o crear una malla articulada para animarla. Revisar las herramientas instaladas y consultar antes de instalar software pesado.
- [ ] Usar un único avatar atlético adulto en grafito, músculos principales en verde lima y secundarios en verde oscuro. Producir primero press inclinado con mancuernas, curl con mancuernas y sentadilla con barra. Medir tiempo de render y tamaño del primer clip antes de producir en lote.
- [ ] Revisar apoyos, trayectoria de cargas, articulaciones, cámara, bucle y correspondencia exacta con la variante. No presentar movimientos pendientes de revisión como técnica certificada. Revisar también las instrucciones de los 38 movimientos de movilidad.
- [ ] Preparar el paquete según el contrato. Desde backend, validar primero con npm run media:import -- "RUTA_DEL_PAQUETE" --dry-run. Importar sin el último indicador solo tras revisar el resultado. Revisar y publicar en el panel. Regenerar el inventario con npm run media:coverage en el servidor que contiene los recursos.
- [ ] Probar reproducción en Android, pausa, velocidad, descarga por Wi-Fi, reanudación, verificación SHA-256 y reproducción en modo avión. Ampliar a toda la rutina, variantes activas, calentamientos y estiramientos. Contar solo recursos del movimiento correcto, revisados y publicados.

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

Verificación del 14 de diciembre de 2026 en copia aislada de a000de8: TypeScript correcto en ambas carpetas, 75 pruebas del backend y 32 del frontend aprobadas. Se omitió la prueba de CSV privados. Falta validar el teléfono físico.
