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
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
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

    private static final int STATE_DOT = 0;      // Camera dot with cover + cover-to-orange gradient border + wide touch radius
    private static final int STATE_PILL = 1;     // Compact pill (Dislike, Pause/Play, Like)
    private static final int STATE_EXPANDED = 2; // 3D Cover-Flow + Waveform Mini-Player (opens on Hold)

    private static final long AUTO_HIDE_PILL_MS = 4500;
    private static final long AUTO_HIDE_EXPANDED_MS = 12000;
    private static final long LONG_PRESS_MS = 380;

    private WindowManager wm;
    private WindowManager.LayoutParams params;
    private Handler handler;

    private LinearLayout rootCard;

    // State 0: Camera dot with huge touch radius & album cover + gradient edge
    private FrameLayout dotHitbox;
    private ImageView dotCoverView;

    // State 1: Compact pill
    private LinearLayout pillRow;
    private ImageView pillCoverView;
    private TextView txtPillTitle;
    private TextView txtPillArtist;
    private TextView btnPillPlay;
    private TextView btnPillLike;

    // State 2: Expanded 3D Cover-Flow + Waveform Widget (matches desktop modal!)
    private LinearLayout expandedBox;
    private ImageView cfPrevImg;
    private ImageView cfCurrImg;
    private ImageView cfNextImg;
    private TextView cfCurrTitle;
    private TextView cfCurrArtist;

    private TextView txtExpTitle;
    private TextView txtExpArtist;
    private TextView txtExpElapsed;
    private TextView txtExpRemain;
    private WaveformBarView waveformView;
    private TextView btnExpPlay;
    private TextView btnExpLike;

    private String currentTitle = "SeedWave";
    private String currentArtist = "Музыка";
    private String currentElapsedLabel = "0:00";
    private String currentRemainLabel = "-0:00";
    private String currentCoverB64 = "";
    private String prevCoverB64 = "";
    private String nextCoverB64 = "";
    private String renderedCoverKey = "";
    private String renderedSideKey = "";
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

    // Gesture handler:
    // - Swipe Left -> Next track
    // - Swipe Right -> Previous track
    // - Hold (380ms) -> Open full 3D Cover-Flow Mini-Player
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
                        if (!swiped && Math.abs(dx) > dp(26) && Math.abs(dx) > Math.abs(dy)) {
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
                        } else if (Math.abs(dy) > dp(30)) {
                            handler.removeCallbacks(holdRunnable);
                        }
                        return true;
                    }

                    case MotionEvent.ACTION_UP:
                        handler.removeCallbacks(holdRunnable);
                        if (!swiped && !longPressFired) {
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
        rootCard.setGravity(Gravity.CENTER_HORIZONTAL);

        // ===== STATE 0: CAMERA DOT (positioned high at camera, HUGE 124x76dp transparent touch radius!) =====
        dotHitbox = new FrameLayout(this);
        dotHitbox.setLayoutParams(new LinearLayout.LayoutParams(dp(124), dp(76)));
        dotHitbox.setBackgroundColor(Color.TRANSPARENT);
        dotHitbox.setOnTouchListener(islandTouch);

        dotCoverView = new ImageView(this);
        FrameLayout.LayoutParams dcLp = new FrameLayout.LayoutParams(dp(38), dp(38));
        dcLp.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
        dcLp.topMargin = dp(4);
        dotCoverView.setLayoutParams(dcLp);
        dotCoverView.setScaleType(ImageView.ScaleType.FIT_CENTER);
        dotHitbox.addView(dotCoverView);
        rootCard.addView(dotHitbox);

        // ===== STATE 1: COMPACT PILL (Cover + Title + Dislike, Pause/Play, Like) =====
        pillRow = new LinearLayout(this);
        pillRow.setOrientation(LinearLayout.HORIZONTAL);
        pillRow.setGravity(Gravity.CENTER_VERTICAL);
        pillRow.setPadding(dp(10), dp(7), dp(10), dp(7));
        pillRow.setBackground(roundedBg("#F5120F15", 24, "#CCFF4D1A", 1));
        if (Build.VERSION.SDK_INT >= 21) pillRow.setElevation(dp(14));

        pillCoverView = new ImageView(this);
        LinearLayout.LayoutParams pcLp = new LinearLayout.LayoutParams(dp(32), dp(32));
        pcLp.setMargins(0, 0, dp(8), 0);
        pillCoverView.setLayoutParams(pcLp);
        pillCoverView.setScaleType(ImageView.ScaleType.FIT_CENTER);
        pillCoverView.setOnTouchListener(islandTouch);
        pillRow.addView(pillCoverView);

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

        // ===== STATE 2: EXPANDED 3D COVER-FLOW + WAVEFORM MINI-PLAYER (matches desktop screenshot!) =====
        expandedBox = new LinearLayout(this);
        expandedBox.setOrientation(LinearLayout.VERTICAL);
        expandedBox.setGravity(Gravity.CENTER_HORIZONTAL);
        expandedBox.setPadding(dp(12), dp(12), dp(12), dp(14));
        expandedBox.setLayoutParams(new LinearLayout.LayoutParams(dp(344), LinearLayout.LayoutParams.WRAP_CONTENT));
        GradientDrawable expBg = new GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            new int[] { Color.parseColor("#F70F0A08"), Color.parseColor("#FA170E0A"), Color.parseColor("#FA0C0A0D") }
        );
        expBg.setCornerRadius(dp(26));
        expBg.setStroke(dp(1), Color.parseColor("#44FF7A45"));
        expandedBox.setBackground(expBg);
        if (Build.VERSION.SDK_INT >= 21) expandedBox.setElevation(dp(20));

        // Top close row
        FrameLayout topBar = new FrameLayout(this);
        topBar.setLayoutParams(new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(28)));

        TextView btnMin = new TextView(this);
        btnMin.setText("Свернуть");
        btnMin.setTextColor(Color.parseColor("#A1A1AA"));
        btnMin.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
        btnMin.setPadding(dp(6), dp(4), dp(6), dp(4));
        FrameLayout.LayoutParams minLp = new FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT);
        minLp.gravity = Gravity.START | Gravity.CENTER_VERTICAL;
        btnMin.setLayoutParams(minLp);
        btnMin.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { setIslandState(STATE_DOT); }
        });
        topBar.addView(btnMin);

        TextView btnClose = makeRoundBtn("X", 26, "#26222B", "#D4D4D8", 10f, new View.OnClickListener() {
            @Override public void onClick(View v) { setIslandState(STATE_DOT); }
        });
        FrameLayout.LayoutParams clLp = new FrameLayout.LayoutParams(dp(26), dp(26));
        clLp.gravity = Gravity.END | Gravity.CENTER_VERTICAL;
        btnClose.setLayoutParams(clLp);
        topBar.addView(btnClose);
        expandedBox.addView(topBar);

        // 3D Cover-Flow Stage (Left Prev Card | Center Main Card | Right Next Card)
        FrameLayout cfStage = new FrameLayout(this);
        LinearLayout.LayoutParams cfLp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(164));
        cfLp.setMargins(0, dp(2), 0, dp(10));
        cfStage.setLayoutParams(cfLp);
        cfStage.setOnTouchListener(islandTouch);

        // Prev cover card (left, tilted, darker)
        cfPrevImg = new ImageView(this);
        FrameLayout.LayoutParams prevLp = new FrameLayout.LayoutParams(dp(96), dp(116));
        prevLp.gravity = Gravity.CENTER_VERTICAL | Gravity.START;
        prevLp.leftMargin = dp(18);
        cfPrevImg.setLayoutParams(prevLp);
        cfPrevImg.setScaleType(ImageView.ScaleType.CENTER_CROP);
        cfPrevImg.setAlpha(0.55f);
        cfPrevImg.setRotation(-6f);
        cfPrevImg.setBackground(roundedBg("#1B1920", 14, "#33FFFFFF", 1));
        cfPrevImg.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                scheduleAutoCollapse();
                MainActivity.dispatchMediaCommand("prev");
            }
        });
        cfStage.addView(cfPrevImg);

        // Next cover card (right, tilted, darker)
        cfNextImg = new ImageView(this);
        FrameLayout.LayoutParams nextLp = new FrameLayout.LayoutParams(dp(96), dp(116));
        nextLp.gravity = Gravity.CENTER_VERTICAL | Gravity.END;
        nextLp.rightMargin = dp(18);
        cfNextImg.setLayoutParams(nextLp);
        cfNextImg.setScaleType(ImageView.ScaleType.CENTER_CROP);
        cfNextImg.setAlpha(0.55f);
        cfNextImg.setRotation(6f);
        cfNextImg.setBackground(roundedBg("#1B1920", 14, "#33FFFFFF", 1));
        cfNextImg.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                scheduleAutoCollapse();
                MainActivity.dispatchMediaCommand("next");
            }
        });
        cfStage.addView(cfNextImg);

        // Center hero cover card (elevated, crisp frame with title & artist underneath!)
        LinearLayout centerCard = new LinearLayout(this);
        centerCard.setOrientation(LinearLayout.VERTICAL);
        centerCard.setPadding(dp(6), dp(6), dp(6), dp(8));
        centerCard.setBackground(roundedBg("#16151C", 16, "#44FFFFFF", 1));
        if (Build.VERSION.SDK_INT >= 21) centerCard.setElevation(dp(12));
        FrameLayout.LayoutParams ccLp = new FrameLayout.LayoutParams(dp(134), dp(156));
        ccLp.gravity = Gravity.CENTER;
        centerCard.setLayoutParams(ccLp);
        centerCard.setOnTouchListener(islandTouch);

        cfCurrImg = new ImageView(this);
        cfCurrImg.setLayoutParams(new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(108)));
        cfCurrImg.setScaleType(ImageView.ScaleType.CENTER_CROP);
        cfCurrImg.setBackground(roundedBg("#261712", 12, null, 0));
        centerCard.addView(cfCurrImg);

        cfCurrTitle = new TextView(this);
        cfCurrTitle.setTextColor(Color.WHITE);
        cfCurrTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        cfCurrTitle.setTypeface(Typeface.DEFAULT_BOLD);
        cfCurrTitle.setSingleLine(true);
        cfCurrTitle.setEllipsize(TextUtils.TruncateAt.END);
        cfCurrTitle.setPadding(dp(2), dp(4), dp(2), 0);
        centerCard.addView(cfCurrTitle);

        cfCurrArtist = new TextView(this);
        cfCurrArtist.setTextColor(Color.parseColor("#9CA3AF"));
        cfCurrArtist.setTextSize(TypedValue.COMPLEX_UNIT_SP, 9.5f);
        cfCurrArtist.setSingleLine(true);
        cfCurrArtist.setEllipsize(TextUtils.TruncateAt.END);
        cfCurrArtist.setPadding(dp(2), 0, dp(2), 0);
        centerCard.addView(cfCurrArtist);

        cfStage.addView(centerCard);
        expandedBox.addView(cfStage);

        // ===== BOTTOM WARM GLASS WIDGET CARD (like screenshot!) =====
        LinearLayout widgetCard = new LinearLayout(this);
        widgetCard.setOrientation(LinearLayout.VERTICAL);
        widgetCard.setPadding(dp(14), dp(12), dp(14), dp(12));
        GradientDrawable widgetBg = new GradientDrawable(
            GradientDrawable.Orientation.TL_BR,
            new int[] { Color.parseColor("#E6361A0E"), Color.parseColor("#EE1A1210"), Color.parseColor("#F5141216") }
        );
        widgetBg.setCornerRadius(dp(20));
        widgetBg.setStroke(dp(1), Color.parseColor("#44FFFFFF"));
        widgetCard.setBackground(widgetBg);
        widgetCard.setLayoutParams(new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        // Title + Artist on left | Dislike + Like on right
        LinearLayout wHead = new LinearLayout(this);
        wHead.setOrientation(LinearLayout.HORIZONTAL);
        wHead.setGravity(Gravity.CENTER_VERTICAL);

        LinearLayout wTitleCol = new LinearLayout(this);
        wTitleCol.setOrientation(LinearLayout.VERTICAL);
        wTitleCol.setLayoutParams(new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        txtExpTitle = new TextView(this);
        txtExpTitle.setTextColor(Color.WHITE);
        txtExpTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f);
        txtExpTitle.setTypeface(Typeface.DEFAULT_BOLD);
        txtExpTitle.setSingleLine(true);
        txtExpTitle.setEllipsize(TextUtils.TruncateAt.END);

        txtExpArtist = new TextView(this);
        txtExpArtist.setTextColor(Color.parseColor("#B4A9A3"));
        txtExpArtist.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        txtExpArtist.setSingleLine(true);
        txtExpArtist.setEllipsize(TextUtils.TruncateAt.END);

        wTitleCol.addView(txtExpTitle);
        wTitleCol.addView(txtExpArtist);
        wHead.addView(wTitleCol);

        wHead.addView(makeRoundBtn("−", 32, "#282226", "#F87171", 15f, new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("dislike"); }
        }));

        btnExpLike = makeRoundBtn("♥", 34, "#282226", "#EC4899", 14f, new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("like"); }
        });
        wHead.addView(btnExpLike);
        widgetCard.addView(wHead);

        // Waveform bar visualization (like screenshot: white played bars + dark unplayed bars!)
        waveformView = new WaveformBarView(this);
        LinearLayout.LayoutParams wfLp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(30));
        wfLp.setMargins(0, dp(10), 0, dp(4));
        waveformView.setLayoutParams(wfLp);
        widgetCard.addView(waveformView);

        // Time row (0:23 ... -4:08)
        LinearLayout timeRow = new LinearLayout(this);
        timeRow.setOrientation(LinearLayout.HORIZONTAL);
        txtExpElapsed = new TextView(this);
        txtExpElapsed.setTextColor(Color.parseColor("#9A928E"));
        txtExpElapsed.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
        txtExpElapsed.setLayoutParams(new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        timeRow.addView(txtExpElapsed);

        txtExpRemain = new TextView(this);
        txtExpRemain.setTextColor(Color.parseColor("#9A928E"));
        txtExpRemain.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
        txtExpRemain.setGravity(Gravity.END);
        timeRow.addView(txtExpRemain);
        widgetCard.addView(timeRow);

        // Controls row: <<  [BIG WHITE PLAY/PAUSE]  >>   [Открыть]
        LinearLayout ctrlRow = new LinearLayout(this);
        ctrlRow.setOrientation(LinearLayout.HORIZONTAL);
        ctrlRow.setGravity(Gravity.CENTER_VERTICAL);
        ctrlRow.setPadding(0, dp(8), 0, 0);

        ctrlRow.addView(makeRoundBtn("<<", 38, "#00000000", "#FFFFFF", 13f, new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("prev"); }
        }));

        btnExpPlay = makeRoundBtn(">", 46, "#FFFFFF", "#09090B", 16f, new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("toggle"); }
        });
        LinearLayout.LayoutParams pLp = (LinearLayout.LayoutParams) btnExpPlay.getLayoutParams();
        pLp.setMargins(dp(8), 0, dp(8), 0);
        btnExpPlay.setLayoutParams(pLp);
        ctrlRow.addView(btnExpPlay);

        ctrlRow.addView(makeRoundBtn(">>", 38, "#00000000", "#FFFFFF", 13f, new View.OnClickListener() {
            @Override public void onClick(View v) { MainActivity.dispatchMediaCommand("next"); }
        }));

        View spacer = new View(this);
        spacer.setLayoutParams(new LinearLayout.LayoutParams(0, 1, 1f));
        ctrlRow.addView(spacer);

        TextView btnOpen = new TextView(this);
        btnOpen.setText("Открыть");
        btnOpen.setTextColor(Color.WHITE);
        btnOpen.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        btnOpen.setTypeface(Typeface.DEFAULT_BOLD);
        btnOpen.setPadding(dp(14), dp(8), dp(14), dp(8));
        btnOpen.setBackground(roundedBg("#2A2220", 16, "#55FF7A45", 1));
        btnOpen.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { openMainApp(); }
        });
        ctrlRow.addView(btnOpen);

        widgetCard.addView(ctrlRow);
        expandedBox.addView(widgetCard);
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
        params.y = dp(4);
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

    // Extracts dominant top color from cover bitmap
    private int extractTopColor(Bitmap bmp) {
        if (bmp == null) return Color.parseColor("#FB923C");
        long r = 0, g = 0, b = 0, count = 0;
        int w = bmp.getWidth();
        int h = Math.max(1, bmp.getHeight() / 2);
        int stepX = Math.max(1, w / 12);
        int stepY = Math.max(1, h / 8);
        for (int y = 0; y < h; y += stepY) {
            for (int x = 0; x < w; x += stepX) {
                int px = bmp.getPixel(x, y);
                r += Color.red(px);
                g += Color.green(px);
                b += Color.blue(px);
                count++;
            }
        }
        if (count == 0) return Color.parseColor("#FB923C");
        int rr = (int) Math.min(255, (r / count) + 35);
        int gg = (int) Math.min(255, (g / count) + 35);
        int bb = (int) Math.min(255, (b / count) + 35);
        return Color.rgb(rr, gg, bb);
    }

    // Draws circular cover with a vertical gradient glowing border: TOP = cover color -> BOTTOM = SeedWave Orange (#FF4D1A)
    private Bitmap makeGradientRingCircle(Bitmap src, int sizePx) {
        Bitmap out = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(out);
        float ringWidth = Math.max(4f, sizePx * 0.085f);
        int topColor = extractTopColor(src);
        int bottomColor = Color.parseColor("#FF4D1A");

        // 1. Draw circular cover slightly inset
        float innerPad = ringWidth * 0.9f;
        RectF innerRect = new RectF(innerPad, innerPad, sizePx - innerPad, sizePx - innerPad);
        if (src != null) {
            Bitmap innerBmp = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888);
            Canvas ic = new Canvas(innerBmp);
            Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
            ic.drawOval(innerRect, p);
            p.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC_IN));
            int minS = Math.min(src.getWidth(), src.getHeight());
            Rect sRect = new Rect((src.getWidth() - minS) / 2, (src.getHeight() - minS) / 2, (src.getWidth() + minS) / 2, (src.getHeight() + minS) / 2);
            ic.drawBitmap(src, sRect, innerRect, p);
            canvas.drawBitmap(innerBmp, 0, 0, null);
            innerBmp.recycle();
        } else {
            Paint bgP = new Paint(Paint.ANTI_ALIAS_FLAG);
            bgP.setShader(new LinearGradient(0, 0, 0, sizePx, Color.parseColor("#2A1610"), Color.parseColor("#0D0B10"), Shader.TileMode.CLAMP));
            canvas.drawOval(innerRect, bgP);
        }

        // 2. Draw vertical gradient border ring (top = cover color -> bottom = SeedWave orange!)
        Paint ringPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        ringPaint.setStyle(Paint.Style.STROKE);
        ringPaint.setStrokeWidth(ringWidth);
        ringPaint.setShader(new LinearGradient(0, 0, 0, sizePx, topColor, bottomColor, Shader.TileMode.CLAMP));
        float half = ringWidth / 2f;
        canvas.drawOval(new RectF(half, half, sizePx - half, sizePx - half), ringPaint);
        return out;
    }

    private Bitmap makeRoundedRectBitmap(Bitmap src, int radiusPx) {
        if (src == null) return null;
        int w = src.getWidth();
        int h = src.getHeight();
        Bitmap out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(out);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        RectF r = new RectF(0, 0, w, h);
        c.drawRoundRect(r, radiusPx, radiusPx, p);
        p.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC_IN));
        c.drawBitmap(src, 0, 0, p);
        return out;
    }

    private void updateCoversUi() {
        String key = currentCoverB64 != null ? (currentCoverB64.length() + ":" + (currentCoverB64.length() > 40 ? currentCoverB64.substring(0, 40) : currentCoverB64)) : "";
        if (!key.equals(renderedCoverKey)) {
            renderedCoverKey = key;
            Bitmap bmp = decodeBase64Bitmap(currentCoverB64);
            Bitmap ringBmp = makeGradientRingCircle(bmp, dp(38));
            if (dotCoverView != null) dotCoverView.setImageBitmap(ringBmp);
            if (pillCoverView != null) pillCoverView.setImageBitmap(ringBmp);
            if (cfCurrImg != null) {
                if (bmp != null) cfCurrImg.setImageBitmap(makeRoundedRectBitmap(bmp, 18));
                else cfCurrImg.setImageDrawable(null);
            }
        }

        String sideKey = (prevCoverB64 != null ? prevCoverB64.length() : 0) + "|" + (nextCoverB64 != null ? nextCoverB64.length() : 0);
        if (!sideKey.equals(renderedSideKey)) {
            renderedSideKey = sideKey;
            Bitmap pBmp = decodeBase64Bitmap(prevCoverB64);
            Bitmap nBmp = decodeBase64Bitmap(nextCoverB64);
            if (cfPrevImg != null) {
                if (pBmp != null) cfPrevImg.setImageBitmap(makeRoundedRectBitmap(pBmp, 16));
                else cfPrevImg.setImageDrawable(null);
            }
            if (cfNextImg != null) {
                if (nBmp != null) cfNextImg.setImageBitmap(makeRoundedRectBitmap(nBmp, 16));
                else cfNextImg.setImageDrawable(null);
            }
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
            // Dot sits back UP around the front camera (y=4dp), while dotHitbox extends 76dp down & 124dp wide so touch ALWAYS works!
            params.x = 0;
            params.y = (nextState == STATE_DOT) ? dp(4) : (nextState == STATE_PILL ? dp(14) : dp(38));
        }

        updateUiText();
        if (isAdded && wm != null && rootCard != null) {
            try {
                wm.updateViewLayout(rootCard, params);
                rootCard.setScaleX(0.92f);
                rootCard.setScaleY(0.92f);
                rootCard.animate().scaleX(1f).scaleY(1f).setDuration(180).start();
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
        if (txtPillTitle != null) txtPillTitle.setText(currentTitle);
        if (txtPillArtist != null) txtPillArtist.setText(currentArtist);
        if (btnPillPlay != null) btnPillPlay.setText(playIcon);
        if (btnPillLike != null) {
            btnPillLike.setBackground(roundedBg(currentLiked ? "#EC4899" : "#221F28", 14, null, 0));
            btnPillLike.setTextColor(Color.parseColor(currentLiked ? "#FFFFFF" : "#A1A1AA"));
        }

        if (cfCurrTitle != null) cfCurrTitle.setText(currentTitle);
        if (cfCurrArtist != null) cfCurrArtist.setText(currentArtist);
        if (txtExpTitle != null) txtExpTitle.setText(currentTitle);
        if (txtExpArtist != null) txtExpArtist.setText(currentArtist);
        if (txtExpElapsed != null) txtExpElapsed.setText(currentElapsedLabel);
        if (txtExpRemain != null) txtExpRemain.setText(currentRemainLabel);
        if (btnExpPlay != null) btnExpPlay.setText(playIcon);
        if (btnExpLike != null) {
            btnExpLike.setBackground(roundedBg(currentLiked ? "#EC4899" : "#282226", 17, null, 0));
            btnExpLike.setTextColor(Color.parseColor(currentLiked ? "#FFFFFF" : "#EC4899"));
        }
        if (waveformView != null) {
            waveformView.setProgressPct(currentProgressPct);
        }

        updateCoversUi();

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
            if (intent.hasExtra("prevCoverB64")) prevCoverB64 = intent.getStringExtra("prevCoverB64");
            if (intent.hasExtra("nextCoverB64")) nextCoverB64 = intent.getStringExtra("nextCoverB64");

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

    // Custom Waveform Progress Bar View (matches desktop widget!)
    private static class WaveformBarView extends View {
        private final Paint playedPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint unplayedPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final float[] heights = new float[] {
            0.22f, 0.35f, 0.55f, 0.42f, 0.72f, 0.88f, 0.64f, 0.95f, 0.78f, 0.50f,
            0.84f, 0.92f, 0.60f, 0.75f, 0.98f, 0.80f, 0.58f, 0.86f, 0.70f, 0.44f,
            0.66f, 0.90f, 0.76f, 0.54f, 0.82f, 0.94f, 0.68f, 0.48f, 0.74f, 0.86f,
            0.62f, 0.78f, 0.52f, 0.64f, 0.45f, 0.34f
        };
        private int progressPct = 0;

        public WaveformBarView(Context ctx) {
            super(ctx);
            playedPaint.setColor(Color.WHITE);
            unplayedPaint.setColor(Color.parseColor("#524844"));
        }

        public void setProgressPct(int pct) {
            this.progressPct = Math.max(0, Math.min(100, pct));
            invalidate();
        }

        @Override
        protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            int w = getWidth();
            int h = getHeight();
            if (w <= 0 || h <= 0) return;
            int n = heights.length;
            float step = (float) w / n;
            float barW = Math.max(3f, step * 0.54f);
            float playedCount = (n * progressPct) / 100f;

            for (int i = 0; i < n; i++) {
                float bh = Math.max(6f, h * heights[i]);
                float left = i * step + (step - barW) / 2f;
                float top = (h - bh) / 2f;
                RectF r = new RectF(left, top, left + barW, top + bh);
                canvas.drawRoundRect(r, barW / 2f, barW / 2f, i < playedCount ? playedPaint : unplayedPaint);
            }
        }
    }
}
