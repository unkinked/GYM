# TRUE Gym

**Para continuar el desarrollo, lee [AGENTS.md](AGENTS.md).** Incluye pendientes, investigación del avatar y pruebas de sincronización.

Aplicación Android de entrenamiento y servidor personal para Windows. Clona este repositorio completo o descarga el ZIP de main. Mantén las carpetas juntas porque ambos proyectos importan código de shared.

- **frontend/** contiene React, Vite y el proyecto Android de Capacitor.
- **backend/** contiene Fastify, las migraciones y el servidor SQLite.
- **shared/** contiene contratos, tipos y cálculos compartidos.
- **server-tools/** contiene las herramientas de administración de Windows.
- **docs/** contiene las guías de instalación y conexión.

## Preparación desde la raíz

En Windows, clona con las rutas largas activadas. Sin ello, Git no puede crear algunos archivos de `frontend/android`:

~~~powershell
git clone -c core.longpaths=true <url-del-repositorio>
~~~

En un clon ya existente, actívalas con `git config core.longpaths true`.

Usa Node.js 22.13 o posterior y npm. En PowerShell ejecuta:

~~~powershell
npm.cmd ci --prefix backend
npm.cmd ci --prefix frontend
if (!(Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
~~~

Configura un JWT_SECRET propio en backend/.env siguiendo las instrucciones del archivo. Luego inicia el servidor:

~~~powershell
npm.cmd run migrate --prefix backend
npm.cmd start --prefix backend
~~~

En otra terminal, desde la raíz, abre la versión web de desarrollo:

~~~powershell
npm.cmd run dev --prefix frontend
~~~

Consulta la [guía del servidor](docs/backend/RC3_CONNECTION_GUIDE.md), la [compilación de Android](docs/frontend/ANDROID_BUILD.md) y la [vinculación](docs/frontend/RC3_ANDROID_CONNECTION.md).

El repositorio incluye el código fuente y los recursos de la aplicación. Las bases personales, los CSV de Hevy, las credenciales, las copias de seguridad, los videos descargados y las APK se mantienen fuera de Git.
