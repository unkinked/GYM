import { Network } from '@capacitor/network';
import type { Resource, SyncChange, SyncOpResult, SyncOperation } from '@/types/api';
import type { SyncConflictItem, SyncOutboxItem, SyncVisualState } from '@/types/app';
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
  'sensation-reports': 'sensationReports',
  'app-feedback': 'appFeedback',
};

type Rec = Record<string, unknown>;
export interface SyncResult { ok: boolean; message: string; pushed: number; pulled: number }

const RESOURCE_ORDER = Object.keys(RESOURCE_TABLE_MAP);
/** Catálogo común: el PC tiene el suyo y estas relaciones nunca se envían desde el teléfono. */
const NEVER_REQUEUED = new Set<string>(['exercise-muscles', 'exercise-variants', 'exercise-substitutions', 'mobility-movements']);
const CATALOG = new Set<string>(['muscles', 'equipment', 'exercises']);
/** Identificadores fijos de las plantillas de fábrica (ver seedData.ts). */
const TEMPLATE_ID = /^[1-9]\d000000-0000-4000-8000-/;
const AUTO_SYNC_DELAY_MS = 5000;
const AUTO_SYNC_RETRY_MS = 60_000;

const FIELD_LABELS: Record<string, string> = {
  rir: 'RIR (de 0 a 10)', rpe: 'RPE (de 1 a 10)', reps: 'repeticiones', weightValue: 'peso', heightCm: 'altura en cm (de 50 a 272)',
  weightKg: 'peso', targetWeightKg: 'peso meta', bodyFatPercent: 'grasa corporal (de 1 a 70 %)', name: 'nombre', restSeconds: 'descanso',
  durationSeconds: 'duración', birthDate: 'fecha de nacimiento', weeklyFrequency: 'días por semana', values: 'pesos de la escala',
};

/** «Datos inválidos» no ayuda a nadie: se añade qué campo hay que corregir. */
function describeRejection(error: SyncOpResult['error']): string {
  const fields = (error?.details ?? [])
    .map((d) => (d && typeof d === 'object' && 'path' in d ? String((d as Rec).path).split('.')[0] : ''))
    .filter(Boolean)
    .map((f) => FIELD_LABELS[f] ?? f);
  const message = error?.message ?? 'El PC no aceptó este cambio';
  return fields.length ? `${message}: ${[...new Set(fields)].join(', ')}` : message;
}

/** Plantilla de fábrica recién instalada que el usuario no ha tocado: si el PC ya la tiene, manda la del PC. */
const isUntouchedTemplate = (item: SyncOutboxItem) =>
  item.op === 'upsert' && item.baseVersion === null && TEMPLATE_ID.test(item.entityId) &&
  item.data?.version === 1 && item.data.createdAt === item.data.updatedAt;

/** Se envió, pero la respuesta no llegó: puede estar aplicada en el PC, así que se repite con el mismo opId. */
const outcomeUnknown = (item: SyncOutboxItem) => item.attempts > 0 && !item.lastError;

const byAge = (a: SyncOutboxItem, b: SyncOutboxItem) =>
  a.createdAt.localeCompare(b.createdAt) || (a.baseVersion ?? 0) - (b.baseVersion ?? 0);

class SyncEngine {
  private state: SyncVisualState = 'offline';
  private online = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private lastError: string | null = null;
  private syncing = false;
  private listeners = new Set<SyncListener>();
  private autoTimer: ReturnType<typeof setTimeout> | null = null;

  /** Llegaron cambios del PC: las pantallas abiertas deben volver a leer sus datos. */
  onRemoteChanges: (() => void) | null = null;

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
        if (wasOffline && s.connected) this.scheduleAutoSync(0);
      });
    } catch {
      if (typeof window !== 'undefined') {
        this.online = navigator.onLine;
        window.addEventListener('online', () => {
          this.online = true;
          this.scheduleAutoSync(0);
        });
        window.addEventListener('offline', () => {
          this.online = false;
          void this.emit();
        });
      }
    }
    await this.refreshState();
    this.scheduleAutoSync(0);
  }

  /** Sincroniza sola poco después de un cambio, sin molestar si el PC está apagado. */
  scheduleAutoSync(delayMs = AUTO_SYNC_DELAY_MS): void {
    if (this.autoTimer) clearTimeout(this.autoTimer);
    this.autoTimer = setTimeout(() => {
      this.autoTimer = null;
      void this.autoSync();
    }, delayMs);
  }

  private async autoSync(): Promise<void> {
    if (!this.online || !(await storageService.getAuthTokens())) return;
    // Recién vinculado: el usuario revisa primero qué se va a combinar
    if ((await storageService.getFullResync()) === 'pair') return;
    if (this.syncing) {
      this.scheduleAutoSync();
      return;
    }
    const res = await this.syncNow();
    if (!res.ok && this.state === 'error') {
      // PC apagado o fuera de alcance: no es un error del usuario; los cambios siguen a salvo en el teléfono
      this.lastError = null;
      await this.refreshState();
      if (!this.autoTimer) this.scheduleAutoSync(AUTO_SYNC_RETRY_MS);
    }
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
    this.scheduleAutoSync();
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

  async syncNow(): Promise<SyncResult> {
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
      // PC nuevo, reinstalación o copia restaurada: primero se recibe todo y después se envía lo que falte allí.
      if (await storageService.getFullResync()) pulled += await this.fullResync();
      pushed += await this.pushAll();
      pulled += await this.pullAll();
      if (await storageService.getFullResync()) {
        // El PC avisó durante la recepción de que se restauró una copia
        pulled += await this.fullResync();
        pushed += await this.pushAll();
        pulled += await this.pullAll();
      }

      if (pulled > 0) this.onRemoteChanges?.();

      const rejected = (await db.syncOutbox.toArray()).filter((o) => o.lastError).length;
      const conflicts = await db.syncConflicts.count();
      await storageService.setLastSyncAt(nowIso());
      this.syncing = false;
      if (rejected || conflicts) {
        const parts = [
          rejected ? `${rejected} ${rejected === 1 ? 'cambio que el PC no aceptó' : 'cambios que el PC no aceptó'}` : '',
          conflicts ? `${conflicts} ${conflicts === 1 ? 'conflicto por decidir' : 'conflictos por decidir'}` : '',
        ].filter(Boolean).join(' y ');
        this.lastError = `Sincronizado, con ${parts}. Revísalo en Ajustes.`;
        await this.refreshState();
        return { ok: false, message: this.lastError, pushed, pulled };
      }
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

  private async outboxOf(entity: string, entityId: string): Promise<SyncOutboxItem[]> {
    return (await db.syncOutbox.where('entityId').equals(entityId).toArray()).filter((o) => o.entity === entity).sort(byAge);
  }

  /**
   * Une los cambios aún no enviados de un mismo registro en uno solo, con los datos más recientes.
   * Así una corrección (RIR 20 → 2) reemplaza al envío que el PC rechazó.
   */
  private async nextBatch(tried: Set<string>): Promise<SyncOutboxItem[]> {
    return db.transaction('rw', db.syncOutbox, db.syncConflicts, async () => {
      const inConflict = new Set((await db.syncConflicts.toArray()).map((c) => `${c.entity}|${c.entityId}`));
      const groups = new Map<string, SyncOutboxItem[]>();
      for (const item of (await db.syncOutbox.toArray()).sort(byAge)) {
        const key = `${item.entity}|${item.entityId}`;
        groups.set(key, [...(groups.get(key) ?? []), item]);
      }
      const heads: SyncOutboxItem[] = [];
      for (const [key, items] of groups) {
        if (inConflict.has(key)) continue; // espera a que el usuario decida
        const first = items[0]!;
        if (outcomeUnknown(first)) {
          heads.push(first);
          continue;
        }
        const last = items[items.length - 1]!;
        if (items.length > 1) {
          const merged: SyncOutboxItem = {
            ...first,
            op: last.op,
            data: last.op === 'delete' ? last.data : Object.assign({}, ...items.map((i) => i.data ?? {})),
            clientUpdatedAt: last.clientUpdatedAt,
          };
          await db.syncOutbox.bulkDelete(items.slice(1).map((i) => i.opId));
          await db.syncOutbox.put(merged);
          heads.push(merged);
        } else heads.push(first);
      }
      return heads
        .filter((h) => !tried.has(h.opId))
        .sort((x, y) => RESOURCE_ORDER.indexOf(x.entity) - RESOURCE_ORDER.indexOf(y.entity) || byAge(x, y));
    });
  }

  /** Un plan local aplicado no puede pisar ni duplicar en silencio otro ya aplicado en el servidor para el mismo ciclo. */
  private async rotationConflict(item: SyncOutboxItem): Promise<boolean> {
    if (
      item.entity !== 'rotation-plans' || item.op !== 'upsert' || item.data?.status !== 'applied' ||
      typeof item.data.routineId !== 'string' || typeof item.data.cycleStart !== 'string'
    ) return false;
    const cycleKey = item.data.cycleStart.slice(0, 10);
    const rival = (await db.rotationPlans.toArray()).find(
      (p) =>
        !p.deletedAt && p.id !== item.entityId && p.routineId === item.data!.routineId &&
        p.cycleStart.slice(0, 10) === cycleKey && p.status === 'applied',
    );
    if (!rival || (await db.syncOutbox.where('entityId').equals(rival.id).count()) > 0) return false;
    await db.syncConflicts.put({
      id: generateUUID(),
      entity: 'rotation-plans',
      entityId: item.entityId,
      clientData: item.data,
      serverData: rival as unknown as Rec,
      createdAt: nowIso(),
    });
    await db.syncOutbox.delete(item.opId);
    return true;
  }

  private async pushAll(): Promise<number> {
    const deviceId = await storageService.getDeviceId();
    const tried = new Set<string>();
    let pushed = 0;
    // Cada vuelta envía como mucho un cambio por registro; la siguiente ya conoce la versión que quedó en el PC.
    for (;;) {
      const batch: SyncOutboxItem[] = [];
      for (const item of await this.nextBatch(tried)) if (!(await this.rotationConflict(item))) batch.push(item);
      if (!batch.length) return pushed;
      for (let offset = 0; offset < batch.length; offset += 250) {
        const chunk = batch.slice(offset, offset + 250);
        await db.syncOutbox.bulkPut(chunk.map((o) => ({ ...o, attempts: o.attempts + 1, lastError: null })));
        const operations: SyncOperation[] = chunk.map((item) => ({
          opId: item.opId,
          entity: item.entity as Resource,
          entityId: item.entityId,
          op: item.op,
          baseVersion: item.baseVersion,
          data: item.data,
          clientUpdatedAt: item.clientUpdatedAt,
        }));
        const res = await apiClient.syncPush({ deviceId, operations });
        for (const item of chunk) tried.add(item.opId);
        for (const result of res.results) {
          const item = chunk.find((o) => o.opId === result.opId);
          if (item && (await this.settle(item, result))) pushed++;
        }
      }
    }
  }

  /** Aplica en el teléfono la respuesta del PC a un cambio. Devuelve true si quedó guardado allí. */
  private async settle(item: SyncOutboxItem, result: SyncOpResult): Promise<boolean> {
    if (result.status === 'rejected') {
      await db.syncOutbox.update(item.opId, { lastError: describeRejection(result.error) });
      return false;
    }
    const server = (result.serverRecord ?? null) as Rec | null;
    const conflict: SyncConflictItem | null = result.status !== 'conflict' ? null : {
      id: result.conflictId ?? generateUUID(),
      entity: item.entity,
      entityId: String(server?.id ?? item.entityId),
      clientData: item.data ?? {},
      serverData: server ?? {},
      createdAt: nowIso(),
    };
    await this.adopt(item.entity as Resource, item.entityId, server, { dropOp: item.opId, conflict });
    return !conflict;
  }

  /**
   * Alinea la copia local con la del PC. Si hay ediciones posteriores sin enviar, se conservan y sólo se
   * actualiza la versión de la que parten.
   */
  private async adopt(
    entity: Resource,
    entityId: string,
    server: Rec | null,
    opts: { dropOp?: string; conflict?: SyncConflictItem | null; discardLocal?: boolean } = {},
  ): Promise<void> {
    const tableKey = RESOURCE_TABLE_MAP[entity];
    if (!tableKey) {
      if (opts.dropOp) await db.syncOutbox.delete(opts.dropOp);
      return;
    }
    const table = db.table(String(tableKey));
    const id = String(server?.id ?? entityId);
    const saved = await db.transaction('rw', table, db.syncOutbox, db.syncConflicts, async () => {
      if (opts.dropOp) await db.syncOutbox.delete(opts.dropOp);
      let pending = await this.outboxOf(entity, entityId);
      if (opts.discardLocal) {
        await db.syncOutbox.bulkDelete(pending.map((p) => p.opId));
        pending = [];
      }
      if (opts.conflict) await db.syncConflicts.put(opts.conflict);
      if (!server) return null;
      const local = (await table.get(entityId)) as Rec | undefined;
      // El PC ya tenía este dato con otro identificador (perfil, preferencias, récord): se usa el suyo
      if (id !== entityId) await table.delete(entityId);
      await db.syncOutbox.bulkPut(pending.map((p, i) => ({
        ...p,
        entityId: id,
        baseVersion: i === 0 && !outcomeUnknown(p) ? Number(server.version) : p.baseVersion,
        data: p.data && 'id' in p.data ? { ...p.data, id } : p.data,
      })));
      const keepLocal = pending.length > 0 || Boolean(opts.conflict);
      const record: Rec = keepLocal && local ? { ...local, id } : { ...(opts.discardLocal ? {} : local), ...server };
      if (entity === 'exercises' && local?.instructions && server.contentStatus === 'pending') record.instructions = local.instructions;
      await table.put(record);
      return record;
    });
    if (!saved) return;
    if (id !== entityId) await nativeSqlite.remove(String(tableKey), entityId);
    await nativeSqlite.put(String(tableKey), id, saved, String(saved.updatedAt ?? nowIso()));
  }

  private async pullAll(seen?: Set<string>): Promise<number> {
    let pulled = 0;
    let cursor = seen ? '0' : await storageService.getSyncCursor();
    for (;;) {
      const page = await apiClient.syncPull(cursor, 500);
      if (page.reset && !seen) {
        await storageService.setFullResync('restored');
        return pulled;
      }
      for (const change of page.changes) {
        seen?.add(`${change.entity}|${change.entityId}`);
        if (await this.applyServerChange(change, Boolean(seen))) pulled++;
      }
      if (page.hasMore && page.cursor === cursor) throw new Error('Cursor sin progreso');
      cursor = page.cursor;
      await storageService.setSyncCursor(cursor);
      if (!page.hasMore) return pulled;
    }
  }

  /** Recibe todo lo que hay en el PC y pone en cola lo que sólo está en el teléfono. */
  private async fullResync(): Promise<number> {
    const seen = new Set<string>();
    const pulled = await this.pullAll(seen);
    for (const [entity, tableKey] of Object.entries(RESOURCE_TABLE_MAP)) {
      if (NEVER_REQUEUED.has(entity)) continue;
      const rows = (await db.table(String(tableKey)).toArray()) as Rec[];
      const queued = new Set((await db.syncOutbox.where('entity').equals(entity).toArray()).map((o) => o.entityId));
      const missing = rows.filter((r) =>
        !r.deletedAt && !queued.has(String(r.id)) && !seen.has(`${entity}|${String(r.id)}`) &&
        (!CATALOG.has(entity) || TEMPLATE_ID.test(String(r.id)) || r.isCustom === true));
      await db.syncOutbox.bulkPut(missing.map((r) => this.outboxItem(entity, r, null)));
    }
    await storageService.setFullResync(null);
    return pulled;
  }

  private outboxItem(entity: string, record: Rec, baseVersion: number | null): SyncOutboxItem {
    const ts = nowIso();
    return {
      opId: generateUUID(), entity, entityId: String(record.id), op: record.deletedAt ? 'delete' : 'upsert', baseVersion, data: { ...record },
      clientUpdatedAt: String(record.updatedAt ?? ts), attempts: 0, lastError: null, createdAt: ts,
    };
  }

  /** Decide un conflicto. Lanza un error si el PC no responde: hasta entonces no se descarta ninguna versión. */
  async resolveConflict(c: SyncConflictItem, resolution: 'keep_server' | 'use_client'): Promise<void> {
    let record: Rec | null = null;
    try {
      record = await apiClient.resolveConflict(c.id, resolution);
    } catch (err) {
      const unknownToServer = err instanceof ApiClientError && (err.status === 404 || err.status === 409);
      if (!unknownToServer) throw err;
      // Conflicto detectado sólo en el teléfono, o ya cerrado en el PC
      record = c.serverData.id ? c.serverData : null;
      if (resolution === 'use_client') {
        await db.syncOutbox.put(this.outboxItem(c.entity, { ...c.clientData, id: c.entityId }, record ? Number(record.version) : null));
      }
    }
    await db.syncConflicts.delete(c.id);
    if (record && String(record.id) === c.entityId) {
      await this.adopt(c.entity as Resource, c.entityId, record, { discardLocal: resolution === 'keep_server' });
    }
    await this.refreshState();
  }

  /** Renuncia a un cambio que el PC no acepta y vuelve a lo que hay allí. */
  async discardRejected(entity: string, entityId: string): Promise<void> {
    let record: Rec | null = null;
    try {
      record = await apiClient.getRecord(entity, entityId);
    } catch (err) {
      if (!(err instanceof ApiClientError && err.status === 404)) throw err;
    }
    if (record) await this.adopt(entity as Resource, entityId, record, { discardLocal: true });
    else {
      const tableKey = RESOURCE_TABLE_MAP[entity as Resource];
      await db.syncOutbox.bulkDelete((await this.outboxOf(entity, entityId)).map((o) => o.opId));
      if (tableKey) {
        const table = db.table(String(tableKey));
        const local = (await table.get(entityId)) as Rec | undefined;
        if (local) {
          const removed = { ...local, deletedAt: nowIso() };
          await table.put(removed);
          await nativeSqlite.put(String(tableKey), entityId, removed, removed.deletedAt);
        }
      }
    }
    await this.refreshState();
  }

  /** Devuelve true si trajo algo que el teléfono no tenía. */
  private async applyServerChange(change: SyncChange, resync = false): Promise<boolean> {
    const tableKey = RESOURCE_TABLE_MAP[change.entity];
    if (!tableKey) return false;
    const table = db.table(String(tableKey));
    const record: Record<string, unknown> = {
      ...change.record, id: change.entityId, version: change.version,
    };
    let isNew = false;
    const applied = await db.transaction('rw', table, db.syncOutbox, db.syncConflicts, async () => {
      const pending = await this.outboxOf(change.entity, change.entityId);
      if (pending.length && !pending.every(isUntouchedTemplate)) return false;
      if (await db.syncConflicts.where('entityId').equals(change.entityId).count()) return false;
      await db.syncOutbox.bulkDelete(pending.map((p) => p.opId));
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
      const existing = (await table.get(change.entityId)) as Rec | undefined;
      if (resync && existing && Number(existing.version) > change.version) {
        // Se restauró una copia antigua en el PC: lo del teléfono es más reciente y vuelve a enviarse
        await db.syncOutbox.put(this.outboxItem(change.entity, existing, change.version));
        return false;
      }
      if (change.entity === 'exercises' && existing?.instructions && record.contentStatus === 'pending') {
        record.instructions = existing.instructions;
      }
      isNew = existing?.version !== change.version;
      const merged: Rec = { ...existing, ...record };
      await table.put(merged);
      return merged;
    });
    if (applied) await nativeSqlite.put(String(tableKey), change.entityId, applied,
      String(record.updatedAt ?? change.changedAt));
    return isNew;
  }
}

export const syncEngine = new SyncEngine();
