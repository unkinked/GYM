import type { AppFeedback, SensationReport } from '@/types/api';
import { db } from '@/persistence/db';
import { nowIso } from '@/utils/uuid';
import { upsertSynced } from './baseRepo';

type Fields = Omit<SensationReport, 'id' | 'version' | 'createdAt' | 'updatedAt' | 'deletedAt'>;

export const sensationRepo = {
  async listForWorkout(workoutId: string): Promise<SensationReport[]> {
    return (await db.sensationReports.where('workoutId').equals(workoutId).toArray())
      .filter((r) => !r.deletedAt)
      .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
  },
  async forExercise(workoutExerciseId: string): Promise<SensationReport | null> {
    const list = (await db.sensationReports.where('workoutExerciseId').equals(workoutExerciseId).toArray()).filter((r) => !r.deletedAt);
    return list.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))[0] ?? null;
  },
  /** Un informe por ejercicio y entrenamiento: volver a abrirlo lo corrige. */
  async save(fields: Omit<Fields, 'recordedAt'>): Promise<SensationReport> {
    const existing = await this.forExercise(fields.workoutExerciseId);
    return upsertSynced<SensationReport>(db.sensationReports, 'sensationReports', 'sensation-reports', { ...fields, id: existing?.id, recordedAt: nowIso() });
  },
};

export const feedbackRepo = {
  async send(category: AppFeedback['category'], body: string, appVersion: string | null): Promise<AppFeedback> {
    return upsertSynced<AppFeedback>(db.appFeedback, 'appFeedback', 'app-feedback', { category, body: body.trim(), sentAt: nowIso(), appVersion });
  },
};
