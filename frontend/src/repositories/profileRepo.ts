import type {
  BodyMeasurement,
  Preferences,
  Profile,
  ProfileInput,
  RecoveryLog,
  TrainingPhase,
} from '@/types/api';
import type { LocalProgressPhoto } from '@/types/app';
import { db } from '@/persistence/db';
import { generateUUID, nowIso } from '@/utils/uuid';
import { softDeleteSynced, upsertSynced } from './baseRepo';

const PROFILE_ID = '00000000-0000-4000-8000-000000000001';
const PREFS_ID = '00000000-0000-4000-8000-000000000002';

export const profileRepo = {
  async getProfile(): Promise<Profile | null> {
    const all = await db.profiles.toArray();
    const active = all.find((p) => !p.deletedAt);
    return active ?? null;
  },

  async saveProfile(input: ProfileInput): Promise<Profile> {
    const existing = await this.getProfile();
    const { currentWeightKg, bodyFatPercent, ...profileFields } = input;

    // null borra el dato; undefined (campo no enviado) conserva el anterior
    const keep = <V,>(next: V | null | undefined, prev: V | null | undefined): V | null =>
      next === undefined ? prev ?? null : next;

    const saved = await upsertSynced<Profile>(db.profiles, 'profiles', 'profiles', {
      id: existing?.id ?? PROFILE_ID,
      name: keep(profileFields.name, existing?.name),
      birthDate: keep(profileFields.birthDate, existing?.birthDate),
      sex: keep(profileFields.sex, existing?.sex),
      heightCm: keep(profileFields.heightCm, existing?.heightCm),
      goal: keep(profileFields.goal, existing?.goal),
      targetWeightKg: keep(profileFields.targetWeightKg, existing?.targetWeightKg),
      targetDate: keep(profileFields.targetDate, existing?.targetDate),
      experience: keep(profileFields.experience, existing?.experience),
      weeklyFrequency: keep(profileFields.weeklyFrequency, existing?.weeklyFrequency),
      onboardingCompleted:
        profileFields.onboardingCompleted ?? existing?.onboardingCompleted ?? false,
    });

    if (
      (currentWeightKg !== undefined && currentWeightKg !== null) ||
      (bodyFatPercent !== undefined && bodyFatPercent !== null)
    ) {
      await this.addMeasurement({
        measuredAt: nowIso(),
        weightKg: currentWeightKg ?? null,
        bodyFatPercent: bodyFatPercent ?? null,
        source: 'user',
        notes: 'Registrado desde perfil',
      });
    }

    return saved;
  },

  async getPreferences(): Promise<Preferences> {
    const existing = await db.preferences.get(PREFS_ID);
    if (existing) return existing;
    const all = await db.preferences.toArray();
    if (all[0]) return all[0];

    return upsertSynced<Preferences>(db.preferences, 'preferences', 'preferences', {
      id: PREFS_ID,
      weightUnit: 'kg',
      distanceUnit: 'km',
      lengthUnit: 'cm',
      timezone: 'America/Bogota',
      locale: 'es-CO',
      restNormalSeconds: 90,
      restHeavySeconds: 150,
      restWarmupSeconds: 60,
      notifications: { restTimer: true, workoutReminder: false, reminderTime: null },
      rotation: { stablePercent: 70, cycleWeeks: 4 },
    });
  },

  async updatePreferences(partial: Partial<Omit<Preferences, 'id' | 'version' | 'createdAt' | 'updatedAt' | 'deletedAt'>>): Promise<Preferences> {
    const current = await this.getPreferences();
    return upsertSynced<Preferences>(db.preferences, 'preferences', 'preferences', {
      ...current,
      ...partial,
      notifications: partial.notifications
        ? { ...current.notifications, ...partial.notifications }
        : current.notifications,
      rotation: partial.rotation ? { ...current.rotation, ...partial.rotation } : current.rotation,
    });
  },

  async listMeasurements(): Promise<BodyMeasurement[]> {
    const all = await db.bodyMeasurements.orderBy('measuredAt').reverse().toArray();
    return all.filter((m) => !m.deletedAt);
  },

  async getLatestMeasurement(): Promise<BodyMeasurement | null> {
    const list = await this.listMeasurements();
    return list[0] ?? null;
  },

  async getLatestWeightKg(): Promise<number | null> {
    const list = await this.listMeasurements();
    const found = list.find((m) => m.weightKg !== null && m.weightKg > 0);
    return found?.weightKg ?? null;
  },

  async addMeasurement(
    input: Partial<Omit<BodyMeasurement, 'id' | 'version' | 'createdAt' | 'updatedAt' | 'deletedAt'>>,
  ): Promise<BodyMeasurement> {
    return upsertSynced<BodyMeasurement>(
      db.bodyMeasurements,
      'bodyMeasurements',
      'body-measurements',
      {
        measuredAt: input.measuredAt ?? nowIso(),
        weightKg: input.weightKg ?? null,
        bodyFatPercent: input.bodyFatPercent ?? null,
        waistCm: input.waistCm ?? null,
        neckCm: input.neckCm ?? null,
        chestCm: input.chestCm ?? null,
        shouldersCm: input.shouldersCm ?? null,
        armLeftCm: input.armLeftCm ?? null,
        armRightCm: input.armRightCm ?? null,
        forearmLeftCm: input.forearmLeftCm ?? null,
        forearmRightCm: input.forearmRightCm ?? null,
        abdomenCm: input.abdomenCm ?? null,
        hipsCm: input.hipsCm ?? null,
        thighLeftCm: input.thighLeftCm ?? null,
        thighRightCm: input.thighRightCm ?? null,
        calfLeftCm: input.calfLeftCm ?? null,
        calfRightCm: input.calfRightCm ?? null,
        source: input.source ?? 'user',
        notes: input.notes ?? null,
      },
    );
  },

  async deleteMeasurement(id: string): Promise<void> {
    await softDeleteSynced(db.bodyMeasurements, 'bodyMeasurements', 'body-measurements', id);
  },

  async listPhases(): Promise<TrainingPhase[]> {
    const all = await db.trainingPhases.orderBy('startDate').reverse().toArray();
    return all.filter((p) => !p.deletedAt);
  },

  async savePhase(
    input: Omit<TrainingPhase, 'id' | 'version' | 'createdAt' | 'updatedAt' | 'deletedAt'> & {
      id?: string;
    },
  ): Promise<TrainingPhase> {
    return upsertSynced<TrainingPhase>(db.trainingPhases, 'trainingPhases', 'training-phases', input);
  },

  async deletePhase(id: string): Promise<void> {
    await softDeleteSynced(db.trainingPhases, 'trainingPhases', 'training-phases', id);
  },

  async listRecoveryLogs(): Promise<RecoveryLog[]> {
    const all = await db.recoveryLogs.orderBy('date').reverse().toArray();
    return all.filter((r) => !r.deletedAt);
  },

  async saveRecoveryLog(
    input: Omit<RecoveryLog, 'id' | 'version' | 'createdAt' | 'updatedAt' | 'deletedAt'> & {
      id?: string;
    },
  ): Promise<RecoveryLog> {
    return upsertSynced<RecoveryLog>(db.recoveryLogs, 'recoveryLogs', 'recovery-logs', input);
  },

  async listProgressPhotos(): Promise<LocalProgressPhoto[]> {
    return db.localPhotos.orderBy('takenAt').reverse().toArray();
  },

  async addProgressPhoto(
    photo: Omit<LocalProgressPhoto, 'id'>,
  ): Promise<LocalProgressPhoto> {
    const item: LocalProgressPhoto = { ...photo, id: generateUUID() };
    await db.localPhotos.put(item);
    return item;
  },

  async deleteProgressPhoto(id: string): Promise<void> {
    await db.localPhotos.delete(id);
  },
};
