import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { db } from '@/persistence/db';
import { ensureSeededDatabase, installPersonalRoutineTemplate } from '@/persistence/seedData';
import { buildCooldownSequence, buildWarmupSequence } from '@/data/warmupCatalog';
import { PreWorkoutScreen } from '@/screens/PreWorkoutScreen';
import { MuscleMapInteractive } from '@/components/MuscleMapInteractive';
import { storageService } from '@/services/storageService';
import { useAppStore } from '@/state/useAppStore';
import { useWorkoutStore } from '@/state/useWorkoutStore';

describe('Release 1.0 — Calentamiento, Vuelta a la calma, Temporizador pausable y Personalización', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
    localStorage.clear();
    await ensureSeededDatabase();
    await installPersonalRoutineTemplate();
  });

  it('construye secuencias de calentamiento y vuelta a la calma adaptadas al grupo muscular', () => {
    const upperQuick = buildWarmupSequence(['pecho', 'hombro'], 'quick');
    const lowerComplete = buildWarmupSequence(['cuadriceps', 'femorales'], 'complete');
    const skipped = buildWarmupSequence(['pecho'], 'skip');
    const cooldownLower = buildCooldownSequence(['cuadriceps']);

    expect(upperQuick.length).toBeGreaterThanOrEqual(3);
    expect(upperQuick[upperQuick.length - 1].phase).toBe('Series de aproximación');
    expect(lowerComplete.length).toBeGreaterThan(upperQuick.length);
    expect(skipped).toHaveLength(0);
    expect(cooldownLower.some((m) => m.region === 'lower' || m.region === 'full')).toBe(true);
  });

  it('permite pausar, reanudar y recuperar el temporizador de descanso basado en timestamp', async () => {
    const store = useWorkoutStore.getState();
    await store.startRestTimer(90, 'Press inclinado', 'Serie 2');
    expect(useWorkoutStore.getState().restTimer?.paused).toBe(false);

    await useWorkoutStore.getState().pauseRestTimer();
    const paused = useWorkoutStore.getState().restTimer;
    expect(paused?.paused).toBe(true);
    expect(paused?.pausedRemainingMs).toBeGreaterThan(80000);

    // Simular reinicio en pausa
    useWorkoutStore.setState({ restTimer: null });
    await useWorkoutStore.getState().hydrateActiveSession();
    expect(useWorkoutStore.getState().restTimer?.paused).toBe(true);

    await useWorkoutStore.getState().resumeRestTimer();
    expect(useWorkoutStore.getState().restTimer?.paused).toBe(false);
    expect(useWorkoutStore.getState().restTimer?.targetEndMs).toBeGreaterThan(Date.now() + 75000);
  });

  it('conserva configuración existente al actualizar a Release 1.0 sin borrar preferencias previas', async () => {
    const { Preferences } = await import('@capacitor/preferences');
    // Simular preferencias guardadas por la APK v1 anterior (sin campos nuevos)
    await Preferences.set({
      key: 'tg_app_settings',
      value: JSON.stringify({
        serverUrl: 'http://192.168.1.50:3000/api/v1',
        soundEnabled: false,
        vibrationEnabled: true,
        autoStartRestTimer: true,
        keepScreenAwake: true,
        defaultBarWeightKg: 20,
      }),
    });

    const upgraded = await storageService.getSettings();
    expect(upgraded.serverUrl).toBe('http://192.168.1.50:3000/api/v1');
    expect(upgraded.soundEnabled).toBe(false);
    expect(upgraded.accentColor).toBe('lime');
    expect(upgraded.workoutViewMode).toBe('focus');
    expect(upgraded.cooldownEnabled).toBe(true);
  });

  it('renderiza la pantalla ¿Listo para entrenar? con presets de calentamiento y registro seguro de molestias', async () => {
    render(
      <PreWorkoutScreen
        draft={{
          title: 'Pecho y Hombro',
          routineDayId: null,
          routineExercises: [],
          muscleSlugs: ['pecho', 'hombro'],
          estimatedMinutes: 65,
        }}
      />,
    );

    expect(screen.getByText(/¿Listo para entrenar\?/i)).toBeInTheDocument();
    expect(screen.getByText(/Rápido/i)).toBeInTheDocument();
    expect(screen.getByText(/Normal/i)).toBeInTheDocument();
    expect(screen.getByText(/Completo/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /¿Tienes alguna molestia hoy\?/i }));
    await waitFor(() =>
      expect(screen.getByText(/No te presiones a completar movimientos dolorosos/i)).toBeInTheDocument(),
    );
  });

  it('permite seleccionar zonas en el mapa muscular interactivo frontal y posterior', () => {
    let picked = '';
    const { container } = render(
      <MuscleMapInteractive
        highlightedSlugs={['pecho']}
        onSelectMuscle={(slug) => {
          picked = slug;
        }}
      />,
    );

    const pechoEl = container.querySelector('[data-region="pectoral_mayor"]');
    expect(pechoEl).not.toBeNull();
    fireEvent.click(pechoEl!);
    expect(picked).toBe('pectoral_mayor');

    // Cambiar a vista posterior y tocar dorsal ancho
    fireEvent.click(screen.getByRole('button', { name: /Posterior/i }));
    const dorsalEl = container.querySelector('[data-region="dorsal_ancho"]');
    expect(dorsalEl).not.toBeNull();
    fireEvent.click(dorsalEl!);
    expect(picked).toBe('dorsal_ancho');
  });

  it('cambia modo de entrenamiento y duplica series / marca intento fallido con undo', async () => {
    await useAppStore.getState().updateSettings({ workoutViewMode: 'list' });
    expect(useAppStore.getState().settings.workoutViewMode).toBe('list');

    await useWorkoutStore.getState().startEmptyWorkout('Prueba 1.0');
    const exId = (await db.exercises.toArray())[0].id;
    await useWorkoutStore.getState().addExercise(exId);

    const we = useWorkoutStore.getState().activeWorkout!.exercises[0];
    const initialLen = we.sets.length;
    await useWorkoutStore.getState().duplicateSet(we.id, we.sets[0].id);
    expect(useWorkoutStore.getState().activeWorkout!.exercises[0].sets).toHaveLength(initialLen + 1);

    const setId = useWorkoutStore.getState().activeWorkout!.exercises[0].sets[0].id;
    await useWorkoutStore.getState().markFailedAttempt(setId);
    expect(useWorkoutStore.getState().activeWorkout!.exercises[0].sets[0].setType).toBe(
      'failed_attempt',
    );
  });
});
