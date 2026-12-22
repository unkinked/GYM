import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  CloudOff,
  Download,
  HardDrive,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import { Badge } from '@/design-system/Badge';
import { useConfirm } from '@/components/useConfirm';
import { BottomSheet } from '@/design-system/BottomSheet';
import { Button } from '@/design-system/Button';
import { Card } from '@/design-system/Card';
import {
  findExerciseMedia,
  ROUTINE_MEDIA_COVERAGE,
} from '@/data/mediaManifest';
import {
  DEFAULT_MEDIA_PREFERENCES,
  formatBytesCompact,
  mediaService,
  type DownloadedMediaItem,
  type DownloadQueueState,
  type MediaPreferences,
  type RemoteMediaCatalogItem,
  type RemoteMediaManifest,
} from '@/services/mediaService';
import { catalogRepo } from '@/repositories/catalogRepo';
import { useAppStore } from '@/state/useAppStore';
import { formatShortDateEs, formatTimeEs, WEEKDAYS_ES, getIsoWeekday } from '@/utils/dates';

type DownloadPresetKey = 'routine' | 'today' | 'week' | 'warmups' | 'cooldowns' | 'favorites';

export const DownloadsStorageScreen: React.FC = () => {
  const { popSubView, pushSubView, showToast } = useAppStore();
  const { ask, dialog } = useConfirm();

  const [prefs, setPrefs] = useState<MediaPreferences>(DEFAULT_MEDIA_PREFERENCES);
  const [downloaded, setDownloaded] = useState<DownloadedMediaItem[]>([]);
  const [manifest, setManifest] = useState<RemoteMediaManifest | null>(null);
  const [storage, setStorage] = useState<Awaited<ReturnType<typeof mediaService.getStorageSummary>> | null>(
    null,
  );
  const [connInfo, setConnInfo] = useState<{
    connected: boolean;
    type: 'wifi' | 'cellular' | 'none' | 'unknown';
    label: string;
  }>({ connected: true, type: 'wifi', label: 'Red local' });
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
  const [queue, setQueue] = useState<DownloadQueueState>({
    status: 'idle',
    totalItems: 0,
    completedItems: 0,
    failedItems: 0,
    currentTitle: null,
    bytesDownloaded: 0,
    totalBytes: 0,
    lastError: null,
  });
  const [loadingManifest, setLoadingManifest] = useState(false);

  // Confirmación previa antes de descargar
  const [confirmPlan, setConfirmPlan] = useState<{
    title: string;
    items: RemoteMediaCatalogItem[];
    totalBytes: number;
  } | null>(null);

  const loadAll = async (refreshRemote = false) => {
    const [p, dl, st, net, exPrefs] = await Promise.all([
      mediaService.getPreferences(),
      mediaService.listDownloadedItems(),
      mediaService.getStorageSummary(),
      mediaService.getConnectionInfo(),
      catalogRepo.listPreferences(),
    ]);
    setPrefs(p);
    setDownloaded(dl);
    setStorage(st);
    setConnInfo(net);
    setFavoriteIds(
      new Set(exPrefs.filter((x) => x.classification === 'favorite').map((x) => x.exerciseId)),
    );

    if (refreshRemote || !manifest) {
      setLoadingManifest(true);
      try {
        const remote = await mediaService.fetchServerMediaManifest();
        setManifest(remote);
      } finally {
        setLoadingManifest(false);
      }
    }
  };

  useEffect(() => {
    void loadAll(true);
    return mediaService.subscribeQueue(setQueue);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const downloadedById = useMemo(
    () => new Map(downloaded.map((d) => [d.id, d])),
    [downloaded],
  );
  const downloadedByExId = useMemo(
    () => new Map(downloaded.filter((d) => d.exerciseId).map((d) => [d.exerciseId!, d])),
    [downloaded],
  );

  const remoteItems = manifest?.items ?? [];
  const outdatedItems = useMemo(
    () =>
      remoteItems.filter((r) => {
        const local = downloadedById.get(r.id);
        return local && local.version < r.version;
      }),
    [remoteItems, downloadedById],
  );
  const pendingRemoteItems = useMemo(
    () => remoteItems.filter((r) => !downloadedById.has(r.id)),
    [remoteItems, downloadedById],
  );

  const todayName = WEEKDAYS_ES[getIsoWeekday() - 1] ?? 'Lunes';

  const prepareDownload = (preset: DownloadPresetKey) => {
    if (!manifest?.available || remoteItems.length === 0) {
      showToast(
        manifest?.error ?? 'No hay videos remotos publicados todavía en el servidor del PC.',
        'info',
      );
      return;
    }

    const routineExIds = new Set(ROUTINE_MEDIA_COVERAGE.map((r) => r.exerciseId));
    const todayExIds = new Set(
      ROUTINE_MEDIA_COVERAGE.filter((r) => r.days.includes(todayName)).map((r) => r.exerciseId),
    );

    let selected: RemoteMediaCatalogItem[] = [];
    let title = 'Descargar recursos';

    switch (preset) {
      case 'today':
        title = `Ejercicios de hoy (${todayName})`;
        selected = remoteItems.filter(
          (i) => i.targetKind === 'exercise' && i.exerciseId && todayExIds.has(i.exerciseId),
        );
        break;
      case 'routine':
        title = 'Rutina completa (Lunes a Viernes)';
        selected = remoteItems.filter(
          (i) => i.targetKind === 'exercise' && i.exerciseId && routineExIds.has(i.exerciseId),
        );
        break;
      case 'week':
        title = 'Toda la semana (ejercicios + preparación)';
        selected = remoteItems;
        break;
      case 'warmups':
        title = 'Calentamientos';
        selected = remoteItems.filter((i) => i.targetKind === 'warmup');
        break;
      case 'cooldowns':
        title = 'Estiramientos y vuelta a la calma';
        selected = remoteItems.filter((i) => i.targetKind === 'cooldown');
        break;
      case 'favorites':
        title = 'Ejercicios favoritos';
        selected = remoteItems.filter(
          (i) => i.targetKind === 'exercise' && i.exerciseId && favoriteIds.has(i.exerciseId),
        );
        break;
    }

    // Filtrar calidad preferida si existen duplicados por calidad y evitar ya descargados actualizados
    const toDownload = selected.filter((item) => {
      const existing = downloadedById.get(item.id);
      return !existing || existing.version < item.version;
    });

    if (toDownload.length === 0) {
      showToast('Todos los recursos de esta selección ya están descargados y al día.', 'success');
      return;
    }

    setConfirmPlan({
      title,
      items: toDownload,
      totalBytes: toDownload.reduce((acc, i) => acc + i.sizeBytes, 0),
    });
  };

  const executeConfirmedDownload = async (explicitMobileConsent = false) => {
    if (!confirmPlan) return;
    const plan = confirmPlan;
    setConfirmPlan(null);
    const res = await mediaService.downloadBatch(plan.items, { explicitMobileConsent });
    await loadAll(false);
    if (res.cancelled) {
      showToast('Descarga cancelada.', 'info');
    } else if (res.failed > 0) {
      showToast(
        `Descargados ${res.downloaded} recursos; ${res.failed} fallaron.`,
        'warning',
      );
    } else {
      showToast(`${res.downloaded} recursos guardados para entrenamiento sin internet.`, 'success');
    }
  };

  const bundledRoutineCount = ROUTINE_MEDIA_COVERAGE.filter((r) =>
    Boolean(findExerciseMedia(r.exerciseId)),
  ).length;
  const downloadedRoutineCount = ROUTINE_MEDIA_COVERAGE.filter((r) =>
    downloadedByExId.has(r.exerciseId),
  ).length;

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
              Descargas y almacenamiento
            </h1>
            <p className="text-[11px] text-[var(--tg-text-secondary)]">
              Videos offline persistentes con verificación SHA-256
            </p>
          </div>
        </div>
        <button
          type="button"
          aria-label="Actualizar catálogo del PC"
          onClick={() => void loadAll(true)}
          className="h-9 w-9 rounded-[11px] bg-[var(--tg-surface)] border border-[var(--tg-border)] flex items-center justify-center text-[var(--tg-accent)] cursor-pointer shrink-0"
        >
          <RefreshCw className={`h-4 w-4 ${loadingManifest ? 'animate-spin' : ''}`} />
        </button>
      </header>

      {/* Resumen de espacio y estado real del servidor multimedia */}
      <Card hero padding="md" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-[var(--tg-accent)]" />
            <span className="text-[13px] font-bold text-[var(--tg-text)]">
              Estado multimedia del dispositivo
            </span>
          </div>
          <Badge tone={connInfo.type === 'wifi' ? 'accent' : connInfo.connected ? 'info' : 'warning'}>
            <Wifi className="h-3 w-3" />
            {connInfo.label}
          </Badge>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-[12px] bg-[var(--tg-bg)]/70 border border-[var(--tg-border)] p-2.5">
            <div className="text-[10px] font-bold uppercase text-[var(--tg-text-secondary)]">
              Videos en PC / Descargados
            </div>
            <div className="font-display text-[20px] font-bold text-[var(--tg-text)] tabular-nums mt-0.5">
              {manifest?.available ? remoteItems.length : '0'} /{' '}
              <span className="text-[var(--tg-accent)]">{downloaded.length}</span>
            </div>
          </div>
          <div className="rounded-[12px] bg-[var(--tg-bg)]/70 border border-[var(--tg-border)] p-2.5">
            <div className="text-[10px] font-bold uppercase text-[var(--tg-text-secondary)]">
              Espacio usado / libre
            </div>
            <div className="font-display text-[17px] font-bold text-[var(--tg-text)] tabular-nums mt-0.5">
              {storage ? formatBytesCompact(storage.totalBytes) : '—'}
              <span className="text-[11px] font-semibold text-[var(--tg-text-secondary)] block">
                Libre: {storage?.freeBytes ? formatBytesCompact(storage.freeBytes) : 'Disponible'}
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1.5 text-center text-[11px]">
          <div className="rounded-[10px] bg-[var(--tg-surface-2)] p-2">
            <div className="text-[var(--tg-text-secondary)]">Pendientes</div>
            <div className="font-bold text-[var(--tg-text)] tabular-nums">
              {pendingRemoteItems.length}
            </div>
          </div>
          <div className="rounded-[10px] bg-[var(--tg-surface-2)] p-2">
            <div className="text-[var(--tg-text-secondary)]">Desactualiz.</div>
            <div className="font-bold text-[#FFAD42] tabular-nums">{outdatedItems.length}</div>
          </div>
          <div className="rounded-[10px] bg-[var(--tg-surface-2)] p-2">
            <div className="text-[var(--tg-text-secondary)]">Calidad</div>
            <div className="font-bold text-[var(--tg-accent)] uppercase">{prefs.preferredQuality}</div>
          </div>
        </div>

        <div className="flex items-center justify-between text-[11px] text-[var(--tg-text-secondary)] pt-0.5">
          <span>
            Última consulta:{' '}
            {storage?.lastManifestSyncAt
              ? `${formatShortDateEs(storage.lastManifestSyncAt)} ${formatTimeEs(storage.lastManifestSyncAt)}`
              : 'Aún sin consultar servidor multimedia'}
          </span>
        </div>

        {manifest && !manifest.available && (
          <div className="rounded-[12px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] p-3 flex items-start gap-2.5">
            <CloudOff className="h-4 w-4 text-[#FFAD42] shrink-0 mt-0.5" />
            <div className="space-y-1.5 flex-1">
              <p className="text-[12px] text-[var(--tg-text)] leading-snug">{manifest.error}</p>
              <button
                type="button"
                onClick={() => pushSubView({ type: 'sync-settings' })}
                className="text-[11.5px] font-bold text-[var(--tg-accent)] cursor-pointer"
              >
                Ir a Mi servidor / Conectar PC →
              </button>
            </div>
          </div>
        )}
      </Card>

      {/* Progreso de descarga activa */}
      {(queue.status === 'downloading' || queue.status === 'paused') && (
        <Card accent className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[12px] font-bold text-[var(--tg-accent)]">
                {queue.status === 'paused' ? 'Descarga en pausa' : 'Descargando desde tu PC...'}
              </div>
              <div className="text-[12px] text-[var(--tg-text)] truncate">
                {queue.currentTitle ?? 'Preparando archivo...'}
              </div>
            </div>
            <span className="text-[12px] font-bold tabular-nums text-[var(--tg-text)]">
              {queue.completedItems}/{queue.totalItems}
            </span>
          </div>
          <div className="h-2 rounded-full bg-[var(--tg-surface-3)] overflow-hidden">
            <div
              className="h-full bg-[var(--tg-accent)] transition-all"
              style={{
                width: `${Math.round((queue.completedItems / Math.max(1, queue.totalItems)) * 100)}%`,
              }}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            {queue.status === 'paused' ? (
              <Button size="sm" onClick={() => mediaService.resumeQueue()}>
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Reanudar</span>
              </Button>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => mediaService.pauseQueue()}>
                <Pause className="h-3.5 w-3.5" />
                <span>Pausar</span>
              </Button>
            )}
            <Button size="sm" variant="danger" onClick={() => mediaService.cancelQueue()}>
              <X className="h-3.5 w-3.5" />
              <span>Cancelar</span>
            </Button>
          </div>
        </Card>
      )}

      {/* Acciones rápidas de descarga */}
      <Card className="space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[13.5px] font-bold text-[var(--tg-text)]">
            Descargar para entrenar sin internet
          </span>
          {outdatedItems.length > 0 && (
            <button
              type="button"
              onClick={() =>
                setConfirmPlan({
                  title: 'Actualizar videos desactualizados',
                  items: outdatedItems,
                  totalBytes: outdatedItems.reduce((s, i) => s + i.sizeBytes, 0),
                })
              }
              className="text-[11.5px] font-bold text-[var(--tg-accent)] cursor-pointer"
            >
              Actualizar ({outdatedItems.length})
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ['routine', 'Rutina completa'],
              ['today', `Hoy (${todayName})`],
              ['week', 'Toda la semana'],
              ['warmups', 'Calentamientos'],
              ['cooldowns', 'Estiramientos'],
              ['favorites', 'Favoritos'],
            ] as Array<[DownloadPresetKey, string]>
          ).map(([key, label]) => (
            <Button
              key={key}
              variant={key === 'routine' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => prepareDownload(key)}
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{label}</span>
            </Button>
          ))}
        </div>
      </Card>

      {/* Preferencias de transferencia */}
      <Card className="space-y-3">
        <span className="text-[13.5px] font-bold text-[var(--tg-text)]">
          Reglas de descarga y calidad
        </span>
        <div className="space-y-2.5 text-[12.5px]">
          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <span className="text-[var(--tg-text)]">Descargar solamente con Wi-Fi</span>
            <input
              type="checkbox"
              checked={prefs.wifiOnlyDownloads}
              onChange={(e) =>
                void mediaService
                  .savePreferences({ wifiOnlyDownloads: e.target.checked })
                  .then(setPrefs)
              }
              className="h-4 w-4 accent-[#C4FF43]"
            />
          </label>
          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <span className="text-[var(--tg-text)]">Descargar automáticamente al conectar al PC</span>
            <input
              type="checkbox"
              checked={prefs.autoDownloadOnPcConnect}
              onChange={(e) =>
                void mediaService
                  .savePreferences({ autoDownloadOnPcConnect: e.target.checked })
                  .then(setPrefs)
              }
              className="h-4 w-4 accent-[#C4FF43]"
            />
          </label>
          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <span className="text-[var(--tg-text)]">Permitir datos móviles (autorización explícita)</span>
            <input
              type="checkbox"
              checked={prefs.allowMobileDataExplicit}
              onChange={(e) =>
                void mediaService
                  .savePreferences({ allowMobileDataExplicit: e.target.checked })
                  .then(setPrefs)
              }
              className="h-4 w-4 accent-[#C4FF43]"
            />
          </label>
          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="text-[var(--tg-text-secondary)]">Calidad preferida</span>
            <div className="inline-flex rounded-[9px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] p-0.5">
              {(
                [
                  ['sd', 'SD 480p'],
                  ['hd', 'HD 720p'],
                ] as const
              ).map(([q, label]) => (
                <button
                  key={q}
                  type="button"
                  onClick={() =>
                    void mediaService.savePreferences({ preferredQuality: q }).then(setPrefs)
                  }
                  className={`px-2.5 py-1 rounded-[7px] text-[11px] font-bold cursor-pointer ${
                    prefs.preferredQuality === q
                      ? 'bg-[var(--tg-accent)] text-[var(--tg-accent-ink)]'
                      : 'text-[var(--tg-text-secondary)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </Card>

      {/* Cobertura honesta de tu rutina semanal (36 ejercicios únicos, Farmer Walk excluido) */}
      <Card className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-[13.5px] font-bold text-[var(--tg-text)]">
              Cobertura de tu rutina ({ROUTINE_MEDIA_COVERAGE.length} ejercicios activos)
            </h2>
            <p className="text-[11px] text-[var(--tg-text-secondary)]">
              {downloadedRoutineCount} videos MP4 descargados · {bundledRoutineCount} secuencias 3D locales · anatomía 3D en 100 %
            </p>
          </div>
        </div>
        <div className="space-y-1.5 max-h-[260px] overflow-y-auto pr-1">
          {ROUTINE_MEDIA_COVERAGE.map((item) => {
            const dl = downloadedByExId.get(item.exerciseId);
            const seq = findExerciseMedia(item.exerciseId);
            return (
              <div
                key={item.exerciseId}
                className="flex items-center justify-between gap-2 rounded-[11px] bg-[var(--tg-surface-2)] px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="text-[12.5px] font-semibold text-[var(--tg-text)] truncate">
                    {item.name}
                  </div>
                  <div className="text-[10.5px] text-[var(--tg-text-secondary)]">
                    {item.days.join(' · ')} · {item.muscleGroup}
                  </div>
                </div>
                {dl ? (
                  <Badge tone="success">
                    <CheckCircle2 className="h-3 w-3" />
                    MP4 local
                  </Badge>
                ) : seq ? (
                  <Badge tone="accent">
                    <Sparkles className="h-3 w-3" />
                    3 fases
                  </Badge>
                ) : (
                  <Badge tone="neutral">Anatomía 3D</Badge>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      {/* Archivos descargados individualmente + Limpiar caché */}
      <Card className="space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[13.5px] font-bold text-[var(--tg-text)]">
            Videos guardados en el dispositivo ({downloaded.length})
          </span>
          {downloaded.length > 0 && (
            <button
              type="button"
              onClick={() =>
                ask({
                  title: '¿Borrar todos los videos descargados?',
                  description: `Se borrarán ${downloaded.length} videos de este teléfono. Podrás volver a descargarlos desde tu PC.`,
                  confirmLabel: 'Borrar todo',
                  onConfirm: async () => {
                    await mediaService.clearAllDownloads();
                    await loadAll(false);
                    showToast('Caché multimedia vaciada. La anatomía base sigue disponible.', 'info');
                  },
                })
              }
              className="min-h-11 px-2 -mr-2 text-[11.5px] font-bold text-[#FF5C65] cursor-pointer"
            >
              Limpiar caché
            </button>
          )}
        </div>
        {downloaded.length === 0 ? (
          <p className="text-[12px] text-[var(--tg-text-secondary)]">
            No has descargado paquetes adicionales todavía. Los 3 modelos anatómicos 3D y 7 secuencias locales ya funcionan 100 % sin internet.
          </p>
        ) : (
          <div className="space-y-1.5">
            {downloaded.map((d) => (
              <div
                key={d.id}
                className="flex items-center justify-between gap-2 rounded-[11px] bg-[var(--tg-surface-2)] px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="text-[12.5px] font-semibold text-[var(--tg-text)] truncate">
                    {d.title}
                  </div>
                  <div className="text-[10.5px] text-[var(--tg-text-secondary)] tabular-nums">
                    {formatBytesCompact(d.sizeBytes)} · v{d.version} · {d.quality.toUpperCase()}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Eliminar ${d.title}`}
                  onClick={() =>
                    ask({
                      title: `¿Eliminar "${d.title}"?`,
                      description: 'Se borrará de este teléfono. Podrás volver a descargarlo desde tu PC.',
                      onConfirm: async () => {
                        await mediaService.deleteDownloadedItem(d.id);
                        await loadAll(false);
                        showToast(`Eliminado: ${d.title}`, 'info');
                      },
                    })
                  }
                  className="h-11 w-11 rounded-[9px] bg-[var(--tg-surface)] text-[#FF5C65] flex items-center justify-center cursor-pointer shrink-0"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Confirmación previa a la descarga (cantidad, tamaño, espacio libre, red) */}
      <BottomSheet
        open={Boolean(confirmPlan)}
        onClose={() => setConfirmPlan(null)}
        title="Confirmar descarga offline"
        subtitle={confirmPlan?.title}
      >
        {confirmPlan && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5 text-[12.5px]">
              <div className="rounded-[12px] bg-[var(--tg-surface-2)] p-3">
                <div className="text-[10.5px] text-[var(--tg-text-secondary)]">Recursos</div>
                <div className="font-display text-[19px] font-bold text-[var(--tg-text)] tabular-nums">
                  {confirmPlan.items.length} archivos
                </div>
              </div>
              <div className="rounded-[12px] bg-[var(--tg-surface-2)] p-3">
                <div className="text-[10.5px] text-[var(--tg-text-secondary)]">Tamaño aprox.</div>
                <div className="font-display text-[19px] font-bold text-[var(--tg-accent)] tabular-nums">
                  {formatBytesCompact(confirmPlan.totalBytes)}
                </div>
              </div>
              <div className="rounded-[12px] bg-[var(--tg-surface-2)] p-3">
                <div className="text-[10.5px] text-[var(--tg-text-secondary)]">Espacio libre</div>
                <div className="font-bold text-[var(--tg-text)] tabular-nums">
                  {storage?.freeBytes ? formatBytesCompact(storage.freeBytes) : 'Suficiente'}
                </div>
              </div>
              <div className="rounded-[12px] bg-[var(--tg-surface-2)] p-3">
                <div className="text-[10.5px] text-[var(--tg-text-secondary)]">Conexión</div>
                <div className="font-bold text-[var(--tg-text)]">{connInfo.label}</div>
              </div>
            </div>

            <div className="flex items-center gap-2 text-[11.5px] text-[var(--tg-text-secondary)]">
              <ShieldCheck className="h-4 w-4 text-[var(--tg-accent)] shrink-0" />
              <span>
                Cada archivo verifica su firma SHA-256 y se conserva tras actualizar la APK.
              </span>
            </div>

            <Button
              size="lg"
              fullWidth
              onClick={() => void executeConfirmedDownload(connInfo.type === 'cellular')}
            >
              <Download className="h-4 w-4" />
              <span>
                {connInfo.type === 'cellular'
                  ? 'Autorizar datos móviles y descargar'
                  : 'Comenzar descarga local'}
              </span>
            </Button>
          </div>
        )}
      </BottomSheet>
      {dialog}
    </div>
  );
};
