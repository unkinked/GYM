import React, { useEffect, useState } from 'react';
import {
  Activity,
  BatteryCharging,
  BookOpen,
  Building2,
  ChevronRight,
  Cloud,
  Download,
  FileSpreadsheet,
  History,
  Lightbulb,
  MessageCircle,
  Palette,
  RefreshCw,
  Scale,
  User,
} from 'lucide-react';
import type { Profile } from '@/types/api';
import { BottomSheet } from '@/design-system/BottomSheet';
import { Button } from '@/design-system/Button';
import { Card } from '@/design-system/Card';
import { Input } from '@/design-system/Input';
import { BackgroundSheet } from '@/components/BackgroundSheet';
import { CoachChat } from '@/components/CoachChat';
import { FeedbackSheet } from '@/components/FeedbackSheet';
import { SyncBadge } from '@/components/SyncBadge';
import { profileRepo } from '@/repositories/profileRepo';
import { useAppStore } from '@/state/useAppStore';
import { heightFeedback, parseHeightCm } from '@/utils/numbers';

export const ProfileScreen: React.FC = () => {
  const { profile, refreshProfile, pushSubView, showToast } = useAppStore();

  const [editOpen, setEditOpen] = useState(false);
  const [backgroundOpen, setBackgroundOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [name, setName] = useState(profile?.name ?? '');
  const [heightCm, setHeightCm] = useState(profile?.heightCm ? String(profile.heightCm) : '');
  const [goal, setGoal] = useState<NonNullable<Profile['goal']>>(profile?.goal ?? 'hipertrofia');
  const [freq, setFreq] = useState(String(profile?.weeklyFrequency ?? 5));

  useEffect(() => {
    // Un cambio llegado del PC no debe borrar lo que se está escribiendo
    if (editOpen) return;
    setName(profile?.name ?? '');
    setHeightCm(profile?.heightCm ? String(profile.heightCm) : '');
    setGoal(profile?.goal ?? 'hipertrofia');
    setFreq(String(profile?.weeklyFrequency ?? 5));
  }, [profile, editOpen]);

  const height = parseHeightCm(heightCm);
  const days = freq ? Number(freq) : null;
  const freqError =
    days !== null && (!Number.isInteger(days) || days < 1 || days > 7) ? 'Entre 1 y 7 días.' : undefined;

  const handleSaveProfile = async () => {
    if (!height.ok || freqError) return;
    await profileRepo.saveProfile({
      name: name.trim() || null,
      heightCm: height.cm,
      goal,
      weeklyFrequency: days,
    });
    await refreshProfile();
    setEditOpen(false);
    showToast('Perfil actualizado.', 'success');
  };

  return (
    <div className="px-4 pt-safe pb-nav space-y-4 animate-tg-fade">
      <header className="flex items-center justify-between pt-1">
        <h1 className="font-display text-[25px] font-bold text-[var(--tg-text)]">Perfil</h1>
        <SyncBadge onClick={() => pushSubView({ type: 'sync-settings' })} />
      </header>

      {/* Tarjeta de perfil */}
      <Card hero className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-13 w-13 rounded-[16px] bg-[var(--tg-accent-soft)] border border-[var(--tg-accent-border)] text-[var(--tg-accent)] flex items-center justify-center shrink-0">
            <User className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-[19px] font-bold text-[var(--tg-text)] truncate">
              {profile?.name || 'Atleta TRUE Gym'}
            </h2>
            <p className="text-[12px] text-[var(--tg-text-secondary)] capitalize">
              {profile?.goal ?? 'Sin objetivo'} ·{' '}
              {profile?.heightCm ? `${profile.heightCm} cm` : 'Altura sin definir'} ·{' '}
              {profile?.weeklyFrequency ?? 5} días/sem
            </p>
          </div>
        </div>
        <Button size="sm" variant="secondary" onClick={() => setEditOpen(true)}>
          Editar
        </Button>
      </Card>

      {/* Accesos directos principales */}
      <Card padding="none" className="divide-y divide-[var(--tg-border)]/70 overflow-hidden">
        {[
          {
            icon: <MessageCircle className="h-4 w-4 text-[var(--tg-accent)]" />,
            title: 'Entrenador personal',
            sub: 'Pregúntale lo que quieras',
            onClick: () => setChatOpen(true),
          },
          {
            icon: <Palette className="h-4 w-4 text-[var(--tg-accent)]" />,
            title: 'Personalización y tema',
            sub: 'Acento, tema oscuro/claro, calentamiento, modo de entreno',
            onClick: () => pushSubView({ type: 'personalization' }),
          },
          {
            icon: <Activity className="h-4 w-4 text-[var(--tg-accent)]" />,
            title: 'Mapa muscular interactivo',
            sub: 'Explora series semanales e historial por zona anatómica',
            onClick: () => pushSubView({ type: 'muscle-map' }),
          },
          {
            icon: <BookOpen className="h-4 w-4 text-[#4C8DFF]" />,
            title: 'Biblioteca de ejercicios',
            sub: 'Técnica verificada, variantes, favoritos y excluidos',
            onClick: () => pushSubView({ type: 'exercise-library' }),
          },
          {
            icon: <Building2 className="h-4 w-4 text-[#4C8DFF]" />,
            title: 'Mi gimnasio',
            sub: 'Máquinas, escalas compartidas, barras, discos y ajustes',
            onClick: () => pushSubView({ type: 'my-gym' }),
          },
          {
            icon: <RefreshCw className="h-4 w-4 text-[#9B7BFF]" />,
            title: 'Rotación inteligente',
            sub: 'Calendario 4 semanas (70% estable / 30% variable)',
            onClick: () => pushSubView({ type: 'rotation' }),
          },
          {
            icon: <FileSpreadsheet className="h-4 w-4 text-[#FFAD42]" />,
            title: 'Importación de Hevy',
            sub: 'Asistente para workout_data.csv y measurement_data.csv',
            onClick: () => pushSubView({ type: 'hevy-import' }),
          },
          {
            icon: <Scale className="h-4 w-4 text-[#91D632]" />,
            title: 'Mediciones corporales',
            sub: 'Silueta interactiva, peso, etapas y fotos privadas',
            onClick: () => pushSubView({ type: 'body-log' }),
          },
          {
            icon: <History className="h-4 w-4 text-[var(--tg-text-secondary)]" />,
            title: 'Historial de entrenamientos',
            sub: 'Todas tus sesiones guardadas en el dispositivo',
            onClick: () => pushSubView({ type: 'history' }),
          },
          {
            icon: <Download className="h-4 w-4 text-[var(--tg-accent)]" />,
            title: 'Descargas y almacenamiento',
            sub: 'Videos offline en dispositivo, Wi-Fi, calidad y espacio',
            onClick: () => pushSubView({ type: 'downloads-storage' }),
          },
          {
            icon: <Cloud className="h-4 w-4 text-[var(--tg-accent)]" />,
            title: 'Mi servidor y conexión PC',
            sub: 'Vincular por QR, estado LAN, historial Hevy y conflictos',
            onClick: () => pushSubView({ type: 'sync-settings' }),
          },
          {
            icon: <BatteryCharging className="h-4 w-4 text-[#91D632]" />,
            title: 'Segundo plano y avisos',
            sub: 'Batería, notificaciones y aviso de fin de descanso',
            onClick: () => setBackgroundOpen(true),
          },
          {
            icon: <Lightbulb className="h-4 w-4 text-[#FFAD42]" />,
            title: 'Enviar sugerencia',
            sub: 'Cuenta qué mejorarías o qué falla',
            onClick: () => setFeedbackOpen(true),
          },
        ].map((row) => (
          <button
            key={row.title}
            type="button"
            onClick={row.onClick}
            className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-[var(--tg-surface-2)]/60 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-9 w-9 rounded-[11px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] flex items-center justify-center shrink-0">
                {row.icon}
              </div>
              <div className="min-w-0">
                <div className="text-[14px] font-bold text-[var(--tg-text)]">{row.title}</div>
                <div className="text-[11px] text-[var(--tg-text-secondary)] truncate">{row.sub}</div>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 text-[var(--tg-text-muted)] shrink-0" />
          </button>
        ))}
      </Card>

      <CoachChat open={chatOpen} onClose={() => setChatOpen(false)} />
      <FeedbackSheet open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
      <BackgroundSheet open={backgroundOpen} onClose={() => setBackgroundOpen(false)} />

      <BottomSheet
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Editar perfil"
        footer={
          <Button
            fullWidth
            size="lg"
            disabled={!height.ok || Boolean(freqError)}
            onClick={() => void handleSaveProfile()}
          >
            Guardar cambios
          </Button>
        }
      >
        <div className="space-y-3">
          <Input label="Nombre" value={name} onChange={(e) => setName(e.target.value)} />
          <Input
            label="Altura (cm)"
            inputMode="decimal"
            value={heightCm}
            onChange={(e) => setHeightCm(e.target.value)}
            {...heightFeedback(heightCm)}
          />
          <Input label="Días por semana" type="number" inputMode="numeric" error={freqError} value={freq} onChange={(e) => setFreq(e.target.value)} />
          <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-[var(--tg-text)]">
            Objetivo principal
            <select
              value={goal}
              onChange={(e) => setGoal(e.target.value as NonNullable<Profile['goal']>)}
              className="h-11 rounded-[12px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] px-3 text-[14px] text-[var(--tg-text)]"
            >
              <option value="hipertrofia">Hipertrofia</option>
              <option value="fuerza">Fuerza</option>
              <option value="definicion">Definición</option>
              <option value="recomposicion">Recomposición</option>
              <option value="mantenimiento">Mantenimiento</option>
              <option value="salud">Salud</option>
            </select>
          </label>
        </div>
      </BottomSheet>
    </div>
  );
};
