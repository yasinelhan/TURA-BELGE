// Tura Belge — Android: ders kaydı için ön plan hizmetini başlatır / durdurur
// SPDX-License-Identifier: AGPL-3.0-or-later
package com.nahle.turabelge;

import android.content.Intent;
import android.os.Build;

import androidx.core.content.ContextCompat;

import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(
    name = "TuraKayit",
    permissions = { @Permission(alias = "bildirim", strings = { "android.permission.POST_NOTIFICATIONS" }) }
)
public class TuraKayitPlugin extends Plugin {

    /** Kayıt başladı: bildirimi göster, hizmeti başlat (Android 13+ bildirim izni bir kez sorulur) */
    @PluginMethod
    public void baslat(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33) {
            PermissionState st = getPermissionState("bildirim");
            if (st == PermissionState.PROMPT || st == PermissionState.PROMPT_WITH_RATIONALE) {
                requestPermissionForAlias("bildirim", call, "izinSonrasi");
                return;
            }
        }
        hizmetiBaslat(call);
    }

    @PermissionCallback
    private void izinSonrasi(PluginCall call) {
        // İzin verilmese de hizmet çalışır (bildirim görünmez ama kayıt arka planda sürer)
        hizmetiBaslat(call);
    }

    private void hizmetiBaslat(PluginCall call) {
        Intent i = new Intent(getContext(), KayitServisi.class);
        i.putExtra("baslik", call.getString("baslik"));
        i.putExtra("metin", call.getString("metin"));
        i.putExtra("kanal", call.getString("kanal"));
        try {
            ContextCompat.startForegroundService(getContext(), i);
            call.resolve();
        } catch (Exception e) {
            call.reject("Arka plan kaydı başlatılamadı: " + e.getMessage(), "KAYIT", e);
        }
    }

    /** Kayıt bitti ya da iptal edildi */
    @PluginMethod
    public void durdur(PluginCall call) {
        getContext().stopService(new Intent(getContext(), KayitServisi.class));
        call.resolve();
    }
}
