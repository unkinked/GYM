import { db } from '@/persistence/db';

type Exposure = { slug: string; hours: number; sets: number; secondary: boolean };

// Indicador descriptivo de carga reciente. No representa recuperación fisiológica.
export function recentLoad(rows: Exposure[]) {
  const groups = new Map<string, { hours: number; sets: number; score: number }>();
  for (const { slug, hours, sets, secondary } of rows) {
    if (!(hours >= 0 && hours < 72 && sets > 0)) continue;
    const item = groups.get(slug) ?? { hours, sets: 0, score: 0 };
    item.hours = Math.min(hours, item.hours);
    item.sets += sets;
    item.score += sets * (secondary ? 0.5 : 1) * (1 - hours / 72);
    groups.set(slug, item);
  }
  return Array.from(groups, ([slug, item]) => ({
    slug, ...item, level: (item.score >= 6 ? 'Alta' : item.score >= 3 ? 'Media' : 'Baja') as 'Alta' | 'Media' | 'Baja',
  })).sort((a,b) => b.score - a.score);
}

export async function loadRecentTraining(now = Date.now()) {
  const sessions = await db.workouts.where('status').equals('finished').toArray();
  const times = new Map<string, number>();
  for (const w of sessions) {
    if (w.deletedAt || !w.endedAt) continue;
    const hours = (now - Date.parse(w.endedAt)) / 3600000;
    if (hours >= 0 && hours < 72) times.set(w.id, hours);
  }
  if (!times.size) return [];
  const exercises = (await db.workoutExercises.where('workoutId').anyOf([...times.keys()]).toArray()).filter(e => !e.deletedAt);
  if (!exercises.length) return [];
  const [sets, muscles, links, catalog] = await Promise.all([
    db.workoutSets.where('workoutExerciseId').anyOf(exercises.map(e => e.id)).toArray(),
    db.muscles.toArray(), db.exerciseMuscles.toArray(), db.exercises.toArray(),
  ]);
  const rows: Exposure[] = [];
  for (const e of exercises) {
    const count = sets.filter(s => s.workoutExerciseId === e.id && !s.deletedAt && s.completed &&
      ['normal','failure','drop'].includes(s.setType) && !['suspect','rejected'].includes(s.verificationStatus)).length;
    const roles = new Map<string, boolean>();
    for (const l of links) {
      if (!l.deletedAt && l.exerciseId === e.exerciseId) roles.set(l.muscleId, l.role === 'secondary' && roles.get(l.muscleId) !== false);
    }
    const main = catalog.find(x => x.id === e.exerciseId && !x.deletedAt)?.primaryMuscleId;
    if (main) roles.set(main, false);
    for (const [id, secondary] of roles) {
      const slug = muscles.find(m => m.id === id && !m.deletedAt)?.slug;
      if (slug) rows.push({ slug, secondary, hours: times.get(e.workoutId)!, sets: count });
    }
  }
  return recentLoad(rows);
}
