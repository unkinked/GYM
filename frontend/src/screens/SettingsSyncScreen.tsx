import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  DatabaseBackup,
  Download,
  Laptop,
  LogOut,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { SyncConflictItem, SyncOutboxItem } from '@/types/app';
import { Badge } from '@/design-system/Badge';
import { BottomSheet } from '@/design-system/BottomSheet';
import { Button } from '@/design-system/Button';
import { Card } from '@/design-system/Card';
import { Input } from '@/design-system/Input';
import { QrScannerModal } from '@/components/QrScannerModal';
import { SyncBadge } from '@/components/SyncBadge';
import { AccountSignIn } from '@/components/AccountSignIn';
import { useConfirm } from '@/components/useConfirm';
import { db } from '@/persistence/db';
import { apiClient, ApiClientError } from '@/services/apiClient';
import { mediaService } from '@/services/mediaService';
import {
  classifyServerUrl,
  parseQrPairingPayload,
  validateServerUrl,
} from '@/services/qrPairing';
import { storageService } from '@/services/storageService';
import { syncEngine } from '@/services/syncEngine';
import { useAppStore } from '@/state/useAppStore';
import { formatShortDateEs, formatTimeEs } from '@/utils/dates';
import { describeDifferences, recordLabel } from '@/utils/syncLabels';

type ServerConnectionStatus =
  | 'connected_lan'
  | 'connected_remote'
  | 'pc_unavailable'
  | 'offline'
  | 'syncing'
  | 'pending'
  | 'conflict'
  | 'auth_expired'
  | 'auth_error';

interface PendingPairingConfirm {
  serverUrl: string;
  pairingCode: string;
  serverId: string | null;
  serverName: string;
  connectionKind: 'lan' | 'remote' | 'localhost';
  serverVersion: string;
  timezone: string;
  caSha256: string | null;
}

interface InitialSyncPreview {
  serverWorkouts: number | null;
  serverSets: number | null;
  localWorkouts: number;
  localSets: number;
  localMeasurements: number;
  pendingOutbox: number;
  conflicts: number;
}

const STATUS_META: Record<
  ServerConnectionStatus,
  { label: string; dotClass: string; badgeTone: 'accent' | 'info' | 'warning' | 'danger' | 'neutral' }
> = {
  connected_lan: { label: 'Conectado por LAN', dotClass: 'bg-[#91D632]', badgeTone: 'accent' },
  connected_remote: { label: 'Conectado remotamente', dotClass: 'bg-[#4C8DFF]', badgeTone: 'info' },
  pc_unavailable: { label: 'PC no disponible', dotClass: 'bg-[#FFAD42]', badgeTone: 'warning' },
  offline: { label: 'Sin internet', dotClass: 'bg-[#67727E]', badgeTone: 'neutral' },
  syncing: { label: 'Sincronizando...', dotClass: 'bg-[#4C8DFF] animate-pulse', badgeTone: 'info' },
  pending: { label: 'Cambios pendientes', dotClass: 'bg-[#FFAD42]', badgeTone: 'warning' },
  conflict: { label: 'Conflicto pendiente', dotClass: 'bg-[#FF5C65]', badgeTone: 'danger' },
  auth_expired: { label: 'Sesión expirada', dotClass: 'bg-[#FF5C65]', badgeTone: 'danger' },
  auth_error: { label: 'Error de autenticación', dotClass: 'bg-[#FF5C65]', badgeTone: 'danger' },
};

const ConflictDifferences: React.FC<{ conflict: SyncConflictItem }> = ({ conflict }) => {
  const { fields, others } = describeDifferences(conflict.clientData, conflict.serverData);
  return (
    <div className="space-y-1 text-[12px] text-[var(--tg-text-secondary)]">
      {fields.slice(0, 6).map((f) => (
        <div key={f.label}>
          <strong className="text-[var(--tg-text)]">{f.label}</strong>: PC {f.pc} · Móvil {f.phone}
        </div>
      ))}
      {fields.length + others > Math.min(6, fields.length) && (
        <div>Y {fields.length - Math.min(6, fields.length) + others} diferencias más.</div>
      )}
      {fields.length + others === 0 && <div>Las dos versiones tienen los mismos datos.</div>}
    </div>
  );
};

export const SettingsSyncScreen: React.FC = () => {
  const {
    settings,
    updateSettings,
    popSubView,
    pushSubView,
    pendingSyncCount,
    lastSyncAt,
    syncState,
    syncError,
    showToast,
    bumpDataVersion,
  } = useAppStore();

  const [serverUrl, setServerUrl] = useState(
    // La dirección de fábrica (localhost) no sirve en un teléfono: mejor el campo vacío con su ejemplo
    classifyServerUrl(settings.serverUrl) === 'localhost' ? '' : settings.serverUrl,
  );
  const [pairingCode, setPairingCode] = useState('');
  const [paired, setPaired] = useState(false);
  const [deviceId, setDeviceId] = useState('');
  const [busy, setBusy] = useState(false);
  const [conflicts, setConflicts] = useState<SyncConflictItem[]>([]);
  const [rejected, setRejected] = useState<SyncOutboxItem[]>([]);
  const rejectedCount = rejected.length;
  const { ask, dialog } = useConfirm();

  // Estado real del servidor (MI SERVIDOR)
  const [connStatus, setConnStatus] = useState<ServerConnectionStatus>('pc_unavailable');
  const [serverInfo, setServerInfo] = useState<{
    version: string | null;
    timezone: string | null;
    workoutsCount: number | null;
    setsCount: number | null;
    videosAvailable: number | null;
  }>({
    version: null,
    timezone: null,
    workoutsCount: null,
    setsCount: null,
    videosAvailable: null,
  });

  // Flujo QR + Confirmación + Vista previa de recuperación Hevy
  const [qrOpen, setQrOpen] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingPairingConfirm | null>(null);
  const [syncPreview, setSyncPreview] = useState<InitialSyncPreview | null>(null);

  const loadLocalAndRemoteStatus = async (checkRemote = true) => {
    const [tokens, devId, confs, outbox, localWorkouts, localSets] = await Promise.all([
      storageService.getAuthTokens(),
      storageService.getDeviceId(),
      db.syncConflicts.toArray(),
      db.syncOutbox.toArray(),
      db.workouts.filter((w) => !w.deletedAt && w.status === 'finished').count(),
      db.workoutSets.filter((s) => !s.deletedAt && s.completed).count(),
    ]);

    const isPaired = Boolean(tokens);
    setPaired(isPaired);
    setDeviceId(devId);
    setConflicts(confs);
    setRejected(outbox.filter((o) => Boolean(o.lastError)));

    if (!isPaired) {
      setConnStatus('offline');
      return;
    }

    if (confs.length > 0) {
      setConnStatus('conflict');
    } else if (syncState === 'syncing') {
      setConnStatus('syncing');
    } else if (outbox.length > 0) {
      setConnStatus('pending');
    }

    if (!checkRemote) return;

    const net = await mediaService.getConnectionInfo();
    if (!net.connected) {
      setConnStatus('offline');
      return;
    }

    try {
      const health = await apiClient.health();
      const kind = classifyServerUrl(settings.serverUrl);

      let workoutsCount: number | null = localWorkouts;
      let setsCount: number | null = localSets;
      try {
        const ov = await apiClient.getStatsOverview();
        const wNum = Number(ov.workoutsCount ?? ov.totalWorkouts ?? NaN);
        const sNum = Number(ov.setsCount ?? ov.totalSets ?? NaN);
        if (Number.isFinite(wNum)) workoutsCount = wNum;
        if (Number.isFinite(sNum)) setsCount = sNum;
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 401) {
          setConnStatus('auth_expired');
          return;
        }
      }

      const syncStatus = await apiClient.getSyncStatus().catch(() => null);
      const remoteMedia = await mediaService.fetchServerMediaManifest();
      setServerInfo({
        version: health.version,
        timezone: health.timezone,
        workoutsCount,
        setsCount,
        videosAvailable: remoteMedia.available ? remoteMedia.items.length : null,
      });

      const serverHasConflicts =
        (syncStatus?.blocking?.openConflicts ?? syncStatus?.conflictsCount ?? 0) > 0;
      const serverHasPendingOrRejected =
        (syncStatus?.blocking?.lastPushRejected ?? 0) > 0 ||
        (syncStatus?.blocking?.pendingChangesForDevice ?? 0) > 0 ||
        syncStatus?.complete === false;

      if (confs.length > 0 || serverHasConflicts) setConnStatus('conflict');
      else if (outbox.length > 0 || serverHasPendingOrRejected) setConnStatus('pending');
      else setConnStatus(kind === 'remote' ? 'connected_remote' : 'connected_lan');
    } catch (err) {
      if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
        setConnStatus('auth_error');
      } else {
        setConnStatus('pc_unavailable');
      }
    }
  };

  useEffect(() => {
    void loadLocalAndRemoteStatus(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Paso 1 -> 2: Validar URL + consultar /server/info (o /health) y verificar serverId antes de autenticar. */
  const verifyServerBeforePairing = async (
    rawUrl: string,
    rawCode: string,
    serverNameHint?: string | null,
    expectedServerId?: string | null,
    expectedCaSha256?: string | null,
  ) => {
    const check = validateServerUrl(rawUrl);
    if (!check.ok) {
      showToast(check.error, 'error');
      return;
    }
    const cleanCode = rawCode.trim().toUpperCase();
    if (cleanCode.length < 4) {
      showToast('Introduce un código de vinculación válido generado en tu PC.', 'warning');
      return;
    }

    setBusy(true);
    try {
      const info = await apiClient.probeServerInfo(check.normalizedUrl, expectedCaSha256);
      if (expectedServerId && info.serverId && info.serverId !== expectedServerId) {
        showToast(
          'Servidor no verificado: el identificador del servidor no coincide con el código QR.',
          'error',
        );
        return;
      }
      if (
        expectedCaSha256 &&
        info.tls?.caSha256 &&
        info.tls.caSha256.toUpperCase() !== expectedCaSha256.toUpperCase()
      ) {
        showToast(
          'Servidor no verificado: la huella TLS de la CA no coincide con el QR. No se enviaron credenciales.',
          'error',
        );
        return;
      }
      setServerUrl(check.normalizedUrl);
      setPairingCode(cleanCode);
      setPendingConfirm({
        serverUrl: check.normalizedUrl,
        pairingCode: cleanCode,
        serverId: info.serverId ?? expectedServerId ?? null,
        serverName: info.name || serverNameHint || 'PC personal TRUE Gym',
        connectionKind: check.connectionKind,
        serverVersion: info.version ?? '1.2.0',
        timezone: info.timezone ?? 'America/Bogota',
        caSha256: info.tls?.caSha256 ?? expectedCaSha256 ?? null,
      });
    } catch (err) {
      showToast(
        err instanceof ApiClientError ? err.message : 'No se pudo comprobar la identidad del PC.',
        'error',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleQrScanned = (rawText: string) => {
    setQrOpen(false);
    const parsed = parseQrPairingPayload(rawText);
    if (!parsed.ok) {
      showToast(parsed.error, 'error');
      return;
    }
    void verifyServerBeforePairing(
      parsed.payload.serverUrl,
      parsed.payload.pairingCode,
      parsed.payload.serverName,
      parsed.payload.serverId,
      parsed.payload.caSha256,
    );
  };

  /** Paso 3: Confirmar identidad -> autenticar -> cargar vista previa segura de historial Hevy/PC. */
  const handleConfirmPairing = async () => {
    if (!pendingConfirm) return;
    setBusy(true);
    try {
      await updateSettings({ serverUrl: pendingConfirm.serverUrl });
      await storageService.setPinnedServer({
        serverId: pendingConfirm.serverId,
        serverName: pendingConfirm.serverName,
        serverUrl: pendingConfirm.serverUrl,
        remoteUrl: null,
        caSha256: pendingConfirm.caSha256,
        certSha256: null,
        pinnedAt: new Date().toISOString(),
      });
      await apiClient.pair({
        pairingCode: pendingConfirm.pairingCode,
        deviceId,
        deviceName: 'TRUE Gym Android',
        platform: 'android',
      });
      setPendingConfirm(null);
      setPairingCode('');
      await previewCombination();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : 'Error al vincular.', 'error');
    } finally {
      setBusy(false);
    }
  };

  /** Ya autenticado (código o contraseña): muestra qué se va a combinar antes de sincronizar. */
  const previewCombination = async () => {
      // Consultar resumen real del PC y del teléfono ANTES de combinar
      const [localWorkouts, localSets, localMeasurements, pendingOutbox, confs] = await Promise.all([
        db.workouts.filter((w) => !w.deletedAt && w.status === 'finished').count(),
        db.workoutSets.filter((s) => !s.deletedAt && s.completed).count(),
        db.bodyMeasurements.filter((m) => !m.deletedAt).count(),
        db.syncOutbox.count(),
        db.syncConflicts.count(),
      ]);

      let serverWorkouts: number | null = null;
      let serverSets: number | null = null;
      try {
        const initSummary = await apiClient.getInitialSyncSummary();
        serverWorkouts = initSummary.workouts;
        serverSets = initSummary.sets;
      } catch {
        try {
          const ov = await apiClient.getStatsOverview();
          const w = Number(ov.workoutsCount ?? ov.totalWorkouts ?? NaN);
          const s = Number(ov.setsCount ?? ov.totalSets ?? NaN);
          if (Number.isFinite(w)) serverWorkouts = w;
          if (Number.isFinite(s)) serverSets = s;
        } catch {
          // continuar igualmente mostrando vista previa segura
        }
      }

      setSyncPreview({
        serverWorkouts,
        serverSets,
        localWorkouts,
        localSets,
        localMeasurements,
        pendingOutbox,
        conflicts: confs,
      });
      setPaired(true);
      await syncEngine.refreshState();
      showToast('PC autenticado. Revisa la combinación antes de sincronizar.', 'success');
  };

  const handleManualSync = async () => {
    setBusy(true);
    setConnStatus('syncing');
    try {
      const res = await syncEngine.syncNow();
      setSyncPreview(null);
      await loadLocalAndRemoteStatus(true);
      bumpDataVersion();
      showToast(res.message, res.ok ? 'success' : 'warning');
    } finally {
      setBusy(false);
    }
  };

  const handleResolveConflict = async (
    c: SyncConflictItem,
    resolution: 'keep_server' | 'use_client',
  ) => {
    setBusy(true);
    try {
      await syncEngine.resolveConflict(c, resolution);
      bumpDataVersion();
      showToast(resolution === 'use_client' ? 'Se conservó la versión del móvil.' : 'Se conservó la versión del PC.', 'success');
    } catch {
      showToast('No se pudo hablar con el PC. El conflicto sigue aquí y no se ha perdido ninguna versión.', 'warning');
    } finally {
      await loadLocalAndRemoteStatus(false);
      setBusy(false);
    }
  };

  const handleDiscardRejected = async (item: SyncOutboxItem) => {
    setBusy(true);
    try {
      await syncEngine.discardRejected(item.entity, item.entityId);
      bumpDataVersion();
      showToast('Cambio descartado.', 'info');
    } catch {
      showToast('No se pudo hablar con el PC. El cambio sigue guardado en el móvil.', 'warning');
    } finally {
      await loadLocalAndRemoteStatus(false);
      setBusy(false);
    }
  };

  const handleBackup = async () => {
    setBusy(true);
    try {
      await apiClient.createBackup();
      showToast('Copia de seguridad creada en el PC.', 'success');
    } catch (err) {
      showToast(
        err instanceof ApiClientError ? err.message : 'No se pudo crear la copia en el PC.',
        'error',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    await apiClient.logout();
    setPaired(false);
    setSyncPreview(null);
    await syncEngine.refreshState();
    await loadLocalAndRemoteStatus(false);
    showToast('Dispositivo desvinculado. Tus datos locales siguen intactos offline.', 'info');
  };

  const statusMeta = STATUS_META[connStatus];
  const connectionKindLabel =
    classifyServerUrl(settings.serverUrl) === 'remote' ? 'Conexión remota' : 'Wi-Fi local (LAN)';

  return (
    <div className="px-4 pt-safe pb-nav space-y-4 animate-tg-fade">
      <header className="flex items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => popSubView()}
            aria-label="Volver"
            className="h-10 w-10 rounded-[12px] bg-[var(--tg-surface)] border border-[var(--tg-border)] flex items-center justify-center text-[var(--tg-text)] cursor-pointer shrink-0"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-[20px] font-bold text-[var(--tg-text)] truncate">
              {paired ? 'Mi servidor' : 'Conectar mi PC'}
            </h1>
            <p className="text-[11px] text-[var(--tg-text-secondary)]">
              Offline-first con sincronización real y recuperación Hevy
            </p>
          </div>
        </div>
        <SyncBadge />
      </header>

      {(!paired || connStatus === 'auth_expired' || connStatus === 'auth_error') && (
        <Card hero padding="lg" className="space-y-3">
          <h2 className="font-display text-[20px] font-bold text-[var(--tg-text)]">{paired ? 'Tu sesión se cerró' : 'Iniciar sesión'}</h2>
          <p className="text-[12.5px] text-[var(--tg-text-secondary)] leading-relaxed">
            {paired
              ? 'Entra otra vez con tu usuario y contraseña. Lo que registraste sigue guardado en el teléfono. Si te vinculaste con QR, desvincula y escanea uno nuevo.'
              : 'Entra con el usuario y la contraseña que te dieron.'}
          </p>
          <AccountSignIn onSignedIn={async () => { await previewCombination(); await loadLocalAndRemoteStatus(true); }} />
        </Card>
      )}

      {/* ==================== VISTA 1: MI SERVIDOR (VINCULADO) ==================== */}
      {paired ? (
        <>
          <Card hero padding="lg" className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className={`h-2.5 w-2.5 rounded-full ${statusMeta.dotClass}`} />
                <span className="text-[12px] font-extrabold uppercase tracking-[0.14em] text-[var(--tg-text)]">
                  {statusMeta.label}
                </span>
              </div>
              <Badge tone={statusMeta.badgeTone}>
                {connStatus === 'offline' || connStatus === 'pc_unavailable' ? (
                  <WifiOff className="h-3 w-3" />
                ) : (
                  <Wifi className="h-3 w-3" />
                )}
                {connectionKindLabel}
              </Badge>
            </div>

            <div className="space-y-1 text-[12px] text-[var(--tg-text-secondary)]">
              <div className="flex items-center justify-between">
                <span>Equipo</span>
                <strong className="text-[var(--tg-text)]">
                  PC personal {serverInfo.version ? `· v${serverInfo.version}` : ''}
                </strong>
              </div>
              <div className="flex items-center justify-between">
                <span>Última sincronización</span>
                <strong className="text-[var(--tg-text)] tabular-nums">
                  {lastSyncAt
                    ? `${formatShortDateEs(lastSyncAt)} ${formatTimeEs(lastSyncAt)}`
                    : 'Pendiente'}
                </strong>
              </div>
              <div className="flex items-center justify-between">
                <span>Dirección</span>
                <span className="text-[11px] text-[var(--tg-text)] font-mono truncate max-w-[210px]">
                  {settings.serverUrl}
                </span>
              </div>
            </div>

            {/* KPIs reales del servidor y cola local */}
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-[13px] bg-[var(--tg-bg)]/70 border border-[var(--tg-border)] p-3">
                <div className="text-[10.5px] font-bold uppercase text-[var(--tg-text-secondary)]">
                  Entrenamientos
                </div>
                <div className="font-display text-[24px] font-bold text-[var(--tg-text)] tabular-nums">
                  {serverInfo.workoutsCount ?? '—'}
                </div>
              </div>
              <div className="rounded-[13px] bg-[var(--tg-bg)]/70 border border-[var(--tg-border)] p-3">
                <div className="text-[10.5px] font-bold uppercase text-[var(--tg-text-secondary)]">
                  Series
                </div>
                <div className="font-display text-[24px] font-bold text-[var(--tg-text)] tabular-nums">
                  {serverInfo.setsCount ?? '—'}
                </div>
              </div>
              <div className="rounded-[13px] bg-[var(--tg-bg)]/70 border border-[var(--tg-border)] p-3">
                <div className="text-[10.5px] font-bold uppercase text-[var(--tg-text-secondary)]">
                  Videos disponibles
                </div>
                <div className="font-display text-[22px] font-bold text-[var(--tg-accent)] tabular-nums">
                  {serverInfo.videosAvailable !== null ? serverInfo.videosAvailable : '—'}
                </div>
              </div>
              <div className="rounded-[13px] bg-[var(--tg-bg)]/70 border border-[var(--tg-border)] p-3">
                <div className="text-[10.5px] font-bold uppercase text-[var(--tg-text-secondary)]">
                  Cambios pendientes
                </div>
                <div
                  className={`font-display text-[22px] font-bold tabular-nums ${
                    pendingSyncCount > 0 || rejectedCount > 0
                      ? 'text-[#FFAD42]'
                      : 'text-[#91D632]'
                  }`}
                >
                  {pendingSyncCount}
                </div>
              </div>
            </div>

            {(syncError || rejectedCount > 0) && (
              <div className="rounded-[12px] bg-[#FF5C65]/10 border border-[#FF5C65]/35 px-3 py-2 text-[12px] text-[#FF5C65] flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  {syncError ??
                    `El PC no aceptó ${rejectedCount} ${rejectedCount === 1 ? 'cambio' : 'cambios'}. Míralos más abajo.`}
                </span>
              </div>
            )}

            <div className="space-y-2 pt-1">
              <Button size="lg" fullWidth loading={busy} onClick={() => void handleManualSync()}>
                <RefreshCw className="h-4 w-4" />
                <span>SINCRONIZAR AHORA</span>
              </Button>
              <Button
                variant="secondary"
                size="lg"
                fullWidth
                onClick={() => pushSubView({ type: 'downloads-storage' })}
              >
                <Download className="h-4 w-4 text-[var(--tg-accent)]" />
                <span>DESCARGAR MI RUTINA</span>
              </Button>
              <div className="grid grid-cols-2 gap-2 pt-0.5">
                <Button
                  variant="secondary"
                  size="sm"
                  loading={busy}
                  onClick={() => void loadLocalAndRemoteStatus(true)}
                >
                  <Wifi className="h-3.5 w-3.5 text-[#4C8DFF]" />
                  <span>Comprobar conexión</span>
                </Button>
                <Button variant="secondary" size="sm" loading={busy} onClick={() => void handleBackup()}>
                  <DatabaseBackup className="h-3.5 w-3.5 text-[var(--tg-accent)]" />
                  <span>Backup en PC</span>
                </Button>
              </div>
            </div>
          </Card>

          <Card className="space-y-2.5">
            <div className="flex items-center gap-2 text-[12px] text-[#91D632]">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>Tokens almacenados de forma segura en el dispositivo.</span>
            </div>
            <Button variant="danger" fullWidth onClick={() =>
                ask({
                  title: '¿Desvincular este teléfono?',
                  description:
                    (pendingSyncCount > 0 ? `Hay ${pendingSyncCount} cambios sin enviar al PC. ` : '') +
                    'Tus datos se quedan en el teléfono, pero dejarán de copiarse en el PC hasta que vuelvas a iniciar sesión o a vincularlo con un código nuevo.',
                  confirmLabel: 'Desvincular',
                  onConfirm: handleDisconnect,
                })
              }>
              <LogOut className="h-4 w-4" />
              <span>Desvincular dispositivo</span>
            </Button>
          </Card>
        </>
      ) : (
        /* ==================== VISTA 2: CONECTAR MI PC (NO VINCULADO) ==================== */
        <>
          <Card hero padding="lg" className="space-y-4">
            <div className="space-y-1.5">
              <Badge tone="accent">
                <Laptop className="h-3 w-3" />
                Sólo si el servidor es tuyo
              </Badge>
              <h2 className="font-display text-[22px] font-bold text-[var(--tg-text)] leading-tight">
                Conecta tu Android a TRUE Gym en tu PC
              </h2>
              <p className="text-[12.5px] text-[var(--tg-text-secondary)] leading-relaxed">
                Recupera automáticamente tus entrenamientos reales de Hevy, mediciones y descarga videos a tu teléfono sin usar la nube.
              </p>
            </div>

            <Button size="lg" fullWidth onClick={() => setQrOpen(true)}>
              <QrCode className="h-5 w-5" />
              <span>ESCANEAR CÓDIGO QR</span>
            </Button>

            <div className="flex items-center gap-2 text-[11px] text-[var(--tg-text-muted)]">
              <span className="h-px flex-1 bg-[var(--tg-border)]" />
              <span>o vincular manualmente</span>
              <span className="h-px flex-1 bg-[var(--tg-border)]" />
            </div>

            <div className="space-y-3">
              <Input
                label="Dirección pública de tu PC"
                placeholder="https://mi-pc.ejemplo.ts.net"
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
                hint="Es la dirección https:// que muestra el panel del PC (la de Tailscale termina en .ts.net). En la Wi-Fi de casa usa el código QR: también comprueba el certificado del PC."
              />
              <Input
                label="Código de un solo uso (panel del PC)"
                placeholder="Ej. K7Q2-M9XA"
                value={pairingCode}
                onChange={(e) => setPairingCode(e.target.value.toUpperCase())}
              />
              <Button
                variant="secondary"
                size="lg"
                fullWidth
                disabled={!pairingCode.trim() || !serverUrl.trim()}
                loading={busy}
                onClick={() => void verifyServerBeforePairing(serverUrl, pairingCode)}
              >
                <CheckCircle2 className="h-4 w-4 text-[var(--tg-accent)]" />
                <span>Comprobar servidor y vincular</span>
              </Button>
            </div>

            <Button variant="ghost" fullWidth onClick={() => popSubView()}>
              Continuar sin conexión (100 % local)
            </Button>
          </Card>

          <Card className="space-y-2">
            <div className="text-[13px] font-bold text-[var(--tg-text)]">
              ¿Cómo funciona la vinculación?
            </div>
            <ol className="space-y-1.5 text-[12px] text-[var(--tg-text-secondary)] list-decimal pl-4">
              <li>Abre el panel de TRUE Gym en tu PC y selecciona Vincular dispositivo (o ejecuta `npm run pair`).</li>
              <li>Escanea el código QR, o escribe la dirección pública y el código de un solo uso.</li>
              <li>Confirma la identidad del servidor y revisa tu historial antes de combinar datos.</li>
            </ol>
          </Card>
        </>
      )}

      {/* Conflictos de sincronización */}
      {conflicts.length > 0 && (
        <Card className="space-y-2.5 border-[#FF5C65]/45">
          <div className="flex items-center gap-2 text-[#FF5C65] font-bold text-[14px]">
            <AlertTriangle className="h-4 w-4" />
            <span>Conflictos por resolver ({conflicts.length})</span>
          </div>
          {conflicts.map((c) => (
            <div key={c.id} className="rounded-[12px] bg-[var(--tg-surface-2)] p-3 space-y-2">
              <div className="text-[12px] font-bold text-[var(--tg-text)]">
                {recordLabel(c.entity, { ...c.serverData, ...c.clientData })}
              </div>
              <ConflictDifferences conflict={c} />
              <div className="grid grid-cols-2 gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void handleResolveConflict(c, 'keep_server')}
                >
                  Usar versión PC
                </Button>
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => void handleResolveConflict(c, 'use_client')}
                >
                  Usar versión móvil
                </Button>
              </div>
            </div>
          ))}
        </Card>
      )}

      {/* Cambios que el PC no aceptó */}
      {rejected.length > 0 && (
        <Card className="space-y-2.5 border-[#FFAD42]/45">
          <div className="flex items-center gap-2 text-[#FFAD42] font-bold text-[14px]">
            <AlertTriangle className="h-4 w-4" />
            <span>El PC no aceptó ({rejected.length})</span>
          </div>
          <p className="text-[12px] text-[var(--tg-text-secondary)]">
            Corrige el dato en su pantalla y se enviará de nuevo, o descarta el cambio.
          </p>
          {rejected.map((r) => (
            <div key={r.opId} className="rounded-[12px] bg-[var(--tg-surface-2)] p-3 space-y-2">
              <div className="text-[12px] font-bold text-[var(--tg-text)]">{recordLabel(r.entity, r.data)}</div>
              <div className="text-[12px] text-[var(--tg-text-secondary)]">{r.lastError}</div>
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  ask({
                    title: '¿Descartar este cambio?',
                    description: 'Se perderá lo que cambiaste en el móvil y volverá lo que hay en el PC. Si el PC no lo tiene, el registro se borrará.',
                    confirmLabel: 'Descartar',
                    onConfirm: () => handleDiscardRejected(r),
                  })
                }
              >
                Descartar cambio
              </Button>
            </div>
          ))}
        </Card>
      )}
      {dialog}

      {/* Modal Escáner QR con cámara */}
      <QrScannerModal open={qrOpen} onClose={() => setQrOpen(false)} onScan={handleQrScanned} />

      {/* Sheet Confirmación de identidad del servidor antes de autenticar */}
      <BottomSheet
        open={Boolean(pendingConfirm)}
        onClose={() => setPendingConfirm(null)}
        title="Confirmar identidad del PC"
        subtitle="Verifica los datos antes de autorizar este dispositivo"
      >
        {pendingConfirm && (
          <div className="space-y-4">
            <div className="rounded-[14px] bg-[var(--tg-surface-2)] border border-[var(--tg-accent-border)] p-3.5 space-y-2 text-[12.5px]">
              <div className="flex justify-between">
                <span className="text-[var(--tg-text-secondary)]">Servidor</span>
                <strong className="text-[var(--tg-text)]">{pendingConfirm.serverName}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--tg-text-secondary)]">Red</span>
                <strong className="text-[var(--tg-accent)]">
                  {pendingConfirm.connectionKind === 'lan'
                    ? 'Wi-Fi local (LAN)'
                    : pendingConfirm.connectionKind === 'localhost'
                      ? 'Localhost (desarrollo)'
                      : 'Remoto'}
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--tg-text-secondary)]">Versión API</span>
                <strong className="text-[var(--tg-text)]">v{pendingConfirm.serverVersion}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--tg-text-secondary)]">Zona horaria</span>
                <strong className="text-[var(--tg-text)]">{pendingConfirm.timezone}</strong>
              </div>
              <div className="pt-1 border-t border-[var(--tg-border)] text-[11px] font-mono text-[var(--tg-text-secondary)] break-all">
                {pendingConfirm.serverUrl}
              </div>
            </div>

            <Button size="lg" fullWidth loading={busy} onClick={() => void handleConfirmPairing()}>
              <ShieldCheck className="h-4 w-4" />
              <span>Autorizar y vincular con este PC</span>
            </Button>
          </div>
        )}
      </BottomSheet>

      {/* Sheet Vista previa segura de recuperación de historial Hevy y combinación */}
      <BottomSheet
        open={Boolean(syncPreview)}
        onClose={() => setSyncPreview(null)}
        title="Combinación segura de historial"
        subtitle="Revisa tus datos antes de la sincronización inicial"
      >
        {syncPreview && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-[13px] bg-[var(--tg-surface-2)] border border-[var(--tg-accent-border)] p-3">
                <div className="text-[10.5px] font-bold uppercase text-[var(--tg-accent)]">
                  Encontrado en tu PC
                </div>
                <div className="font-display text-[22px] font-bold text-[var(--tg-text)] tabular-nums mt-1">
                  {syncPreview.serverWorkouts ?? '—'} sesiones
                </div>
                <div className="text-[11.5px] text-[var(--tg-text-secondary)] tabular-nums">
                  {syncPreview.serverSets ?? '—'} series registradas
                </div>
              </div>
              <div className="rounded-[13px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] p-3">
                <div className="text-[10.5px] font-bold uppercase text-[var(--tg-text-secondary)]">
                  En este Android
                </div>
                <div className="font-display text-[22px] font-bold text-[var(--tg-text)] tabular-nums mt-1">
                  {syncPreview.localWorkouts} sesiones
                </div>
                <div className="text-[11.5px] text-[var(--tg-text-secondary)] tabular-nums">
                  {syncPreview.localSets} series · {syncPreview.localMeasurements} med.
                </div>
              </div>
            </div>

            <div className="rounded-[12px] bg-[var(--tg-surface-2)] p-3 space-y-1.5 text-[12px] text-[var(--tg-text-secondary)]">
              <p className="font-bold text-[var(--tg-text)]">Acciones previstas:</p>
              <p>• Se recuperará el historial importado de Hevy desde tu PC sin duplicarlo.</p>
              <p>• No se borrará ningún entrenamiento ni preferencia local existente.</p>
              <p>• Se conservarán las unidades originales (kg/lb) y correcciones históricas.</p>
              <p>• Cambios locales a subir: <strong className="text-[var(--tg-text)]">{syncPreview.pendingOutbox}</strong> · Conflictos: <strong className="text-[var(--tg-text)]">{syncPreview.conflicts}</strong>.</p>
            </div>

            <Button size="lg" fullWidth loading={busy} onClick={() => void handleManualSync()}>
              <RefreshCw className="h-4 w-4" />
              <span>Combinar y sincronizar historial</span>
            </Button>
          </div>
        )}
      </BottomSheet>
    </div>
  );
};
