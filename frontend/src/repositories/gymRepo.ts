import type { Bar, Gym, Machine, Plate, WeightScale, WeightUnit } from '@/types/api';
import type { LocalDumbbellRack, LocalGymAccessory, LocalMachinePhoto } from '@/types/app';
import { db } from '@/persistence/db';
import { generateUUID, nowIso } from '@/utils/uuid';
import { softDeleteSynced, upsertSynced } from './baseRepo';

export const gymRepo = {
  async listGyms(): Promise<Gym[]> {
    return (await db.gyms.toArray()).filter((g) => !g.deletedAt);
  },

  async saveGym(input: { id?: string; name: string; notes?: string | null; isDefault?: boolean }): Promise<Gym> {
    return upsertSynced<Gym>(db.gyms, 'gyms', 'gyms', {
      id: input.id ?? generateUUID(),
      name: input.name.trim() || 'Mi Gimnasio',
      notes: input.notes ?? null,
      isDefault: input.isDefault ?? false,
    });
  },

  async listWeightScales(): Promise<WeightScale[]> {
    return (await db.weightScales.toArray()).filter((s) => !s.deletedAt);
  },

  async saveWeightScale(input: {
    id?: string;
    name: string;
    unit: WeightUnit | 'level';
    values: number[];
    secondaryUnit?: WeightUnit | null;
    secondaryValues?: number[] | null;
  }): Promise<WeightScale> {
    return upsertSynced<WeightScale>(db.weightScales, 'weightScales', 'weight-scales', {
      id: input.id ?? generateUUID(),
      name: input.name.trim() || 'Escala personalizada',
      unit: input.unit,
      values: [...input.values].sort((a, b) => a - b),
      secondaryUnit: input.secondaryUnit ?? null,
      secondaryValues: input.secondaryValues ?? null,
    });
  },

  async deleteWeightScale(id: string): Promise<void> {
    await softDeleteSynced(db.weightScales, 'weightScales', 'weight-scales', id);
  },

  async listMachines(): Promise<Machine[]> {
    return (await db.machines.toArray()).filter((m) => !m.deletedAt);
  },

  async saveMachine(
    input: Omit<Machine, 'id' | 'version' | 'createdAt' | 'updatedAt' | 'deletedAt'> & { id?: string },
  ): Promise<Machine> {
    return upsertSynced<Machine>(db.machines, 'machines', 'machines', input);
  },

  async deleteMachine(id: string): Promise<void> {
    await softDeleteSynced(db.machines, 'machines', 'machines', id);
  },

  async listMachinePhotos(machineId?: string): Promise<LocalMachinePhoto[]> {
    if (machineId) {
      return db.localMachinePhotos.where('machineId').equals(machineId).toArray();
    }
    return db.localMachinePhotos.toArray();
  },

  async saveMachinePhoto(machineId: string, dataUrl: string, ocrNotes?: string): Promise<LocalMachinePhoto> {
    const item: LocalMachinePhoto = {
      id: generateUUID(),
      machineId,
      dataUrl,
      createdAt: nowIso(),
      ocrStatus: 'ready_for_local_ocr',
      ocrNotes: ocrNotes ?? null,
    };
    await db.localMachinePhotos.put(item);
    return item;
  },

  async deleteMachinePhoto(id: string): Promise<void> {
    await db.localMachinePhotos.delete(id);
  },

  async listBars(): Promise<Bar[]> {
    return (await db.bars.toArray()).filter((b) => !b.deletedAt);
  },

  async saveBar(input: {
    id?: string;
    gymId?: string | null;
    name: string;
    weightValue: number;
    weightUnit: WeightUnit;
  }): Promise<Bar> {
    return upsertSynced<Bar>(db.bars, 'bars', 'bars', {
      id: input.id ?? generateUUID(),
      gymId: input.gymId ?? null,
      name: input.name.trim(),
      weightValue: input.weightValue,
      weightUnit: input.weightUnit,
    });
  },

  async deleteBar(id: string): Promise<void> {
    await softDeleteSynced(db.bars, 'bars', 'bars', id);
  },

  async listPlates(): Promise<Plate[]> {
    const all = (await db.plates.toArray()).filter((p) => !p.deletedAt);
    return all.sort((a, b) => b.weightValue - a.weightValue);
  },

  async savePlate(input: {
    id?: string;
    gymId?: string | null;
    weightValue: number;
    weightUnit: WeightUnit;
    pairs: number;
  }): Promise<Plate> {
    return upsertSynced<Plate>(db.plates, 'plates', 'plates', {
      id: input.id ?? generateUUID(),
      gymId: input.gymId ?? null,
      weightValue: input.weightValue,
      weightUnit: input.weightUnit,
      pairs: input.pairs,
    });
  },

  async deletePlate(id: string): Promise<void> {
    await softDeleteSynced(db.plates, 'plates', 'plates', id);
  },

  async getDumbbellRack(): Promise<LocalDumbbellRack | null> {
    const all = await db.localDumbbellRacks.toArray();
    return all[0] ?? null;
  },

  async saveDumbbellRack(unit: WeightUnit, values: number[], gymId: string | null = null): Promise<LocalDumbbellRack> {
    const existing = await this.getDumbbellRack();
    const item: LocalDumbbellRack = {
      id: existing?.id ?? generateUUID(),
      gymId,
      unit,
      values: [...new Set(values)].sort((a, b) => a - b),
      updatedAt: nowIso(),
    };
    await db.localDumbbellRacks.put(item);
    return item;
  },

  async listAccessories(): Promise<LocalGymAccessory[]> {
    return db.localGymAccessories.toArray();
  },

  async saveAccessory(input: {
    id?: string;
    gymId?: string | null;
    name: string;
    category: LocalGymAccessory['category'];
    notes?: string | null;
  }): Promise<LocalGymAccessory> {
    const item: LocalGymAccessory = {
      id: input.id ?? generateUUID(),
      gymId: input.gymId ?? null,
      name: input.name.trim(),
      category: input.category,
      notes: input.notes ?? null,
      updatedAt: nowIso(),
    };
    await db.localGymAccessories.put(item);
    return item;
  },

  async deleteAccessory(id: string): Promise<void> {
    await db.localGymAccessories.delete(id);
  },
};
