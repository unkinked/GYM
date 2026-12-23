import React from 'react';
import { Home, ListChecks, Dumbbell, TrendingUp, User } from 'lucide-react';
import { motion } from 'motion/react';
import type { MainTab } from '@/types/app';
import { useAppStore } from '@/state/useAppStore';
import { useWorkoutStore } from '@/state/useWorkoutStore';
import { hapticLight } from '@/utils/haptics';

const ITEMS: Array<{ id: MainTab; label: string; icon: React.ReactNode }> = [
  { id: 'home', label: 'Inicio', icon: <Home className="h-[21px] w-[21px]" /> },
  { id: 'routines', label: 'Rutinas', icon: <ListChecks className="h-[21px] w-[21px]" /> },
  { id: 'train', label: 'Entrenar', icon: <Dumbbell className="h-[25px] w-[25px]" /> },
  { id: 'progress', label: 'Progreso', icon: <TrendingUp className="h-[21px] w-[21px]" /> },
  { id: 'profile', label: 'Perfil', icon: <User className="h-[21px] w-[21px]" /> },
];

export const BottomNav: React.FC = () => {
  const { activeTab, setTab } = useAppStore();
  const activeWorkout = useWorkoutStore((s) => s.activeWorkout);

  return (
    <nav
      aria-label="Navegación principal"
      className="tg-hide-with-keyboard fixed bottom-0 left-1/2 -translate-x-1/2 z-40 w-full max-w-[480px] bg-[var(--tg-bg)]/95 backdrop-blur-md border-t border-[var(--tg-border)]"
      style={{ paddingBottom: 'var(--safe-bottom)' }}
    >
      <div className="grid grid-cols-5 items-end h-[74px] px-2 pb-2">
        {ITEMS.map((item) => {
          const isCenter = item.id === 'train';
          const isActive = activeTab === item.id;

          if (isCenter) {
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  void hapticLight();
                  setTab(item.id);
                }}
                aria-label={item.label}
                aria-current={isActive ? 'page' : undefined}
                className="flex flex-col items-center justify-end -mt-5 cursor-pointer group"
              >
                <div
                  className={`relative h-[58px] w-[58px] rounded-[20px] flex items-center justify-center transition-transform duration-150 bg-[var(--tg-accent)] text-[var(--tg-accent-ink)] shadow-[var(--tg-shadow-accent)] group-active:scale-95 ${
                    activeWorkout ? 'animate-tg-pulse' : ''
                  }`}
                >
                  {item.icon}
                  {activeWorkout && (
                    <span
                      className="absolute -top-1 -right-1 h-3.5 w-3.5 rounded-full bg-[#080A0C] border-2 border-[var(--tg-accent)]"
                      title="Entrenamiento en curso"
                    />
                  )}
                </div>
                <span
                  className={`text-[10px] font-extrabold mt-1 tracking-[0.04em] uppercase ${
                    isActive ? 'text-[var(--tg-accent)]' : 'text-[var(--tg-text)]'
                  }`}
                >
                  {activeWorkout ? 'Activo' : item.label}
                </span>
              </button>
            );
          }

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                void hapticLight();
                setTab(item.id);
              }}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-1 py-1.5 rounded-[12px] transition-colors cursor-pointer ${
                isActive
                  ? 'text-[var(--tg-accent)]'
                  : 'text-[var(--tg-text-secondary)] hover:text-[var(--tg-text)]'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="tg-nav-indicator"
                  className="absolute -top-0.5 h-[3px] w-7 rounded-full bg-[var(--tg-accent)]"
                  transition={{ type: 'spring', stiffness: 520, damping: 36 }}
                />
              )}
              {item.icon}
              <span className="text-[10px] font-bold tracking-wide">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
