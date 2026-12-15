import { Network } from '@capacitor/network';
import type { Resource, SyncChange, SyncOperation } from '@/types/api';
import type { SyncVisualState } from '@/types/app';
import { db } from '@/persistence/db';
import { nativeSqlite } from '@/persistence/sqliteAdapter';
import { generateUUID, nowIso } from '@/utils/uuid';
import { apiClient, ApiClientError } from './apiClient';
import { storageService } from './storageService';

type SyncListener = (info: {
  state: SyncVisualState;
  pendingCount: number;
  lastSyncAt: string | null;
  lastError: string | null;
  online: boolean;
}) => void;

const RESOURCE_TABLE_MAP: Partial<Record<Resource, keyof typeof db>> = {
  profiles: 'profiles',
  preferences: 'preferences',
  'body-measurements': 'bodyMeasurements',
  'training-phases': 'trainingPhases',
  'recovery-logs': 'recoveryLogs',
  muscles: 'muscles',
  equipment: 'equipment',
  exercises: 'exercises',
  'exercise-muscles': 'exerciseMuscles',
  'exercise-variants': 'exerciseVariants',
  'exercise-substitutions': 'exerciseSubstitutions',
  'exercise-preferences': 'exercisePreferences',
  gyms: 'gyms',
  machines: 'machines',
  'weight-scales': 'weightScales',
  bars: 'bars',
  plates: 'plates',
  routines: 'routines',
  'routine-days': 'routineDays',
  'routine-exercises': 'routineExercises',
  workouts: 'workouts',
  'workout-exercises': 'workoutExercises',
  'workout-sets': 'workoutSets',
  'personal-records': 'personalRecords',
  'rotation-plans': 'rotationPlans',
  // Release 1 (contrato v1.1 aditivo en orden de dependencias)
  'mobility-movements': 'mobilityMovements',
  'warmup-plans': 'warmupPlans',
  'warmup-sessions': 'warmupSessions',
  'exercise-ratings': 'exerciseRatings',
  'machine-settings': 'machineSettings',
  'scale-captures': 'scaleCaptures',
  'progression-decisions': 'progressionDecisions',
};

class SyncEngine {
  private state: SyncVisualState = 'offline';
  private online = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private lastError: string | null = null;
  private syncing = false;
  private listeners = new Set<SyncListener>();

  subscribe(listener: SyncListener): () => void {
    this.listeners.add(listener);
    void this.emit();
    return () => {
      this.listeners.delete(listener);
    };
  }

  async init(): Promise<void> {
    try {
      const status = await Network.getStatus();
      this.online = status.connected;
      await Network.addListener('networkStatusChange', (s) => {
        const wasOffline = !this.online;
        this.online = s.connected;
        void this.emit();
        if (wasOffline && s.connected) {
          void this.syncNow();
        }
      });
    } catch {
      if (typeof window !== 'undefined') {
        this.online = navigator.onLine;
        window.addEventListener('online', () => {
          this.online = true;
          void this.syncNow();
        });
        window.addEventListener('offline', () => {
          this.online = false;
          void this.emit();
        });
      }
    }
    await this.refreshState();
  }

  async enqueue(
    entity: Resource,
    entityId: string,
    op: 'upsert' | 'delete',
    baseVersion: number | null,
    data?: Record<string, unknown>,
  ): Promise<void> {
    const ts = nowIso();
    await db.syncOutbox.put({
      opId: generateUUID(),
      entity,
      entityId,
      op,
      baseVersion,
      data,
      clientUpdatedAt: ts,
      attempts: 0,
      lastError: null,
      createdAt: ts,
    });
    await this.refreshState();
  }

  async refreshState(): Promise<void> {
    const [pendingCount, conflictCount, tokens] = await Promise.all([
      db.syncOutbox.count(),
      db.syncConflicts.count(),
      storageService.getAuthTokens(),
    ]);

    if (this.syncing) {
      this.state = 'syncing';
    } else if (conflictCount > 0) {
      this.state = 'conflict';
    } else if (!tokens) {
      this.state = this.online ? 'local_saved' : 'offline';
    } else if (!this.online) {
      this.state = pendingCount > 0 ? 'pending' : 'offline';
    } else if (this.lastError) {
      this.state = 'error';
    } else if (pendingCount > 0) {
      this.state = 'pending';
    } else {
      this.state = 'synced';
    }
    await this.emit();
  }

  async emit(): Promise<void> {
    const pendingCount = await db.syncOutbox.count();
    const lastSyncAt = await storageService.getLastSyncAt();
    const payload = {
      state: this.state,
      pendingCount,
      lastSyncAt,
      lastError: this.lastError,
      online: this.online,
    };
    this.listeners.forEach((fn) => fn(payload));
  }

  async syncNow(): Promise<{ ok: boolean; message: string; pushed: number; pulled: number }> {
    if (this.syncing) {
      return { ok: true, message: 'Sincronización ya en curso.', pushed: 0, pulled: 0 };
    }
    const tokens = await storageService.getAuthTokens();
    if (!tokens) {
      this.state = 'offline';
      await this.emit();
      return {
        ok: false,
        message: 'Modo local activo. Vincula tu PC para sincronizar.',
        pushed: 0,
        pulled: 0,
      };
    }
    if (!this.online) {
      this.state = 'offline';
      await this.emit();
      return {
        ok: false,
        message: 'Sin conexión a internet. Los cambios quedan guardados localmente.',
        pushed: 0,
        pulled: 0,
      };
    }

    this.syncing = true;
    this.lastError = null;
    this.state = 'syncing';
    await this.emit();

    let pushed = 0;
    let pulled = 0;

    try {
      const deviceId = await storageService.getDeviceId();
      const order = Object.keys(RESOURCE_TABLE_MAP);
      const queue = await db.syncOutbox.orderBy('createdAt').toArray();
      queue.sort((a,b) => order.indexOf(a.entity) - order.indexOf(b.entity)
        || (a.baseVersion ?? 0) - (b.baseVersion ?? 0));

      // Protección de rotación: un plan local aplicado no puede pisar ni duplicar silenciosamente
      // un plan ya aplicado en el servidor para el mismo ciclo (routineId + cycleStart).
      const filteredQueue: typeof queue = [];
      for (const item of queue) {
        if (
          item.entity === 'rotation-plans' &&
          item.op === 'upsert' &&
          item.data?.status === 'applied' &&
          typeof item.data.routineId === 'string' &&
          typeof item.data.cycleStart === 'string'
        ) {
          const cycleKey = String(item.data.cycleStart).slice(0, 10);
          const localPlans = await db.rotationPlans.toArray();
          const conflictingServerPlan = localPlans.find(
            (p) =>
              !p.deletedAt &&
              p.id !== item.entityId &&
              p.routineId === item.data!.routineId &&
              p.cycleStart.slice(0, 10) === cycleKey &&
              p.status === 'applied',
          );
          if (conflictingServerPlan) {
            const serverHasPending = await db.syncOutbox
              .where('entityId')
              .equals(conflictingServerPlan.id)
              .count();
            if (serverHasPending === 0) {
              await db.syncConflicts.put({
                id: generateUUID(),
                entity: 'rotation-plans',
                entityId: item.entityId,
                clientData: item.data,
                serverData: conflictingServerPlan as unknown as Record<string, unknown>,
                createdAt: nowIso(),
              });
              await db.syncOutbox.delete(item.opId);
              continue;
            }
          }
        }
        filteredQueue.push(item);
      }

      for (let offset = 0; offset < filteredQueue.length; offset += 250) {
        const outbox = filteredQueue.slice(offset, offset + 250);
        const operations: SyncOperation[] = outbox.map((item) => ({
          opId: item.opId,
          entity: item.entity as Resource,
          entityId: item.entityId,
          op: item.op,
          baseVersion: item.baseVersion,
          data: item.data,
          clientUpdatedAt: item.clientUpdatedAt,
        }));

        const pushRes = await apiClient.syncPush({ deviceId, operations });

        for (const result of pushRes.results) {
          if (result.status === 'applied' || result.status === 'duplicate') {
            await db.syncOutbox.delete(result.opId);
            pushed++;
          } else if (result.status === 'conflict') {
            const orig = outbox.find((o) => o.opId === result.opId);
            await db.syncConflicts.put({
              id: result.conflictId ?? generateUUID(),
              entity: result.entity,
              entityId: result.entityId,
              clientData: orig?.data ?? {},
              serverData: result.serverRecord ?? {},
              createdAt: nowIso(),
            });
            await db.syncOutbox.delete(result.opId);
          } else if (result.status === 'rejected') {
            const orig = outbox.find((o) => o.opId === result.opId);
            if (orig) {
              await db.syncOutbox.update(orig.opId, {
                attempts: orig.attempts + 1,
                lastError: result.error?.message ?? 'Operación rechazada por el servidor',
              });
            }
          }
        }
      }

      const remaining = await db.syncOutbox.count();
      const conflicts = await db.syncConflicts.count();
      if (remaining || conflicts) {
        this.syncing = false;
        this.lastError = `Quedan ${remaining} cambios pendientes y ${conflicts} conflictos.`;
        await this.refreshState();
        return { ok: false, message: this.lastError, pushed, pulled };
      }
      let cursor = await storageService.getSyncCursor();
      let hasMore = true;
      while (hasMore) {
        const page = await apiClient.syncPull(cursor, 500);
        for (const change of page.changes) {
          await this.applyServerChange(change);
          pulled++;
        }
        if (page.hasMore && page.cursor === cursor) throw new Error('Cursor sin progreso');
        cursor = page.cursor;
        await storageService.setSyncCursor(cursor);
        hasMore = page.hasMore;
      }
      await storageService.setLastSyncAt(nowIso());
      this.syncing = false;
      this.lastError = null;
      await this.refreshState();
      return { ok: true, message: `Sincronizado (${pushed} enviados, ${pulled} recibidos).`, pushed, pulled };
    } catch (err) {
      this.syncing = false;
      const msg = err instanceof ApiClientError ? err.message : 'Error inesperado al sincronizar con el servidor.';
      this.lastError = msg;
      this.state = 'error';
      await this.emit();
      return { ok: false, message: msg, pushed, pulled };
    }
  }

  private async applyServerChange(change: SyncChange): Promise<void> {
    const tableKey = RESOURCE_TABLE_MAP[change.entity];
    if (!tableKey) return;
    const table = db.table(String(tableKey));
    const record: Record<string, unknown> = {
      ...change.record, id: change.entityId, version: change.version,
    };
    const applied = await db.transaction('rw', table, db.syncOutbox, db.syncConflicts, async () => {
      if (await db.syncOutbox.where('entityId').equals(change.entityId).count()) return false;
      // Si llega un plan de rotación aplicado desde el servidor para un ciclo donde ya existe
      // otro plan local aplicado distinto pendiente o creado en el móvil, registrar conflicto para que el usuario decida.
      if (
        change.entity === 'rotation-plans' &&
        record.status === 'applied' &&
        !record.deletedAt &&
        typeof record.routineId === 'string' &&
        typeof record.cycleStart === 'string'
      ) {
        const cycleKey = String(record.cycleStart).slice(0, 10);
        const existingPlans = (await table.toArray()) as Array<Record<string, unknown>>;
        const rivalLocal = existingPlans.find(
          (p) =>
            !p.deletedAt &&
            p.id !== change.entityId &&
            p.routineId === record.routineId &&
            String(p.cycleStart ?? '').slice(0, 10) === cycleKey &&
            p.status === 'applied',
        );
        if (rivalLocal) {
          const rivalPending = await db.syncOutbox.where('entityId').equals(String(rivalLocal.id)).count();
          if (rivalPending > 0) {
            await db.syncConflicts.put({
              id: generateUUID(),
              entity: 'rotation-plans',
              entityId: String(rivalLocal.id),
              clientData: rivalLocal,
              serverData: record,
              createdAt: nowIso(),
            });
            return false;
          }
          // Si el rival local ya no está pendiente, el servidor aplicó un reemplazo oficial: marcar rival descartado
          await table.put({ ...rivalLocal, status: 'discarded' });
        }
      }
      const existing = await table.get(change.entityId);
      if (existing && existing.version > change.version) return false;
      if (change.entity === 'exercises' && existing?.instructions && record.contentStatus === 'pending') {
        record.instructions = existing.instructions;
      }
      await table.put(record);
      return true;
    });
    if (applied) await nativeSqlite.put(String(tableKey), change.entityId, record,
      String(record.updatedAt ?? change.changedAt));
  }
}

export const syncEngine = new SyncEngine();
