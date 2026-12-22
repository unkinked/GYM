import { describe, expect, it, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { db } from '@/persistence/db';
import { ensureSeededDatabase } from '@/persistence/seedData';
import { OnboardingScreen } from '@/screens/OnboardingScreen';
import { profileRepo } from '@/repositories/profileRepo';
import { apiClient } from '@/services/apiClient';
import { mediaService } from '@/services/mediaService';
import { syncEngine } from '@/services/syncEngine';
import { nextCutPhase } from '@/utils/trainingPhase';
import { useAppStore } from '@/state/useAppStore';

describe('Flujo de UI: Instalación limpia (PC QR + Recuperación) y Onboarding offline', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await db.delete();
    await db.open();
    localStorage.clear();
    await ensureSeededDatabase();
  });

  it('ofrece instalación limpia con QR, recuperación de datos del PC, perfil, rutina y biblioteca multimedia', async () => {
    vi.spyOn(apiClient, 'probeServerInfo').mockResolvedValue({
      serverId: '6f1c0000-0000-4000-8000-000000000001',
      name: 'TRUE Gym (PC Personal)',
      version: '1.2.0',
      apiVersion: 'v1',
      surface: 'lan',
      tls: { caSha256: 'AB:CD:EF', certSha256: '12:34:56', validTo: '2029-01-01T00:00:00Z' },
      features: { media: true, initialSync: true, remote: false },
      serverTime: '2026-12-14T19:00:00Z',
    });
    vi.spyOn(apiClient, 'pair').mockResolvedValue({
      accessToken: 'tok-access',
      refreshToken: 'tok-refresh',
      accessTokenExpiresAt: '2026-12-14T20:00:00Z',
      refreshTokenExpiresAt: '2027-02-14T20:00:00Z',
      deviceId: 'dev-1',
      userId: 'user-1',
    });
    vi.spyOn(apiClient, 'getInitialSyncSummary').mockResolvedValue({
      workouts: 41,
      sets: 704,
      reps: 6830,
      routines: 1,
      activeRoutine: { id: 'r-1', name: 'Rutina Semanal Personal' },
      firstWorkoutAt: '2026-01-05T18:00:00Z',
      lastWorkoutAt: '2026-12-10T18:00:00Z',
      bodyMeasurements: 6,
      mediaAvailable: 0,
      mediaBytes: 0,
    });
    vi.spyOn(syncEngine, 'syncNow').mockResolvedValue({
      ok: true,
      pushed: 0,
      pulled: 745,
      message: 'Sincronizado',
    });
    vi.spyOn(mediaService, 'fetchServerMediaManifest').mockResolvedValue({
      available: false,
      manifestVersion: 0,
      packs: [],
      items: [],
      fetchedAt: '2026-12-14T19:00:00Z',
      error: null,
    });

    const onCompleted = vi.fn();
    render(<OnboardingScreen onCompleted={onCompleted} />);

    // Paso 1: Bienvenida de instalación limpia ofrece las 3 rutas
    expect(screen.getByRole('button', { name: /Vincular con mi PC \(QR\)/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Código manual/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sin conexión/i })).toBeInTheDocument();

    // Paso 2: Vincular con código manual + verificar identidad del servidor
    fireEvent.click(screen.getByRole('button', { name: /Código manual/i }));
    fireEvent.change(screen.getByLabelText(/URL del PC/i), {
      target: { value: 'https://192.168.1.25:3443/api/v1' },
    });
    fireEvent.change(screen.getByLabelText(/Código temporal/i), {
      target: { value: 'K7QF-2M9X' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Verificar servidor y vincular/i }));

    await waitFor(() =>
      expect(screen.getByText(/Identidad del servidor verificada/i)).toBeInTheDocument(),
    );
    expect(screen.getByText(/AB:CD:EF/i)).toBeInTheDocument();

    // Confirmar y vincular -> pasa a Paso 3 (Recuperar historial real de Hevy)
    fireEvent.click(screen.getByRole('button', { name: /Confirmar y vincular/i }));
    await waitFor(() => expect(screen.getByText(/Recuperar datos del PC/i)).toBeInTheDocument());
    await waitFor(() => expect(screen.getByText('41')).toBeInTheDocument());
    expect(screen.getByText('704')).toBeInTheDocument();
    expect(screen.getByText('6830')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Recuperar mis datos del PC/i }));
    await waitFor(() =>
      expect(screen.getByText(/Historial recuperado correctamente/i)).toBeInTheDocument(),
    );

    // Paso 4: Perfil personal (sin inventar peso ni edad)
    fireEvent.click(screen.getByRole('button', { name: /Continuar al perfil/i }));
    expect(screen.getByText(/Confirmar perfil/i)).toBeInTheDocument();

    // Paso 5: Confirmar rutina
    fireEvent.click(screen.getByRole('button', { name: /Continuar a mi rutina/i }));
    expect(screen.getByRole('heading', { name: /Confirmar rutina/i })).toBeInTheDocument();

    // Paso 6: Biblioteca multimedia -> Finalizar
    fireEvent.click(screen.getByRole('button', { name: /Confirmar rutina y ver videos/i }));
    await waitFor(() => expect(screen.getByText(/Biblioteca multimedia/i)).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Finalizar y entrar a TRUE Gym/i }));
    await waitFor(() => expect(onCompleted).toHaveBeenCalledWith(false));

    const savedProfile = await profileRepo.getProfile();
    expect(savedProfile?.onboardingCompleted).toBe(true);
    expect(savedProfile?.heightCm).toBe(178);
    expect(await profileRepo.listMeasurements()).toHaveLength(0);
  });

  it('permite recorrer los 9 pasos y completar el onboarding sin servidor y sin inventar peso', async () => {
    const onCompleted = vi.fn();
    render(<OnboardingScreen onCompleted={onCompleted} />);

    fireEvent.click(screen.getByRole('button', { name: /Sin conexión/i }));

    // Paso 2 -> 8
    for (let step = 2; step <= 8; step++) {
      expect(screen.getByText(new RegExp(`Paso ${step} de 9`, 'i'))).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /Continuar/i }));
    }

    expect(screen.getByText(/Paso 9 de 9/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Continuar sin servidor/i }));

    await waitFor(() => expect(onCompleted).toHaveBeenCalledTimes(1));

    const savedProfile = await profileRepo.getProfile();
    expect(savedProfile?.onboardingCompleted).toBe(true);
    expect(savedProfile?.heightCm).toBe(178);
    expect(savedProfile?.birthDate).toBeNull();

    // No debe haber registrado un peso automático si el usuario dejó el campo vacío
    const measurements = await profileRepo.listMeasurements();
    expect(measurements).toHaveLength(0);

    // Debe haber creado la etapa de Definición desde el mes siguiente
    const phases = await profileRepo.listPhases();
    expect(phases.some((p) => p.type === 'definicion' && p.startDate === nextCutPhase().startDate)).toBe(true);
    expect(useAppStore.getState().profile?.onboardingCompleted).toBe(true);
  });
});
