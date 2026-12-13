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
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.GestureDetector;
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
    private static final int STATE_DOT = 0;      // Tiny circle tucked at front camera
    private static final int STATE_PILL = 1;     // Compact Dynamic Island pill
    private static final int STATE_EXPANDED = 2; // Full Mini-Player card

    private static final long AUTO_HIDE_PILL_MS = 4000;
    private static final long AUTO_HIDE_EXPANDED_MS = 9000;

    private WindowManager wm;
    private WindowManager.LayoutParams params;
    private Handler handler;
    private GestureDetector gestureDetector;

    private LinearLayout rootCard;

    // State 0: Tiny camera dot
    private FrameLayout dotBox;
    private TextView dotInner;

    // State 1: Compact pill
    private LinearLayout pillRow;
    private TextView txtPillTitle;
    private TextView txtPillArtist;
    private TextView btnPillPlay;

    // State 2: Expanded Mini-Player
    private LinearLayout expandedBox;
    private TextView txtExpTitle;
    private TextView txtExpArtist;
    private TextView txtExpTime;
    private View progressFill;
    private TextView btnExpPlay;
    private TextView btnExpLike;
    private TextView btnExpDislike;

    private String currentTitle = "SeedWave";
    private String currentArtist = "Музыка";
    private String currentTimeLabel = "0:00 / 0:00";
    private int currentProgressPct = 0;
    private boolean currentPlaying = false;
    private boolean currentLiked = false;

    private int islandState = STATE_PILL;
    private boolean isAdded = false;

    private final Runnable autoCollapseRunnable = new Runnable() {
        @Override
        public void run() {
            if (isAdded && islandState != STATE_DOT) {
                setIslandState(STATE_DOT);
            }
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        wm = (WindowManager) getSystemService(WINDOW_SERVICE);
        handler = new Handler(Looper.getMainLooper());
        createNotificationChannel();
        startForeground(NOTIF_ID, buildNotification());
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID,
                "SeedWave Остров",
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

    private GradientDrawable roundedBg(String hexColor, int radiusDp, String strokeHex, int strokeDp) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(Color.parseColor(hexColor));
        d.setCornerRadius(dp(radiusDp));
        if (strokeHex != null && strokeDp > 0) {
            d.setStroke(dp(strokeDp), Color.parseColor(strokeHex));
        }
        return d;
    }

    private TextView makeRoundBtn(String label, int sizeDp, String bgHex, String textHex, float sp, final View.OnClickListener click) {
        TextView btn = new TextView(this);
        btn.setText(label);
        btn.setTextColor(Color.parseColor(textHex));
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        btn.setTypeface(Typeface.DEFAULT_BOLD);
        btn.setGravity(Gravity.CENTER);
        btn.setBackground(roundedBg(bgHex, sizeDp / 2, null, 0));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(sizeDp), dp(sizeDp));
        lp.setMargins(dp(3), 0, dp(3), 0);
        btn.setLayoutParams(lp);
        btn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                scheduleAutoCollapse();
                click.onClick(v);
            }
        });
        return btn;
    }

    private TextView makePillAction(String label, String bgHex, String strokeHex, String textHex, final View.OnClickListener click) {
        TextView btn = new TextView(this);
        btn.setText(label);
        btn.setTextColor(Color.parseColor(textHex));
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        btn.setTypeface(Typeface.DEFAULT_BOLD);
        btn.setGravity(Gravity.CENTER);
        btn.setPadding(dp(10), dp(8), dp(10), dp(8));
        btn.setBackground(roundedBg(bgHex, 12, strokeHex, 1));
        btn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                scheduleAutoCollapse();
                click.onClick(v);
            }
        });
        return btn;
    }

    private void ensureViewCreated() {
        if (rootCard != null) return;

        gestureDetector = new GestureDetector(this, new GestureDetector.SimpleOnGestureListener() {
            @Override
            public boolean onDown(MotionEvent e) {
                scheduleAutoCollapse();
                return true;
            }

            @Override
            public boolean onSingleTapConfirmed(MotionEvent e) {
                // Single tap opens the SeedWave app immediately!
                openMainApp();
                return true;
            }

            @Override
            public boolean onDoubleTap(MotionEvent e) {
                // Double tap opens/closes the full Mini-Player!
                if (islandState == STATE_EXPANDED) {
                    setIslandState(STATE_PILL);
                } else {
                    setIslandState(STATE_EXPANDED);
                }
                return true;
            }

            @Override
            public boolean onFling(MotionEvent e1, MotionEvent e2, float vx, float vy) {
                if (e1 == null || e2 == null) return false;
                float dx = e2.getRawX() - e1.getRawX();
                float dy = e2.getRawY() - e1.getRawY();
                if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > dp(36)) {
                    if (dx < 0) {
                        // Swipe left -> Next track
                        MainActivity.dispatchMediaCommand("next");
                    } else {
                        // Swipe right -> Previous track
                        MainActivity.dispatchMediaCommand("prev");
                    }
                    if (islandState == STATE_DOT) {
                        setIslandState(STATE_PILL);
                    } else {
                        scheduleAutoCollapse();
                    }
                    return true;
                }
                return false;
            }
        });

        View.OnTouchListener islandTouch = new View.OnTouchListener() {
            @Override
            public boolean onTouch(View v, MotionEvent event) {
                return gestureDetector.onTouchEvent(event);
            }
        };

        rootCard = new LinearLayout(this);
        rootCard.setOrientation(LinearLayout.VERTICAL);
        rootCard.setGravity(Gravity.CENTER);
        if (Build.VERSION.SDK_INT >= 21) rootCard.setElevation(dp(14));

        // ===== STATE 0: TINY CAMERA DOT (when idle) =====
        dotBox = new FrameLayout(this);
        dotBox.setLayoutParams(new LinearLayout.LayoutParams(dp(34), dp(34)));
        dotBox.setBackground(roundedBg("#F20A090E", 17, "#FF4D1A", 2));
        dotInner = new TextView(this);
        dotInner.setText("SW");
        dotInner.setTextColor(Color.parseColor("#FF7A45"));
        dotInner.setTextSize(TypedValue.COMPLEX_UNIT_SP, 9.5f);
        dotInner.setTypeface(Typeface.DEFAULT_BOLD);
        dotInner.setGravity(Gravity.CENTER);
        dotBox.addView(dotInner, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        dotBox.setOnTouchListener(islandTouch);
        rootCard.addView(dotBox);

        // ===== STATE 1: COMPACT PILL =====
        pillRow = new LinearLayout(this);
        pillRow.setOrientation(LinearLayout.HORIZONTAL);
        pillRow.setGravity(Gravity.CENTER_VERTICAL);
        pillRow.setPadding(dp(10), dp(7), dp(10), dp(7));
        pillRow.setBackground(roundedBg("#F5100E14", 24, "#CCFF4D1A", 1));

        TextView badge = new TextView(this);
        badge.setText("SW");
        badge.setTextColor(Color.WHITE);
        badge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
        badge.setTypeface(Typeface.DEFAULT_BOLD);
        badge.setGravity(Gravity.CENTER);
        badge.setBackground(roundedBg("#FF4D1A", 15, null, 0));
        LinearLayout.LayoutParams badgeLp = new LinearLayout.LayoutParams(dp(30), dp(30));
        badgeLp.setMargins(0, 0, dp(8), 0);
        badge.setLayoutParams(badgeLp);
        badge.setOnTouchListener(islandTouch);
        pillRow.addView(badge);

        LinearLayout infoCol = new LinearLayout(this);
        infoCol.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams infoLp = new LinearLayout.LayoutParams(dp(124), LinearLayout.LayoutParams.WRAP_CONTENT);
        infoLp.setMargins(0, 0, dp(6), 0);
        infoCol.setLayoutParams(infoLp);

        txtPillTitle = new TextView(this);
        txtPillTitle.setTextColor(Color.WHITE);
        txtPillTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        txtPillTitle.setTypeface(Typeface.DEFAULT_BOLD);
        txtPillTitle.setSingleLine(true);
        txtPillTitle.setEllipsize(TextUtils.TruncateAt.END);

        txtPillArtist = new TextView(this);
        txtPillArtist.setTextColor(Color.parseColor("#A1A1AA"));
        txtPillArtist.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10f);
        txtPillArtist.setSingleLine(true);
        txtPillArtist.setEllipsize(TextUtils.TruncateAt.END);

        infoCol.addView(txtPillTitle);
        infoCol.addView(txtPillArtist);
        infoCol.setOnTouchListener(islandTouch);
        pillRow.addView(infoCol);

        pillRow.addView(makeRoundBtn("<<", 28, "#221F28", "#FFFFFF", 10f, new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("prev"); }
        }));

        btnPillPlay = makeRoundBtn(">", 30, "#FF4D1A", "#FFFFFF", 11.5f, new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("toggle"); }
        });
        pillRow.addView(btnPillPlay);

        pillRow.addView(makeRoundBtn(">>", 28, "#221F28", "#FFFFFF", 10f, new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("next"); }
        }));

        rootCard.addView(pillRow);

        // ===== STATE 2: EXPANDED MINI-PLAYER (DOUBLE TAP) =====
        expandedBox = new LinearLayout(this);
        expandedBox.setOrientation(LinearLayout.VERTICAL);
        expandedBox.setPadding(dp(16), dp(14), dp(16), dp(14));
        expandedBox.setBackground(roundedBg("#FA110F15", 24, "#CCFF4D1A", 1));
        expandedBox.setLayoutParams(new LinearLayout.LayoutParams(dp(316), LinearLayout.LayoutParams.WRAP_CONTENT));
        expandedBox.setOnTouchListener(islandTouch);

        LinearLayout topRow = new LinearLayout(this);
        topRow.setOrientation(LinearLayout.HORIZONTAL);
        topRow.setGravity(Gravity.CENTER_VERTICAL);

        TextView brand = new TextView(this);
        brand.setText("SeedWave Мини-плеер");
        brand.setTextColor(Color.parseColor("#FF7A45"));
        brand.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        brand.setTypeface(Typeface.DEFAULT_BOLD);
        brand.setLayoutParams(new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        topRow.addView(brand);

        TextView btnCollapse = new TextView(this);
        btnCollapse.setText("Свернуть");
        btnCollapse.setTextColor(Color.parseColor("#A1A1AA"));
        btnCollapse.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
        btnCollapse.setPadding(dp(8), dp(4), dp(8), dp(4));
        btnCollapse.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { setIslandState(STATE_DOT); }
        });
        topRow.addView(btnCollapse);

        topRow.addView(makeRoundBtn("X", 26, "#242129", "#A1A1AA", 10f, new View.OnClickListener() {
            @Override public void onClick(View v) { hideOverlay(); }
        }));
        expandedBox.addView(topRow);

        txtExpTitle = new TextView(this);
        txtExpTitle.setTextColor(Color.WHITE);
        txtExpTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f);
        txtExpTitle.setTypeface(Typeface.DEFAULT_BOLD);
        txtExpTitle.setSingleLine(true);
        txtExpTitle.setEllipsize(TextUtils.TruncateAt.END);
        txtExpTitle.setPadding(0, dp(10), 0, dp(2));
        txtExpTitle.setOnTouchListener(islandTouch);
        expandedBox.addView(txtExpTitle);

        txtExpArtist = new TextView(this);
        txtExpArtist.setTextColor(Color.parseColor("#A1A1AA"));
        txtExpArtist.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        txtExpArtist.setSingleLine(true);
        txtExpArtist.setEllipsize(TextUtils.TruncateAt.END);
        txtExpArtist.setOnTouchListener(islandTouch);
        expandedBox.addView(txtExpArtist);

        // Progress bar
        FrameLayout progTrack = new FrameLayout(this);
        progTrack.setBackground(roundedBg("#2A2630", 4, null, 0));
        LinearLayout.LayoutParams ptLp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(5));
        ptLp.setMargins(0, dp(12), 0, dp(4));
        progTrack.setLayoutParams(ptLp);

        progressFill = new View(this);
        progressFill.setBackground(roundedBg("#FF4D1A", 4, null, 0));
        progTrack.addView(progressFill, new FrameLayout.LayoutParams(dp(2), FrameLayout.LayoutParams.MATCH_PARENT));
        expandedBox.addView(progTrack);

        txtExpTime = new TextView(this);
        txtExpTime.setTextColor(Color.parseColor("#8A8A96"));
        txtExpTime.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
        txtExpTime.setGravity(Gravity.END);
        expandedBox.addView(txtExpTime);

        // Playback controls row: Dislike, Prev, Play/Pause, Next, Like
        LinearLayout ctrlRow = new LinearLayout(this);
        ctrlRow.setOrientation(LinearLayout.HORIZONTAL);
        ctrlRow.setGravity(Gravity.CENTER);
        ctrlRow.setPadding(0, dp(8), 0, dp(10));

        btnExpDislike = makeRoundBtn("−", 36, "#242129", "#F87171", 16f, new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("dislike"); }
        });
        ctrlRow.addView(btnExpDislike);

        ctrlRow.addView(makeRoundBtn("<<", 40, "#242129", "#FFFFFF", 12.5f, new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("prev"); }
        }));

        btnExpPlay = makeRoundBtn(">", 48, "#FF4D1A", "#FFFFFF", 15f, new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("toggle"); }
        });
        LinearLayout.LayoutParams playLp = (LinearLayout.LayoutParams) btnExpPlay.getLayoutParams();
        playLp.setMargins(dp(10), 0, dp(10), 0);
        btnExpPlay.setLayoutParams(playLp);
        ctrlRow.addView(btnExpPlay);

        ctrlRow.addView(makeRoundBtn(">>", 40, "#242129", "#FFFFFF", 12.5f, new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("next"); }
        }));

        btnExpLike = makeRoundBtn("♥", 36, "#242129", "#A1A1AA", 15f, new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("like"); }
        });
        ctrlRow.addView(btnExpLike);

        expandedBox.addView(ctrlRow);

        // Bottom row: Не моё | Открыть | В любимое
        LinearLayout bottomRow = new LinearLayout(this);
        bottomRow.setOrientation(LinearLayout.HORIZONTAL);
        bottomRow.setGravity(Gravity.CENTER);

        TextView bDis = makePillAction("Не моё", "#1F1B24", "#3B2830", "#F87171", new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("dislike"); }
        });
        LinearLayout.LayoutParams bDisLp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        bDisLp.setMargins(0, 0, dp(6), 0);
        bDis.setLayoutParams(bDisLp);
        bottomRow.addView(bDis);

        TextView bOpen = makePillAction("Открыть", "#28232E", "#4A4256", "#FFFFFF", new View.OnClickListener() {
            @Override public void onClick(View v) { openMainApp(); }
        });
        LinearLayout.LayoutParams bOpenLp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1.2f);
        bOpenLp.setMargins(0, 0, dp(6), 0);
        bOpen.setLayoutParams(bOpenLp);
        bottomRow.addView(bOpen);

        TextView bLike = makePillAction("Любимое", "#1F1B24", "#4A2538", "#F472B6", new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("like"); }
        });
        LinearLayout.LayoutParams bLikeLp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        bLike.setLayoutParams(bLikeLp);
        bottomRow.addView(bLike);

        expandedBox.addView(bottomRow);
        rootCard.addView(expandedBox);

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
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            params.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }
        params.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
        params.x = 0;
        params.y = dp(8);
    }

    private void scheduleAutoCollapse() {
        handler.removeCallbacks(autoCollapseRunnable);
        if (islandState == STATE_DOT) return;
        long delay = (islandState == STATE_EXPANDED) ? AUTO_HIDE_EXPANDED_MS : AUTO_HIDE_PILL_MS;
        handler.postDelayed(autoCollapseRunnable, delay);
    }

    private void setIslandState(int nextState) {
        islandState = nextState;
        if (dotBox != null) dotBox.setVisibility(nextState == STATE_DOT ? View.VISIBLE : View.GONE);
        if (pillRow != null) pillRow.setVisibility(nextState == STATE_PILL ? View.VISIBLE : View.GONE);
        if (expandedBox != null) expandedBox.setVisibility(nextState == STATE_EXPANDED ? View.VISIBLE : View.GONE);

        if (params != null) {
            // When collapsed to dot, tuck right around front punch-hole camera (y = 6dp);
            // when pill/expanded, sit slightly lower (y = 14dp / 36dp) for easy thumb access
            params.x = 0;
            params.y = (nextState == STATE_DOT) ? dp(6) : (nextState == STATE_PILL ? dp(14) : dp(36));
        }

        updateUiText();
        if (isAdded && wm != null && rootCard != null) {
            try {
                wm.updateViewLayout(rootCard, params);
            } catch (Exception ignored) {
            }
        }
        scheduleAutoCollapse();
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
        setIslandState(STATE_PILL);
        if (!isAdded && wm != null && rootCard != null) {
            try {
                wm.addView(rootCard, params);
                isAdded = true;
            } catch (Exception ignored) {
            }
        }
        scheduleAutoCollapse();
    }

    private void hideOverlay() {
        handler.removeCallbacks(autoCollapseRunnable);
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
        if (dotInner != null) {
            dotInner.setText(currentPlaying ? "SW" : "II");
        }
        if (dotBox != null) {
            dotBox.setBackground(roundedBg("#F20A090E", 17, currentPlaying ? "#FF4D1A" : "#52525B", 2));
        }
        if (txtPillTitle != null) txtPillTitle.setText(currentTitle);
        if (txtPillArtist != null) txtPillArtist.setText(currentArtist);
        if (btnPillPlay != null) btnPillPlay.setText(playIcon);

        if (txtExpTitle != null) txtExpTitle.setText(currentTitle);
        if (txtExpArtist != null) txtExpArtist.setText(currentArtist);
        if (txtExpTime != null) txtExpTime.setText(currentTimeLabel);
        if (btnExpPlay != null) btnExpPlay.setText(playIcon);

        if (btnExpLike != null) {
            btnExpLike.setBackground(roundedBg(currentLiked ? "#EC4899" : "#242129", 18, null, 0));
            btnExpLike.setTextColor(Color.parseColor(currentLiked ? "#FFFFFF" : "#A1A1AA"));
        }

        if (progressFill != null) {
            int maxW = dp(284);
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
            String prevTitle = currentTitle;
            if (intent.hasExtra("title")) currentTitle = intent.getStringExtra("title");
            if (intent.hasExtra("artist")) currentArtist = intent.getStringExtra("artist");
            if (intent.hasExtra("playing")) currentPlaying = intent.getBooleanExtra("playing", false);
            if (intent.hasExtra("liked")) currentLiked = intent.getBooleanExtra("liked", false);
            if (intent.hasExtra("progressPct")) currentProgressPct = intent.getIntExtra("progressPct", 0);
            if (intent.hasExtra("timeLabel")) currentTimeLabel = intent.getStringExtra("timeLabel");

            if (ACTION_SHOW.equals(act)) {
                showOverlay();
            } else if (ACTION_HIDE.equals(act)) {
                hideOverlay();
            } else if (ACTION_UPDATE.equals(act)) {
                // Briefly peek the pill when track changes while tucked in dot mode!
                if (isAdded && islandState == STATE_DOT && currentTitle != null && !currentTitle.equals(prevTitle)) {
                    setIslandState(STATE_PILL);
                } else {
                    updateUiText();
                }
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
