import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Exercise } from '@/types/api';
import { ExerciseMediaPlayer } from '@/components/exercise-media/ExerciseMediaPlayer';
import { DownloadsStorageScreen } from '@/screens/DownloadsStorageScreen';
import { SettingsSyncScreen } from '@/screens/SettingsSyncScreen';
import { SEED_IDS } from '@/persistence/seedData';
import { ACTIVE_PRINCIPAL_COVERAGE, ROUTINE_MEDIA_COVERAGE } from '@/data/mediaManifest';
import { parseQrPairingPayload, validateServerUrl } from '@/services/qrPairing';
import { computeSha256Hex } from '@/services/mediaService';

const SAMPLE_EX: Exercise = {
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
    preparation: ['Banco a 30°.'],
    execution: ['Empuja con control.'],
    breathing: ['Exhala al subir.'],
    commonMistakes: ['Abrir codos a 90°.'],
    safety: ['Sin rebotes.'],
  },
  contentStatus: 'pending',
  source: 'seed',
  externalId: null,
  isCustom: false,
};

describe('RC3 — Reproductor 0.25x, QR seguro, Descargas y Cobertura', () => {
  it('valida seguridad de URLs y códigos QR (bloquea localhost en Android y esquemas inseguros)', () => {
    const blockedLocalhost = validateServerUrl('http://localhost:3000/api/v1', {
      isNativeAndroid: true,
    });
    expect(blockedLocalhost.ok).toBe(false);

    const blockedJs = parseQrPairingPayload('javascript:alert(1)', { isNativeAndroid: true });
    expect(blockedJs.ok).toBe(false);

    const blockedCreds = validateServerUrl('http://user:pass@192.168.1.10:3000/api/v1', {
      isNativeAndroid: true,
    });
    expect(blockedCreds.ok).toBe(false);

    const blockedHttpAndroid = validateServerUrl('http://192.168.1.25:3000/api/v1', {
      isNativeAndroid: true,
    });
    expect(blockedHttpAndroid.ok).toBe(false);

    const validLan = parseQrPairingPayload(
      JSON.stringify({ url: 'https://192.168.1.25:3443', pairingCode: 'k7q2-m9xa', serverName: 'PC' }),
      { isNativeAndroid: true },
    );
    expect(validLan.ok).toBe(true);
    if (validLan.ok) {
      expect(validLan.payload.serverUrl).toBe('https://192.168.1.25:3443/api/v1');
      expect(validLan.payload.pairingCode).toBe('K7Q2-M9XA');
      expect(validLan.payload.connectionKind).toBe('lan');
    }

    const validDeepLink = parseQrPairingPayload(
      'truegym://pair?url=https%3A%2F%2F192.168.1.25%3A3443&code=ABCD-1234&name=MiPC',
      { isNativeAndroid: true },
    );
    expect(validDeepLink.ok).toBe(true);

    // Contrato RC3 v1.2.0 (shared/RC3_CONTRACT.md §2.1)
    const futureExp = new Date(Date.now() + 300_000).toISOString();
    const validV12 = parseQrPairingPayload(
      JSON.stringify({
        t: 'truegym-pair',
        v: 1,
        serverId: '6f1c0000-0000-4000-8000-000000000001',
        name: 'TRUE Gym (MI-PC)',
        urls: { lan: 'https://192.168.1.50:3443/api/v1', local: null, remote: null },
        code: 'K7QF-2M9X',
        exp: futureExp,
        tls: { caSha256: 'AB:CD:EF', certSha256: '12:34:56' },
      }),
      { isNativeAndroid: true },
    );
    expect(validV12.ok).toBe(true);
    if (validV12.ok) {
      expect(validV12.payload.serverId).toBe('6f1c0000-0000-4000-8000-000000000001');
      expect(validV12.payload.serverUrl).toBe('https://192.168.1.50:3443/api/v1');
      expect(validV12.payload.caSha256).toBe('AB:CD:EF');
      expect(validV12.payload.connectionKind).toBe('lan');
    }

    const rejectedVersion = parseQrPairingPayload(
      JSON.stringify({
        t: 'truegym-pair',
        v: 2,
        urls: { lan: 'https://192.168.1.50:3443/api/v1' },
        code: 'K7QF-2M9X',
      }),
      { isNativeAndroid: true },
    );
    expect(rejectedVersion.ok).toBe(false);

    const rejectedExpired = parseQrPairingPayload(
      JSON.stringify({
        t: 'truegym-pair',
        v: 1,
        urls: { lan: 'https://192.168.1.50:3443/api/v1' },
        code: 'K7QF-2M9X',
        exp: '2020-01-01T00:00:00.000Z',
      }),
      { isNativeAndroid: true },
    );
    expect(rejectedExpired.ok).toBe(false);
  });

  it('soporta cámara lenta 0.25x, pestañas Técnica | Músculos | Historial y minimizar en ExerciseMediaPlayer', () => {
    const onMin = vi.fn();
    render(
      <ExerciseMediaPlayer
        exercise={SAMPLE_EX}
        primaryMuscleSlug="pecho"
        secondaryMuscleSlugs={['deltoide_anterior', 'triceps']}
        minimizable
        onMinimize={onMin}
        autoPlay={false}
      />,
    );

    expect(screen.getByRole('button', { name: '0.25x' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '0.5x' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '0.75x' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1x' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '0.25x' }));
    fireEvent.click(screen.getByRole('button', { name: 'Músculos' }));
    expect(screen.getByText(/Mapa muscular activo/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Historial' }));
    expect(screen.getByText(/Sin sesiones previas registradas/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Minimizar demostración/i }));
    expect(onMin).toHaveBeenCalledTimes(1);
  });

  it('concilia los 31 ejercicios principales activos del servidor + 7 variantes (Farmer Walk excluido) y calcula SHA-256 real', async () => {
    expect(ACTIVE_PRINCIPAL_COVERAGE.length).toBe(31);
    expect(ROUTINE_MEDIA_COVERAGE.length).toBe(38);
    expect(ROUTINE_MEDIA_COVERAGE.some((r) => r.slug.includes('farmer'))).toBe(false);

    const buf = new TextEncoder().encode('true-gym-sha256-test').buffer;
    const hex = await computeSha256Hex(buf);
    expect(hex).toMatch(/^[a-f0-9]{64}$/);
  });

  it('renderiza Descargas y Almacenamiento y Conectar mi PC (QR) sin errores', async () => {
    const first = render(<DownloadsStorageScreen />);
    expect(screen.getByText(/Descargas y almacenamiento/i)).toBeInTheDocument();
    expect(screen.getByText(/Rutina completa/i)).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    first.unmount();

    const second = render(<SettingsSyncScreen />);
    expect(screen.getByText(/Conectar mi PC/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /ESCANEAR CÓDIGO QR/i })).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    second.unmount();
  });
});
