package com.seedwave.music;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.IBinder;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;

public class IslandService extends Service {
    public static final String ACTION_SHOW = "com.seedwave.music.ISLAND_SHOW";
    public static final String ACTION_HIDE = "com.seedwave.music.ISLAND_HIDE";
    public static final String ACTION_UPDATE = "com.seedwave.music.ISLAND_UPDATE";
    public static final String ACTION_STOP = "com.seedwave.music.ISLAND_STOP";

    private static final String CHANNEL_ID = "seedwave_island_channel";
    private static final int NOTIF_ID = 1007;

    private WindowManager wm;
    private WindowManager.LayoutParams params;
    private LinearLayout pillView;
    private TextView txtTitle;
    private TextView txtArtist;
    private TextView btnPlay;

    private String currentTitle = "SeedWave";
    private String currentArtist = "Нажми, чтобы открыть";
    private boolean currentPlaying = false;
    private boolean isAdded = false;

    @Override
    public void onCreate() {
        super.onCreate();
        wm = (WindowManager) getSystemService(WINDOW_SERVICE);
        createNotificationChannel();
        startForeground(NOTIF_ID, buildNotification());
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID,
                "SeedWave Фоновый плеер",
                NotificationManager.IMPORTANCE_LOW
            );
            ch.setShowBadge(false);
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) nm.createNotificationChannel(ch);
        }
    }

    private Notification buildNotification() {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getActivity(this, 0, openIntent, flags);

        Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);
        return b.setContentTitle(currentTitle)
            .setContentText(currentArtist)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentIntent(pi)
            .setOngoing(true)
            .build();
    }

    private int dp(int v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    private void ensurePillCreated() {
        if (pillView != null) return;

        pillView = new LinearLayout(this);
        pillView.setOrientation(LinearLayout.HORIZONTAL);
        pillView.setGravity(Gravity.CENTER_VERTICAL);
        pillView.setPadding(dp(12), dp(8), dp(10), dp(8));

        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor("#EE121015"));
        bg.setCornerRadius(dp(26));
        bg.setStroke(dp(1), Color.parseColor("#FF4D1A"));
        pillView.setBackground(bg);
        if (Build.VERSION.SDK_INT >= 21) pillView.setElevation(dp(12));

        // Fire dot / app icon indicator
        TextView dot = new TextView(this);
        dot.setText("🌊");
        dot.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        dot.setPadding(0, 0, dp(8), 0);
        pillView.addView(dot);

        // Track info container (tap opens app!)
        LinearLayout infoCol = new LinearLayout(this);
        infoCol.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams infoLp = new LinearLayout.LayoutParams(dp(130), LinearLayout.LayoutParams.WRAP_CONTENT);
        infoCol.setLayoutParams(infoLp);

        txtTitle = new TextView(this);
        txtTitle.setTextColor(Color.WHITE);
        txtTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        txtTitle.setTypeface(Typeface.DEFAULT_BOLD);
        txtTitle.setSingleLine(true);
        txtTitle.setEllipsize(TextUtils.TruncateAt.END);
        txtTitle.setText(currentTitle);

        txtArtist = new TextView(this);
        txtArtist.setTextColor(Color.parseColor("#A1A1AA"));
        txtArtist.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
        txtArtist.setSingleLine(true);
        txtArtist.setEllipsize(TextUtils.TruncateAt.END);
        txtArtist.setText(currentArtist);

        infoCol.addView(txtTitle);
        infoCol.addView(txtArtist);
        infoCol.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                openMainApp();
            }
        });
        pillView.addView(infoCol);

        // Controls: Prev, Play/Pause, Next, Close
        pillView.addView(makeCtrlBtn("⏮", new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("prev"); }
        }));

        btnPlay = makeCtrlBtn(currentPlaying ? "⏸" : "▶", new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("toggle"); }
        });
        pillView.addView(btnPlay);

        pillView.addView(makeCtrlBtn("⏭", new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("next"); }
        }));

        TextView btnClose = makeCtrlBtn("✕", new View.OnClickListener() {
            @Override public void onClick(View v) { hideOverlay(); }
        });
        btnClose.setTextColor(Color.parseColor("#9CA3AF"));
        btnClose.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        pillView.addView(btnClose);

        // Drag support so user can reposition the Dynamic Island anywhere on screen
        View.OnTouchListener dragListener = new View.OnTouchListener() {
            private int startX, startY;
            private float touchX, touchY;
            private boolean moved;

            @Override
            public boolean onTouch(View v, MotionEvent ev) {
                if (params == null) return false;
                switch (ev.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        startX = params.x;
                        startY = params.y;
                        touchX = ev.getRawX();
                        touchY = ev.getRawY();
                        moved = false;
                        return false;
                    case MotionEvent.ACTION_MOVE:
                        int dx = (int) (ev.getRawX() - touchX);
                        int dy = (int) (ev.getRawY() - touchY);
                        if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
                            moved = true;
                            params.x = startX + dx;
                            params.y = startY + dy;
                            if (isAdded) wm.updateViewLayout(pillView, params);
                            return true;
                        }
                        return false;
                    case MotionEvent.ACTION_UP:
                        if (!moved) openMainApp();
                        return moved;
                }
                return false;
            }
        };
        dot.setOnTouchListener(dragListener);

        int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            : WindowManager.LayoutParams.TYPE_PHONE;

        params = new WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        );
        params.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
        params.x = 0;
        params.y = dp(38);
    }

    private TextView makeCtrlBtn(String label, View.OnClickListener click) {
        TextView btn = new TextView(this);
        btn.setText(label);
        btn.setTextColor(Color.WHITE);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        btn.setGravity(Gravity.CENTER);
        btn.setPadding(dp(8), dp(4), dp(8), dp(4));
        btn.setOnClickListener(click);
        return btn;
    }

    private void openMainApp() {
        Intent i = new Intent(this, MainActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        startActivity(i);
        hideOverlay();
    }

    private void showOverlay() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            return;
        }
        ensurePillCreated();
        updateUiText();
        if (!isAdded && wm != null && pillView != null) {
            try {
                wm.addView(pillView, params);
                isAdded = true;
            } catch (Exception ignored) {
            }
        }
    }

    private void hideOverlay() {
        if (isAdded && wm != null && pillView != null) {
            try {
                wm.removeView(pillView);
            } catch (Exception ignored) {
            }
            isAdded = false;
        }
    }

    private void updateUiText() {
        if (txtTitle != null) txtTitle.setText(currentTitle);
        if (txtArtist != null) txtArtist.setText(currentArtist);
        if (btnPlay != null) btnPlay.setText(currentPlaying ? "⏸" : "▶");
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm != null) nm.notify(NOTIF_ID, buildNotification());
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null) {
            String act = intent.getAction();
            if (intent.hasExtra("title")) currentTitle = intent.getStringExtra("title");
            if (intent.hasExtra("artist")) currentArtist = intent.getStringExtra("artist");
            if (intent.hasExtra("playing")) currentPlaying = intent.getBooleanExtra("playing", false);

            if (ACTION_SHOW.equals(act)) {
                showOverlay();
            } else if (ACTION_HIDE.equals(act)) {
                hideOverlay();
            } else if (ACTION_UPDATE.equals(act)) {
                updateUiText();
            } else if (ACTION_STOP.equals(act)) {
                hideOverlay();
                stopForeground(true);
                stopSelf();
            }
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        hideOverlay();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
