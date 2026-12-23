import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { TrueGymBackground } from '@/services/background';

const REST_NOTIFICATION_ID = 41001;

export async function ensureNotificationPermission(): Promise<boolean> {
  try {
    if (Capacitor.isNativePlatform()) {
      const current = await LocalNotifications.checkPermissions();
      if (current.display === 'granted') return true;
      const requested = await LocalNotifications.requestPermissions();
      return requested.display === 'granted';
    }
    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'granted') return true;
      if (Notification.permission === 'denied') return false;
      const res = await Notification.requestPermission();
      return res === 'granted';
    }
    return false;
  } catch {
    return false;
  }
}

export async function scheduleRestEndNotification(
  targetEndMs: number,
  exerciseName: string,
  alert: { sound: boolean; vibration: boolean } = { sound: true, vibration: true },
): Promise<void> {
  try {
    if (!Capacitor.isNativePlatform()) return;
    const granted = await ensureNotificationPermission();
    if (!granted) return;

    await LocalNotifications.cancel({ notifications: [{ id: REST_NOTIFICATION_ID }] });
    if (targetEndMs <= Date.now()) return;
    const channel = await TrueGymBackground.restChannel(alert).catch(() => null);

    await LocalNotifications.schedule({
      notifications: [
        {
          id: REST_NOTIFICATION_ID,
          ...(channel ? { channelId: channel.id } : {}),
          title: 'Descanso completado · TRUE Gym',
          body: `Listo para la siguiente serie de ${exerciseName}.`,
          schedule: { at: new Date(targetEndMs), allowWhileIdle: true },
          smallIcon: 'ic_stat_truegym',
          iconColor: '#C2FF47',
        },
      ],
    });
  } catch {
    // noop en entornos sin permisos o web
  }
}

export async function cancelRestEndNotification(): Promise<void> {
  try {
    if (!Capacitor.isNativePlatform()) return;
    await LocalNotifications.cancel({ notifications: [{ id: REST_NOTIFICATION_ID }] });
  } catch {
    // noop
  }
}

/**
 * Señal acústica breve generada localmente con Web Audio API (100% offline).
 */
export function playRestCompleteBeep(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [880, 1174.66];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, ctx.currentTime + i * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + i * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.14 + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.14);
      osc.stop(ctx.currentTime + i * 0.14 + 0.16);
    });
  } catch {
    // ignorar si el navegador bloquea audio sin gesto previo
  }
}
