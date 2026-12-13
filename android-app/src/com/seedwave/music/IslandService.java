package com.seedwave.music;

import android.animation.ObjectAnimator;
import android.animation.ValueAnimator;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.Base64;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.animation.LinearInterpolator;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

public class IslandService extends Service {
    public static final String ACTION_SHOW = "com.seedwave.music.ISLAND_SHOW";
    public static final String ACTION_HIDE = "com.seedwave.music.ISLAND_HIDE";
    public static final String ACTION_UPDATE = "com.seedwave.music.ISLAND_UPDATE";
    public static final String ACTION_STOP = "com.seedwave.music.ISLAND_STOP";

    private static final String CHANNEL_ID = "seedwave_island_channel";
    private static final int NOTIF_ID = 1007;

    private static final int STATE_DOT = 0;      // Compact circle near front camera
    private static final int STATE_PILL = 1;     // Dynamic Island pill (Dislike, Pause, Like)
    private static final int STATE_EXPANDED = 2; // Full animated Mini-Player (opens on Hold)

    private static final long AUTO_HIDE_PILL_MS = 4500;
    private static final long AUTO_HIDE_EXPANDED_MS = 10000;
    private static final long LONG_PRESS_MS = 380;

    private WindowManager wm;
    private WindowManager.LayoutParams params;
    private Handler handler;

    private LinearLayout rootCard;

    // State 0: Camera dot with generous touch hitbox
    private FrameLayout dotHitbox;
    private FrameLayout dotCircle;
    private TextView dotInner;

    // State 1: Compact pill (NO prev/next buttons — swipe left/right instead! Has Dislike, Play/Pause, Like)
    private LinearLayout pillRow;
    private TextView txtPillTitle;
    private TextView txtPillArtist;
    private TextView btnPillPlay;
    private TextView btnPillLike;

    // State 2: Full Animated Mini-Player (Desktop style)
    private LinearLayout expandedBox;
    private ImageView expCoverImg;
    private ObjectAnimator coverSpinAnim;
    private View[] eqBars = new View[5];
    private TextView txtExpTitle;
    private TextView txtExpArtist;
    private TextView txtExpTime;
    private View progressFill;
    private TextView btnExpPlay;
    private TextView btnExpLike;

    private String currentTitle = "SeedWave";
    private String currentArtist = "Музыка";
    private String currentTimeLabel = "0:00 / 0:00";
    private String currentCoverB64 = "";
    private String renderedCoverHash = "";
    private int currentProgressPct = 0;
    private boolean currentPlaying = false;
    private boolean currentLiked = false;

    private int islandState = STATE_PILL;
    private boolean isAdded = false;
    private int eqPhase = 0;

    private final Runnable autoCollapseRunnable = new Runnable() {
        @Override
        public void run() {
            if (isAdded && islandState != STATE_DOT) {
                setIslandState(STATE_DOT);
            }
        }
    };

    private final Runnable eqAnimRunnable = new Runnable() {
        @Override
        public void run() {
            if (!isAdded || islandState != STATE_EXPANDED) return;
            eqPhase++;
            for (int i = 0; i < eqBars.length; i++) {
                if (eqBars[i] == null) continue;
                int hDp = currentPlaying
                    ? (6 + (int) (Math.abs(Math.sin((eqPhase * 0.45) + i * 1.15)) * 16))
                    : 4;
                LinearLayout.LayoutParams lp = (LinearLayout.LayoutParams) eqBars[i].getLayoutParams();
                lp.height = dp(hDp);
                eqBars[i].setLayoutParams(lp);
            }
            handler.postDelayed(this, 90);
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

    // Rock-solid gesture listener:
    // - Swipe Left -> Next track
    // - Swipe Right -> Previous track
    // - Hold (380ms) -> Open full animated Mini-Player
    // - Single Tap -> Open SeedWave app
    private View.OnTouchListener createIslandTouchListener() {
        return new View.OnTouchListener() {
            private float downX, downY;
            private boolean longPressFired = false;
            private boolean swiped = false;

            private final Runnable holdRunnable = new Runnable() {
                @Override
                public void run() {
                    if (!swiped) {
                        longPressFired = true;
                        if (rootCard != null) {
                            rootCard.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
                        }
                        if (islandState == STATE_EXPANDED) {
                            setIslandState(STATE_PILL);
                        } else {
                            setIslandState(STATE_EXPANDED);
                        }
                    }
                }
            };

            @Override
            public boolean onTouch(View v, MotionEvent ev) {
                switch (ev.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        downX = ev.getRawX();
                        downY = ev.getRawY();
                        longPressFired = false;
                        swiped = false;
                        scheduleAutoCollapse();
                        handler.removeCallbacks(holdRunnable);
                        handler.postDelayed(holdRunnable, LONG_PRESS_MS);
                        return true;

                    case MotionEvent.ACTION_MOVE: {
                        float dx = ev.getRawX() - downX;
                        float dy = ev.getRawY() - downY;
                        if (!swiped && Math.abs(dx) > dp(28) && Math.abs(dx) > Math.abs(dy)) {
                            swiped = true;
                            handler.removeCallbacks(holdRunnable);
                            if (dx < 0) {
                                MainActivity.dispatchMediaCommand("next");
                            } else {
                                MainActivity.dispatchMediaCommand("prev");
                            }
                            if (islandState == STATE_DOT) {
                                setIslandState(STATE_PILL);
                            } else {
                                scheduleAutoCollapse();
                            }
                        } else if (Math.abs(dy) > dp(28)) {
                            handler.removeCallbacks(holdRunnable);
                        }
                        return true;
                    }

                    case MotionEvent.ACTION_UP:
                        handler.removeCallbacks(holdRunnable);
                        if (!swiped && !longPressFired) {
                            // Single tap -> open SeedWave app!
                            openMainApp();
                        }
                        return true;

                    case MotionEvent.ACTION_CANCEL:
                        handler.removeCallbacks(holdRunnable);
                        return true;
                }
                return false;
            }
        };
    }

    private void ensureViewCreated() {
        if (rootCard != null) return;

        View.OnTouchListener islandTouch = createIslandTouchListener();

        rootCard = new LinearLayout(this);
        rootCard.setOrientation(LinearLayout.VERTICAL);
        rootCard.setGravity(Gravity.CENTER);
        if (Build.VERSION.SDK_INT >= 21) rootCard.setElevation(dp(16));

        // ===== STATE 0: COMPACT CAMERA DOT (generous 64x44dp touch hitbox so taps & swipes ALWAYS register!) =====
        dotHitbox = new FrameLayout(this);
        dotHitbox.setLayoutParams(new LinearLayout.LayoutParams(dp(72), dp(44)));
        dotHitbox.setBackgroundColor(Color.TRANSPARENT);
        dotHitbox.setOnTouchListener(islandTouch);

        dotCircle = new FrameLayout(this);
        FrameLayout.LayoutParams dcLp = new FrameLayout.LayoutParams(dp(36), dp(36));
        dcLp.gravity = Gravity.CENTER;
        dotCircle.setLayoutParams(dcLp);
        dotCircle.setBackground(roundedBg("#F50A090E", 18, "#FF4D1A", 2));

        dotInner = new TextView(this);
        dotInner.setText("SW");
        dotInner.setTextColor(Color.parseColor("#FF7A45"));
        dotInner.setTextSize(TypedValue.COMPLEX_UNIT_SP, 9.5f);
        dotInner.setTypeface(Typeface.DEFAULT_BOLD);
        dotInner.setGravity(Gravity.CENTER);
        dotCircle.addView(dotInner, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        dotHitbox.addView(dotCircle);
        rootCard.addView(dotHitbox);

        // ===== STATE 1: COMPACT PILL (Dislike + Pause/Play + Like, NO prev/next — swipe left/right!) =====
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
        LinearLayout.LayoutParams infoLp = new LinearLayout.LayoutParams(dp(122), LinearLayout.LayoutParams.WRAP_CONTENT);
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

        // Compact pill buttons: Dislike (-), Play/Pause, Like (♥)
        pillRow.addView(makeRoundBtn("−", 28, "#221F28", "#F87171", 14f, new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("dislike"); }
        }));

        btnPillPlay = makeRoundBtn(">", 32, "#FF4D1A", "#FFFFFF", 11.5f, new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("toggle"); }
        });
        pillRow.addView(btnPillPlay);

        btnPillLike = makeRoundBtn("♥", 28, "#221F28", "#A1A1AA", 13f, new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("like"); }
        });
        pillRow.addView(btnPillLike);

        rootCard.addView(pillRow);

        // ===== STATE 2: FULL ANIMATED MINI-PLAYER (Desktop style, opens on Hold) =====
        expandedBox = new LinearLayout(this);
        expandedBox.setOrientation(LinearLayout.VERTICAL);
        expandedBox.setPadding(dp(16), dp(14), dp(16), dp(14));
        expandedBox.setBackground(roundedBg("#FA110F15", 26, "#CCFF4D1A", 1));
        expandedBox.setLayoutParams(new LinearLayout.LayoutParams(dp(320), LinearLayout.LayoutParams.WRAP_CONTENT));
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

        // Cover art (spinning vinyl disc) + Title/Artist + Live animated EQ bars
        LinearLayout mediaRow = new LinearLayout(this);
        mediaRow.setOrientation(LinearLayout.HORIZONTAL);
        mediaRow.setGravity(Gravity.CENTER_VERTICAL);
        mediaRow.setPadding(0, dp(12), 0, dp(6));

        expCoverImg = new ImageView(this);
        LinearLayout.LayoutParams covLp = new LinearLayout.LayoutParams(dp(56), dp(56));
        covLp.setMargins(0, 0, dp(12), 0);
        expCoverImg.setLayoutParams(covLp);
        expCoverImg.setScaleType(ImageView.ScaleType.CENTER_CROP);
        expCoverImg.setBackground(roundedBg("#2A1610", 28, "#FF4D1A", 2));
        mediaRow.addView(expCoverImg);

        coverSpinAnim = ObjectAnimator.ofFloat(expCoverImg, "rotation", 0f, 360f);
        coverSpinAnim.setDuration(12000);
        coverSpinAnim.setRepeatCount(ValueAnimator.INFINITE);
        coverSpinAnim.setInterpolator(new LinearInterpolator());

        LinearLayout titleCol = new LinearLayout(this);
        titleCol.setOrientation(LinearLayout.VERTICAL);
        titleCol.setLayoutParams(new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        txtExpTitle = new TextView(this);
        txtExpTitle.setTextColor(Color.WHITE);
        txtExpTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f);
        txtExpTitle.setTypeface(Typeface.DEFAULT_BOLD);
        txtExpTitle.setSingleLine(true);
        txtExpTitle.setEllipsize(TextUtils.TruncateAt.END);

        txtExpArtist = new TextView(this);
        txtExpArtist.setTextColor(Color.parseColor("#A1A1AA"));
        txtExpArtist.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        txtExpArtist.setSingleLine(true);
        txtExpArtist.setEllipsize(TextUtils.TruncateAt.END);
        txtExpArtist.setPadding(0, dp(2), 0, 0);

        titleCol.addView(txtExpTitle);
        titleCol.addView(txtExpArtist);
        titleCol.setOnTouchListener(islandTouch);
        mediaRow.addView(titleCol);

        // 5 Animated equalizer bars
        LinearLayout eqBox = new LinearLayout(this);
        eqBox.setOrientation(LinearLayout.HORIZONTAL);
        eqBox.setGravity(Gravity.BOTTOM);
        LinearLayout.LayoutParams eqBoxLp = new LinearLayout.LayoutParams(dp(28), dp(24));
        eqBoxLp.setMargins(dp(8), 0, 0, 0);
        eqBox.setLayoutParams(eqBoxLp);
        for (int i = 0; i < eqBars.length; i++) {
            View bar = new View(this);
            bar.setBackground(roundedBg("#FF4D1A", 2, null, 0));
            LinearLayout.LayoutParams bLp = new LinearLayout.LayoutParams(dp(3), dp(6));
            bLp.setMargins(dp(1), 0, dp(1), 0);
            bar.setLayoutParams(bLp);
            eqBars[i] = bar;
            eqBox.addView(bar);
        }
        mediaRow.addView(eqBox);
        expandedBox.addView(mediaRow);

        // Progress bar
        FrameLayout progTrack = new FrameLayout(this);
        progTrack.setBackground(roundedBg("#2A2630", 4, null, 0));
        LinearLayout.LayoutParams ptLp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(5));
        ptLp.setMargins(0, dp(8), 0, dp(4));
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

        // Full controls row: Dislike, Prev, Play/Pause, Next, Like
        LinearLayout ctrlRow = new LinearLayout(this);
        ctrlRow.setOrientation(LinearLayout.HORIZONTAL);
        ctrlRow.setGravity(Gravity.CENTER);
        ctrlRow.setPadding(0, dp(8), 0, dp(10));

        ctrlRow.addView(makeRoundBtn("−", 36, "#242129", "#F87171", 16f, new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("dislike"); }
        }));

        ctrlRow.addView(makeRoundBtn("<<", 40, "#242129", "#FFFFFF", 12f, new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("prev"); }
        }));

        btnExpPlay = makeRoundBtn(">", 50, "#FF4D1A", "#FFFFFF", 15f, new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("toggle"); }
        });
        LinearLayout.LayoutParams playLp = (LinearLayout.LayoutParams) btnExpPlay.getLayoutParams();
        playLp.setMargins(dp(10), 0, dp(10), 0);
        btnExpPlay.setLayoutParams(playLp);
        ctrlRow.addView(btnExpPlay);

        ctrlRow.addView(makeRoundBtn(">>", 40, "#242129", "#FFFFFF", 12f, new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("next"); }
        }));

        btnExpLike = makeRoundBtn("♥", 36, "#242129", "#A1A1AA", 15f, new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("like"); }
        });
        ctrlRow.addView(btnExpLike);

        expandedBox.addView(ctrlRow);

        // Bottom row: Не моё | Открыть | Любимое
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
        params.y = dp(24);
    }

    private Bitmap makeCircularBitmap(Bitmap src) {
        int size = Math.min(src.getWidth(), src.getHeight());
        Bitmap out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(out);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        Rect srcRect = new Rect((src.getWidth() - size) / 2, (src.getHeight() - size) / 2, (src.getWidth() + size) / 2, (src.getHeight() + size) / 2);
        RectF dstRect = new RectF(0, 0, size, size);
        canvas.drawOval(dstRect, paint);
        paint.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC_IN));
        canvas.drawBitmap(src, srcRect, dstRect, paint);
        return out;
    }

    private void updateCoverArt() {
        if (expCoverImg == null) return;
        String key = currentCoverB64 != null && currentCoverB64.length() > 32
            ? currentCoverB64.substring(0, 32) + currentCoverB64.length()
            : "";
        if (key.equals(renderedCoverHash)) return;
        renderedCoverHash = key;
        if (currentCoverB64 == null || currentCoverB64.isEmpty()) {
            expCoverImg.setImageDrawable(null);
            return;
        }
        try {
            String rawB64 = currentCoverB64;
            int comma = rawB64.indexOf(',');
            if (comma >= 0) rawB64 = rawB64.substring(comma + 1);
            byte[] decoded = Base64.decode(rawB64, Base64.DEFAULT);
            Bitmap bmp = BitmapFactory.decodeByteArray(decoded, 0, decoded.length);
            if (bmp != null) {
                expCoverImg.setImageBitmap(makeCircularBitmap(bmp));
            }
        } catch (Exception ignored) {
        }
    }

    private void syncSpinAnimation() {
        if (coverSpinAnim == null) return;
        if (isAdded && islandState == STATE_EXPANDED && currentPlaying) {
            if (!coverSpinAnim.isStarted()) coverSpinAnim.start();
            else if (Build.VERSION.SDK_INT >= 19 && coverSpinAnim.isPaused()) coverSpinAnim.resume();
        } else {
            if (Build.VERSION.SDK_INT >= 19 && coverSpinAnim.isRunning()) coverSpinAnim.pause();
        }
    }

    private void scheduleAutoCollapse() {
        handler.removeCallbacks(autoCollapseRunnable);
        if (islandState == STATE_DOT) return;
        long delay = (islandState == STATE_EXPANDED) ? AUTO_HIDE_EXPANDED_MS : AUTO_HIDE_PILL_MS;
        handler.postDelayed(autoCollapseRunnable, delay);
    }

    private void setIslandState(int nextState) {
        islandState = nextState;
        if (dotHitbox != null) dotHitbox.setVisibility(nextState == STATE_DOT ? View.VISIBLE : View.GONE);
        if (pillRow != null) pillRow.setVisibility(nextState == STATE_PILL ? View.VISIBLE : View.GONE);
        if (expandedBox != null) expandedBox.setVisibility(nextState == STATE_EXPANDED ? View.VISIBLE : View.GONE);

        if (params != null) {
            // Keep dot at y=22dp (just below status bar dead zone so taps & swipes ALWAYS register!)
            params.x = 0;
            params.y = (nextState == STATE_DOT) ? dp(22) : (nextState == STATE_PILL ? dp(26) : dp(42));
        }

        updateUiText();
        if (isAdded && wm != null && rootCard != null) {
            try {
                wm.updateViewLayout(rootCard, params);
                rootCard.setScaleX(0.92f);
                rootCard.setScaleY(0.92f);
                rootCard.animate().scaleX(1f).scaleY(1f).setDuration(170).start();
            } catch (Exception ignored) {
            }
        }

        handler.removeCallbacks(eqAnimRunnable);
        if (nextState == STATE_EXPANDED) {
            handler.post(eqAnimRunnable);
        }
        syncSpinAnimation();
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
        handler.removeCallbacks(eqAnimRunnable);
        if (coverSpinAnim != null && coverSpinAnim.isRunning()) coverSpinAnim.cancel();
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
        if (dotCircle != null) {
            dotCircle.setBackground(roundedBg("#F50A090E", 18, currentPlaying ? "#FF4D1A" : "#52525B", 2));
        }
        if (txtPillTitle != null) txtPillTitle.setText(currentTitle);
        if (txtPillArtist != null) txtPillArtist.setText(currentArtist);
        if (btnPillPlay != null) btnPillPlay.setText(playIcon);
        if (btnPillLike != null) {
            btnPillLike.setBackground(roundedBg(currentLiked ? "#EC4899" : "#221F28", 14, null, 0));
            btnPillLike.setTextColor(Color.parseColor(currentLiked ? "#FFFFFF" : "#A1A1AA"));
        }

        if (txtExpTitle != null) txtExpTitle.setText(currentTitle);
        if (txtExpArtist != null) txtExpArtist.setText(currentArtist);
        if (txtExpTime != null) txtExpTime.setText(currentTimeLabel);
        if (btnExpPlay != null) btnExpPlay.setText(playIcon);
        if (btnExpLike != null) {
            btnExpLike.setBackground(roundedBg(currentLiked ? "#EC4899" : "#242129", 18, null, 0));
            btnExpLike.setTextColor(Color.parseColor(currentLiked ? "#FFFFFF" : "#A1A1AA"));
        }

        if (progressFill != null) {
            int maxW = dp(288);
            int w = Math.max(dp(2), (maxW * Math.max(0, Math.min(100, currentProgressPct))) / 100);
            FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) progressFill.getLayoutParams();
            lp.width = w;
            progressFill.setLayoutParams(lp);
        }

        updateCoverArt();
        syncSpinAnimation();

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
            if (intent.hasExtra("coverB64")) currentCoverB64 = intent.getStringExtra("coverB64");

            if (ACTION_SHOW.equals(act)) {
                showOverlay();
            } else if (ACTION_HIDE.equals(act)) {
                hideOverlay();
            } else if (ACTION_UPDATE.equals(act)) {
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
