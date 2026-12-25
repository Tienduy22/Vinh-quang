package com.vinhquang.rescuetracker;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.webkit.CookieManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class ShiftLocationService extends Service implements LocationListener {
    private static final String CHANNEL = "rescue_shift_location";
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private LocationManager locationManager;
    private volatile Location latest;
    private volatile boolean requestInFlight;
    private long lastSent;

    @Override public void onCreate() {
        super.onCreate();
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(CHANNEL, "GPS ca cứu hộ", NotificationManager.IMPORTANCE_LOW));
        Notification notification = new Notification.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentTitle("Vinh Quang Cứu hộ")
            .setContentText("Đang chia sẻ vị trí trong ca làm")
            .setOngoing(true).build();
        if (Build.VERSION.SDK_INT >= 29) startForeground(1, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
        else startForeground(1, notification);
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) { stopSelf(); return; }
        locationManager = getSystemService(LocationManager.class);
        try {
            locationManager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 10000, 0, this, Looper.getMainLooper());
            locationManager.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 15000, 0, this, Looper.getMainLooper());
        } catch (SecurityException | IllegalArgumentException e) { stopSelf(); return; }
        handler.post(poll);
    }

    private final Runnable poll = new Runnable() {
        @Override public void run() {
            Location position = latest;
            String cookie = CookieManager.getInstance().getCookie(BuildConfig.BASE_URL);
            if (!requestInFlight && cookie != null && !cookie.isEmpty()) {
                requestInFlight = true;
                network.execute(() -> {
                    try { sync(position, cookie); } catch (Exception ignored) { /* Retry on the next location update. */ }
                    finally { requestInFlight = false; }
                });
            }
            handler.postDelayed(this, 15000);
        }
    };

    private void sync(Location position, String cookie) throws Exception {
        JSONObject data = call("GET", "/api/staff/rescue/my-team", null, cookie);
        JSONArray teams = data.getJSONArray("items");
        String teamId = null;
        for (int i = 0; i < teams.length(); i++) {
            JSONObject team = teams.getJSONObject(i);
            String state = team.optString("shift_state");
            if (team.optBoolean("can_publish") && ("garage".equals(state) || "returning".equals(state))) {
                teamId = team.getString("id"); break;
            }
        }
        if (teamId == null) { handler.post(this::stopSelf); return; }
        if (position == null || !position.hasAccuracy() || position.getAccuracy() > 100 || position.getTime() <= lastSent) return;
        if (System.currentTimeMillis() - position.getTime() > 120000) return;
        JSONObject body = new JSONObject();
        body.put("teamId", teamId);
        body.put("latitude", position.getLatitude());
        body.put("longitude", position.getLongitude());
        body.put("accuracy", position.getAccuracy());
        body.put("recordedAt", position.getTime());
        call("POST", "/api/staff/rescue/my-team/location", body, cookie);
        try {
            JSONArray tasks = call("GET", "/api/staff/rescue/my-tasks", null, cookie).getJSONArray("items");
            for (int i = 0; i < tasks.length(); i++) {
                JSONObject task = tasks.getJSONObject(i);
                if (!"active".equals(task.optString("assignment_status"))) continue;
                String assignmentId = task.getString("assignment_id");
                JSONObject detail = call("GET", "/api/staff/rescue/my-tasks/" + assignmentId, null, cookie);
                if (detail.getJSONObject("assignment").isNull("gps_paused_at"))
                    call("POST", "/api/staff/rescue/my-tasks/" + assignmentId + "/location", body, cookie);
                break;
            }
        } catch (Exception ignored) { /* Team position remains usable if task GPS is unavailable. */ }
        lastSent = position.getTime();
    }

    private JSONObject call(String method, String path, JSONObject body, String cookie) throws Exception {
        HttpURLConnection connection = (HttpURLConnection)new URL(BuildConfig.BASE_URL + path).openConnection();
        connection.setRequestMethod(method);
        connection.setConnectTimeout(6000);
        connection.setReadTimeout(6000);
        connection.setRequestProperty("Cookie", cookie);
        connection.setRequestProperty("Origin", BuildConfig.BASE_URL);
        connection.setRequestProperty("x-vq-rescue", "1");
        if (body != null) {
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json");
            try (OutputStream out = connection.getOutputStream()) { out.write(body.toString().getBytes(StandardCharsets.UTF_8)); }
        }
        try (InputStream in = connection.getResponseCode() < 400 ? connection.getInputStream() : connection.getErrorStream()) {
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[4096];
            int size;
            while ((size = in.read(chunk)) != -1) buffer.write(chunk, 0, size);
            String response = new String(buffer.toByteArray(), StandardCharsets.UTF_8);
            if (connection.getResponseCode() >= 400) throw new IllegalStateException(response);
            return new JSONObject(response);
        } finally { connection.disconnect(); }
    }

    @Override public void onLocationChanged(Location location) {
        if (latest == null || location.getTime() > latest.getTime()) latest = location;
    }
    @Override public IBinder onBind(Intent intent) { return null; }
    @Override public void onDestroy() {
        handler.removeCallbacks(poll);
        if (locationManager != null) locationManager.removeUpdates(this);
        network.shutdownNow();
        super.onDestroy();
    }
}
