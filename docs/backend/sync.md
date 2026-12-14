# Protocolo de sincronización (v1)

## Modelo

- Cada entidad sincronizable tiene `id` (UUID del cliente), `version` (sube en cada cambio del servidor), `createdAt`, `updatedAt` y `deletedAt`.
- Toda escritura, venga de REST, sync, importación o sistema, añade una fila a `change_log(seq, entity, entity_id, op, version, device_id, origin, before_data)`. Esa tabla es a la vez:
  - el **historial de modificaciones**, porque `before_data` guarda la instantánea anterior, y
  - el **feed incremental** del pull, con `seq` como cursor.
- Los registros con `user_id NULL` son el catálogo global (músculos, equipamiento y ejercicios base) y se envían a todos los dispositivos.

## Cliente (Android)

1. Escribe siempre en la base local primero. No hace falta red para registrar un entrenamiento.
2. Encola `{ opId, entity, entityId, op, baseVersion, data }`. Para varias ediciones de un mismo registro se pueden compactar las operaciones, manteniendo el `opId` de la última.
3. Con conexión: `POST /sync/push` en lotes de hasta 500, **en orden**, con los padres antes que los hijos (workout → workout-exercise → workout-set).
4. Según el resultado:
   - `applied` / `duplicate`: se quita de la cola y se guarda `version` y `serverRecord`.
   - `conflict`: se guarda `serverRecord` y el conflicto se muestra al usuario. Se resuelve con `POST /sync/conflicts/{id}/resolve` (`keep_server`, `use_client` o `merged` + `data`).
   - `rejected`: es un error de validación. Se corrige y se reintenta con el mismo `opId` (el servidor no lo memorizó).
   - Si falla la red o hay un timeout: se reintenta igual, con los mismos opIds. El push es idempotente.
5. Después hace `GET /sync/pull?cursor=<guardado>` y repite mientras `hasMore` sea `true`. Aplica cada `record` si `record.version` es mayor o igual que la versión local y no hay una operación pendiente sobre ese registro. Por último guarda el nuevo `cursor`.
6. `GET /sync/status` da el cursor del servidor, los cambios pendientes para el dispositivo y los conflictos abiertos.

## Servidor: reglas de push

| Caso | Resultado |
|---|---|
| `opId` ya procesado | `duplicate`, con el resultado original |
| upsert de un id inexistente | se crea con el id del cliente → `applied` (versión 1) |
| upsert con `baseVersion` = versión actual (o `null`) | se actualiza → `applied` |
| upsert con `baseVersion` antigua y campos **disjuntos** de los que cambió el servidor | fusión → `applied`, `merged: true` |
| upsert con `baseVersion` antigua y campos solapados | `conflict` (queda en `sync_conflicts`) |
| upsert de un registro borrado en el servidor sin `deletedAt: null` | `conflict` |
| upsert con `data.deletedAt = null` | restaura el registro |
| delete con versión coincidente o sin cambios en el servidor | borrado lógico → `applied` |
| delete de un registro editado en el servidor desde `baseVersion` | `conflict` |
| registro de otro usuario / entidad desconocida / datos inválidos | `rejected` |

Cada operación se ejecuta en su propio SAVEPOINT, así que un fallo no afecta a las demás del lote.

## Cursor

Es un texto opaco en base64url (`v1:<seq>`). `"0"` o vacío significa desde el principio. Dentro de una página, cada registro aparece una sola vez con su estado actual.

## Campos calculados

`workout-sets.weightKg` y `effectiveLoadKg` los recalcula el servidor. Si el cliente los envía, se ignoran. El cliente puede calcularlos también en local con las mismas reglas (ver `datos-y-pesos.md`) para trabajar sin conexión.

## Cambios de la Release 1 (contrato 1.1)

- **`summary` en la respuesta del push:** `{ applied, duplicate, conflict, rejected, allApplied }`. Un HTTP 200 no significa que todo se aplicara: la app debe mostrar los rechazos y los conflictos, no ocultarlos.
- **Orden por dependencias:** el servidor reordena cada lote de forma estable según el registro de entidades (padres antes que hijos). Así, un lote enviado al revés tras una reconexión se aplica entero. `results` se devuelve en el orden de envío del cliente.
  - `machine-settings` va antes de `workouts`, porque `workout-exercises.machineSettingId` lo referencia.
- **`opId` repetido:**
  - dentro del mismo lote, se procesa una vez;
  - en un reintento completo (la respuesta se perdió por un corte), las operaciones aplicadas vuelven como `duplicate`;
  - las rechazadas se validan de nuevo y siguen rechazadas: no se memorizan, para que se puedan corregir.
- **Recursos nuevos sincronizables:** `mobility-movements` (sólo los propios; el catálogo global es de lectura), `warmup-plans`, `warmup-sessions`, `exercise-ratings`, `machine-settings`, `scale-captures` y `progression-decisions`.
- **Pruebas** en `test/release1.test.ts` («sincronización Release 1»): lote invertido, rechazo visible en `summary`, reintento completo sin efectos dobles, recursos nuevos y ajuste de máquina enviado antes que su máquina.
