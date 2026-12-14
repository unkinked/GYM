import React from 'react';
import {
  ArrowLeft,
  Eye,
  Flame,
  Moon,
  Palette,
  Sliders,
  Smartphone,
  Sun,
  Timer,
  Vibrate,
  Volume2,
} from 'lucide-react';
import type { AccentPreset, TechniqueDetailLevel, WarmupPreset, WorkoutViewMode } from '@/types/app';
import { Card } from '@/design-system/Card';
import { SegmentedControl } from '@/design-system/SegmentedControl';
import { profileRepo } from '@/repositories/profileRepo';
import { useAppStore } from '@/state/useAppStore';

const ACCENTS: Array<{ id: AccentPreset; name: string; hex: string }> = [
  { id: 'lime', name: 'Lima TRUE', hex: '#C4FF43' },
  { id: 'blue', name: 'Azul eléctrico', hex: '#4C8DFF' },
  { id: 'orange', name: 'Naranja pulso', hex: '#FFAD42' },
  { id: 'violet', name: 'Violeta', hex: '#9B7BFF' },
  { id: 'coral', name: 'Rojo señal', hex: '#FF5C65' },
];

export const PersonalizationScreen: React.FC = () => {
  const { settings, preferences, updateSettings, refreshProfile, popSubView, showToast } =
    useAppStore();

  const toggle = (key: keyof typeof settings) => {
    const val = settings[key];
    if (typeof val === 'boolean') {
      void updateSettings({ [key]: !val });
    }
  };

  return (
    <div className="px-4 pt-safe pb-nav space-y-4 animate-tg-fade">
      <header className="flex items-center gap-3 pt-1">
        <button
          type="button"
          onClick={() => popSubView()}
          aria-label="Volver"
          className="h-10 w-10 rounded-[12px] bg-[var(--tg-surface)] border border-[var(--tg-border)] flex items-center justify-center text-[var(--tg-text)] cursor-pointer"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div>
          <h1 className="font-display text-[21px] font-bold text-[var(--tg-text)]">
            Personalización
          </h1>
          <p className="text-[11px] text-[var(--tg-text-secondary)]">
            Tema, acento, modo de entreno, calentamiento y accesibilidad
          </p>
        </div>
      </header>

      {/* Color de acento y tema */}
      <Card className="space-y-4">
        <div className="flex items-center gap-2 font-display text-[15px] font-bold text-[var(--tg-text)]">
          <Palette className="h-4 w-4 text-[var(--tg-accent)]" />
          <span>Apariencia e identidad</span>
        </div>

        <div className="space-y-2">
          <span className="text-[12px] font-semibold text-[var(--tg-text-secondary)]">
            Color de acento principal
          </span>
          <div className="grid grid-cols-5 gap-2">
            {ACCENTS.map((a) => {
              const active = settings.accentColor === a.id;
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => {
                    void updateSettings({ accentColor: a.id });
                    showToast(`Acento cambiado a ${a.name}.`, 'info');
                  }}
                  aria-label={a.name}
                  className={`flex flex-col items-center gap-1.5 p-2 rounded-[12px] border cursor-pointer ${
                    active
                      ? 'border-[var(--tg-accent)] bg-[var(--tg-surface-2)]'
                      : 'border-[var(--tg-border)] bg-[var(--tg-surface)]'
                  }`}
                >
                  <span
                    className="h-6 w-6 rounded-full border border-black/30"
                    style={{ backgroundColor: a.hex }}
                  />
                  <span className="text-[9.5px] font-bold text-[var(--tg-text-secondary)] truncate w-full text-center">
                    {a.name.split(' ')[0]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <span className="text-[12px] font-semibold text-[var(--tg-text-secondary)]">Tema</span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void updateSettings({ theme: 'dark' })}
              className={`h-11 rounded-[12px] border flex items-center justify-center gap-2 text-[13px] font-bold cursor-pointer ${
                settings.theme === 'dark'
                  ? 'bg-[var(--tg-accent)] text-[var(--tg-accent-ink)] border-[var(--tg-accent)]'
                  : 'bg-[var(--tg-surface-2)] text-[var(--tg-text-secondary)] border-[var(--tg-border)]'
              }`}
            >
              <Moon className="h-4 w-4" />
              <span>Performance Dark</span>
            </button>
            <button
              type="button"
              onClick={() => void updateSettings({ theme: 'light' })}
              className={`h-11 rounded-[12px] border flex items-center justify-center gap-2 text-[13px] font-bold cursor-pointer ${
                settings.theme === 'light'
                  ? 'bg-[var(--tg-accent)] text-[var(--tg-accent-ink)] border-[var(--tg-accent)]'
                  : 'bg-[var(--tg-surface-2)] text-[var(--tg-text-secondary)] border-[var(--tg-border)]'
              }`}
            >
              <Sun className="h-4 w-4" />
              <span>Tema claro</span>
            </button>
          </div>
        </div>
      </Card>

      {/* Entrenamiento y técnica */}
      <Card className="space-y-4">
        <div className="flex items-center gap-2 font-display text-[15px] font-bold text-[var(--tg-text)]">
          <Sliders className="h-4 w-4 text-[var(--tg-accent)]" />
          <span>Entrenamiento y técnica</span>
        </div>

        <div className="space-y-1.5">
          <span className="text-[12px] font-semibold text-[var(--tg-text-secondary)]">
            Modo de entrenamiento preferido
          </span>
          <SegmentedControl<WorkoutViewMode>
            value={settings.workoutViewMode}
            onChange={(v) => void updateSettings({ workoutViewMode: v })}
            options={[
              { value: 'focus', label: 'Modo Enfoque' },
              { value: 'list', label: 'Modo Lista' },
            ]}
          />
        </div>

        <div className="space-y-1.5">
          <span className="text-[12px] font-semibold text-[var(--tg-text-secondary)]">
            Nivel de recomendaciones técnicas
          </span>
          <SegmentedControl<TechniqueDetailLevel>
            value={settings.defaultTechniqueLevel}
            onChange={(v) => void updateSettings({ defaultTechniqueLevel: v })}
            options={[
              { value: 'full', label: 'Completo' },
              { value: 'summary', label: 'Resumido' },
              { value: 'on_demand', label: 'Bajo demanda' },
            ]}
          />
        </div>

        <div className="space-y-1.5">
          <span className="text-[12px] font-semibold text-[var(--tg-text-secondary)]">
            Calentamiento predeterminado
          </span>
          <SegmentedControl<WarmupPreset>
            value={settings.defaultWarmupPreset}
            onChange={(v) => void updateSettings({ defaultWarmupPreset: v })}
            options={[
              { value: 'quick', label: '5 min' },
              { value: 'normal', label: '8 min' },
              { value: 'complete', label: '10 min' },
              { value: 'skip', label: 'Omitir' },
            ]}
          />
        </div>
      </Card>

      {/* Unidades y descansos */}
      <Card className="space-y-3.5">
        <div className="flex items-center gap-2 font-display text-[15px] font-bold text-[var(--tg-text)]">
          <Timer className="h-4 w-4 text-[var(--tg-accent)]" />
          <span>Unidades y descansos</span>
        </div>

        <SegmentedControl
          value={preferences?.weightUnit ?? 'kg'}
          onChange={async (u) => {
            await profileRepo.updatePreferences({ weightUnit: u });
            await refreshProfile();
          }}
          options={[
            { value: 'kg', label: 'Kilogramos (kg)' },
            { value: 'lb', label: 'Libras (lb)' },
          ]}
        />

        <div className="grid grid-cols-2 gap-2.5">
          {[
            {
              label: 'Mostrar ambas unidades',
              sub: 'kg + lb en series',
              active: settings.showDualUnits,
              onTap: () => toggle('showDualUnits'),
            },
            {
              label: 'Estiramientos finales',
              sub: 'Ofrecer vuelta a la calma',
              active: settings.cooldownEnabled,
              onTap: () => toggle('cooldownEnabled'),
            },
          ].map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={item.onTap}
              className={`p-3 rounded-[13px] border text-left cursor-pointer ${
                item.active
                  ? 'bg-[var(--tg-accent-soft)] border-[var(--tg-accent-border)] text-[var(--tg-text)]'
                  : 'bg-[var(--tg-surface-2)] border-[var(--tg-border)] text-[var(--tg-text-secondary)]'
              }`}
            >
              <div className="text-[12.5px] font-bold">{item.label}</div>
              <div className="text-[10.5px] opacity-80 mt-0.5">{item.sub}</div>
            </button>
          ))}
        </div>
      </Card>

      {/* Respuesta sensorial y accesibilidad */}
      <Card className="space-y-2.5">
        {[
          {
            icon: <Volume2 className="h-4 w-4 text-[var(--tg-accent)]" />,
            label: 'Sonido de temporizador',
            active: settings.soundEnabled,
            onTap: () => toggle('soundEnabled'),
          },
          {
            icon: <Vibrate className="h-4 w-4 text-[var(--tg-accent)]" />,
            label: 'Vibración y háptica',
            active: settings.vibrationEnabled,
            onTap: () => toggle('vibrationEnabled'),
          },
          {
            icon: <Flame className="h-4 w-4 text-[var(--tg-accent)]" />,
            label: 'Auto-iniciar descanso al completar serie',
            active: settings.autoStartRestTimer,
            onTap: () => toggle('autoStartRestTimer'),
          },
          {
            icon: <Smartphone className="h-4 w-4 text-[#4C8DFF]" />,
            label: 'Mantener pantalla encendida al entrenar',
            active: settings.keepScreenAwake,
            onTap: () => toggle('keepScreenAwake'),
          },
          {
            icon: <Eye className="h-4 w-4 text-[#9B7BFF]" />,
            label: 'Reducir animaciones',
            active: settings.reducedMotion,
            onTap: () => toggle('reducedMotion'),
          },
        ].map((row) => (
          <button
            key={row.label}
            type="button"
            onClick={row.onTap}
            className="w-full flex items-center justify-between gap-3 py-2.5 px-3 rounded-[13px] bg-[var(--tg-surface-2)] cursor-pointer"
          >
            <div className="flex items-center gap-2.5 text-[13px] font-semibold text-[var(--tg-text)]">
              {row.icon}
              <span>{row.label}</span>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                row.active
                  ? 'bg-[var(--tg-accent)] text-[var(--tg-accent-ink)]'
                  : 'bg-[var(--tg-surface)] text-[var(--tg-text-secondary)]'
              }`}
            >
              {row.active ? 'Sí' : 'No'}
            </span>
          </button>
        ))}
      </Card>
    </div>
  );
};
