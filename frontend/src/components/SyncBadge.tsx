import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CloudOff,
  GitCompareArrows,
  HardDrive,
  RefreshCw,
} from 'lucide-react';
import { useAppStore } from '@/state/useAppStore';

interface SyncBadgeProps {
  compact?: boolean;
  onClick?: () => void;
}

export const SyncBadge: React.FC<SyncBadgeProps> = ({ compact = false, onClick }) => {
  const { syncState, pendingSyncCount } = useAppStore();

  const config = {
    local_saved: {
      icon: <HardDrive className="h-3.5 w-3.5 text-[#91D632]" />,
      label: 'Guardado local',
      style: 'border-[#91D632]/30 bg-[#91D632]/10 text-[#91D632]',
    },
    synced: {
      icon: <CheckCircle2 className="h-3.5 w-3.5 text-[#91D632]" />,
      label: 'Sincronizado',
      style: 'border-[#91D632]/30 bg-[#91D632]/10 text-[#91D632]',
    },
    pending: {
      icon: <Clock className="h-3.5 w-3.5 text-[#FFAD42]" />,
      label: `Pendiente (${pendingSyncCount})`,
      style: 'border-[#FFAD42]/35 bg-[#FFAD42]/10 text-[#FFAD42]',
    },
    offline: {
      icon: <CloudOff className="h-3.5 w-3.5 text-[var(--tg-text-secondary)]" />,
      label: 'Sin conexión',
      style: 'border-[var(--tg-border)] bg-[var(--tg-surface)] text-[var(--tg-text-secondary)]',
    },
    syncing: {
      icon: <RefreshCw className="h-3.5 w-3.5 text-[var(--tg-accent)] animate-spin" />,
      label: 'Sincronizando',
      style: 'border-[var(--tg-accent-border)] bg-[var(--tg-accent-soft)] text-[var(--tg-accent)]',
    },
    conflict: {
      icon: <GitCompareArrows className="h-3.5 w-3.5 text-[#FFAD42]" />,
      label: 'Conflicto',
      style: 'border-[#FFAD42]/45 bg-[#FFAD42]/15 text-[#FFAD42]',
    },
    error: {
      icon: <AlertTriangle className="h-3.5 w-3.5 text-[#FF5C65]" />,
      label: 'Error sync',
      style: 'border-[#FF5C65]/40 bg-[#FF5C65]/12 text-[#FF5C65]',
    },
  }[syncState];

  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${config.style}`}
      title="Estado de guardado y sincronización"
    >
      {config.icon}
      {!compact && <span>{config.label}</span>}
    </button>
  );
};
