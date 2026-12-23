import React, { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { MotionConfig } from 'motion/react';
import { BrandLogo } from '@/design-system/BrandLogo';
import { AppRouter } from '@/navigation/AppRouter';
import { OnboardingScreen } from '@/screens/OnboardingScreen';
import { syncEngine } from '@/services/syncEngine';
import { syncTrainingService, trainingNotice } from '@/services/background';
import { useAppStore } from '@/state/useAppStore';
import { useWorkoutStore } from '@/state/useWorkoutStore';
import { closeTopOverlay } from '@/utils/overlays';

export const App: React.FC = () => {
  const {
    bootstrapped,
    profile,
    settings,
    bootstrap,
    popSubView,
    activeTab,
    setTab,
    pushSubView,
  } = useAppStore();
  const hydrateActiveSession = useWorkoutStore((s) => s.hydrateActiveSession);

  // Sincronizar tema, color de acento y preferencia de animaciones reducidas en <html>
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.accent = settings.accentColor ?? 'lime';
    root.dataset.theme = settings.theme ?? 'dark';
    root.dataset.reducedMotion = settings.reducedMotion ? 'true' : 'false';
  }, [settings.accentColor, settings.theme, settings.reducedMotion]);

  useEffect(() => {
    let mounted = true;
    const init = async () => {
      await bootstrap();
      await hydrateActiveSession();

      if (Capacitor.isNativePlatform()) {
        try {
          await StatusBar.setStyle({
            style: settings.theme === 'light' ? Style.Light : Style.Dark,
          });
          await StatusBar.setBackgroundColor({
            color: settings.theme === 'light' ? '#F3F5F7' : '#080A0C',
          });
          await SplashScreen.hide();
        } catch {
          // noop
        }
      }
    };
    if (mounted) void init();
    return () => {
      mounted = false;
    };
  }, [bootstrap, hydrateActiveSession]);

  // Segundo plano: servicio de Android durante el entrenamiento y sincronización al salir y al volver
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const refresh = (force = false) => {
      const { activeWorkout, restTimer } = useWorkoutStore.getState();
      void syncTrainingService(trainingNotice(activeWorkout?.workout ?? null, restTimer), force);
    };
    refresh();
    const unsubscribe = useWorkoutStore.subscribe(() => refresh());
    const listener = CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) refresh(true);
      syncEngine.scheduleAutoSync(0);
    });
    return () => {
      unsubscribe();
      void listener.then((h) => h.remove());
    };
  }, []);

  // Botón físico Atrás de Android
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const listenerPromise = CapApp.addListener('backButton', () => {
      if (closeTopOverlay()) return;
      const popped = popSubView();
      if (popped) return;
      if (activeTab !== 'home') {
        setTab('home');
        return;
      }
      void CapApp.minimizeApp();
    });
    return () => {
      void listenerPromise.then((h) => h.remove());
    };
  }, [popSubView, activeTab, setTab]);

  if (!bootstrapped) {
    return (
      <div className="tg-app-shell items-center justify-center min-h-[100dvh] px-6">
        <div className="flex flex-col items-center gap-4 animate-tg-fade">
          <BrandLogo size={72} showWordmark />
          <div className="h-1 w-28 rounded-full bg-[var(--tg-surface-2)] overflow-hidden mt-2">
            <div className="h-full w-1/2 bg-[var(--tg-accent)] rounded-full animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <MotionConfig reducedMotion={settings.reducedMotion ? 'always' : 'user'}>
      {!profile || !profile.onboardingCompleted ? (
        <OnboardingScreen
          onCompleted={(openHevy) => {
            if (openHevy) {
              pushSubView({ type: 'hevy-import' });
            }
          }}
        />
      ) : (
        <AppRouter />
      )}
    </MotionConfig>
  );
};
