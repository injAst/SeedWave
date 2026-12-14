package com.seedwave.music;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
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
import android.view.animation.OvershootInterpolator;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Authentic iPhone 15/16 Pro Dynamic Island for SeedWave Android:
 * - State 0 (Compact): Pitch-black OLED capsule wrapping around the front camera:
 *   [Rounded Mini Cover] --- [Camera Space] --- [Live 6-bar Colored Waveform]
 * - State 1 (Expanded): Smooth spring-animated iOS Dynamic Island music card:
 *   [Cover + Title/Artist + Live Waveform]
 *   [0:23  ==========---------  -4:08]
 *   [Dislike]   [Prev]   [Play/Pause]   [Next]   [Like]
 * - Gestures:
 *   - Single Tap on compact pill -> Open SeedWave app
 *   - Long Press / Hold (300ms) -> Expand / Collapse Dynamic Island (with haptic)
 *   - Swipe Left / Right -> Next / Previous track
 *   - Swipe Up on expanded card -> Collapse back to compact pill
 */
public class IslandService extends Service {
    public static final String ACTION_SHOW = "com.seedwave.music.ISLAND_SHOW";
    public static final String ACTION_HIDE = "com.seedwave.music.ISLAND_HIDE";
    public static final String ACTION_UPDATE = "com.seedwave.music.ISLAND_UPDATE";
    public static final String ACTION_STOP = "com.seedwave.music.ISLAND_STOP";

    private static final String CHANNEL_ID = "seedwave_island_channel";
    private static final int NOTIF_ID = 1007;

    private static final int STATE_COMPACT = 0;  // Iconic iPhone black pill around front camera
    private static final int STATE_EXPANDED = 1; // Full iPhone Dynamic Island music card

    private static final long AUTO_COLLAPSE_MS = 10000;
    private static final long LONG_PRESS_MS = 300;
    private static final long WAVE_FRAME_MS = 65;

    private WindowManager wm;
    private WindowManager.LayoutParams params;
    private Handler handler;

    private FrameLayout rootContainer;

    // State 0: Compact iPhone Dynamic Island capsule (with generous transparent touch hitbox)
    private FrameLayout compactHitbox;
    private LinearLayout compactPill;
    private ImageView compactCoverImg;
    private LiveWaveView compactWaveView;

    // State 1: Expanded iPhone Dynamic Island card
    private LinearLayout expandedCard;
    private ImageView expCoverImg;
    private TextView txtExpTitle;
    private TextView txtExpArtist;
    private LiveWaveView expWaveView;
    private TextView txtExpElapsed;
    private TextView txtExpRemain;
    private IosProgressBar progressBar;
    private SFIconButton btnPlayPause;
    private SFIconButton btnLike;

    private String currentTitle = "SeedWave";
    private String currentArtist = "Музыка";
    private String currentElapsedLabel = "0:00";
    private String currentRemainLabel = "-0:00";
    private String currentCoverB64 = "";
    private String renderedCoverKey = "";
    private int currentAccentColor = Color.parseColor("#FF7A2F");
    private int currentProgressPct = 0;
    private boolean currentPlaying = false;
    private boolean currentLiked = false;

    private int islandState = STATE_COMPACT;
    private boolean isAdded = false;
    private float wavePhase = 0f;

    private final Runnable autoCollapseRunnable = new Runnable() {
        @Override
        public void run() {
            if (isAdded && islandState == STATE_EXPANDED) {
                setIslandState(STATE_COMPACT);
            }
        }
    };

    private final Runnable waveAnimRunnable = new Runnable() {
        @Override
        public void run() {
            if (!isAdded) return;
            wavePhase += currentPlaying ? 0.34f : 0.05f;
            if (compactWaveView != null && islandState == STATE_COMPACT) {
                compactWaveView.tick(wavePhase, currentPlaying, currentAccentColor);
            }
            if (expWaveView != null && islandState == STATE_EXPANDED) {
                expWaveView.tick(wavePhase, currentPlaying, currentAccentColor);
            }
            handler.postDelayed(this, currentPlaying ? WAVE_FRAME_MS : 260);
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

    private GradientDrawable iosBlackSurface(int radiusDp) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(Color.parseColor("#FF000000"));
        d.setCornerRadius(dp(radiusDp));
        d.setStroke(dp(1), Color.parseColor("#1FFFFFFF"));
        return d;
    }

    private View.OnTouchListener createIslandTouchListener(final boolean isExpandedSurface) {
        return new View.OnTouchListener() {
            private float downX, downY;
            private boolean longPressFired = false;
            private boolean swiped = false;

            private final Runnable holdRunnable = new Runnable() {
                @Override
                public void run() {
                    if (!swiped) {
                        longPressFired = true;
                        if (rootContainer != null) {
                            rootContainer.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
                        }
                        setIslandState(islandState == STATE_EXPANDED ? STATE_COMPACT : STATE_EXPANDED);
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
                        // Subtle iOS press squish feedback on compact pill
                        if (!isExpandedSurface && compactPill != null) {
                            compactPill.animate().scaleX(1.05f).scaleY(1.06f).setDuration(110).start();
                        }
                        return true;

                    case MotionEvent.ACTION_MOVE: {
                        float dx = ev.getRawX() - downX;
                        float dy = ev.getRawY() - downY;
                        if (!swiped && Math.abs(dx) > dp(26) && Math.abs(dx) > Math.abs(dy)) {
                            swiped = true;
                            handler.removeCallbacks(holdRunnable);
                            if (rootContainer != null) {
                                rootContainer.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
                            }
                            if (dx < 0) {
                                MainActivity.dispatchMediaCommand("next");
                            } else {
                                MainActivity.dispatchMediaCommand("prev");
                            }
                            pulseIsland();
                            scheduleAutoCollapse();
                        } else if (!swiped && isExpandedSurface && dy < -dp(34) && Math.abs(dy) > Math.abs(dx)) {
                            // Swipe up on expanded Dynamic Island collapses back to compact pill
                            swiped = true;
                            handler.removeCallbacks(holdRunnable);
                            setIslandState(STATE_COMPACT);
                        } else if (Math.abs(dy) > dp(28)) {
                            handler.removeCallbacks(holdRunnable);
                        }
                        return true;
                    }

                    case MotionEvent.ACTION_UP:
                        handler.removeCallbacks(holdRunnable);
                        if (!isExpandedSurface && compactPill != null) {
                            compactPill.animate().scaleX(1f).scaleY(1f).setDuration(140).start();
                        }
                        if (!swiped && !longPressFired) {
                            openMainApp();
                        }
                        return true;

                    case MotionEvent.ACTION_CANCEL:
                        handler.removeCallbacks(holdRunnable);
                        if (!isExpandedSurface && compactPill != null) {
                            compactPill.animate().scaleX(1f).scaleY(1f).setDuration(140).start();
                        }
                        return true;
                }
                return false;
            }
        };
    }

    private void pulseIsland() {
        View target = (islandState == STATE_EXPANDED) ? expandedCard : compactPill;
        if (target == null) return;
        target.animate().scaleX(1.06f).scaleY(1.04f).setDuration(110).withEndAction(new Runnable() {
            @Override
            public void run() {
                target.animate().scaleX(1f).scaleY(1f).setDuration(160).setInterpolator(new OvershootInterpolator(1.3f)).start();
            }
        }).start();
    }

    private void ensureViewCreated() {
        if (rootContainer != null) return;

        View.OnTouchListener compactTouch = createIslandTouchListener(false);
        View.OnTouchListener expandedTouch = createIslandTouchListener(true);

        rootContainer = new FrameLayout(this);

        // ===== STATE 0: AUTHENTIC IPHONE COMPACT DYNAMIC ISLAND =====
        // Generous transparent hitbox (210x64dp) so tapping/holding/swiping near the camera ALWAYS works!
        compactHitbox = new FrameLayout(this);
        compactHitbox.setLayoutParams(new FrameLayout.LayoutParams(dp(210), dp(64)));
        compactHitbox.setBackgroundColor(Color.TRANSPARENT);
        compactHitbox.setOnTouchListener(compactTouch);

        compactPill = new LinearLayout(this);
        compactPill.setOrientation(LinearLayout.HORIZONTAL);
        compactPill.setGravity(Gravity.CENTER_VERTICAL);
        compactPill.setPadding(dp(8), dp(6), dp(10), dp(6));
        compactPill.setBackground(iosBlackSurface(20));
        if (Build.VERSION.SDK_INT >= 21) compactPill.setElevation(dp(12));

        FrameLayout.LayoutParams pillLp = new FrameLayout.LayoutParams(dp(174), dp(36));
        pillLp.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
        pillLp.topMargin = dp(2);
        compactPill.setLayoutParams(pillLp);

        // Left: Crisp iOS mini rounded-square album cover (22x22dp)
        compactCoverImg = new ImageView(this);
        compactCoverImg.setLayoutParams(new LinearLayout.LayoutParams(dp(22), dp(22)));
        compactCoverImg.setScaleType(ImageView.ScaleType.CENTER_CROP);
        compactPill.addView(compactCoverImg);

        // Center: Pitch-black spacer seamlessly covering the front camera punch-hole
        View cameraSpacer = new View(this);
        cameraSpacer.setLayoutParams(new LinearLayout.LayoutParams(0, 1, 1f));
        compactPill.addView(cameraSpacer);

        // Right: Live animated 6-bar Apple Music spectrum waveform
        compactWaveView = new LiveWaveView(this, 6);
        compactWaveView.setLayoutParams(new LinearLayout.LayoutParams(dp(26), dp(16)));
        compactPill.addView(compactWaveView);

        compactHitbox.addView(compactPill);
        rootContainer.addView(compactHitbox);

        // ===== STATE 1: AUTHENTIC IPHONE EXPANDED DYNAMIC ISLAND MUSIC PLAYER =====
        expandedCard = new LinearLayout(this);
        expandedCard.setOrientation(LinearLayout.VERTICAL);
        expandedCard.setPadding(dp(20), dp(18), dp(20), dp(18));
        expandedCard.setBackground(iosBlackSurface(38));
        if (Build.VERSION.SDK_INT >= 21) expandedCard.setElevation(dp(22));
        FrameLayout.LayoutParams expLp = new FrameLayout.LayoutParams(dp(350), FrameLayout.LayoutParams.WRAP_CONTENT);
        expLp.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
        expLp.topMargin = dp(6);
        expandedCard.setLayoutParams(expLp);

        // 1. Top Header Row: [56x56 Rounded Cover] [Title + Artist] [Live Waveform]
        LinearLayout headerRow = new LinearLayout(this);
        headerRow.setOrientation(LinearLayout.HORIZONTAL);
        headerRow.setGravity(Gravity.CENTER_VERTICAL);
        headerRow.setOnTouchListener(expandedTouch);

        expCoverImg = new ImageView(this);
        LinearLayout.LayoutParams ecLp = new LinearLayout.LayoutParams(dp(56), dp(56));
        ecLp.setMargins(0, 0, dp(14), 0);
        expCoverImg.setLayoutParams(ecLp);
        expCoverImg.setScaleType(ImageView.ScaleType.CENTER_CROP);
        headerRow.addView(expCoverImg);

        LinearLayout metaCol = new LinearLayout(this);
        metaCol.setOrientation(LinearLayout.VERTICAL);
        metaCol.setLayoutParams(new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        txtExpTitle = new TextView(this);
        txtExpTitle.setTextColor(Color.WHITE);
        txtExpTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f);
        txtExpTitle.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        txtExpTitle.setSingleLine(true);
        txtExpTitle.setEllipsize(TextUtils.TruncateAt.END);

        txtExpArtist = new TextView(this);
        txtExpArtist.setTextColor(Color.parseColor("#98989F"));
        txtExpArtist.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        txtExpArtist.setSingleLine(true);
        txtExpArtist.setEllipsize(TextUtils.TruncateAt.END);
        txtExpArtist.setPadding(0, dp(2), 0, 0);

        metaCol.addView(txtExpTitle);
        metaCol.addView(txtExpArtist);
        headerRow.addView(metaCol);

        expWaveView = new LiveWaveView(this, 6);
        LinearLayout.LayoutParams ewLp = new LinearLayout.LayoutParams(dp(32), dp(22));
        ewLp.setMargins(dp(10), 0, 0, 0);
        expWaveView.setLayoutParams(ewLp);
        headerRow.addView(expWaveView);

        expandedCard.addView(headerRow);

        // 2. iOS Slim Progress Row: [0:23] [====------] [-4:08]
        LinearLayout progRow = new LinearLayout(this);
        progRow.setOrientation(LinearLayout.HORIZONTAL);
        progRow.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams prLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        prLp.setMargins(0, dp(16), 0, dp(12));
        progRow.setLayoutParams(prLp);

        txtExpElapsed = new TextView(this);
        txtExpElapsed.setTextColor(Color.parseColor("#8E8E93"));
        txtExpElapsed.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
        txtExpElapsed.setMinWidth(dp(34));
        progRow.addView(txtExpElapsed);

        progressBar = new IosProgressBar(this);
        LinearLayout.LayoutParams pbLp = new LinearLayout.LayoutParams(0, dp(6), 1f);
        pbLp.setMargins(dp(8), 0, dp(8), 0);
        progressBar.setLayoutParams(pbLp);
        progRow.addView(progressBar);

        txtExpRemain = new TextView(this);
        txtExpRemain.setTextColor(Color.parseColor("#8E8E93"));
        txtExpRemain.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
        txtExpRemain.setGravity(Gravity.END);
        txtExpRemain.setMinWidth(dp(38));
        progRow.addView(txtExpRemain);

        expandedCard.addView(progRow);

        // 3. Bottom iPhone Media Controls Row: [Dislike]  [Prev]  [Play/Pause]  [Next]  [Like]
        LinearLayout ctrlRow = new LinearLayout(this);
        ctrlRow.setOrientation(LinearLayout.HORIZONTAL);
        ctrlRow.setGravity(Gravity.CENTER_VERTICAL);
        ctrlRow.setLayoutParams(new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ));

        SFIconButton btnDislike = new SFIconButton(this, SFIconButton.ICON_DISLIKE, Color.parseColor("#8E8E93"));
        btnDislike.setLayoutParams(new LinearLayout.LayoutParams(0, dp(44), 1f));
        btnDislike.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
                scheduleAutoCollapse();
                MainActivity.dispatchMediaCommand("dislike");
            }
        });
        ctrlRow.addView(btnDislike);

        SFIconButton btnPrev = new SFIconButton(this, SFIconButton.ICON_PREV, Color.WHITE);
        btnPrev.setLayoutParams(new LinearLayout.LayoutParams(0, dp(44), 1f));
        btnPrev.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
                scheduleAutoCollapse();
                MainActivity.dispatchMediaCommand("prev");
            }
        });
        ctrlRow.addView(btnPrev);

        btnPlayPause = new SFIconButton(this, SFIconButton.ICON_PLAY, Color.WHITE);
        btnPlayPause.setLayoutParams(new LinearLayout.LayoutParams(0, dp(48), 1.2f));
        btnPlayPause.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
                scheduleAutoCollapse();
                MainActivity.dispatchMediaCommand("toggle");
            }
        });
        ctrlRow.addView(btnPlayPause);

        SFIconButton btnNext = new SFIconButton(this, SFIconButton.ICON_NEXT, Color.WHITE);
        btnNext.setLayoutParams(new LinearLayout.LayoutParams(0, dp(44), 1f));
        btnNext.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
                scheduleAutoCollapse();
                MainActivity.dispatchMediaCommand("next");
            }
        });
        ctrlRow.addView(btnNext);

        btnLike = new SFIconButton(this, SFIconButton.ICON_HEART, Color.parseColor("#8E8E93"));
        btnLike.setLayoutParams(new LinearLayout.LayoutParams(0, dp(44), 1f));
        btnLike.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
                scheduleAutoCollapse();
                MainActivity.dispatchMediaCommand("like");
            }
        });
        ctrlRow.addView(btnLike);

        expandedCard.addView(ctrlRow);
        rootContainer.addView(expandedCard);

        int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            : WindowManager.LayoutParams.TYPE_PHONE;

        params = new WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                | WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH,
            PixelFormat.TRANSLUCENT
        );
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            params.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }
        params.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
        params.x = 0;
        params.y = dp(6);

        // Tap outside expanded Dynamic Island collapses it back to compact capsule (just like iOS!)
        rootContainer.setOnTouchListener(new View.OnTouchListener() {
            @Override
            public boolean onTouch(View v, MotionEvent event) {
                if (event.getActionMasked() == MotionEvent.ACTION_OUTSIDE && islandState == STATE_EXPANDED) {
                    setIslandState(STATE_COMPACT);
                    return true;
                }
                return false;
            }
        });
    }

    private Bitmap decodeBase64Bitmap(String b64) {
        if (b64 == null || b64.isEmpty()) return null;
        try {
            int comma = b64.indexOf(',');
            String raw = comma >= 0 ? b64.substring(comma + 1) : b64;
            byte[] bytes = Base64.decode(raw, Base64.DEFAULT);
            return BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        } catch (Exception e) {
            return null;
        }
    }

    private int extractVibrantAccent(Bitmap bmp) {
        if (bmp == null) return Color.parseColor("#FF7A2F");
        long r = 0, g = 0, b = 0, count = 0;
        int w = bmp.getWidth();
        int h = bmp.getHeight();
        int stepX = Math.max(1, w / 10);
        int stepY = Math.max(1, h / 10);
        for (int y = 0; y < h; y += stepY) {
            for (int x = 0; x < w; x += stepX) {
                int px = bmp.getPixel(x, y);
                int pr = Color.red(px), pg = Color.green(px), pb = Color.blue(px);
                if (pr + pg + pb > 90) {
                    r += pr;
                    g += pg;
                    b += pb;
                    count++;
                }
            }
        }
        if (count == 0) return Color.parseColor("#FF7A2F");
        int rr = (int) Math.min(255, (r / count) + 45);
        int gg = (int) Math.min(255, (g / count) + 45);
        int bb = (int) Math.min(255, (b / count) + 45);
        return Color.rgb(rr, gg, bb);
    }

    private Bitmap makeRoundedCover(Bitmap src, int sizePx, int radiusPx) {
        Bitmap out = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(out);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        RectF dst = new RectF(0, 0, sizePx, sizePx);
        c.drawRoundRect(dst, radiusPx, radiusPx, p);
        if (src != null) {
            p.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC_IN));
            int minS = Math.min(src.getWidth(), src.getHeight());
            Rect sRect = new Rect(
                (src.getWidth() - minS) / 2,
                (src.getHeight() - minS) / 2,
                (src.getWidth() + minS) / 2,
                (src.getHeight() + minS) / 2
            );
            c.drawBitmap(src, sRect, dst, p);
        } else {
            p.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC_IN));
            p.setColor(Color.parseColor("#FF4D1A"));
            c.drawRect(dst, p);
        }
        return out;
    }

    private void updateCoverUi() {
        String key = currentCoverB64 != null
            ? (currentCoverB64.length() + ":" + (currentCoverB64.length() > 40 ? currentCoverB64.substring(0, 40) : currentCoverB64))
            : "";
        if (!key.equals(renderedCoverKey)) {
            renderedCoverKey = key;
            Bitmap bmp = decodeBase64Bitmap(currentCoverB64);
            currentAccentColor = extractVibrantAccent(bmp);
            if (compactCoverImg != null) {
                compactCoverImg.setImageBitmap(makeRoundedCover(bmp, dp(22), dp(6)));
            }
            if (expCoverImg != null) {
                expCoverImg.setImageBitmap(makeRoundedCover(bmp, dp(56), dp(14)));
            }
        }
    }

    private void scheduleAutoCollapse() {
        handler.removeCallbacks(autoCollapseRunnable);
        if (islandState == STATE_EXPANDED) {
            handler.postDelayed(autoCollapseRunnable, AUTO_COLLAPSE_MS);
        }
    }

    private void setIslandState(int nextState) {
        islandState = nextState;
        if (compactHitbox != null) compactHitbox.setVisibility(nextState == STATE_COMPACT ? View.VISIBLE : View.GONE);
        if (expandedCard != null) expandedCard.setVisibility(nextState == STATE_EXPANDED ? View.VISIBLE : View.GONE);

        if (params != null) {
            params.x = 0;
            params.y = (nextState == STATE_COMPACT) ? dp(6) : dp(10);
        }

        updateUiText();
        if (isAdded && wm != null && rootContainer != null) {
            try {
                wm.updateViewLayout(rootContainer, params);
                View activeView = (nextState == STATE_EXPANDED) ? expandedCard : compactPill;
                if (activeView != null) {
                    activeView.setPivotX(activeView.getWidth() > 0 ? activeView.getWidth() / 2f : dp(90));
                    activeView.setPivotY(0f);
                    activeView.setScaleX(nextState == STATE_EXPANDED ? 0.55f : 1.18f);
                    activeView.setScaleY(nextState == STATE_EXPANDED ? 0.45f : 1.12f);
                    activeView.setAlpha(0.85f);
                    activeView.animate()
                        .scaleX(1f)
                        .scaleY(1f)
                        .alpha(1f)
                        .setDuration(260)
                        .setInterpolator(new OvershootInterpolator(1.15f))
                        .start();
                }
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
        setIslandState(STATE_COMPACT);
        if (!isAdded && wm != null && rootContainer != null) {
            try {
                wm.addView(rootContainer, params);
                isAdded = true;
                handler.removeCallbacks(waveAnimRunnable);
                handler.post(waveAnimRunnable);
            } catch (Exception ignored) {
            }
        }
        pulseIsland();
    }

    private void hideOverlay() {
        handler.removeCallbacks(autoCollapseRunnable);
        handler.removeCallbacks(waveAnimRunnable);
        if (isAdded && wm != null && rootContainer != null) {
            try {
                wm.removeView(rootContainer);
            } catch (Exception ignored) {
            }
            isAdded = false;
        }
    }

    private void updateUiText() {
        if (txtExpTitle != null) txtExpTitle.setText(currentTitle);
        if (txtExpArtist != null) txtExpArtist.setText(currentArtist);
        if (txtExpElapsed != null) txtExpElapsed.setText(currentElapsedLabel);
        if (txtExpRemain != null) txtExpRemain.setText(currentRemainLabel);
        if (progressBar != null) progressBar.setProgressPct(currentProgressPct);

        if (btnPlayPause != null) {
            btnPlayPause.setIcon(currentPlaying ? SFIconButton.ICON_PAUSE : SFIconButton.ICON_PLAY, Color.WHITE);
        }
        if (btnLike != null) {
            btnLike.setIcon(
                currentLiked ? SFIconButton.ICON_HEART_FILLED : SFIconButton.ICON_HEART,
                currentLiked ? Color.parseColor("#FF375F") : Color.parseColor("#8E8E93")
            );
        }

        updateCoverUi();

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
            if (intent.hasExtra("elapsedLabel")) currentElapsedLabel = intent.getStringExtra("elapsedLabel");
            if (intent.hasExtra("remainLabel")) currentRemainLabel = intent.getStringExtra("remainLabel");
            if (intent.hasExtra("coverB64")) currentCoverB64 = intent.getStringExtra("coverB64");

            if (ACTION_SHOW.equals(act)) {
                showOverlay();
            } else if (ACTION_HIDE.equals(act)) {
                hideOverlay();
            } else if (ACTION_UPDATE.equals(act)) {
                updateUiText();
                if (isAdded && currentTitle != null && !currentTitle.equals(prevTitle)) {
                    pulseIsland();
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

    // ===== APPLE MUSIC LIVE SPECTRUM WAVEFORM VIEW =====
    private static class LiveWaveView extends View {
        private final int barCount;
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private float phase = 0f;
        private boolean active = false;
        private int accentColor = Color.parseColor("#FF7A2F");

        LiveWaveView(Context ctx, int bars) {
            super(ctx);
            this.barCount = bars;
            paint.setStyle(Paint.Style.FILL);
        }

        void tick(float newPhase, boolean isPlaying, int color) {
            this.phase = newPhase;
            this.active = isPlaying;
            this.accentColor = color;
            invalidate();
        }

        @Override
        protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            int w = getWidth();
            int h = getHeight();
            if (w <= 0 || h <= 0) return;

            paint.setColor(active ? accentColor : Color.parseColor("#636366"));
            float slot = w / (float) barCount;
            float barW = Math.max(2f, slot * 0.52f);
            float radius = barW / 2f;

            for (int i = 0; i < barCount; i++) {
                float norm;
                if (active) {
                    double v1 = Math.sin(phase * (1.1 + (i % 3) * 0.35) + i * 1.15);
                    double v2 = Math.cos(phase * 0.75 + i * 2.1);
                    norm = (float) (0.28 + 0.68 * Math.abs(v1 * 0.65 + v2 * 0.35));
                } else {
                    norm = 0.22f;
                }
                float bh = Math.max(barW, h * norm);
                float left = i * slot + (slot - barW) / 2f;
                float top = (h - bh) / 2f;
                canvas.drawRoundRect(new RectF(left, top, left + barW, top + bh), radius, radius, paint);
            }
        }
    }

    // ===== AUTHENTIC IOS SLIM PROGRESS BAR =====
    private static class IosProgressBar extends View {
        private final Paint trackPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint fillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private int pct = 0;

        IosProgressBar(Context ctx) {
            super(ctx);
            trackPaint.setColor(Color.parseColor("#3A3A3C"));
            fillPaint.setColor(Color.WHITE);
        }

        void setProgressPct(int p) {
            this.pct = Math.max(0, Math.min(100, p));
            invalidate();
        }

        @Override
        protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            float w = getWidth();
            float h = getHeight();
            if (w <= 0 || h <= 0) return;
            float r = h / 2f;
            canvas.drawRoundRect(new RectF(0, 0, w, h), r, r, trackPaint);
            float fw = Math.max(h, w * (pct / 100f));
            if (pct > 0) {
                canvas.drawRoundRect(new RectF(0, 0, Math.min(w, fw), h), r, r, fillPaint);
            }
        }
    }

    // ===== CRISP VECTOR SF-SYMBOLS STYLE MEDIA ICON BUTTON =====
    private static class SFIconButton extends View {
        static final int ICON_PLAY = 1;
        static final int ICON_PAUSE = 2;
        static final int ICON_PREV = 3;
        static final int ICON_NEXT = 4;
        static final int ICON_HEART = 5;
        static final int ICON_HEART_FILLED = 6;
        static final int ICON_DISLIKE = 7;

        private int iconType;
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);

        SFIconButton(Context ctx, int type, int color) {
            super(ctx);
            this.iconType = type;
            paint.setColor(color);
            setClickable(true);
        }

        void setIcon(int type, int color) {
            this.iconType = type;
            paint.setColor(color);
            invalidate();
        }

        @Override
        protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            float cx = getWidth() / 2f;
            float cy = getHeight() / 2f;
            float s = Math.min(getWidth(), getHeight()) * 0.28f;

            paint.setStyle(Paint.Style.FILL);
            paint.setStrokeCap(Paint.Cap.ROUND);
            paint.setStrokeJoin(Paint.Join.ROUND);

            if (iconType == ICON_PLAY) {
                float ps = s * 1.25f;
                Path p = new Path();
                p.moveTo(cx - ps * 0.55f, cy - ps * 0.85f);
                p.lineTo(cx + ps * 0.92f, cy);
                p.lineTo(cx - ps * 0.55f, cy + ps * 0.85f);
                p.close();
                canvas.drawPath(p, paint);
            } else if (iconType == ICON_PAUSE) {
                float ps = s * 1.15f;
                float bw = ps * 0.44f;
                float gap = ps * 0.34f;
                float r = bw * 0.35f;
                canvas.drawRoundRect(new RectF(cx - gap - bw, cy - ps * 0.82f, cx - gap, cy + ps * 0.82f), r, r, paint);
                canvas.drawRoundRect(new RectF(cx + gap, cy - ps * 0.82f, cx + gap + bw, cy + ps * 0.82f), r, r, paint);
            } else if (iconType == ICON_NEXT) {
                Path p1 = new Path();
                p1.moveTo(cx - s * 1.05f, cy - s * 0.72f);
                p1.lineTo(cx, cy);
                p1.lineTo(cx - s * 1.05f, cy + s * 0.72f);
                p1.close();
                canvas.drawPath(p1, paint);

                Path p2 = new Path();
                p2.moveTo(cx, cy - s * 0.72f);
                p2.lineTo(cx + s * 1.05f, cy);
                p2.lineTo(cx, cy + s * 0.72f);
                p2.close();
                canvas.drawPath(p2, paint);
            } else if (iconType == ICON_PREV) {
                Path p1 = new Path();
                p1.moveTo(cx + s * 1.05f, cy - s * 0.72f);
                p1.lineTo(cx, cy);
                p1.lineTo(cx + s * 1.05f, cy + s * 0.72f);
                p1.close();
                canvas.drawPath(p1, paint);

                Path p2 = new Path();
                p2.moveTo(cx, cy - s * 0.72f);
                p2.lineTo(cx - s * 1.05f, cy);
                p2.lineTo(cx, cy + s * 0.72f);
                p2.close();
                canvas.drawPath(p2, paint);
            } else if (iconType == ICON_HEART || iconType == ICON_HEART_FILLED) {
                Path h = new Path();
                float hs = s * 0.92f;
                h.moveTo(cx, cy + hs * 0.85f);
                h.cubicTo(cx - hs * 1.35f, cy + hs * 0.05f, cx - hs * 1.15f, cy - hs * 1.0f, cx, cy - hs * 0.25f);
                h.cubicTo(cx + hs * 1.15f, cy - hs * 1.0f, cx + hs * 1.35f, cy + hs * 0.05f, cx, cy + hs * 0.85f);
                h.close();
                if (iconType == ICON_HEART) {
                    paint.setStyle(Paint.Style.STROKE);
                    paint.setStrokeWidth(Math.max(3f, s * 0.2f));
                }
                canvas.drawPath(h, paint);
            } else if (iconType == ICON_DISLIKE) {
                paint.setStyle(Paint.Style.STROKE);
                paint.setStrokeWidth(Math.max(3f, s * 0.19f));
                canvas.drawCircle(cx, cy, s * 0.86f, paint);
                canvas.drawLine(cx - s * 0.42f, cy, cx + s * 0.42f, cy, paint);
            }
        }
    }
}
