import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { summarizeWorkout } from '@shared/logic/summary';
import { generateApproachSets } from '@shared/logic/approach';
import { suggestProgression } from '@shared/logic/progression';
import {
  DEFAULT_APPROACH_PREFERENCES,
  DEFAULT_PROGRESSION_PREFERENCES,
  type Exercise,
} from '@/types/api';
import {
  ANATOMY_REGIONS,
  MuscleMap,
  pickPreferredOrientation,
  resolveSlugsToRegions,
} from '@/components/anatomy';
import {
  BODY_ZONES,
  BodyMeasurementSilhouette,
} from '@/components/BodyMeasurementSilhouette';
import { ExerciseMediaPlayer } from '@/components/exercise-media/ExerciseMediaPlayer';
import { WarmupIllustration } from '@/design-system/WarmupIllustration';
import { MEDIA_MANIFEST, getBundledMediaStats } from '@/data/mediaManifest';
import { SEED_IDS } from '@/persistence/seedData';
import { mediaService } from '@/services/mediaService';

const SAMPLE_EXERCISE: Exercise = {
  id: SEED_IDS.exercises.pressInclinadoMancuernas,
  version: 1,
  createdAt: '2026-12-14T10:00:00.000Z',
  updatedAt: '2026-12-14T10:00:00.000Z',
  deletedAt: null,
  name: 'Press inclinado con mancuernas',
  aliases: [],
  illustrationUrl: null,
  primaryMuscleId: SEED_IDS.muscles.pecho,
  equipmentId: SEED_IDS.equipment.mancuernas,
  loadType: 'dumbbell',
  laterality: 'bilateral',
  weightEntryMode: 'per_hand',
  trackingMode: 'weight_reps',
  movementPattern: 'empuje_inclinado',
  instructions: {
    preparation: ['Ajusta el banco entre 30° y 40°.'],
    execution: ['Desciende con control manteniendo codos a 45°.'],
    breathing: ['Inhala al bajar, exhala al empujar.'],
    commonMistakes: ['Abrir los codos a 90°.'],
    safety: ['Controla el descenso sin rebotes.'],
  },
  contentStatus: 'pending',
  source: 'seed',
  externalId: null,
  isCustom: false,
};

describe('RC2 — Anatomía 3D, Silueta de mediciones, ExerciseMediaPlayer y Contrato Compartido', () => {
  it('define las 20 regiones anatómicas independientes alineadas con el contrato', () => {
    expect(ANATOMY_REGIONS).toHaveLength(20);
    expect(resolveSlugsToRegions(['pecho'])).toEqual(['pectoral_mayor', 'pectoral_superior']);
    expect(resolveSlugsToRegions(['espalda'])).toContain('dorsal_ancho');
    expect(resolveSlugsToRegions(['femorales'])).toEqual(['isquiotibiales']);
    expect(pickPreferredOrientation(['espalda'])).toBe('back');
    expect(pickPreferredOrientation(['pecho'])).toBe('front');
  });

  it('permite cambiar entre vistas frontal, posterior y lateral y seleccionar regiones en MuscleMap', () => {
    const onSelect = vi.fn();
    const { container } = render(
      <MuscleMap
        primarySlugs={['pecho']}
        secondarySlugs={['triceps']}
        onSelectRegion={onSelect}
        showSide
        showQuickChips
      />,
    );

    expect(screen.getByRole('button', { name: 'Frontal' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Posterior' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lateral' })).toBeInTheDocument();

    const pec = container.querySelector('[data-region="pectoral_superior"]');
    expect(pec).not.toBeNull();
    fireEvent.click(pec!);
    expect(onSelect).toHaveBeenCalledWith('pectoral_superior');
  });

  it('muestra las 14 zonas de medición corporal con cinta curva, instrucciones y guardado rápido', async () => {
    expect(BODY_ZONES).toHaveLength(14);
    const onSelect = vi.fn();
    const onSave = vi.fn();

    render(
      <BodyMeasurementSilhouette
        latest={null}
        selectedZone="waistCm"
        onSelectZone={onSelect}
        onQuickSaveZone={onSave}
      />,
    );

    expect(screen.getByText(/Rodea la zona más estrecha del torso/i)).toBeInTheDocument();
    const input = screen.getByLabelText(/Nueva medida para Cintura/i);
    fireEvent.change(input, { target: { value: '82.5' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar/i }));
    expect(onSave).toHaveBeenCalledWith('waistCm', 82.5);
  });

  it('reproduce secuencia multifase 3D con controles de velocidad, fases, músculos y pestañas técnicas', () => {
    render(
      <ExerciseMediaPlayer
        exercise={SAMPLE_EXERCISE}
        primaryMuscleSlug="pecho"
        secondaryMuscleSlugs={['deltoide_anterior', 'triceps']}
        showPhaseInstructions
        autoPlay={false}
      />,
    );

    expect(screen.getByText(/Secuencia 3 fases/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '0.5x' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '0.75x' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1x' })).toBeInTheDocument();

    // Avanzar fase
    fireEvent.click(screen.getByRole('button', { name: /Paso siguiente/i }));
    expect(screen.getByText(/2\/3 · Fase excéntrica/i)).toBeInTheDocument();

    // Cambiar pestaña de guía técnica
    fireEvent.click(screen.getByRole('button', { name: 'Errores' }));
    expect(screen.getByText(/Abrir los codos a 90°/i)).toBeInTheDocument();

    // Alternar vista muscular 3D
    fireEvent.click(screen.getByRole('button', { name: /Músculos/i }));
    expect(screen.getByText(/Mapa muscular activo/i)).toBeInTheDocument();
  });

  it('reemplaza completamente muñecos de palitos en WarmupIllustration por secuencias reales o anatomía 3D', () => {
    const { container } = render(
      <WarmupIllustration
        kind="shoulder_circles"
        movementSlug="wu-shoulder-circles"
        paused
      />,
    );
    expect(container.querySelector('img')?.getAttribute('src')).toContain('/media/warmups/wu-shoulder-circles/');
  });

  it('reporta estadísticas honestas del manifiesto multimedia y almacenamiento offline', async () => {
    const stats = getBundledMediaStats();
    expect(stats.mp4Videos).toBe(0);
    expect(stats.exerciseSequences).toBe(5);
    expect(stats.warmupSequences).toBe(2);
    expect(MEDIA_MANIFEST.every((m) => m.license === 'TRUE-Gym-Original')).toBe(true);

    const storage = await mediaService.getStorageSummary();
    expect(storage.bundledAnatomyBytes).toBeGreaterThan(50_000);
    expect(storage.downloadedCount).toBe(0);
  });

  it('reutiliza la lógica compartida de Claude (resumen v2, aproximaciones y progresión)', () => {
    const summary = summarizeWorkout({
      startedAt: '2026-12-14T10:00:00.000Z',
      endedAt: '2026-12-14T10:50:00.000Z',
      pausedSeconds: 0,
      warmupSeconds: 480,
      cooldownSeconds: 180,
      plannedSets: 4,
      previous: null,
      feelings: { energy: 8, fatigue: 6, difficulty: 7 },
      sets: [
        {
          id: 's1',
          exerciseId: SAMPLE_EXERCISE.id,
          setType: 'warmup',
          warmupKind: 'approach',
          reps: 8,
          weightKg: 30,
          effectiveLoadKg: 30,
          completed: true,
          verificationStatus: 'verified',
        },
        {
          id: 's2',
          exerciseId: SAMPLE_EXERCISE.id,
          setType: 'normal',
          reps: 10,
          weightKg: 60,
          effectiveLoadKg: 60,
          completed: true,
          verificationStatus: 'verified',
        },
        {
          id: 's3',
          exerciseId: SAMPLE_EXERCISE.id,
          setType: 'failed_attempt',
          reps: 0,
          weightKg: 70,
          effectiveLoadKg: 70,
          completed: false,
          verificationStatus: 'verified',
        },
      ],
    });
    expect(summary.rulesVersion).toBe(2);
    expect(summary.completedSets).toBe(1);
    expect(summary.approachSets).toBe(1);
    expect(summary.failedAttempts).toBe(1);
    expect(summary.validVolumeKg).toBe(600);
    expect(summary.timing?.workSeconds).toBe(3000 - 480 - 180);

    const approach = generateApproachSets({
      exerciseId: SAMPLE_EXERCISE.id,
      workingValue: 70,
      unit: 'kg',
      loadType: 'barbell',
      bar: { value: 20, unit: 'kg' },
      plates: [{ value: 2.5, unit: 'kg' }],
      prefs: DEFAULT_APPROACH_PREFERENCES,
    });
    expect(approach.sets.length).toBeGreaterThanOrEqual(2);
    expect(approach.sets.every((s) => s.weightKg < 70)).toBe(true);

    const prog = suggestProgression({
      exerciseId: SAMPLE_EXERCISE.id,
      routineExerciseId: null,
      machineId: null,
      intensityClass: 'normal',
      loadType: 'dumbbell',
      target: { sets: 3, repsMin: 8, repsMax: 12, rirTarget: 2 },
      history: [
        {
          workoutId: 'w-prev',
          startedAt: '2026-12-10T10:00:00.000Z',
          machineId: null,
          intensityClass: 'normal',
          discomfort: true,
          fatigue: 5,
          sets: [
            {
              setType: 'normal',
              weightValue: 26,
              weightUnit: 'kg',
              weightKg: 26,
              reps: 12,
              rir: 2,
              rpe: null,
              completed: true,
              verificationStatus: 'verified',
            },
          ],
        },
      ],
      scale: null,
      phaseType: 'volumen',
      currentFatigue: null,
      prefs: DEFAULT_PROGRESSION_PREFERENCES,
    });
    // Con molestias declaradas nunca sugiere subir peso
    expect(prog.outcome).toBe('NO_RECOMMENDATION');
    expect(prog.requiresAcceptance).toBe(true);
  });
});
