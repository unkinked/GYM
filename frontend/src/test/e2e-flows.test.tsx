import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { App } from '@/App';
import { db } from '@/persistence/db';
import { ensureSeededDatabase, installPersonalRoutineTemplate } from '@/persistence/seedData';
import { profileRepo } from '@/repositories/profileRepo';
import { useAppStore } from '@/state/useAppStore';
import { useWorkoutStore } from '@/state/useWorkoutStore';

describe('Recorrido integral de pantallas y flujos de TRUE Gym', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
    localStorage.clear();
    await ensureSeededDatabase();
    await installPersonalRoutineTemplate();
    await profileRepo.saveProfile({
      name: 'Atleta',
      heightCm: 178,
      goal: 'hipertrofia',
      experience: 'intermedio',
      weeklyFrequency: 5,
      onboardingCompleted: true,
    });
    useAppStore.setState({
      bootstrapped: false,
      profile: null,
      activeTab: 'home',
      subView: { type: 'none' },
      subViewStack: [],
      toasts: [],
    });
    useWorkoutStore.setState({
      activeWorkout: null,
      currentExerciseIndex: 0,
      restTimer: null,
      lastUndo: null,
    });
  });

  it('navega por las 5 secciones principales y ejecuta un entrenamiento completo offline hasta el resumen', async () => {
    render(<App />);

    // 1. Inicio carga correctamente con saludo y estado de sincronización
    await waitFor(() => expect(screen.getByText(/Atleta/i)).toBeInTheDocument());
    expect(screen.getByText(/Sin registro/i)).toBeInTheDocument(); // nunca inventa peso

    // 2. Navegar a Rutinas y verificar la rutina semanal
    fireEvent.click(screen.getByRole('button', { name: /Rutinas/i }));
    await waitFor(() =>
      expect(screen.getByText(/Pecho y Hombro/i)).toBeInTheDocument(),
    );
    expect(screen.getByText(/Excluido: Farmer Walk/i)).toBeInTheDocument();

    // 3. Navegar a Entrenar e iniciar la sesión recomendada del día (independiente del día)
    fireEvent.click(screen.getByRole('button', { name: /Entrenar/i }));
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: /^Comenzar /i }).length).toBeGreaterThan(0),
    );
    fireEvent.click(screen.getAllByRole('button', { name: /^Comenzar /i })[0]);

    // Verificar tabla de series y completar la serie 1 con el botón de una mano
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: /Completar serie 1/i }).length).toBeGreaterThan(0),
    );
    fireEvent.click(screen.getAllByRole('button', { name: /Completar serie 1/i })[0]);
    // Sin peso escrito la app avisa antes de darla por hecha
    fireEvent.click(await screen.findByRole('button', { name: 'Marcar así' }));
    await waitFor(() =>
      expect(useWorkoutStore.getState().activeWorkout?.exercises[0].sets[0].completed).toBe(true),
    );

    // Finalizar entrenamiento → Vuelta a la calma → Resumen final
    fireEvent.click(screen.getByRole('button', { name: /Finalizar/i }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Continuar a Vuelta a la calma/i })).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('button', { name: /Continuar a Vuelta a la calma/i }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Omitir y finalizar entrenamiento/i })).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('button', { name: /Omitir y finalizar entrenamiento/i }));

    // Verificar pantalla de resumen final
    await waitFor(() =>
      expect(screen.getByText(/Sesión guardada localmente/i)).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('button', { name: /Volver al inicio/i }));

    // 4. Navegar a Progreso y verificar subtabs
    await waitFor(() => expect(screen.getByRole('button', { name: /^Progreso$/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /^Progreso$/i }));
    await waitFor(() => expect(screen.getByText(/Peso corporal y promedio móvil/i)).toBeInTheDocument());
    fireEvent.click(screen.getByRole('tab', { name: /Definición/i }));
    await waitFor(() => expect(screen.getByText(/Apartado Definición/i)).toBeInTheDocument());

    // 5. Navegar a Perfil y abrir Mi gimnasio + Sincronización PC
    fireEvent.click(screen.getByRole('button', { name: /Perfil/i }));
    await waitFor(() => expect(screen.getByText(/Mi gimnasio/i)).toBeInTheDocument());
    fireEvent.click(screen.getByText(/Mi gimnasio/i));
    await waitFor(() => expect(screen.getByText(/Añadir máquina o torre/i)).toBeInTheDocument());
  });
});
