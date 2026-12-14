# Orden para Antigravity · TRUE Gym después de RC3

Continúa el proyecto existente. Implementa y prueba dos entregas: la primera vinculación segura de Android con el PC y las demostraciones continuas del avatar anatómico propio. Lee [AGENTS.md](AGENTS.md) y el [README](README.md) antes de cambiar código. Revisa el estado actual de Git y conserva el trabajo ajeno.

Trabaja en frontend/ y docs/frontend/. Consulta backend/, server-tools/ y shared/ en modo lectura. Si necesitas cambios del servidor, documenta la solicitud para Claude con el endpoint, el ejemplo mínimo sin datos personales y el resultado esperado. Avanza con las tareas independientes mientras se resuelve.

## 1. Primera instalación y sincronización

Lee el [contrato RC3](shared/RC3_CONTRACT.md), la [guía del PC](docs/backend/RC3_CONNECTION_GUIDE.md), el [informe del servidor](docs/backend/RC3_SERVER_REPORT.md) y la [entrega Android anterior](docs/frontend/RC3_REPORT.md).

- Comprueba qué funciona ya. Conserva el inicio limpio con QR, código manual y opción sin conexión. El usuario aún no había instalado la app cuando se preparó RC3. Confirma el estado actual antes de asumir que el dispositivo está vacío.
- Resuelve la confianza HTTPS local en Android. Comprueba la identidad del servidor con la huella recibida por un canal independiente antes de transmitir credenciales. Prueba certificado incorrecto, QR caducado y código reutilizado. Mantén la validación TLS y protege los tokens con Android Keystore. Evita HTTP con credenciales.
- Usa la dirección anunciada por el PC. No fijes una IP ni uses localhost para conectar desde el móvil. Mantén la conexión doméstica sin VPN, dominio comprado ni servicios de pago.
- Presenta la vista previa de sincronización y conserva las sesiones locales. Recupera el historial existente sin repetir la importación de Hevy. Comprueba IDs, variantes, unidades originales, series y preferencias. Muestra conflictos y rechazos pendientes.
- En un entorno aislado, registra una sesión sin conexión, cierra la app, vuelve a abrirla y sincroniza dos veces. Verifica que queda un solo entrenamiento con todas las series. Prueba el temporizador con pantalla bloqueada en Android físico cuando esté disponible.

## 2. Crear el avatar y las demostraciones

Empieza por la [investigación previa](docs/backend/AVATAR_3D_RESEARCH.md), el [contrato multimedia](shared/AVATAR_MEDIA_CONTRACT.md), las [licencias](docs/backend/RC3_MEDIA_LICENSES.md) y el [inventario generado](shared/RC3_MEDIA_COVERAGE.json).

**Usa exclusivamente el avatar anatómico de TRUE Gym.** Descarta grabaciones de personas reales. Conserva el aspecto de frontend/public/anatomy/, el cuerpo atlético adulto en grafito, el pantalón oscuro y los músculos principales en verde lima. Mantén la apariencia entre ejercicios, vistas y equipos.

1. Compara por UUID y variante los 31 ejercicios activos del servidor y los 36 de la [lista Android RC3](docs/frontend/RC3_VIDEO_COVERAGE.md). Explica la diferencia antes de calcular porcentajes. Mantén Farmer Walk excluido. No edites a mano el inventario generado.
2. Comprueba disponibilidad de Blender, MPFB2, FFmpeg y recursos articulados. Verifica licencias de malla, esqueleto, texturas y movimientos por separado. Registra las fuentes y permisos de redistribución. Consulta al usuario antes de instalar software pesado o contratar servicios.
3. Produce primero un clip completo de press inclinado con mancuernas (press-inclinado-mancuernas). Mide tiempo de render, tamaño y fluidez. Continúa con curl-mancuernas y sentadilla-barra. Usa los identificadores y equipos de la sección 11 del contrato.
4. Anima articulaciones, contactos con el equipo, apoyo y recorrido de la carga. Revisa el inicio, descenso, ejecución, retorno y bucle. Evita deformar imágenes planas o presentar tres poses como movimiento continuo. Guarda archivos fuente y scripts reproducibles. Señala los movimientos que aún requieren revisión técnica.
5. Prepara avatar-package.json y los recursos con el esquema exacto del contrato. Entrega el paquete a Claude para validación, importación y publicación. Mantén los archivos pesados fuera de Git y documenta cómo reproducirlos o recuperarlos. No publiques en la base personal para hacer pruebas.
6. Amplía la cobertura a todos los ejercicios de la rutina, sus alternativas activas, calentamientos y estiramientos. Cuenta por separado clips publicados, animaciones continuas, ilustraciones y pendientes. Si falta un recurso, conserva la guía disponible e indica la limitación sin sustituirlo por otro movimiento.

## 3. Reproducción y descarga

- Integra el manifiesto y el plan de descarga del servidor. Reutiliza dependencias por hash y respeta los recursos no publicados. Si falta una dependencia 3D, ofrece el clip prerenderizado disponible.
- Verifica reproducción en bucle, cámara lenta, pantalla completa, pausa, cambio de ejercicio y continuidad del descanso. Prueba descarga por Wi-Fi, interrupción, reanudación, SHA-256 y reproducción en modo avión.
- Mantén el diseño oscuro con verde lima. Revisa capturas de inicio, vinculación, descargas, calentamiento y los tres pilotos entre 360 y 430 px de ancho. Usa datos de prueba.

## 4. Verificar y entregar

Instala las dependencias de ambos proyectos según el README. Ejecuta desde frontend/ y corrige los fallos antes de entregar:

~~~powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npx.cmd cap sync android
Set-Location android
.\gradlew.bat assembleDebug
~~~

Conserva com.truegym.app. Comprueba la versión instalada y usa un versionCode superior al último publicado. No sobrescribas APK anteriores. Sigue la [guía Android](docs/frontend/ANDROID_BUILD.md) y prepara la firma de distribución definitiva para la primera instalación personal. Verifica el certificado. Nunca guardes claves, contraseñas, QR vigentes o datos privados en Git.

Entrega docs/frontend/POST_RC3_REPORT.md con cambios, resultados reproducibles, ruta de la APK, cobertura por movimiento, capturas, fuentes, bloqueos y siguiente acción concreta. Separa resultados de simulación y pruebas físicas. Si no tienes el teléfono, deja pendiente la prueba física y completa las demás. Si faltan herramientas de animación, sigue con la sincronización y el reproductor. No declares completada la cobertura con ilustraciones estáticas.
