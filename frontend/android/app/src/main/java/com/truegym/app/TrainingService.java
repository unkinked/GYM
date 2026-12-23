package com.truegym.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;

/**
 * Mantiene viva la app mientras hay un entrenamiento abierto y muestra el descanso o el tiempo de sesión en una
 * notificación fija. No suena ni guarda datos: el aviso de fin de descanso es una alarma exacta aparte.
 */
public class TrainingService extends Service {
    private static final int NOTIFICATION_ID = 41002;
    private static final String CHANNEL_ID = "entrenamiento";

    private static TrainingService running;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable restOver = () -> {
        restEndMs = 0;
        show();
    };

    private String title = "Entrenamiento";
    private long startedAtMs;
    private long restEndMs;
    private boolean paused;

    /** Solo puede arrancar con la app en pantalla (regla de Android 12+); actualizarlo se puede siempre. */
    static void update(Context context, String title, long startedAtMs, long restEndMs, boolean paused) {
        if (running != null) {
            running.apply(title, startedAtMs, restEndMs, paused);
            return;
        }
        ContextCompat.startForegroundService(context, new Intent(context, TrainingService.class)
            .putExtra("title", title)
            .putExtra("startedAtMs", startedAtMs)
            .putExtra("restEndMs", restEndMs)
            .putExtra("paused", paused));
    }

    static void stop(Context context) {
        context.stopService(new Intent(context, TrainingService.class));
    }

    @Override
    public void onCreate() {
        super.onCreate();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Entrenamiento en curso", NotificationManager.IMPORTANCE_LOW);
            channel.setShowBadge(false);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        running = this;
        ServiceCompat.startForeground(this, NOTIFICATION_ID, build(),
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE ? ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE : 0);
        if (intent != null) {
            apply(intent.getStringExtra("title"), intent.getLongExtra("startedAtMs", 0),
                intent.getLongExtra("restEndMs", 0), intent.getBooleanExtra("paused", false));
        }
        return START_NOT_STICKY;
    }

    private void apply(String title, long startedAtMs, long restEndMs, boolean paused) {
        this.title = title;
        this.startedAtMs = startedAtMs;
        this.restEndMs = restEndMs;
        this.paused = paused;
        handler.removeCallbacks(restOver);
        long left = restEndMs - System.currentTimeMillis();
        if (left > 0) handler.postDelayed(restOver, left);
        show();
    }

    private void show() {
        getSystemService(NotificationManager.class).notify(NOTIFICATION_ID, build());
    }

    private Notification build() {
        boolean resting = !paused && restEndMs > System.currentTimeMillis();
        Intent open = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_truegym)
            .setColor(0xFFC2FF47)
            .setContentTitle(title)
            .setContentText(paused ? "En pausa" : resting ? "Descansando" : "Entrenamiento en curso")
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setContentIntent(PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        long base = resting ? restEndMs : startedAtMs;
        if (!paused && base > 0) {
            builder.setShowWhen(true).setWhen(base).setUsesChronometer(true).setChronometerCountDown(resting);
        } else {
            builder.setShowWhen(false);
        }
        return builder.build();
    }

    /** El usuario cerró la app desde recientes: la notificación fija ya no tiene quien la actualice. */
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        stopSelf();
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(restOver);
        if (running == this) running = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
