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
import android.widget.FrameLayout;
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
    private LinearLayout rootCard;

    // Compact row
    private LinearLayout compactRow;
    private TextView txtCompactTitle;
    private TextView txtCompactArtist;
    private TextView btnCompactPlay;

    // Expanded mini-player section
    private LinearLayout expandedBox;
    private TextView txtExpTitle;
    private TextView txtExpArtist;
    private TextView txtExpTime;
    private View progressFill;
    private TextView btnExpPlay;

    private String currentTitle = "SeedWave";
    private String currentArtist = "Нажми, чтобы открыть";
    private String currentTimeLabel = "0:00 / 0:00";
    private int currentProgressPct = 0;
    private boolean currentPlaying = false;
    private boolean isExpanded = false;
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
                "SeedWave Мини-плеер",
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

    private GradientDrawable roundedBg(String hexColor, int radiusDp, String strokeHex) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(Color.parseColor(hexColor));
        d.setCornerRadius(dp(radiusDp));
        if (strokeHex != null) {
            d.setStroke(dp(1), Color.parseColor(strokeHex));
        }
        return d;
    }

    private TextView makeRoundBtn(String label, int sizeDp, String bgHex, String textHex, float sp, View.OnClickListener click) {
        TextView btn = new TextView(this);
        btn.setText(label);
        btn.setTextColor(Color.parseColor(textHex));
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        btn.setTypeface(Typeface.DEFAULT_BOLD);
        btn.setGravity(Gravity.CENTER);
        btn.setBackground(roundedBg(bgHex, sizeDp / 2, null));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(sizeDp), dp(sizeDp));
        lp.setMargins(dp(3), 0, dp(3), 0);
        btn.setLayoutParams(lp);
        btn.setOnClickListener(click);
        return btn;
    }

    private void ensureViewCreated() {
        if (rootCard != null) return;

        rootCard = new LinearLayout(this);
        rootCard.setOrientation(LinearLayout.VERTICAL);
        rootCard.setBackground(roundedBg("#F5121016", 24, "#CCFF4D1A"));
        if (Build.VERSION.SDK_INT >= 21) rootCard.setElevation(dp(14));

        // ===== COMPACT PILL ROW =====
        compactRow = new LinearLayout(this);
        compactRow.setOrientation(LinearLayout.HORIZONTAL);
        compactRow.setGravity(Gravity.CENTER_VERTICAL);
        compactRow.setPadding(dp(10), dp(8), dp(8), dp(8));

        // Orange circular music badge (drag handle + tap to expand)
        TextView badge = new TextView(this);
        badge.setText("SW");
        badge.setTextColor(Color.WHITE);
        badge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        badge.setTypeface(Typeface.DEFAULT_BOLD);
        badge.setGravity(Gravity.CENTER);
        badge.setBackground(roundedBg("#FF4D1A", 16, null));
        LinearLayout.LayoutParams badgeLp = new LinearLayout.LayoutParams(dp(32), dp(32));
        badgeLp.setMargins(0, 0, dp(9), 0);
        badge.setLayoutParams(badgeLp);
        compactRow.addView(badge);

        // Track title + artist (tap to expand into mini-player!)
        LinearLayout infoCol = new LinearLayout(this);
        infoCol.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams infoLp = new LinearLayout.LayoutParams(dp(122), LinearLayout.LayoutParams.WRAP_CONTENT);
        infoLp.setMargins(0, 0, dp(6), 0);
        infoCol.setLayoutParams(infoLp);

        txtCompactTitle = new TextView(this);
        txtCompactTitle.setTextColor(Color.WHITE);
        txtCompactTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        txtCompactTitle.setTypeface(Typeface.DEFAULT_BOLD);
        txtCompactTitle.setSingleLine(true);
        txtCompactTitle.setEllipsize(TextUtils.TruncateAt.END);

        txtCompactArtist = new TextView(this);
        txtCompactArtist.setTextColor(Color.parseColor("#A1A1AA"));
        txtCompactArtist.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
        txtCompactArtist.setSingleLine(true);
        txtCompactArtist.setEllipsize(TextUtils.TruncateAt.END);

        infoCol.addView(txtCompactTitle);
        infoCol.addView(txtCompactArtist);
        infoCol.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { toggleExpanded(); }
        });
        compactRow.addView(infoCol);

        // Compact controls: Prev, Play/Pause, Next, Close
        compactRow.addView(makeRoundBtn("<<", 30, "#242129", "#FFFFFF", 10.5f, new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("prev"); }
        }));

        btnCompactPlay = makeRoundBtn(">", 32, "#FF4D1A", "#FFFFFF", 12f, new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("toggle"); }
        });
        compactRow.addView(btnCompactPlay);

        compactRow.addView(makeRoundBtn(">>", 30, "#242129", "#FFFFFF", 10.5f, new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("next"); }
        }));

        compactRow.addView(makeRoundBtn("X", 26, "#1C1A20", "#9CA3AF", 10f, new View.OnClickListener() {
            @Override public void onClick(View v) { hideOverlay(); }
        }));

        rootCard.addView(compactRow);

        // ===== EXPANDED MINI-PLAYER CARD =====
        expandedBox = new LinearLayout(this);
        expandedBox.setOrientation(LinearLayout.VERTICAL);
        expandedBox.setPadding(dp(16), dp(14), dp(16), dp(14));
        expandedBox.setVisibility(View.GONE);
        LinearLayout.LayoutParams expLp = new LinearLayout.LayoutParams(dp(304), LinearLayout.LayoutParams.WRAP_CONTENT);
        expandedBox.setLayoutParams(expLp);

        // Top row: Brand + Collapse + Close
        LinearLayout topRow = new LinearLayout(this);
        topRow.setOrientation(LinearLayout.HORIZONTAL);
        topRow.setGravity(Gravity.CENTER_VERTICAL);

        TextView brand = new TextView(this);
        brand.setText("SeedWave Мини-плеер");
        brand.setTextColor(Color.parseColor("#FF7A45"));
        brand.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        brand.setTypeface(Typeface.DEFAULT_BOLD);
        LinearLayout.LayoutParams brandLp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        brand.setLayoutParams(brandLp);
        topRow.addView(brand);

        TextView btnCollapse = new TextView(this);
        btnCollapse.setText("Свернуть");
        btnCollapse.setTextColor(Color.parseColor("#A1A1AA"));
        btnCollapse.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
        btnCollapse.setPadding(dp(8), dp(4), dp(8), dp(4));
        btnCollapse.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { toggleExpanded(); }
        });
        topRow.addView(btnCollapse);

        topRow.addView(makeRoundBtn("X", 26, "#242129", "#A1A1AA", 10f, new View.OnClickListener() {
            @Override public void onClick(View v) { hideOverlay(); }
        }));
        expandedBox.addView(topRow);

        // Track title & artist
        txtExpTitle = new TextView(this);
        txtExpTitle.setTextColor(Color.WHITE);
        txtExpTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f);
        txtExpTitle.setTypeface(Typeface.DEFAULT_BOLD);
        txtExpTitle.setSingleLine(true);
        txtExpTitle.setEllipsize(TextUtils.TruncateAt.END);
        txtExpTitle.setPadding(0, dp(10), 0, dp(2));
        expandedBox.addView(txtExpTitle);

        txtExpArtist = new TextView(this);
        txtExpArtist.setTextColor(Color.parseColor("#A1A1AA"));
        txtExpArtist.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        txtExpArtist.setSingleLine(true);
        txtExpArtist.setEllipsize(TextUtils.TruncateAt.END);
        expandedBox.addView(txtExpArtist);

        // Progress bar
        FrameLayout progTrack = new FrameLayout(this);
        progTrack.setBackground(roundedBg("#2A2630", 4, null));
        LinearLayout.LayoutParams ptLp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(5));
        ptLp.setMargins(0, dp(12), 0, dp(4));
        progTrack.setLayoutParams(ptLp);

        progressFill = new View(this);
        progressFill.setBackground(roundedBg("#FF4D1A", 4, null));
        progTrack.addView(progressFill, new FrameLayout.LayoutParams(dp(1), FrameLayout.LayoutParams.MATCH_PARENT));
        expandedBox.addView(progTrack);

        txtExpTime = new TextView(this);
        txtExpTime.setTextColor(Color.parseColor("#8A8A96"));
        txtExpTime.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
        txtExpTime.setGravity(Gravity.END);
        expandedBox.addView(txtExpTime);

        // Big playback controls row
        LinearLayout ctrlRow = new LinearLayout(this);
        ctrlRow.setOrientation(LinearLayout.HORIZONTAL);
        ctrlRow.setGravity(Gravity.CENTER);
        ctrlRow.setPadding(0, dp(8), 0, dp(10));

        ctrlRow.addView(makeRoundBtn("<<", 42, "#242129", "#FFFFFF", 13f, new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("prev"); }
        }));

        btnExpPlay = makeRoundBtn(">", 48, "#FF4D1A", "#FFFFFF", 16f, new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("toggle"); }
        });
        LinearLayout.LayoutParams playLp = (LinearLayout.LayoutParams) btnExpPlay.getLayoutParams();
        playLp.setMargins(dp(14), 0, dp(14), 0);
        btnExpPlay.setLayoutParams(playLp);
        ctrlRow.addView(btnExpPlay);

        ctrlRow.addView(makeRoundBtn(">>", 42, "#242129", "#FFFFFF", 13f, new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("next"); }
        }));
        expandedBox.addView(ctrlRow);

        // Open App button
        TextView btnOpen = new TextView(this);
        btnOpen.setText("Открыть приложение");
        btnOpen.setTextColor(Color.WHITE);
        btnOpen.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        btnOpen.setTypeface(Typeface.DEFAULT_BOLD);
        btnOpen.setGravity(Gravity.CENTER);
        btnOpen.setPadding(dp(12), dp(9), dp(12), dp(9));
        btnOpen.setBackground(roundedBg("#26222C", 12, "#3F3A47"));
        btnOpen.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { openMainApp(); }
        });
        expandedBox.addView(btnOpen);

        rootCard.addView(expandedBox);

        // Drag handler on badge & topRow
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
                            if (isAdded) wm.updateViewLayout(rootCard, params);
                            return true;
                        }
                        return false;
                    case MotionEvent.ACTION_UP:
                        if (!moved) toggleExpanded();
                        return moved;
                }
                return false;
            }
        };
        badge.setOnTouchListener(dragListener);
        brand.setOnTouchListener(dragListener);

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

    private void toggleExpanded() {
        isExpanded = !isExpanded;
        if (compactRow != null) compactRow.setVisibility(isExpanded ? View.GONE : View.VISIBLE);
        if (expandedBox != null) expandedBox.setVisibility(isExpanded ? View.VISIBLE : View.GONE);
        updateUiText();
        if (isAdded && wm != null && rootCard != null) {
            try {
                wm.updateViewLayout(rootCard, params);
            } catch (Exception ignored) {
            }
        }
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
        ensureViewCreated();
        updateUiText();
        if (!isAdded && wm != null && rootCard != null) {
            try {
                wm.addView(rootCard, params);
                isAdded = true;
            } catch (Exception ignored) {
            }
        }
    }

    private void hideOverlay() {
        isExpanded = false;
        if (compactRow != null) compactRow.setVisibility(View.VISIBLE);
        if (expandedBox != null) expandedBox.setVisibility(View.GONE);
        if (isAdded && wm != null && rootCard != null) {
            try {
                wm.removeView(rootCard);
            } catch (Exception ignored) {
            }
            isAdded = false;
        }
    }

    private void updateUiText() {
        String playIcon = currentPlaying ? "II" : ">";
        if (txtCompactTitle != null) txtCompactTitle.setText(currentTitle);
        if (txtCompactArtist != null) txtCompactArtist.setText(currentArtist);
        if (btnCompactPlay != null) btnCompactPlay.setText(playIcon);

        if (txtExpTitle != null) txtExpTitle.setText(currentTitle);
        if (txtExpArtist != null) txtExpArtist.setText(currentArtist);
        if (txtExpTime != null) txtExpTime.setText(currentTimeLabel);
        if (btnExpPlay != null) btnExpPlay.setText(playIcon);
        if (progressFill != null) {
            int maxW = dp(272);
            int w = Math.max(dp(2), (maxW * Math.max(0, Math.min(100, currentProgressPct))) / 100);
            FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) progressFill.getLayoutParams();
            lp.width = w;
            progressFill.setLayoutParams(lp);
        }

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
            if (intent.hasExtra("progressPct")) currentProgressPct = intent.getIntExtra("progressPct", 0);
            if (intent.hasExtra("timeLabel")) currentTimeLabel = intent.getStringExtra("timeLabel");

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
