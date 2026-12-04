package com.fatureaqui.app;

import android.app.Application;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;

public class FatureAquiApp extends Application {
    public static final String CHANNEL_ID = "fatureaqui_alerts";

    @Override
    public void onCreate() {
        super.onCreate();
        ensureNotificationChannel();
    }

    private void ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager == null) return;

            Uri defaultSoundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            AudioAttributes audioAttributes = new AudioAttributes.Builder()
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                    .build();

            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "Alertas FatureAqui",
                    NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription("Notificações em tempo real de vendas, pagamentos, comunidade e suporte");
            channel.enableLights(true);
            channel.setLightColor(Color.parseColor("#02664D"));
            channel.enableVibration(true);
            channel.setSound(defaultSoundUri, audioAttributes);

            manager.createNotificationChannel(channel);
        }
    }
}
