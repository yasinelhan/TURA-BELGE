// Tura Belge — Android: ders kaydı sürerken ön plan hizmeti
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Ekran kapanınca ya da başka uygulamaya geçilince Android, mikrofonu kullanan uygulamayı durdurabilir.
// Kayıt sürerken bildirim alanında "Ders kaydı sürüyor" bildirimi gösteren bir ön plan hizmeti çalışır;
// böylece kayıt arka planda da kesilmeden devam eder. Kayıt bitince hizmet kapanır.
package com.nahle.turabelge;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

import androidx.core.app.NotificationCompat;

public class KayitServisi extends Service {
    static final String KANAL = "ders-kaydi";
    static final int BILDIRIM = 4107;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String baslik = intent != null ? intent.getStringExtra("baslik") : null;
        String metin = intent != null ? intent.getStringExtra("metin") : null;
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm != null && nm.getNotificationChannel(KANAL) == null) {
            String ad = intent != null && intent.getStringExtra("kanal") != null ? intent.getStringExtra("kanal") : "Ders kaydı";
            NotificationChannel ch = new NotificationChannel(KANAL, ad, NotificationManager.IMPORTANCE_LOW);
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
        // Bildirime dokununca uygulama açık olduğu yerden öne gelir
        Intent ac = new Intent(this, MainActivity.class);
        ac.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        PendingIntent pi = PendingIntent.getActivity(this, 0, ac, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new NotificationCompat.Builder(this, KANAL)
            .setSmallIcon(R.drawable.ic_stat_kayit)
            .setContentTitle(baslik != null ? baslik : "Ders kaydı sürüyor")
            .setContentText(metin != null ? metin : "Kayıt arka planda da devam eder.")
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(true)
            .setUsesChronometer(true)
            .setContentIntent(pi)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build();
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(BILDIRIM, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
            else startForeground(BILDIRIM, n);
        } catch (Exception e) {
            // Ör. Android 14'te mikrofon izni yoksa ya da uygulama arka plandayken başlatıldıysa: kayıt yine sürer,
            // yalnızca arka plan koruması olmaz
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    /** Uygulama son kullanılanlardan kaydırılıp kapatılırsa hizmet de kapanır */
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        stopForeground(true);
        stopSelf();
        super.onTaskRemoved(rootIntent);
    }
}
