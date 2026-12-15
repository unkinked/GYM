# RC3 — Guía de conexión: PC servidor ↔ teléfono Android

Este PC es el servidor de TRUE Gym. El teléfono se vincula una vez con un QR y después sincroniza por la red de casa (Wi‑Fi). Nada se publica en Internet salvo que actives el acceso remoto a mano (§6).

## 1. Iniciar y detener

Todos los scripts están en `server-tools\`. Funcionan aunque la ruta tenga espacios.

| Acción | Script | Doble clic |
|---|---|---|
| Iniciar (segundo plano) | `Start-TrueGym.ps1` | `TrueGym-Start.cmd` |
| Detener (ordenado) | `Stop-TrueGym.ps1` | `TrueGym-Stop.cmd` |
| Reiniciar | `Restart-TrueGym.ps1` | — |
| Estado | `Status-TrueGym.ps1` | `TrueGym-Status.cmd` |
| Panel | `Open-TrueGymPanel.ps1` | `TrueGym-Panel.cmd` |
| Copia de seguridad | `Backup-TrueGym.ps1` (`-List`, `-Verify`) | — |

Desde PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File "C:\TRUE\server-tools\Start-TrueGym.ps1"
```

- **Antes de arrancar**, si hay migraciones pendientes, se crea y verifica una copia de seguridad. Si la copia falla, no se migra.
- **Registros:** `backend\data\logs\server.out.log` y `server.err.log` (sin tokens ni datos personales).
- **Suspensión:** el servidor no impide que el PC se suspenda ni se apague. Mientras el PC duerme, el teléfono trabaja sin conexión y sincroniza después.

## 2. Direcciones

| Uso | Dirección |
|---|---|
| Panel (sólo este PC) | `http://localhost:3000/server` |
| API local | `http://localhost:3000/api/v1` |
| API para el teléfono (LAN) | `https://<IP-del-PC>:3443/api/v1` — la IP se detecta sola. Hoy: adaptador «Ethernet», `192.168.1.50/25`, perfil Privado. |

Si cambias de red, la IP cambia. Al reiniciar, el servidor regenera el certificado con la IP nueva; la CA y la vinculación se mantienen. Después genera un QR nuevo para que el teléfono conozca la nueva dirección.

> **Importante:** el teléfono debe estar en **la misma red y subred** que el PC. El PC está en una subred /25, posiblemente de una red de trabajo. Muchas redes corporativas o de invitados aíslan los dispositivos Wi‑Fi de los equipos con cable. Si el teléfono no llega, prueba desde la red de casa.

## 3. Firewall de Windows (paso que requiere tu autorización)

Windows bloquea por defecto las conexiones de entrada de otros equipos. No se ha tocado el firewall. Se ha preparado una regla mínima:

- sólo `node.exe`, sólo TCP 3443;
- sólo perfil Privado, sólo `LocalSubnet`.

Primero revisa qué haría:

```powershell
powershell -ExecutionPolicy Bypass -File "C:\TRUE\server-tools\Add-TrueGymFirewallRule.ps1" -WhatIf
```

Para aplicarla, abre PowerShell **como administrador** y ejecuta el mismo script sin `-WhatIf`. Para quitarla: `Remove-TrueGymFirewallRule.ps1`.

Si Windows muestra el aviso «¿Permitir acceso a Node.js?» la primera vez, marca **sólo «Redes privadas»**.

## 4. Vincular el teléfono (primera instalación)

1. Instala en el teléfono el APK **firmado con la clave de release** (ver §7). No instales las APK de depuración antiguas: son sólo respaldo de desarrollo.
2. En el PC: `Open-TrueGymPanel.ps1` → **Vincular teléfono → Generar QR**. El código dura 5 minutos y sirve una sola vez.
3. En la app: **Vincular con mi PC (QR)** → escanear. Alternativa: **Código manual**, con la URL LAN y el código `XXXX-XXXX` que muestra el panel.
4. La app comprueba la identidad del servidor con la huella de la CA del QR, vincula el dispositivo y muestra el resumen de datos del PC (41 entrenamientos, 704 series…).
5. El panel muestra «Vinculado: <nombre del teléfono>». Si no lo reconoces, pulsa **Revocar**.
6. La app descarga el historial (`/sync/pull`), te pide confirmar perfil y rutina, y ofrece descargar las animaciones del avatar 3D de la rutina en cuanto existan y estén publicadas. Hoy no hay ninguna: la app sigue usando sus ilustraciones.

**Seguridad:**

- El QR nunca lleva contraseñas, tokens permanentes ni claves privadas.
- Con 10 intentos fallidos en 10 minutos se invalidan todos los códigos activos.
- Un dispositivo revocado deja de acceder al instante.

## 5. Comprobar la conectividad

En el panel: **Comprobar conectividad**. Muestra:

- si la superficie LAN responde desde este PC;
- si existe la regla de firewall;
- el estado remoto.

> Una prueba desde este PC **no** demuestra que el teléfono pueda conectar. La prueba real es vincular el teléfono.

## 6. Acceso remoto opcional (ngrok) — apagado

Límites del plan gratuito de ngrok, consultados el 2026‑12‑14 en ngrok.com/pricing y en la documentación «Free Plan Limits»:

- **1** dominio de desarrollo (`*.ngrok-free.app`);
- **1 GB/mes** de transferencia de salida;
- **20 000** peticiones HTTP al mes y 4 000 por minuto;
- hasta 3 endpoints en línea;
- una página intermedia de aviso para navegadores. La app la evita enviando la cabecera `ngrok-skip-browser-warning` o un User‑Agent propio.

Con 1 GB/mes las animaciones y los vídeos agotarían el plan. Por eso la superficie remota **no sirve archivos multimedia** (`REMOTE_MEDIA=false`) ni permite vincular. Sólo sirve la API autenticada para sincronizar entrenamientos.

Si algún día lo quieres activar (pasos manuales tuyos):

1. Crea tu cuenta en ngrok e instala tu authtoken con `ngrok config add-authtoken <TU_TOKEN>`. El token no se guarda en este proyecto.
2. En `backend\.env`: `REMOTE_ENABLED=true` y `PUBLIC_URL=https://<tu-dominio>.ngrok-free.app`. Reinicia TRUE Gym.
3. Arranca el túnel a mano: `ngrok http --url=<tu-dominio>.ngrok-free.app 127.0.0.1:3001`.
4. Genera un QR nuevo para que incluya `urls.remote`.

Para apagarlo: cierra ngrok y vuelve a poner `REMOTE_ENABLED=false`.

## 7. Firma del APK (para no desinstalar nunca)

Ver `shared/RC3_CONTRACT.md` §9. En resumen:

- Genera **un** keystore de release y guárdalo con copia fuera del repositorio.
- Firma siempre con él y mantén `applicationId com.truegym.app`.
- Como todavía no hay ningún APK instalado en el teléfono, el primero ya debe ser el de release.

## 8. Inicio automático (opcional, no activado)

- Activar: `server-tools\Enable-TrueGymAutostart.ps1`. Crea un acceso directo en tu carpeta «Inicio»; no es un servicio ni una tarea programada.
- Quitar: `Disable-TrueGymAutostart.ps1`.
- Accesos directos en el Escritorio (opcional): `New-TrueGymShortcuts.ps1`.

## 9. Copias de seguridad

- **Automáticas:** cada 24 h mientras el servidor está en marcha; se conservan 14.
- **Manuales:** desde el panel o con `Backup-TrueGym.ps1`.
- **Contenido de cada copia:**
  - base de datos (`VACUUM INTO`) y fotos;
  - `media-manifest.json`, con el inventario y SHA‑256 de la biblioteca del avatar. Los archivos pesados no se duplican: están en `backend/data/media`; guarda también una copia de los paquetes originales de Antigravity.
  - `server/identity.json`.
- **Restaurar:** `npm run restore -- <copia>`, con el servidor detenido. La base actual se conserva como `*.before-restore-*`. Para probar sin tocar nada: `npm run restore -- <copia> --target <otra-ruta.db>`.
