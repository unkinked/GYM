# Firma nueva de TRUE Gym (Android)

Desde la versión 1.0-RC6.2 la app se firma con una clave nueva. La anterior (`truegym-release.jks`) ya no se usa para compilar.

Huella SHA-256: `d2c1873aac18943343c4b91f52b30b21441124b5c35ac6a14779f1e2d56fb698`

La huella es pública y sirve para comprobar que una APK es la correcta. **La clave y su contraseña no van en este archivo, ni en Git, ni en el chat.**

## Pasar el PC del trabajo a esta firma

La app instalada antes del cambio tenía comidas (`food-entries`) y sensaciones (`sensation-reports`), que no están en GitHub. Ese código sólo puede estar en el PC del trabajo: **guárdalo antes de actualizar nada**.

1. En el PC del trabajo, abre una terminal en la carpeta del proyecto y guarda lo que haya en una rama aparte:

   ```powershell
   git switch -c trabajo/comidas-sensaciones
   git add -A
   git status
   git commit -m "Guarda el trabajo local del PC de la empresa"
   git push -u origin trabajo/comidas-sensaciones
   ```

   Revisa la lista de `git status` antes del commit: no debe haber claves, bases de datos ni archivos `.env`.
2. Haz una copia de seguridad del servidor desde el panel.
3. Une esa rama con `fix/qa-sync-gym-scale-groq` y resuelve los choques. Ambas tocan la sincronización.
4. Copia `truegym-release-2026.jks` desde la carpeta `TrueGymKeys` de tu usuario en el PC de casa, con una USB, a la misma carpeta de tu usuario en el PC del trabajo. No borres la clave anterior.
5. Sube `versionCode` en `frontend/android/app/build.gradle` por encima de 9.
6. Abre `Crear-APK.cmd` y escribe la contraseña de la clave. La APK queda en Descargas y se instala encima, sin perder datos.

Los cambios de tipos desconocidos que ya recibió el PC de casa están completos en la tabla `sync_parked_operations`. Al añadir allí comidas y sensaciones, se incorporan solos en la siguiente sincronización.

El programa compara la firma con la huella guardada en `frontend/android/firma-release.sha256`. Si no coincide, se detiene y no entrega la APK.

En cada versión nueva hay que subir `versionCode` en `frontend/android/app/build.gradle`.

## Cambiar la app del teléfono (una sola vez)

Android no permite actualizar una app a otra firma: hay que desinstalar la anterior, y eso borra sus datos del teléfono. Hazlo en este orden:

1. Sincroniza la app actual hasta que indique **0 cambios pendientes**, y comprueba en el PC que los entrenamientos llegaron.
2. Guarda aparte las fotos de progreso. Sólo están en el teléfono y no se sincronizan.
3. Desinstala la app anterior.
4. Instala la APK nueva y vincúlala con el QR del PC.
5. El historial y las rutinas que sólo tenga el PC del trabajo aparecerán al vincular la app con ese PC. Actualiza antes su servidor.

Las siguientes versiones, con esta misma firma, se instalan encima sin perder datos.
