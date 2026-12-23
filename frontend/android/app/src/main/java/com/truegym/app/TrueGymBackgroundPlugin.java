package com.truegym.app;

import android.annotation.SuppressLint;
import android.app.ActivityManager;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;

import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Funcionamiento en segundo plano: sesión de entrenamiento, avisos de descanso y permisos de batería. */
@CapacitorPlugin(name = "TrueGymBackground")
public class TrueGymBackgroundPlugin extends Plugin {

    @PluginMethod
    public void status(PluginCall call) {
        Context c = getContext();
        boolean restricted = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
            && c.getSystemService(ActivityManager.class).isBackgroundRestricted();
        boolean exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S
            || c.getSystemService(AlarmManager.class).canScheduleExactAlarms();
        JSObject out = new JSObject();
        out.put("notifications", NotificationManagerCompat.from(c).areNotificationsEnabled());
        out.put("exactAlarms", exact);
        out.put("restricted", restricted);
        out.put("unrestrictedBattery", c.getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(c.getPackageName()));
        call.resolve(out);
    }

    /** Abre el diálogo del sistema; quien decide es el usuario. */
    @SuppressLint("BatteryLife")
    @PluginMethod
    public void requestUnrestrictedBattery(PluginCall call) {
        open(call, new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, appUri()));
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        open(call, new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, appUri()));
    }

    /** El sonido y la vibración pertenecen al canal, y un canal ya creado no se puede cambiar: uno por combinación. */
    @PluginMethod
    public void restChannel(PluginCall call) {
        boolean sound = Boolean.TRUE.equals(call.getBoolean("sound", true));
        boolean vibration = Boolean.TRUE.equals(call.getBoolean("vibration", true));
        String id = "descanso-" + (sound ? "s" : "") + (vibration ? "v" : "") + "1";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            String how = sound && vibration ? "sonido y vibración" : sound ? "solo sonido" : vibration ? "solo vibración" : "en silencio";
            NotificationChannel channel = new NotificationChannel(id, "Fin del descanso (" + how + ")", NotificationManager.IMPORTANCE_HIGH);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            channel.enableVibration(vibration);
            if (vibration) channel.setVibrationPattern(new long[] { 0, 400, 200, 400 });
            if (!sound) channel.setSound(null, null);
            getContext().getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
        JSObject out = new JSObject();
        out.put("id", id);
        call.resolve(out);
    }

    @PluginMethod
    public void updateTraining(PluginCall call) {
        String title = call.getString("title", "Entrenamiento");
        long startedAt = millis(call, "startedAtMs");
        long restEnd = millis(call, "restEndMs");
        boolean paused = Boolean.TRUE.equals(call.getBoolean("paused", false));
        getActivity().runOnUiThread(() -> {
            try {
                TrainingService.update(getContext(), title, startedAt, restEnd, paused);
                call.resolve();
            } catch (Exception e) {
                call.reject("No se pudo iniciar el segundo plano: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void stopTraining(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            TrainingService.stop(getContext());
            call.resolve();
        });
    }

    private static long millis(PluginCall call, String key) {
        Double value = call.getDouble(key, 0d);
        return value == null ? 0 : value.longValue();
    }

    private Uri appUri() {
        return Uri.fromParts("package", getContext().getPackageName(), null);
    }

    private void open(PluginCall call, Intent intent) {
        try {
            getActivity().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Este teléfono no permite abrir ese ajuste");
        }
    }
}
