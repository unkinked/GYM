import React, { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  CloudDownload,
  Download,
  Dumbbell,
  FileSpreadsheet,
  HardDrive,
  Laptop,
  Pause,
  Play,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Sparkles,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type { PhaseType, Profile, Routine, RoutineDay, WeightUnit } from '@/types/api';
import { Badge } from '@/design-system/Badge';
import { BrandLogo } from '@/design-system/BrandLogo';
import { Button } from '@/design-system/Button';
import { Card } from '@/design-system/Card';
import { Input } from '@/design-system/Input';
import { SegmentedControl } from '@/design-system/SegmentedControl';
import { QrScannerModal } from '@/components/QrScannerModal';
import { db } from '@/persistence/db';
import { profileRepo } from '@/repositories/profileRepo';
import { routineRepo } from '@/repositories/routineRepo';
import { apiClient, ApiClientError } from '@/services/apiClient';
import {
  formatBytesCompact,
  mediaService,
  type DownloadQueueState,
  type RemoteMediaManifest,
} from '@/services/mediaService';
import {
  parseQrPairingPayload,
  validateServerUrl,
} from '@/services/qrPairing';
import { storageService } from '@/services/storageService';
import { syncEngine } from '@/services/syncEngine';
import { useAppStore } from '@/state/useAppStore';
import { formatShortDateEs, toIsoDate } from '@/utils/dates';
import { hapticLight, hapticSuccess } from '@/utils/haptics';
import { heightFeedback, parseDecimal, parseHeightCm, rangeError } from '@/utils/numbers';
import { nextCutPhase } from '@/utils/trainingPhase';

const OFFLINE_TOTAL_STEPS = 9;
const PC_TOTAL_STEPS = 6;

type OnboardingMode = 'welcome' | 'pc_install' | 'offline';

interface VerifiedServerCandidate {
  serverUrl: string;
  pairingCode: string;
  serverId: string | null;
  serverName: string;
  serverVersion: string;
  connectionKind: 'lan' | 'remote' | 'localhost';
  caSha256: string | null;
}

interface ServerRecoverySummary {
  workouts: number | null;
  sets: number | null;
  reps: number | null;
  routines: number | null;
  activeRoutineName: string | null;
  bodyMeasurements: number | null;
  firstWorkoutAt: string | null;
  lastWorkoutAt: string | null;
  mediaAvailable: number | null;
  mediaBytes: number | null;
}

interface RecoveredRoutinePreview {
  routine: Routine;
  days: Array<{ day: RoutineDay; exerciseCount: number }>;
}

const WEEKDAY_LABELS: Record<number, string> = {
  1: 'Lunes',
  2: 'Martes',
  3: 'Miércoles',
  4: 'Jueves',
  5: 'Viernes',
  6: 'Sábado',
  7: 'Domingo',
};

interface OnboardingScreenProps {
  onCompleted: (openHevyImport?: boolean) => void;
}

export const OnboardingScreen: React.FC<OnboardingScreenProps> = ({ onCompleted }) => {
  const { refreshProfile, updateSettings, settings, showToast, bumpDataVersion } = useAppStore();

  const [mode, setMode] = useState<OnboardingMode>('welcome');
  const [pcStep, setPcStep] = useState(2); // 2=Vincular, 3=Recuperar, 4=Perfil, 5=Rutina, 6=Multimedia
  const [offlineStep, setOfflineStep] = useState(2); // 2..9
  const [saving, setSaving] = useState(false);

  // Estado compartido de vinculación PC / QR (nunca prellenar localhost en Android físico)
  const [qrOpen, setQrOpen] = useState(false);
  const [serverUrl, setServerUrl] = useState(() =>
    Capacitor.isNativePlatform() && /localhost|127\.0\.0\.1/i.test(settings.serverUrl)
      ? ''
      : settings.serverUrl,
  );
  const [pairingCode, setPairingCode] = useState('');
  const [pairStatus, setPairStatus] = useState<'idle' | 'verifying' | 'confirm' | 'pairing' | 'paired' | 'error'>('idle');
  const [pairMessage, setPairMessage] = useState<string | null>(null);
  const [verifiedCandidate, setVerifiedCandidate] = useState<VerifiedServerCandidate | null>(null);

  // Paso 3 (PC): Recuperación del historial real desde el servidor
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [serverSummary, setServerSummary] = useState<ServerRecoverySummary | null>(null);
  const [recovering, setRecovering] = useState(false);
  const [recoveredResult, setRecoveredResult] = useState<{
    ok: boolean;
    message: string;
    workouts: number;
    sets: number;
    measurements: number;
    routines: number;
  } | null>(null);

  // Paso 5 (PC): Rutina recuperada del servidor
  const [recoveredRoutine, setRecoveredRoutine] = useState<RecoveredRoutinePreview | null>(null);
  const [installingRoutine, setInstallingRoutine] = useState(false);

  // Paso 6 (PC): Biblioteca multimedia
  const [loadingMedia, setLoadingMedia] = useState(false);
  const [remoteMedia, setRemoteMedia] = useState<RemoteMediaManifest | null>(null);
  const [wifiOnly, setWifiOnly] = useState(true);
  const [connectionLabel, setConnectionLabel] = useState('Wi-Fi');
  const [freeBytes, setFreeBytes] = useState<number | null>(null);
  const [queueState, setQueueState] = useState<DownloadQueueState>({
    status: 'idle',
    totalItems: 0,
    completedItems: 0,
    failedItems: 0,
    currentTitle: null,
    bytesDownloaded: 0,
    totalBytes: 0,
    lastError: null,
  });

  // Datos de perfil (nunca inventamos peso, edad ni grasa corporal)
  const [name, setName] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [sex, setSex] = useState<Profile['sex']>(null);
  const [heightCm, setHeightCm] = useState('178');
  const [weightKg, setWeightKg] = useState('');

  // Medidas opcionales (ruta offline)
  const [waistCm, setWaistCm] = useState('');
  const [chestCm, setChestCm] = useState('');
  const [armCm, setArmCm] = useState('');
  const [thighCm, setThighCm] = useState('');

  // Objetivo y etapa
  const [goal, setGoal] = useState<NonNullable<Profile['goal']>>('hipertrofia');
  const [currentPhaseType, setCurrentPhaseType] = useState<PhaseType>('volumen');
  const [planNextCut, setPlanNextCut] = useState(true);
  const [nextCut] = useState(() => nextCutPhase());

  const height = parseHeightCm(heightCm);
  const weightError = rangeError(weightKg, 20, 400);
  const bodyError = !height.ok || Boolean(weightError);
  const girthErrors = [waistCm, chestCm, armCm, thighCm].map((v) => rangeError(v, 5, 300));

  // Experiencia y frecuencia (ruta offline)
  const [experience, setExperience] = useState<NonNullable<Profile['experience']>>('intermedio');
  const [weeklyFrequency, setWeeklyFrequency] = useState(5);

  // Preferencias de entrenamiento
  const [weightUnit, setWeightUnit] = useState<WeightUnit>('kg');
  const [restNormal, setRestNormal] = useState(90);
  const [restHeavy, setRestHeavy] = useState(150);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [vibrationEnabled, setVibrationEnabled] = useState(true);

  // Rutina inicial (ruta offline)
  const [routineChoice, setRoutineChoice] = useState<'personal' | 'hevy' | 'empty'>('personal');

  useEffect(() => {
    return mediaService.subscribeQueue(setQueueState);
  }, []);

  const hydrateProfileFromLocalDb = async () => {
    const [existing, prefs] = await Promise.all([
      profileRepo.getProfile(),
      profileRepo.getPreferences(),
    ]);
    if (existing) {
      if (existing.name) setName(existing.name);
      if (existing.birthDate) setBirthDate(existing.birthDate);
      if (existing.sex) setSex(existing.sex);
      if (existing.heightCm) setHeightCm(String(existing.heightCm));
      if (existing.goal) setGoal(existing.goal);
      if (existing.experience) setExperience(existing.experience);
      if (existing.weeklyFrequency) setWeeklyFrequency(existing.weeklyFrequency);
    }
    if (prefs) {
      if (prefs.weightUnit) setWeightUnit(prefs.weightUnit);
      if (prefs.restNormalSeconds) setRestNormal(prefs.restNormalSeconds);
      if (prefs.restHeavySeconds) setRestHeavy(prefs.restHeavySeconds);
    }
  };

  const loadRecoveredRoutinePreview = async () => {
    const routines = await db.routines.filter((r) => !r.deletedAt).toArray();
    const active = routines.find((r) => !r.archivedAt) ?? routines[0] ?? null;
    if (!active) {
      setRecoveredRoutine(null);
      return;
    }
    const days = await db.routineDays
      .where('routineId')
      .equals(active.id)
      .filter((d) => !d.deletedAt)
      .sortBy('position');
    const allEx = await db.routineExercises.filter((e) => !e.deletedAt && e.isActive).toArray();
    const byDay = new Map<string, number>();
    for (const ex of allEx) {
      byDay.set(ex.routineDayId, (byDay.get(ex.routineDayId) ?? 0) + 1);
    }
    setRecoveredRoutine({
      routine: active,
      days: days.map((day) => ({ day, exerciseCount: byDay.get(day.id) ?? 0 })),
    });
  };

  const loadServerRecoverySummary = async () => {
    setLoadingSummary(true);
    try {
      try {
        const s = await apiClient.getInitialSyncSummary();
        setServerSummary({
          workouts: s.workouts,
          sets: s.sets,
          reps: s.reps,
          routines: s.routines,
          activeRoutineName: s.activeRoutine?.name ?? null,
          bodyMeasurements: s.bodyMeasurements,
          firstWorkoutAt: s.firstWorkoutAt,
          lastWorkoutAt: s.lastWorkoutAt,
          mediaAvailable: s.mediaAvailable,
          mediaBytes: s.mediaBytes,
        });
      } catch {
        // Fallback v1.1.0 (/stats/overview)
        const ov = await apiClient.getStatsOverview().catch(() => ({} as Record<string, unknown>));
        const w = Number(ov.workoutsCount ?? ov.totalWorkouts ?? NaN);
        const s = Number(ov.setsCount ?? ov.totalSets ?? NaN);
        const r = Number(ov.totalReps ?? NaN);
        const m = Number(ov.measurementsCount ?? NaN);
        setServerSummary({
          workouts: Number.isFinite(w) ? w : null,
          sets: Number.isFinite(s) ? s : null,
          reps: Number.isFinite(r) ? r : null,
          routines: null,
          activeRoutineName: null,
          bodyMeasurements: Number.isFinite(m) ? m : null,
          firstWorkoutAt: null,
          lastWorkoutAt: null,
          mediaAvailable: null,
          mediaBytes: null,
        });
      }
    } finally {
      setLoadingSummary(false);
    }
  };

  const loadMediaStepData = async () => {
    setLoadingMedia(true);
    try {
      const [manifest, net, storage, prefs] = await Promise.all([
        mediaService.fetchServerMediaManifest(),
        mediaService.getConnectionInfo(),
        mediaService.getStorageSummary(),
        mediaService.getPreferences(),
      ]);
      setRemoteMedia(manifest);
      setConnectionLabel(net.label);
      setFreeBytes(storage.freeBytes);
      setWifiOnly(prefs.wifiOnlyDownloads);
    } finally {
      setLoadingMedia(false);
    }
  };

  // Paso 2 (PC): Verificar identidad del servidor (/server/info) antes de enviar credenciales
  const verifyServerCandidate = async (
    rawUrl: string,
    rawCode: string,
    serverNameHint?: string | null,
    expectedServerId?: string | null,
    expectedCaSha256?: string | null,
  ) => {
    const check = validateServerUrl(rawUrl);
    if (!check.ok) {
      setPairStatus('error');
      setPairMessage(check.error);
      return;
    }
    const cleanCode = rawCode.trim().toUpperCase();
    if (cleanCode.length < 4) {
      setPairStatus('error');
      setPairMessage('Introduce el código temporal generado en tu PC (ej. K7QF-2M9X).');
      return;
    }

    setPairStatus('verifying');
    setPairMessage(null);
    try {
      const info = await apiClient.probeServerInfo(check.normalizedUrl, expectedCaSha256);
      if (expectedServerId && info.serverId && info.serverId !== expectedServerId) {
        setPairStatus('error');
        setPairMessage('Servidor no verificado: el identificador del servidor no coincide con el QR.');
        return;
      }
      if (
        expectedCaSha256 &&
        info.tls?.caSha256 &&
        info.tls.caSha256.toUpperCase() !== expectedCaSha256.toUpperCase()
      ) {
        setPairStatus('error');
        setPairMessage('Servidor no verificado: la huella TLS de la CA no coincide con el QR.');
        return;
      }
      setServerUrl(check.normalizedUrl);
      setPairingCode(cleanCode);
      setVerifiedCandidate({
        serverUrl: check.normalizedUrl,
        pairingCode: cleanCode,
        serverId: info.serverId ?? expectedServerId ?? null,
        serverName: info.name || serverNameHint || 'PC personal TRUE Gym',
        serverVersion: info.version ?? '1.2.0',
        connectionKind: check.connectionKind,
        caSha256: info.tls?.caSha256 ?? expectedCaSha256 ?? null,
      });
      setPairStatus('confirm');
    } catch (err) {
      setPairStatus('error');
      setPairMessage(
        err instanceof ApiClientError
          ? err.message
          : 'No se pudo conectar con el PC. Puedes continuar sin conexión y vincular después.',
      );
    }
  };

  const handleQrScanned = (rawText: string) => {
    setQrOpen(false);
    const parsed = parseQrPairingPayload(rawText);
    if (!parsed.ok) {
      setMode('pc_install');
      setPcStep(2);
      setPairStatus('error');
      setPairMessage(parsed.error);
      return;
    }
    setMode('pc_install');
    setPcStep(2);
    void verifyServerCandidate(
      parsed.payload.serverUrl,
      parsed.payload.pairingCode,
      parsed.payload.serverName,
      parsed.payload.serverId,
      parsed.payload.caSha256,
    );
  };

  const handleConfirmPairAndAdvance = async () => {
    if (!verifiedCandidate) return;
    setPairStatus('pairing');
    setPairMessage(null);
    try {
      await updateSettings({ serverUrl: verifiedCandidate.serverUrl });
      await storageService.setPinnedServer({
        serverId: verifiedCandidate.serverId,
        serverName: verifiedCandidate.serverName,
        serverUrl: verifiedCandidate.serverUrl,
        remoteUrl: null,
        caSha256: verifiedCandidate.caSha256,
        certSha256: null,
        pinnedAt: new Date().toISOString(),
      });
      const deviceId = await storageService.getDeviceId();
      await apiClient.pair({
        pairingCode: verifiedCandidate.pairingCode,
        deviceId,
        deviceName: 'TRUE Gym Android',
        platform: 'android',
      });
      setPairStatus('paired');
      setPairMessage('Dispositivo vinculado correctamente con tu PC.');
      await hapticSuccess();
      if (mode === 'pc_install') {
        setPcStep(3);
        void loadServerRecoverySummary();
      }
    } catch (err) {
      setPairStatus('error');
      setPairMessage(
        err instanceof ApiClientError
          ? err.message
          : 'Error al autenticar con el PC. Revisa el código e inténtalo de nuevo.',
      );
    }
  };

  const handleRecoverFromServer = async () => {
    setRecovering(true);
    try {
      // Instalación limpia: forzar pull desde el inicio para traer todo el historial real de Hevy sin duplicados
      await storageService.setSyncCursor('');
      const res = await syncEngine.syncNow();
      const [workouts, sets, measurements, routines] = await Promise.all([
        db.workouts.filter((w) => !w.deletedAt && w.status === 'finished').count(),
        db.workoutSets.filter((s) => !s.deletedAt && s.completed).count(),
        db.bodyMeasurements.filter((m) => !m.deletedAt).count(),
        db.routines.filter((r) => !r.deletedAt).count(),
      ]);
      setRecoveredResult({
        ok: res.ok,
        message: res.message,
        workouts,
        sets,
        measurements,
        routines,
      });
      await hydrateProfileFromLocalDb();
      await loadRecoveredRoutinePreview();
      bumpDataVersion();
      if (res.ok) {
        await hapticSuccess();
        showToast('Historial recuperado desde tu PC.', 'success');
      } else {
        showToast(res.message, 'warning');
      }
    } finally {
      setRecovering(false);
    }
  };

  const handleInstallFallbackRoutine = async () => {
    setInstallingRoutine(true);
    try {
      await routineRepo.installPersonalTemplate();
      await loadRecoveredRoutinePreview();
      showToast('Rutina semanal L–D activada (sin Farmer Walk).', 'success');
    } finally {
      setInstallingRoutine(false);
    }
  };

  const handleDownloadRoutineMedia = async () => {
    if (!remoteMedia || remoteMedia.items.length === 0) return;
    await mediaService.savePreferences({ wifiOnlyDownloads: wifiOnly });
    const res = await mediaService.downloadBatch(remoteMedia.items);
    if (res.downloaded > 0) {
      await hapticSuccess();
      showToast(`${res.downloaded} recurso(s) descargados y verificados con SHA-256.`, 'success');
    } else if (res.failed > 0) {
      showToast('No se pudieron descargar algunos recursos. Puedes reintentar en Perfil → Descargas.', 'warning');
    }
  };

  const handleFinishPcInstall = async () => {
    setSaving(true);
    try {
      const existing = await profileRepo.getProfile();
      const existingPhases = await profileRepo.listPhases();
      // El PC puede traer ya una definición en curso o programada: no se duplica
      const scheduleCut =
        planNextCut &&
        !existingPhases.some((p) => p.type === 'definicion' && (!p.endDate || p.endDate >= toIsoDate()));
      const parsedHeight = height.ok ? height.cm : null;
      const parsedWeight = parseDecimal(weightKg);

      await profileRepo.saveProfile({
        name: name.trim() || existing?.name || null,
        birthDate: birthDate.trim() || existing?.birthDate || null,
        sex: sex ?? existing?.sex ?? null,
        heightCm: parsedHeight ?? existing?.heightCm ?? null,
        goal,
        experience: existing?.experience ?? experience,
        weeklyFrequency: existing?.weeklyFrequency ?? weeklyFrequency,
        targetDate: scheduleCut ? nextCut.startDate : existing?.targetDate ?? null,
        onboardingCompleted: true,
      });

      if (parsedWeight && parsedWeight > 0) {
        await profileRepo.addMeasurement({
          weightKg: parsedWeight,
          source: 'user',
          notes: 'Registro inicial al configurar Android',
        });
      }

      if (existingPhases.length === 0) {
        await profileRepo.savePhase({
          type: currentPhaseType,
          name:
            currentPhaseType === 'volumen'
              ? 'Etapa actual: Volumen controlado'
              : currentPhaseType === 'definicion'
                ? 'Etapa actual: Definición'
                : `Etapa actual: ${currentPhaseType}`,
          startDate: toIsoDate(),
          endDate: planNextCut ? nextCut.previousEndDate : null,
          targetWeightKg: null,
          notes: 'Configurada durante el primer inicio.',
        });
      }
      if (scheduleCut) {
        await profileRepo.savePhase({
          type: 'definicion',
          name: nextCut.name,
          startDate: nextCut.startDate,
          endDate: null,
          targetWeightKg: null,
          notes: 'Próxima etapa programada de definición.',
        });
      }

      await profileRepo.updatePreferences({
        weightUnit,
        restNormalSeconds: restNormal,
        restHeavySeconds: restHeavy,
      });

      // Solo instalar rutina base si el servidor no tenía ninguna rutina recuperada
      const currentRoutines = await db.routines.filter((r) => !r.deletedAt).count();
      if (currentRoutines === 0) {
        await routineRepo.installPersonalTemplate();
      }

      await refreshProfile();
      bumpDataVersion();
      await hapticSuccess();
      showToast('TRUE Gym listo con tus datos sincronizados.', 'success');
      onCompleted(false);
    } finally {
      setSaving(false);
    }
  };

  const handleFinishOffline = async () => {
    setSaving(true);
    try {
      const parsedHeight = height.ok ? height.cm : null;
      const parsedWeight = parseDecimal(weightKg);

      await profileRepo.saveProfile({
        name: name.trim() || null,
        birthDate: birthDate.trim() || null,
        sex,
        heightCm: parsedHeight,
        goal,
        experience,
        weeklyFrequency,
        targetDate: planNextCut ? nextCut.startDate : null,
        onboardingCompleted: true,
      });

      const parsedWaist = waistCm.trim() ? parseDecimal(waistCm) : null;
      const parsedChest = chestCm.trim() ? parseDecimal(chestCm) : null;
      const parsedArm = armCm.trim() ? parseDecimal(armCm) : null;
      const parsedThigh = thighCm.trim() ? parseDecimal(thighCm) : null;

      if (parsedWeight || parsedWaist || parsedChest || parsedArm || parsedThigh) {
        await profileRepo.addMeasurement({
          weightKg: parsedWeight && parsedWeight > 0 ? parsedWeight : null,
          waistCm: parsedWaist && parsedWaist > 0 ? parsedWaist : null,
          chestCm: parsedChest && parsedChest > 0 ? parsedChest : null,
          armLeftCm: parsedArm && parsedArm > 0 ? parsedArm : null,
          armRightCm: parsedArm && parsedArm > 0 ? parsedArm : null,
          thighLeftCm: parsedThigh && parsedThigh > 0 ? parsedThigh : null,
          thighRightCm: parsedThigh && parsedThigh > 0 ? parsedThigh : null,
          source: 'user',
          notes: 'Registro inicial de onboarding',
        });
      }

      await profileRepo.savePhase({
        type: currentPhaseType,
        name:
          currentPhaseType === 'volumen'
            ? 'Etapa actual: Volumen controlado'
            : currentPhaseType === 'definicion'
              ? 'Etapa actual: Definición'
              : `Etapa actual: ${currentPhaseType}`,
        startDate: toIsoDate(),
        endDate: planNextCut ? nextCut.previousEndDate : null,
        targetWeightKg: null,
        notes: 'Creada durante configuración inicial.',
      });

      if (planNextCut) {
        await profileRepo.savePhase({
          type: 'definicion',
          name: nextCut.name,
          startDate: nextCut.startDate,
          endDate: null,
          targetWeightKg: null,
          notes: 'Próxima etapa programada de definición.',
        });
      }

      await profileRepo.updatePreferences({
        weightUnit,
        restNormalSeconds: restNormal,
        restHeavySeconds: restHeavy,
      });

      await updateSettings({
        serverUrl: serverUrl.trim() || settings.serverUrl,
        soundEnabled,
        vibrationEnabled,
      });

      if (routineChoice === 'personal' || routineChoice === 'hevy') {
        await routineRepo.installPersonalTemplate();
      }

      await refreshProfile();
      await hapticSuccess();
      showToast('Configuración guardada localmente en tu dispositivo.', 'success');
      onCompleted(routineChoice === 'hevy');
    } finally {
      setSaving(false);
    }
  };

  const handleBack = () => {
    void hapticLight();
    if (mode === 'pc_install') {
      if (pcStep <= 2) {
        setMode('welcome');
      } else {
        setPcStep((s) => Math.max(2, s - 1));
      }
      return;
    }
    if (mode === 'offline') {
      if (offlineStep <= 2) {
        setMode('welcome');
      } else {
        setOfflineStep((s) => Math.max(2, s - 1));
      }
    }
  };

  const currentStepNumber =
    mode === 'welcome' ? 1 : mode === 'pc_install' ? pcStep : offlineStep;
  const totalSteps =
    mode === 'pc_install' ? PC_TOTAL_STEPS : mode === 'offline' ? OFFLINE_TOTAL_STEPS : PC_TOTAL_STEPS;
  const progressPct = Math.round((currentStepNumber / totalSteps) * 100);

  return (
    <div className="tg-app-shell min-h-[100dvh] px-5 pt-safe pb-6 flex flex-col justify-between">
      {/* Cabecera de progreso */}
      <div>
        <div className="flex items-center justify-between gap-3 pt-2">
          {mode !== 'welcome' ? (
            <button
              type="button"
              onClick={handleBack}
              aria-label="Paso anterior"
              className="h-9 w-9 rounded-[11px] bg-[var(--tg-surface)] border border-[var(--tg-border)] flex items-center justify-center text-[var(--tg-text)] cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          ) : (
            <div className="h-9 w-9" />
          )}
          <span className="text-[12px] font-bold uppercase tracking-[0.14em] text-[var(--tg-text-secondary)] tabular-nums">
            {mode === 'welcome'
              ? 'Instalación limpia · Paso 1'
              : `Paso ${currentStepNumber} de ${totalSteps}`}
          </span>
          <div className="h-9 w-9 flex items-center justify-end">
            <span className="text-[12px] font-bold text-[var(--tg-accent)] tabular-nums">
              {progressPct}%
            </span>
          </div>
        </div>

        <div className="h-1.5 w-full rounded-full bg-[var(--tg-surface-2)] overflow-hidden mt-3">
          <div
            className="h-full bg-[var(--tg-accent)] rounded-full transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Contenido por modo y paso */}
      <div
        className="flex-1 py-5 overflow-y-auto animate-tg-fade"
        key={`${mode}-${currentStepNumber}`}
      >
        {/* ======================== PASO 1: BIENVENIDA INSTALACIÓN LIMPIA ======================== */}
        {mode === 'welcome' && (
          <div className="flex flex-col items-start gap-5 pt-2">
            <BrandLogo size={64} showWordmark />
            <div className="space-y-2">
              <Badge tone="accent">Instalación limpia Android</Badge>
              <h1 className="text-[30px] font-black leading-[1.06] tracking-tight text-[var(--tg-text)]">
                Fuerza real.
                <br />
                <span className="text-[var(--tg-accent)]">Sin distracciones.</span>
              </h1>
              <p className="text-[14.5px] text-[var(--tg-text-secondary)] leading-relaxed">
                Vincula este teléfono con tu PC mediante código QR para recuperar tu historial real
                de Hevy, tu rutina semanal y tus videos offline — o comienza sin conexión ahora mismo.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2.5 w-full">
              {[
                {
                  icon: <CloudDownload className="h-4 w-4 text-[var(--tg-accent)]" />,
                  text: 'Recupera íntegramente tu historial de Hevy desde tu PC',
                },
                {
                  icon: <Dumbbell className="h-4 w-4 text-[var(--tg-accent)]" />,
                  text: 'Escalas reales de máquinas, barras, discos y anatomía 3D',
                },
                {
                  icon: <WifiOff className="h-4 w-4 text-[var(--tg-accent)]" />,
                  text: '100% funcional en el gimnasio sin internet ni suscripciones',
                },
              ].map((item, idx) => (
                <div
                  key={idx}
                  className="flex items-center gap-3 rounded-[14px] bg-[var(--tg-surface)] border border-[var(--tg-border)] px-4 py-3"
                >
                  {item.icon}
                  <span className="text-[13px] font-medium text-[var(--tg-text)]">{item.text}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ======================== RUTA PC — PASO 2: VINCULAR CON MI PC ======================== */}
        {mode === 'pc_install' && pcStep === 2 && (
          <div className="space-y-4">
            <div>
              <Badge tone="accent">Paso 2 · Conexión segura LAN</Badge>
              <h2 className="text-[24px] font-black text-[var(--tg-text)] mt-1.5">
                Vincular con mi PC
              </h2>
              <p className="text-[13.5px] text-[var(--tg-text-secondary)] mt-1 leading-relaxed">
                Abre el panel de TRUE Gym en tu PC (<span className="text-[var(--tg-text)] font-semibold">Vincular teléfono</span>) y escanea el QR, o introduce la IP LAN y el código temporal.
              </p>
            </div>

            <Button size="lg" fullWidth onClick={() => setQrOpen(true)}>
              <QrCode className="h-5 w-5" />
              <span>Escanear código QR del PC</span>
            </Button>

            {(pairStatus === 'confirm' || pairStatus === 'pairing') && verifiedCandidate ? (
              <Card accent className="space-y-3">
                <div className="flex items-center gap-2 text-[14px] font-black text-[var(--tg-text)]">
                  <ShieldCheck className="h-5 w-5 text-[var(--tg-accent)]" />
                  <span>Identidad del servidor verificada</span>
                </div>
                <div className="space-y-1.5 text-[12.5px]">
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--tg-text-secondary)]">Equipo</span>
                    <span className="font-bold text-[var(--tg-text)] text-right">
                      {verifiedCandidate.serverName}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--tg-text-secondary)]">Dirección</span>
                    <span className="font-mono text-[11.5px] text-[var(--tg-text)] break-all text-right">
                      {verifiedCandidate.serverUrl}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--tg-text-secondary)]">Versión</span>
                    <span className="font-semibold text-[var(--tg-text)]">
                      v{verifiedCandidate.serverVersion} ({verifiedCandidate.connectionKind.toUpperCase()})
                    </span>
                  </div>
                  {verifiedCandidate.caSha256 && (
                    <div className="pt-1 border-t border-[var(--tg-border)]">
                      <span className="text-[11px] text-[var(--tg-text-muted)] block">
                        Huella CA TLS (SHA-256)
                      </span>
                      <span className="font-mono text-[10.5px] text-[var(--tg-accent)] break-all">
                        {verifiedCandidate.caSha256}
                      </span>
                    </div>
                  )}
                </div>
                <div className="flex gap-2 pt-1">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setVerifiedCandidate(null);
                      setPairStatus('idle');
                    }}
                  >
                    Cancelar
                  </Button>
                  <Button
                    size="sm"
                    fullWidth
                    loading={pairStatus === 'pairing'}
                    onClick={() => void handleConfirmPairAndAdvance()}
                  >
                    <Check className="h-4 w-4" />
                    <span>Confirmar y vincular</span>
                  </Button>
                </div>
              </Card>
            ) : (
              <Card className="space-y-3">
                <div className="flex items-center gap-2 text-[13px] font-bold text-[var(--tg-text)]">
                  <Laptop className="h-4 w-4 text-[var(--tg-accent)]" />
                  <span>Código manual (sin cámara)</span>
                </div>
                <Input
                  label="URL del PC en tu Wi-Fi local"
                  placeholder="https://192.168.1.25:3443/api/v1"
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  hint="En Android físico usa la IP LAN de tu PC (nunca localhost)."
                />
                <Input
                  label="Código temporal de un solo uso"
                  placeholder="Ej. K7QF-2M9X"
                  value={pairingCode}
                  onChange={(e) => setPairingCode(e.target.value.toUpperCase())}
                />
                <Button
                  variant="secondary"
                  fullWidth
                  loading={pairStatus === 'verifying'}
                  onClick={() => void verifyServerCandidate(serverUrl, pairingCode)}
                >
                  Verificar servidor y vincular
                </Button>
              </Card>
            )}

            {pairMessage && (
              <p
                className={`text-[12.5px] font-medium px-1 ${
                  pairStatus === 'paired' ? 'text-[#34D399]' : 'text-[#FFB454]'
                }`}
              >
                {pairMessage}
              </p>
            )}
          </div>
        )}

        {/* ======================== RUTA PC — PASO 3: RECUPERAR DATOS DEL SERVIDOR ======================== */}
        {mode === 'pc_install' && pcStep === 3 && (
          <div className="space-y-4">
            <div>
              <Badge tone="accent">Paso 3 · Historial real de Hevy</Badge>
              <h2 className="text-[24px] font-black text-[var(--tg-text)] mt-1.5">
                Recuperar datos del PC
              </h2>
              <p className="text-[13.5px] text-[var(--tg-text-secondary)] mt-1 leading-relaxed">
                Instalación limpia: no existen entrenamientos locales que migrar. Tu historial real
                del servidor se descargará íntegro sin duplicados y conservando fechas y unidades lb/kg.
              </p>
            </div>

            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-bold text-[var(--tg-text)]">
                  Disponible en tu PC
                </span>
                <button
                  type="button"
                  onClick={() => void loadServerRecoverySummary()}
                  className="text-[12px] font-bold text-[var(--tg-accent)] inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingSummary ? 'animate-spin' : ''}`} />
                  <span>Actualizar</span>
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-[12px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] p-3 text-center">
                  <div className="text-[22px] font-black text-[var(--tg-accent)] tabular-nums">
                    {serverSummary?.workouts ?? '—'}
                  </div>
                  <div className="text-[11px] text-[var(--tg-text-secondary)] mt-0.5">
                    Entrenamientos
                  </div>
                </div>
                <div className="rounded-[12px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] p-3 text-center">
                  <div className="text-[22px] font-black text-[var(--tg-text)] tabular-nums">
                    {serverSummary?.sets ?? '—'}
                  </div>
                  <div className="text-[11px] text-[var(--tg-text-secondary)] mt-0.5">Series</div>
                </div>
                <div className="rounded-[12px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] p-3 text-center">
                  <div className="text-[22px] font-black text-[var(--tg-text)] tabular-nums">
                    {serverSummary?.reps ?? '—'}
                  </div>
                  <div className="text-[11px] text-[var(--tg-text-secondary)] mt-0.5">Reps</div>
                </div>
              </div>

              {(serverSummary?.firstWorkoutAt || serverSummary?.activeRoutineName || serverSummary?.bodyMeasurements != null) && (
                <div className="space-y-1 text-[12px] text-[var(--tg-text-secondary)] pt-1 border-t border-[var(--tg-border)]">
                  {serverSummary.activeRoutineName && (
                    <div className="flex justify-between">
                      <span>Rutina activa</span>
                      <span className="font-semibold text-[var(--tg-text)]">
                        {serverSummary.activeRoutineName}
                      </span>
                    </div>
                  )}
                  {serverSummary.bodyMeasurements != null && (
                    <div className="flex justify-between">
                      <span>Mediciones corporales</span>
                      <span className="font-semibold text-[var(--tg-text)] tabular-nums">
                        {serverSummary.bodyMeasurements}
                      </span>
                    </div>
                  )}
                  {serverSummary.firstWorkoutAt && serverSummary.lastWorkoutAt && (
                    <div className="flex justify-between">
                      <span>Historial registrado</span>
                      <span className="font-semibold text-[var(--tg-text)]">
                        {formatShortDateEs(serverSummary.firstWorkoutAt)} –{' '}
                        {formatShortDateEs(serverSummary.lastWorkoutAt)}
                      </span>
                    </div>
                  )}
                </div>
              )}

              <Button
                size="lg"
                fullWidth
                loading={recovering}
                onClick={() => void handleRecoverFromServer()}
              >
                <CloudDownload className="h-5 w-5" />
                <span>
                  {recoveredResult?.ok ? 'Volver a sincronizar' : 'Recuperar mis datos del PC'}
                </span>
              </Button>
            </Card>

            {recoveredResult && (
              <Card accent={recoveredResult.ok} className="space-y-2">
                <div className="flex items-center gap-2 text-[13.5px] font-bold text-[var(--tg-text)]">
                  <CheckCircle2
                    className={`h-4 w-4 ${
                      recoveredResult.ok ? 'text-[var(--tg-accent)]' : 'text-[#FFAD42]'
                    }`}
                  />
                  <span>
                    {recoveredResult.ok
                      ? 'Historial recuperado correctamente'
                      : 'Sincronización con observaciones'}
                  </span>
                </div>
                <p className="text-[12.5px] text-[var(--tg-text-secondary)]">
                  {recoveredResult.workouts} entrenamientos · {recoveredResult.sets} series ·{' '}
                  {recoveredResult.measurements} mediciones · {recoveredResult.routines} rutina(s) en
                  este dispositivo.
                </p>
              </Card>
            )}
          </div>
        )}

        {/* ======================== RUTA PC — PASO 4: CONFIGURAR PERFIL PERSONAL ======================== */}
        {mode === 'pc_install' && pcStep === 4 && (
          <div className="space-y-4">
            <div>
              <Badge tone="accent">Paso 4 · Perfil personal</Badge>
              <h2 className="text-[24px] font-black text-[var(--tg-text)] mt-1.5">
                Confirmar perfil
              </h2>
              <p className="text-[13.5px] text-[var(--tg-text-secondary)] mt-1">
                Solo completa los campos que desees. Nunca inventamos edad, peso exacto ni grasa corporal.
              </p>
            </div>

            <Input
              label="Nombre o apodo (opcional)"
              placeholder="Cómo quieres que te saludemos"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Altura"
                inputMode="decimal"
                {...heightFeedback(heightCm)}
                placeholder="178"
                suffix="cm"
                value={heightCm}
                onChange={(e) => setHeightCm(e.target.value)}
              />
              <Input
                label="Peso hoy (opcional)"
                inputMode="decimal"
                error={weightError}
                placeholder="Sin registrar"
                suffix="kg"
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <span className="text-[13px] font-semibold text-[var(--tg-text)]">
                Unidad principal de peso
              </span>
              <SegmentedControl
                value={weightUnit}
                onChange={setWeightUnit}
                options={[
                  { value: 'kg', label: 'Kilogramos (kg)' },
                  { value: 'lb', label: 'Libras (lb)' },
                ]}
              />
            </div>

            <Card
              accent={planNextCut}
              interactive
              onClick={() => setPlanNextCut((v) => !v)}
              className="flex items-start justify-between gap-3"
            >
              <div className="flex items-start gap-3">
                <Calendar className="h-5 w-5 text-[var(--tg-accent)] shrink-0 mt-0.5" />
                <div>
                  <div className="text-[13.5px] font-bold text-[var(--tg-text)]">
                    Etapa de Definición — {nextCut.monthLabel}
                  </div>
                  <p className="text-[12px] text-[var(--tg-text-secondary)] mt-0.5">
                    Mantener seguimiento preparado para tu próxima definición.
                  </p>
                </div>
              </div>
              <div
                className={`h-6 w-6 rounded-full border flex items-center justify-center shrink-0 ${
                  planNextCut
                    ? 'bg-[var(--tg-accent)] border-[var(--tg-accent)] text-[var(--tg-accent-ink)]'
                    : 'border-[var(--tg-border)]'
                }`}
              >
                {planNextCut && <Check className="h-3.5 w-3.5 stroke-[3]" />}
              </div>
            </Card>
          </div>
        )}

        {/* ======================== RUTA PC — PASO 5: CONFIRMAR RUTINA ======================== */}
        {mode === 'pc_install' && pcStep === 5 && (
          <div className="space-y-4">
            <div>
              <Badge tone="accent">Paso 5 · Plan semanal</Badge>
              <h2 className="text-[24px] font-black text-[var(--tg-text)] mt-1.5">
                Confirmar rutina
              </h2>
              <p className="text-[13.5px] text-[var(--tg-text-secondary)] mt-1">
                Revisa la rutina activa recuperada desde tu PC. No se creará ninguna rutina duplicada.
              </p>
            </div>

            {recoveredRoutine ? (
              <Card accent className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[15px] font-black text-[var(--tg-text)]">
                      {recoveredRoutine.routine.name}
                    </div>
                    <div className="text-[12px] text-[var(--tg-text-secondary)]">
                      {recoveredRoutine.days.length} días programados · Farmer Walk excluido
                    </div>
                  </div>
                  <Badge tone="accent">Activa</Badge>
                </div>

                <div className="space-y-1.5 pt-2 border-t border-[var(--tg-border)]">
                  {recoveredRoutine.days.map(({ day, exerciseCount }) => (
                    <div
                      key={day.id}
                      className="flex items-center justify-between gap-2 rounded-[10px] bg-[var(--tg-surface-2)] px-3 py-2 text-[12.5px]"
                    >
                      <div className="min-w-0">
                        <span className="font-bold text-[var(--tg-accent)] mr-2">
                          {day.weekday != null ? (WEEKDAY_LABELS[day.weekday] ?? `Día ${day.weekday}`) : `Día ${day.position + 1}`}
                        </span>
                        <span className="text-[var(--tg-text)] truncate">{day.name}</span>
                      </div>
                      <span className="text-[11.5px] text-[var(--tg-text-secondary)] shrink-0 tabular-nums">
                        {day.intensity === 'rest' ? 'Descanso' : `${exerciseCount} ej.`}
                      </span>
                    </div>
                  ))}
                </div>
              </Card>
            ) : (
              <Card className="space-y-3">
                <div className="text-[14px] font-bold text-[var(--tg-text)]">
                  Aún no se detectó una rutina activa
                </div>
                <p className="text-[12.5px] text-[var(--tg-text-secondary)]">
                  Puedes activar tu rutina semanal L–D (Pecho/Hombro, Brazos, Pierna, Espalda sin
                  Farmer Walk, Viernes ligero, Sábado opcional y Domingo descanso) ahora mismo.
                </p>
                <Button
                  variant="secondary"
                  fullWidth
                  loading={installingRoutine}
                  onClick={() => void handleInstallFallbackRoutine()}
                >
                  <Sparkles className="h-4 w-4" />
                  <span>Activar rutina semanal L–D</span>
                </Button>
              </Card>
            )}
          </div>
        )}

        {/* ======================== RUTA PC — PASO 6: DESCARGAR BIBLIOTECA MULTIMEDIA ======================== */}
        {mode === 'pc_install' && pcStep === 6 && (
          <div className="space-y-4">
            <div>
              <Badge tone="accent">Paso 6 · Modo offline en el gimnasio</Badge>
              <h2 className="text-[24px] font-black text-[var(--tg-text)] mt-1.5">
                Biblioteca multimedia
              </h2>
              <p className="text-[13.5px] text-[var(--tg-text-secondary)] mt-1">
                Descarga los videos de tu rutina a tu teléfono con verificación SHA-256 para
                entrenar completamente sin internet.
              </p>
            </div>

            <Card className="space-y-3">
              <div className="flex items-center justify-between text-[12.5px]">
                <span className="inline-flex items-center gap-1.5 text-[var(--tg-text-secondary)]">
                  <Wifi className="h-4 w-4 text-[var(--tg-accent)]" />
                  Red actual: <strong className="text-[var(--tg-text)]">{connectionLabel}</strong>
                </span>
                {freeBytes != null && (
                  <span className="inline-flex items-center gap-1 text-[var(--tg-text-secondary)] tabular-nums">
                    <HardDrive className="h-3.5 w-3.5" />
                    Libre: {formatBytesCompact(freeBytes)}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-[12px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] p-3">
                  <div className="text-[20px] font-black text-[var(--tg-accent)] tabular-nums">
                    {loadingMedia ? '...' : remoteMedia?.available ? remoteMedia.items.length : 0}
                  </div>
                  <div className="text-[11px] text-[var(--tg-text-secondary)]">
                    Videos disponibles en PC
                  </div>
                </div>
                <div className="rounded-[12px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] p-3">
                  <div className="text-[20px] font-black text-[var(--tg-text)] tabular-nums">
                    {remoteMedia?.available
                      ? formatBytesCompact(
                          remoteMedia.items.reduce((acc, it) => acc + (it.sizeBytes || 0), 0),
                        )
                      : '684 KB'}
                  </div>
                  <div className="text-[11px] text-[var(--tg-text-secondary)]">
                    {remoteMedia?.available ? 'Tamaño total a descargar' : 'Anatomía 3D ya integrada'}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  const nextVal = !wifiOnly;
                  setWifiOnly(nextVal);
                  void mediaService.savePreferences({ wifiOnlyDownloads: nextVal });
                }}
                className="w-full flex items-center justify-between rounded-[12px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] px-3.5 py-2.5 text-[12.5px] cursor-pointer"
              >
                <span className="font-semibold text-[var(--tg-text)]">
                  Descargar únicamente con Wi-Fi
                </span>
                <Badge tone={wifiOnly ? 'accent' : 'neutral'}>
                  {wifiOnly ? 'Activado' : 'Desactivado'}
                </Badge>
              </button>

              {remoteMedia?.available && remoteMedia.items.length > 0 ? (
                <div className="space-y-2">
                  {queueState.status === 'downloading' || queueState.status === 'paused' ? (
                    <div className="space-y-2 rounded-[12px] bg-[var(--tg-surface-2)] p-3">
                      <div className="flex justify-between text-[12px]">
                        <span className="font-bold text-[var(--tg-text)] truncate">
                          {queueState.currentTitle || 'Descargando...'}
                        </span>
                        <span className="text-[var(--tg-accent)] font-bold tabular-nums">
                          {queueState.completedItems}/{queueState.totalItems}
                        </span>
                      </div>
                      <div className="flex gap-2">
                        {queueState.status === 'downloading' ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => mediaService.pauseQueue()}
                          >
                            <Pause className="h-3.5 w-3.5" />
                            <span>Pausar</span>
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => mediaService.resumeQueue()}
                          >
                            <Play className="h-3.5 w-3.5" />
                            <span>Reanudar</span>
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => mediaService.cancelQueue()}
                        >
                          <X className="h-3.5 w-3.5" />
                          <span>Cancelar</span>
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <Button
                      variant="secondary"
                      fullWidth
                      onClick={() => void handleDownloadRoutineMedia()}
                    >
                      <Download className="h-4 w-4" />
                      <span>Descargar biblioteca de mi rutina</span>
                    </Button>
                  )}
                </div>
              ) : (
                <p className="text-[12px] text-[var(--tg-text-secondary)] leading-relaxed">
                  {remoteMedia?.error ||
                    'La anatomía 3D y las secuencias base ya vienen incluidas offline. Cuando agregues videos MP4/WebM en tu PC podrás descargarlos desde Perfil → Descargas y almacenamiento.'}
                </p>
              )}
            </Card>
          </div>
        )}

        {/* ======================== RUTA OFFLINE (PASOS 2..9) ======================== */}
        {mode === 'offline' && offlineStep === 2 && (
          <div className="space-y-5">
            <div>
              <h2 className="text-[24px] font-black text-[var(--tg-text)]">Datos personales</h2>
              <p className="text-[14px] text-[var(--tg-text-secondary)] mt-1">
                Todo es opcional y editable después. No inventamos ningún dato.
              </p>
            </div>
            <Input
              label="¿Cómo quieres que te saludemos?"
              placeholder="Tu nombre o apodo"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <Input
              label="Fecha de nacimiento (opcional)"
              type="date"
              value={birthDate}
              onChange={(e) => setBirthDate(e.target.value)}
            />
            <div className="space-y-2">
              <span className="text-[13px] font-semibold text-[var(--tg-text)]">Sexo (opcional)</span>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['masculino', 'Masculino'],
                    ['femenino', 'Femenino'],
                    ['otro', 'Otro'],
                    ['prefiero_no_decir', 'Prefiero no decir'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setSex(sex === val ? null : val)}
                    className={`h-11 rounded-[12px] border text-[13px] font-semibold transition-colors cursor-pointer ${
                      sex === val
                        ? 'bg-[var(--tg-accent-soft)] border-[var(--tg-accent)] text-[var(--tg-accent)]'
                        : 'bg-[var(--tg-surface)] border-[var(--tg-border)] text-[var(--tg-text-secondary)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {mode === 'offline' && offlineStep === 3 && (
          <div className="space-y-5">
            <div>
              <h2 className="text-[24px] font-black text-[var(--tg-text)]">Altura y peso</h2>
              <p className="text-[14px] text-[var(--tg-text-secondary)] mt-1">
                Registra tu peso actual exacto solo cuando quieras medirlo. No guardamos estimaciones automáticas.
              </p>
            </div>
            <Input
              label="Altura"
              inputMode="decimal"
              placeholder="178"
              suffix="cm"
              value={heightCm}
              onChange={(e) => setHeightCm(e.target.value)}
              hint="Puedes ajustarla en cualquier momento desde tu perfil."
              {...heightFeedback(heightCm)}
            />
            <Input
              label="Peso corporal actual (opcional)"
              inputMode="decimal"
              error={weightError}
              placeholder="Ej. 79.2 — déjalo vacío si prefieres registrarlo luego"
              suffix="kg"
              value={weightKg}
              onChange={(e) => setWeightKg(e.target.value)}
              hint="Solo se guardará si introduces un valor exacto."
            />
          </div>
        )}

        {mode === 'offline' && offlineStep === 4 && (
          <div className="space-y-5">
            <div>
              <h2 className="text-[24px] font-black text-[var(--tg-text)]">Medidas corporales</h2>
              <p className="text-[14px] text-[var(--tg-text-secondary)] mt-1">
                Totalmente opcional. Útil para comparar tu evolución en volumen y definición.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Input label="Cintura" error={girthErrors[0]} inputMode="decimal" placeholder="—" suffix="cm" value={waistCm} onChange={(e) => setWaistCm(e.target.value)} />
              <Input label="Pecho" error={girthErrors[1]} inputMode="decimal" placeholder="—" suffix="cm" value={chestCm} onChange={(e) => setChestCm(e.target.value)} />
              <Input label="Brazo" error={girthErrors[2]} inputMode="decimal" placeholder="—" suffix="cm" value={armCm} onChange={(e) => setArmCm(e.target.value)} />
              <Input label="Muslo" error={girthErrors[3]} inputMode="decimal" placeholder="—" suffix="cm" value={thighCm} onChange={(e) => setThighCm(e.target.value)} />
            </div>
            <p className="text-[12px] text-[var(--tg-text-muted)]">
              Podrás añadir cuello, hombros, antebrazo, abdomen, cadera y pantorrillas en «Mi cuerpo».
            </p>
          </div>
        )}

        {mode === 'offline' && offlineStep === 5 && (
          <div className="space-y-5">
            <div>
              <h2 className="text-[24px] font-black text-[var(--tg-text)]">Objetivo y etapa</h2>
              <p className="text-[14px] text-[var(--tg-text-secondary)] mt-1">
                Define tu foco principal y programa tus próximas etapas de entrenamiento.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {(
                [
                  ['hipertrofia', 'Hipertrofia'],
                  ['fuerza', 'Fuerza'],
                  ['definicion', 'Definición'],
                  ['recomposicion', 'Recomposición'],
                  ['mantenimiento', 'Mantenimiento'],
                  ['salud', 'Salud general'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => {
                    setGoal(val);
                    if (val === 'definicion' || val === 'fuerza' || val === 'mantenimiento' || val === 'recomposicion') {
                      setCurrentPhaseType(val);
                    } else {
                      setCurrentPhaseType('volumen');
                    }
                  }}
                  className={`p-3.5 rounded-[14px] border text-left transition-colors cursor-pointer ${
                    goal === val
                      ? 'bg-[var(--tg-accent-soft)] border-[var(--tg-accent)] text-[var(--tg-text)]'
                      : 'bg-[var(--tg-surface)] border-[var(--tg-border)] text-[var(--tg-text-secondary)]'
                  }`}
                >
                  <div className="text-[14px] font-bold">{label}</div>
                </button>
              ))}
            </div>

            <Card
              accent={planNextCut}
              interactive
              onClick={() => setPlanNextCut((v) => !v)}
              className="flex items-start justify-between gap-3"
            >
              <div className="flex items-start gap-3">
                <Calendar className="h-5 w-5 text-[var(--tg-accent)] shrink-0 mt-0.5" />
                <div>
                  <div className="text-[14px] font-bold text-[var(--tg-text)]">
                    Programar etapa de Definición ({nextCut.monthLabel})
                  </div>
                  <p className="text-[12px] text-[var(--tg-text-secondary)] mt-0.5">
                    Activa cuenta regresiva y seguimiento comparativo para tu próxima definición.
                  </p>
                </div>
              </div>
              <div
                className={`h-6 w-6 rounded-full border flex items-center justify-center shrink-0 ${
                  planNextCut
                    ? 'bg-[var(--tg-accent)] border-[var(--tg-accent)] text-[var(--tg-accent-ink)]'
                    : 'border-[var(--tg-border)]'
                }`}
              >
                {planNextCut && <Check className="h-3.5 w-3.5 stroke-[3]" />}
              </div>
            </Card>
          </div>
        )}

        {mode === 'offline' && offlineStep === 6 && (
          <div className="space-y-5">
            <div>
              <h2 className="text-[24px] font-black text-[var(--tg-text)]">Experiencia y frecuencia</h2>
              <p className="text-[14px] text-[var(--tg-text-secondary)] mt-1">
                Nos ayuda a organizar descansos y alertas de fatiga sin imponer límites.
              </p>
            </div>
            <div className="space-y-2">
              <span className="text-[13px] font-semibold text-[var(--tg-text)]">Nivel de experiencia</span>
              <SegmentedControl
                value={experience}
                onChange={setExperience}
                options={[
                  { value: 'principiante', label: 'Principiante' },
                  { value: 'intermedio', label: 'Intermedio' },
                  { value: 'avanzado', label: 'Avanzado' },
                ]}
              />
            </div>
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-semibold text-[var(--tg-text)]">Días por semana</span>
                <span className="text-[22px] font-black text-[var(--tg-accent)] tabular-nums">
                  {weeklyFrequency} días
                </span>
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setWeeklyFrequency(n)}
                    className={`h-11 rounded-[12px] border font-bold tabular-nums cursor-pointer ${
                      weeklyFrequency === n
                        ? 'bg-[var(--tg-accent)] border-[var(--tg-accent)] text-[var(--tg-accent-ink)]'
                        : 'bg-[var(--tg-surface)] border-[var(--tg-border)] text-[var(--tg-text-secondary)]'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {mode === 'offline' && offlineStep === 7 && (
          <div className="space-y-5">
            <div>
              <h2 className="text-[24px] font-black text-[var(--tg-text)]">Preferencias de entrenamiento</h2>
              <p className="text-[14px] text-[var(--tg-text-secondary)] mt-1">
                Personaliza unidades, descansos automáticos y respuesta háptica.
              </p>
            </div>
            <div className="space-y-2">
              <span className="text-[13px] font-semibold text-[var(--tg-text)]">Unidad principal de peso</span>
              <SegmentedControl
                value={weightUnit}
                onChange={setWeightUnit}
                options={[
                  { value: 'kg', label: 'Kilogramos (kg)' },
                  { value: 'lb', label: 'Libras (lb)' },
                ]}
              />
              <p className="text-[12px] text-[var(--tg-text-secondary)]">
                Igualmente podrás usar máquinas en libras y barras en kilos en la misma sesión.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Card>
                <span className="text-[12px] text-[var(--tg-text-secondary)]">Descanso normal</span>
                <div className="text-[24px] font-black text-[var(--tg-text)] tabular-nums mt-1">{restNormal}s</div>
                <div className="flex gap-1.5 mt-2">
                  {[60, 75, 90].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setRestNormal(v)}
                      className={`flex-1 py-1 rounded-lg text-[12px] font-bold cursor-pointer ${
                        restNormal === v ? 'bg-[var(--tg-accent)] text-[var(--tg-accent-ink)]' : 'bg-[var(--tg-surface-2)] text-[var(--tg-text-secondary)]'
                      }`}
                    >
                      {v}s
                    </button>
                  ))}
                </div>
              </Card>
              <Card>
                <span className="text-[12px] text-[var(--tg-text-secondary)]">Descanso pesado</span>
                <div className="text-[24px] font-black text-[var(--tg-text)] tabular-nums mt-1">{restHeavy}s</div>
                <div className="flex gap-1.5 mt-2">
                  {[120, 150, 180].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setRestHeavy(v)}
                      className={`flex-1 py-1 rounded-lg text-[12px] font-bold cursor-pointer ${
                        restHeavy === v ? 'bg-[var(--tg-accent)] text-[var(--tg-accent-ink)]' : 'bg-[var(--tg-surface-2)] text-[var(--tg-text-secondary)]'
                      }`}
                    >
                      {v}s
                    </button>
                  ))}
                </div>
              </Card>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setSoundEnabled((v) => !v)}
                className={`p-3.5 rounded-[14px] border text-left cursor-pointer ${
                  soundEnabled
                    ? 'bg-[var(--tg-accent-soft)] border-[var(--tg-accent-border)] text-[var(--tg-text)]'
                    : 'bg-[var(--tg-surface)] border-[var(--tg-border)] text-[var(--tg-text-secondary)]'
                }`}
              >
                <div className="text-[13px] font-bold">Sonido descanso</div>
                <div className="text-[11px] opacity-80">{soundEnabled ? 'Activado' : 'Silenciado'}</div>
              </button>
              <button
                type="button"
                onClick={() => setVibrationEnabled((v) => !v)}
                className={`p-3.5 rounded-[14px] border text-left cursor-pointer ${
                  vibrationEnabled
                    ? 'bg-[var(--tg-accent-soft)] border-[var(--tg-accent-border)] text-[var(--tg-text)]'
                    : 'bg-[var(--tg-surface)] border-[var(--tg-border)] text-[var(--tg-text-secondary)]'
                }`}
              >
                <div className="text-[13px] font-bold">Vibración háptica</div>
                <div className="text-[11px] opacity-80">{vibrationEnabled ? 'Activada' : 'Desactivada'}</div>
              </button>
            </div>
          </div>
        )}

        {mode === 'offline' && offlineStep === 8 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-[24px] font-black text-[var(--tg-text)]">Rutina inicial o Hevy</h2>
              <p className="text-[14px] text-[var(--tg-text-secondary)] mt-1">
                Elige cómo empezar sin servidor. Siempre podrás vincular con tu PC más tarde.
              </p>
            </div>
            {[
              {
                id: 'personal' as const,
                icon: <Sparkles className="h-5 w-5 text-[var(--tg-accent)]" />,
                title: 'Activar mi rutina semanal L–D',
                desc: 'Pecho/Hombro, Brazos (biserie antebrazo), Pierna, Espalda (sin Farmer Walk), Viernes ligero, Sábado opcional y Domingo descanso.',
              },
              {
                id: 'hevy' as const,
                icon: <FileSpreadsheet className="h-5 w-5 text-[var(--tg-accent)]" />,
                title: 'Rutina semanal + Importar desde Hevy',
                desc: 'Activa tu rutina base y abre el asistente para importar CSV si aún no están en tu PC.',
              },
              {
                id: 'empty' as const,
                icon: <Sliders className="h-5 w-5 text-[var(--tg-text-secondary)]" />,
                title: 'Empezar en blanco',
                desc: 'Crea tus propias rutinas desde cero en el editor.',
              },
            ].map((opt) => (
              <Card
                key={opt.id}
                accent={routineChoice === opt.id}
                interactive
                onClick={() => setRoutineChoice(opt.id)}
                className="flex items-start gap-3"
              >
                <div className="mt-0.5 shrink-0">{opt.icon}</div>
                <div className="flex-1 min-w-0">
                  <div className="text-[14px] font-bold text-[var(--tg-text)]">{opt.title}</div>
                  <p className="text-[12px] text-[var(--tg-text-secondary)] mt-1 leading-relaxed">{opt.desc}</p>
                </div>
              </Card>
            ))}
          </div>
        )}

        {mode === 'offline' && offlineStep === 9 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-[24px] font-black text-[var(--tg-text)]">Vinculación opcional con el PC</h2>
              <p className="text-[14px] text-[var(--tg-text-secondary)] mt-1">
                Si ahora tienes tu PC encendido, puedes escanear el QR o continuar 100% sin conexión.
              </p>
            </div>

            <Button variant="secondary" fullWidth onClick={() => setQrOpen(true)}>
              <QrCode className="h-4 w-4" />
              <span>Escanear QR del PC</span>
            </Button>

            <Card className="space-y-3">
              <div className="flex items-center gap-2 text-[13px] font-bold text-[var(--tg-text)]">
                <Laptop className="h-4 w-4 text-[var(--tg-accent)]" />
                <span>Servidor local TRUE Gym</span>
              </div>
              <Input
                label="Dirección del servidor"
                placeholder="https://192.168.1.25:3443/api/v1"
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
                hint="En Android físico usa la IP local de tu PC en Wi-Fi (no localhost)."
              />
              <Input
                label="Código de vinculación (opcional)"
                placeholder="Ej. K7QF-2M9X"
                value={pairingCode}
                onChange={(e) => setPairingCode(e.target.value.toUpperCase())}
              />
              <Button
                variant="secondary"
                fullWidth
                loading={pairStatus === 'verifying' || pairStatus === 'pairing'}
                onClick={() => void verifyServerCandidate(serverUrl, pairingCode)}
              >
                Vincular con el PC
              </Button>
              {pairStatus === 'confirm' && verifiedCandidate && (
                <Button fullWidth onClick={() => void handleConfirmPairAndAdvance()}>
                  Confirmar {verifiedCandidate.serverName}
                </Button>
              )}
              {pairMessage && (
                <p
                  className={`text-[12px] font-medium ${
                    pairStatus === 'paired' ? 'text-[#34D399]' : 'text-[#FFB454]'
                  }`}
                >
                  {pairMessage}
                </p>
              )}
            </Card>
          </div>
        )}
      </div>

      {/* Botonera inferior */}
      <div className="pt-3 flex flex-col gap-2">
        {mode === 'welcome' && (
          <>
            <Button
              size="lg"
              fullWidth
              onClick={() => {
                void hapticLight();
                setMode('pc_install');
                setPcStep(2);
                setQrOpen(true);
              }}
            >
              <QrCode className="h-5 w-5" />
              <span>Vincular con mi PC (QR)</span>
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  void hapticLight();
                  setMode('pc_install');
                  setPcStep(2);
                }}
              >
                <span>Código manual</span>
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  void hapticLight();
                  setMode('offline');
                  setOfflineStep(2);
                }}
              >
                <WifiOff className="h-4 w-4" />
                <span>Sin conexión</span>
              </Button>
            </div>
          </>
        )}

        {mode === 'pc_install' && pcStep === 2 && (
          <Button
            variant="ghost"
            fullWidth
            onClick={() => {
              void hapticLight();
              setMode('offline');
              setOfflineStep(2);
            }}
          >
            <WifiOff className="h-4 w-4" />
            <span>Mi PC no está disponible · Continuar sin conexión</span>
          </Button>
        )}

        {mode === 'pc_install' && pcStep === 3 && (
          <Button
            size="lg"
            fullWidth
            variant={recoveredResult?.ok ? 'primary' : 'secondary'}
            onClick={() => {
              void hapticLight();
              void hydrateProfileFromLocalDb();
              setPcStep(4);
            }}
          >
            <span>{recoveredResult?.ok ? 'Continuar al perfil' : 'Omitir por ahora y continuar'}</span>
            <ArrowRight className="h-4 w-4" />
          </Button>
        )}

        {mode === 'pc_install' && pcStep === 4 && (
          <Button
            size="lg"
            fullWidth
            disabled={bodyError}
            onClick={() => {
              void hapticLight();
              void loadRecoveredRoutinePreview();
              setPcStep(5);
            }}
          >
            <span>Continuar a mi rutina</span>
            <ArrowRight className="h-4 w-4" />
          </Button>
        )}

        {mode === 'pc_install' && pcStep === 5 && (
          <Button
            size="lg"
            fullWidth
            onClick={() => {
              void hapticLight();
              void loadMediaStepData();
              setPcStep(6);
            }}
          >
            <span>Confirmar rutina y ver videos</span>
            <ArrowRight className="h-4 w-4" />
          </Button>
        )}

        {mode === 'pc_install' && pcStep === 6 && (
          <Button
            size="lg"
            fullWidth
            loading={saving}
            onClick={() => void handleFinishPcInstall()}
          >
            <Check className="h-5 w-5" />
            <span>Finalizar y entrar a TRUE Gym</span>
          </Button>
        )}

        {mode === 'offline' && offlineStep < OFFLINE_TOTAL_STEPS && (
          <Button
            size="lg"
            fullWidth
            disabled={(offlineStep === 3 && bodyError) || (offlineStep === 4 && girthErrors.some(Boolean))}
            onClick={() => {
              void hapticLight();
              setOfflineStep((s) => Math.min(OFFLINE_TOTAL_STEPS, s + 1));
            }}
          >
            <span>Continuar</span>
            <ArrowRight className="h-4 w-4" />
          </Button>
        )}

        {mode === 'offline' && offlineStep === OFFLINE_TOTAL_STEPS && (
          <Button
            size="lg"
            fullWidth
            loading={saving}
            onClick={() => void handleFinishOffline()}
          >
            <Check className="h-5 w-5" />
            <span>{pairStatus === 'paired' ? 'Finalizar y entrar' : 'Continuar sin servidor'}</span>
          </Button>
        )}
      </div>

      {/* Modal escáner QR offline */}
      <QrScannerModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        onScan={handleQrScanned}
      />
    </div>
  );
};
