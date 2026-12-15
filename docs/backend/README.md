# TRUE Gym — Backend

Backend local y offline-first. Corre en el PC con Windows y la app Android lo usa para sincronizar. La app guarda sus propios datos, así que sigue funcionando con el PC apagado.

> **RC3 (1.2.0): este PC es el servidor real.**
> - Arranque y parada: `server-tools\` (doble clic en `TrueGym-Start.cmd` y `TrueGym-Stop.cmd`).
> - Panel: `http://localhost:3000/server`.
> - Teléfono: HTTPS LAN en el puerto 3443, vinculado con un QR.
> - Multimedia: avatar 3D propio (`npm run media:import`).
>
> Guías: `RC3_CONNECTION_GUIDE.md`, `RC3_SERVER_REPORT.md`, `AVATAR_3D_RESEARCH.md`, `RC3_MEDIA_LICENSES.md`. Contratos: `shared/RC3_CONTRACT.md` y `shared/AVATAR_MEDIA_CONTRACT.md`.

## Stack y decisiones

| Elemento | Elección | Motivo |
|---|---|---|
| Runtime | Node.js ≥ 22.13 (probado con 25.4) | Trae `node:sqlite` integrado |
| HTTP | Fastify 5 | Rápido, con plugins oficiales para CORS, rate limit y Swagger |
| BD | SQLite en modo WAL, con el módulo integrado `node:sqlite` | **Sin compilación nativa en Windows** (better-sqlite3 necesita toolchain para Node 25). Las consultas son siempre parametrizadas |
| ORM | **No se usa Drizzle**. Hay migraciones SQL versionadas y un registro de entidades tipado (`src/db/entities.ts`) | Drizzle no tiene un driver estable para `node:sqlite`. Con el registro, CRUD, validación, serialización y sincronización salen de una sola definición |
| Validación | Zod 4 | |
| Docs | OpenAPI 3.1 estático (`shared/openapi.yaml`) servido en `/docs` | |
| Tests | Vitest | |
| Paquetes | **npm** | pnpm no está instalado; npm viene con Node |

Node 25 muestra el aviso `ExperimentalWarning: SQLite is an experimental feature`. Es sólo informativo.

## Estructura

```
backend/
  src/
    index.ts             arranque del servidor
    app.ts               rutas HTTP (/api/v1)
    config.ts            variables de entorno (zod)
    db/
      database.ts        conexión, PRAGMAs, migrador, transacciones con SAVEPOINT
      migrations/0001_init.sql
      entities.ts        registro de entidades (tabla, campos, validación)
      repository.ts      CRUD versionado + change_log (historial y sync)
    domain/
      weights.ts         kg/lb, barra y discos, mancuernas, asistido, escalas, Epley
      volume.ts          series válidas, volumen, récords, resumen
      services.ts        rutinas, sesiones, récords, estadísticas
      routine-template.ts  rutina personal inicial (transcrita del texto original)
      rotation.ts        rotación determinista
      sync.ts            push/pull/conflictos
      hevy/parser.ts     CSV y fechas en español
      hevy/importer.ts   vista previa, mapeo, confirmación, deshacer
    modules/auth.ts      vinculación, JWT HS256, refresh rotativo, scrypt
    domain/warmups.ts    calentamiento, sesiones y aproximación (Release 1)
    domain/progression.ts  sugerencias de progresión (reglas en shared/logic/progression.ts)
    domain/stats-r1.ts   seguimiento corporal, comparaciones, series por músculo, frecuencia, fuerza relativa
    domain/export.ts     exportación JSON/CSV
    domain/r1-common.ts  historial por ejercicio, cargas disponibles, etapa, fatiga, preferencias
    routes/release1.ts   rutas de la API 1.1
    modules/backup.ts    copia en carpeta (VACUUM INTO + fotos + manifest.json con sha256), verificación, rotación, programación
    seed/catalog.ts      músculos, equipamiento y ejercicios base (IDs deterministas)
  scripts/               migrate, pair, backup, restore, import-hevy, import-routine, import-repdb
  test/                  59 pruebas (incluye fixtures compartidas, contrato OpenAPI, Release 1 y copias)
  start-server.ps1       arranque con un comando en Windows
```

## Instalación y ejecución en Windows (PowerShell)

Requisito: Node.js 22.13 o superior (ya está instalado el 25.4).

Las dependencias ya están instaladas y existe un `backend/.env` con `JWT_SECRET` aleatorio. En otra máquina:

```powershell
cd "C:\TRUE\backend"
npm install
Copy-Item .env.example .env   # y cambiar JWT_SECRET
```

Arranque con un solo comando (comprueba Node y `.env`, instala dependencias si faltan, hace copia y migra si hace falta, e inicia):

```powershell
npm run serve
```

Otros comandos:

```powershell
npm run migrate        # migra (con copia previa verificada si hay migraciones pendientes) y carga el catálogo
npm start              # http://localhost:3000  (docs en /docs); también hace la copia previa si hay migraciones pendientes
npm run dev            # modo desarrollo con recarga
npm test               # pruebas
npm run typecheck
npm run pair           # código de vinculación manual (mejor: QR desde el panel /server)
npm run media:plan                              # regenerar shared/AVATAR_PRODUCTION_PLAN.json (qué animar, en qué orden, con músculos y equipo del catálogo)
npm run media:validate -- <paquete>            # validar un paquete en una base temporal en memoria (no toca backend/data)
npm run media:import -- <paquete> [--dry-run]   # importar un paquete del avatar 3D: valida, copia de seguridad verificada y registro sin publicar; revisar con «Ver» en el panel
npm run media:coverage # regenera shared/RC3_MEDIA_COVERAGE.json (sólo lectura)
npm run import:routine # plantilla de rutina personal (después de vincular)
npm run import:hevy -- "$HOME\Downloads\workout_data.csv" "$HOME\Downloads\measurement_data.csv"           # vista previa
npm run import:hevy -- "...\workout_data.csv" "...\measurement_data.csv" --create-user --decisions ..\docs\backend\hevy-decisiones.json --commit  # confirmar con la revisión
npm run backup                       # copia en backups/<nombre>/ (BD + fotos + manifiesto); rota según BACKUP_KEEP (14)
npm run backup -- --list             # listar copias
npm run backup -- --verify <nombre>  # verificar integridad y sha256
npm run restore -- <nombre>          # con el servidor DETENIDO; conserva la base y fotos actuales como *.before-restore-*
npm run restore -- <nombre> --target C:\ruta\prueba.db --photos-target C:\ruta\fotos   # restauración aislada para probar
```

**RC3:**
- El teléfono se conecta por **HTTPS** a `https://<IP-LAN>:3443/api/v1`. La IP se detecta sola y llega al teléfono en el QR, junto con la huella de la CA local.
- `http://localhost:3000` sólo escucha en este PC.
- Falta la regla de firewall mínima (`server-tools\Add-TrueGymFirewallRule.ps1`, como administrador). No está aplicada: necesita tu autorización.
- No hay que abrir puertos del router.

### Acceso remoto opcional con ngrok gratuito (manual)

El backend **no** abre túneles por sí mismo. Si el usuario lo decide:

Pasos de RC3 (detalle y límites del plan gratuito en `RC3_CONNECTION_GUIDE.md` §6):

1. En `.env`, pon `REMOTE_ENABLED=true` y `PUBLIC_URL=https://<tu-dominio>.ngrok-free.app`, y reinicia. La superficie remota escucha en `127.0.0.1:3001`. Allí no hay panel, no se puede vincular y no se sirven vídeos.
2. Ejecuta `ngrok http --url=<tu-dominio>.ngrok-free.app 127.0.0.1:3001`.
3. Genera un QR nuevo en el panel para que incluya `urls.remote`.

Mientras el túnel esté activo, cualquiera con la URL puede llegar al servidor. Las rutas siguen protegidas por token y rate limit. El túnel se cierra deteniendo ngrok.

## Seguridad

- Vinculación con código de un solo uso, guardado como hash SHA-256, con expiración y rate limit de 10/min.
- Access token JWT HS256 de 15 min. Refresh token aleatorio de 256 bits, guardado como hash, rotativo. Si se reutiliza uno ya anulado, se revoca toda la cadena del dispositivo.
- Contraseña opcional con scrypt (N=16384) y comparación en tiempo constante.
- Dispositivos revocables (`DELETE /auth/devices/{id}`).
- Todas las entradas se validan con Zod y los objetos son estrictos.
- Todas las consultas SQL son parametrizadas. Los nombres de tabla y columna salen del registro interno, nunca del cliente.
- Rate limit global (`RATE_LIMIT_MAX`) y otro más estricto en `/auth/*`.
- CORS sólo para `CORS_ORIGINS` (las apps nativas no envían Origin).
- Los logs no incluyen cuerpos ni la cabecera Authorization, y los tokens se ocultan en las URL.
- Las fotos de progreso se guardan en `data/photos/<usuario>/`, se sirven sólo con token y con `Cache-Control: no-store`.
- `data/`, `backups/`, `.env` y `*.csv` están en `.gitignore`.
- **Release 1:**
  - Los registros del catálogo global (`user_id NULL`) son de sólo lectura para los clientes (403).
  - `trustProxy` sólo con `TRUST_PROXY=true`, para no confiar en `X-Forwarded-For` en la red local.
  - Límite de cuerpo de 2 MB por defecto: 10 MB en `/sync/push`, 20 MB en la importación de Hevy y 8 MB en imágenes.
  - Las imágenes se validan por su firma (JPEG, PNG o WebP) y se sirven con `X-Content-Type-Options: nosniff`.
  - `GET /backups` no expone rutas absolutas del sistema.
  - El servidor no arranca con el `JWT_SECRET` de desarrollo fuera de las pruebas.
  - Los CSV exportados neutralizan las fórmulas (`=`, `+`, `-`, `@`).

## Copias de seguridad y restauración

- `npm run backup` o `POST /api/v1/backups` crean `backups/true-gym-<fecha>[-etiqueta]/` con:
  - `true-gym.db` (`VACUUM INTO`, consistente aunque el servidor esté en marcha);
  - `photos/` (fotos de progreso y de escalas);
  - `manifest.json`: versión de esquema, `PRAGMA integrity_check`, recuentos y sha256 de cada archivo.
- **Antes de migrar** (`npm run migrate`, `npm start` o `npm run serve`), si hay migraciones pendientes y la base ya tiene datos, se crea una copia `pre-migracion-NNNN` y se verifica. Si la verificación falla, no se migra. Se desactiva con `BACKUP_BEFORE_MIGRATION=false` (no recomendado).
- **Copias periódicas** con el servidor en marcha: `BACKUP_INTERVAL_HOURS=24` en `.env` (0 = desactivado, valor por defecto). Es un temporizador interno del proceso: no crea tareas del sistema. `BACKUP_KEEP=14` fija cuántas copias se conservan.
- Opción alternativa, si el usuario quiere copias aunque el servidor esté parado (la tarea la crea el propio usuario):
  `schtasks /Create /SC DAILY /ST 23:00 /TN "TRUE Gym backup" /TR "cmd /c cd /d \"C:\TRUE\backend\" && npm run backup"`
- **Restaurar:** detener el servidor y ejecutar `npm run restore -- <nombre o ruta>`. El script verifica la copia (integridad y sha256) antes de tocar nada. La base y las fotos actuales se conservan como `*.before-restore-<fecha>`, así que no se borra nada. Después se reinicia el servidor.
- **Restauración aislada** para comprobar una copia sin tocar la base real: `--target` y `--photos-target`.
- **Exportación:** `GET /api/v1/export/json` exporta todo y `GET /api/v1/export/csv?type=sets|workouts|measurements` exporta por tipo.

Más detalle en: [sync.md](sync.md), [datos-y-pesos.md](datos-y-pesos.md), [importacion-hevy.md](importacion-hevy.md), [rotacion.md](rotacion.md), [calentamiento.md](calentamiento.md), [progresion.md](progresion.md), [RELEASE_1_REPORT.md](RELEASE_1_REPORT.md).
