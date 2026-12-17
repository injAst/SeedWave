package com.seedwave.music;

import android.Manifest;
import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.ImageFormat;
import android.graphics.Rect;
import android.graphics.YuvImage;
import android.graphics.drawable.GradientDrawable;
import android.hardware.Camera;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.util.Base64;
import android.view.Gravity;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONArray;

import java.io.ByteArrayOutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

public class MainActivity extends Activity {
    private static final String PREFS_NAME = "seedwave_prefs";
    private static final String KEY_SERVER_URL = "server_url";
    private static final String KEY_KNOWN_SERVERS = "known_servers_json";
    private static final String[] DEFAULT_SERVERS = new String[] {
        "http://100.104.180.73:3001",
        "http://192.168.0.232:3001",
        "http://100.76.100.67:3001",
        "http://192.168.0.115:3001"
    };
    private static final int FILE_CHOOSER_REQ = 1001;
    private static final int CAMERA_PERM_REQ = 1002;

    private static MainActivity activeInstance;

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private long lastBackPress = 0;
    private int lastSafeTopDp = 0;
    private int lastSafeBottomDp = 0;
    private FrameLayout qrOverlay;
    private Camera qrCamera;
    private long lastQrFrameTs = 0;
    private BroadcastReceiver noisyReceiver;

    private void injectSafeAreaVars() {
        if (webView == null) return;
        final String js = "document.documentElement.style.setProperty('--android-safe-top','" + lastSafeTopDp + "px');"
            + "document.documentElement.style.setProperty('--android-safe-bottom','" + lastSafeBottomDp + "px');";
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (webView != null) webView.evaluateJavascript(js, null);
            }
        });
    }

    private String lastTitle = "SeedWave";
    private String lastArtist = "Музыка";
    private String lastElapsedLabel = "0:00";
    private String lastRemainLabel = "-0:00";
    private String lastCoverB64 = "";
    private String lastPrevCoverB64 = "";
    private String lastNextCoverB64 = "";
    private int lastProgressPct = 0;
    private boolean lastPlaying = false;
    private boolean lastLiked = false;
    private boolean hasTrackLoaded = false;

    public static void dispatchMediaCommand(final String cmd) {
        final MainActivity inst = activeInstance;
        if (inst == null || inst.webView == null) return;
        inst.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                inst.webView.evaluateJavascript("window.__seedwaveMobileCmd && window.__seedwaveMobileCmd('" + cmd + "')", null);
            }
        });
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        activeInstance = this;
        setVolumeControlStream(AudioManager.STREAM_MUSIC);

        Window win = getWindow();
        win.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        win.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS | WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);
        win.setStatusBarColor(Color.TRANSPARENT);
        win.setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= 29) {
            win.setStatusBarContrastEnforced(false);
            win.setNavigationBarContrastEnforced(false);
        }
        if (Build.VERSION.SDK_INT >= 30) {
            WindowManager.LayoutParams lp = win.getAttributes();
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
            win.setAttributes(lp);
            win.setDecorFitsSystemWindows(false);
        } else {
            if (Build.VERSION.SDK_INT >= 28) {
                WindowManager.LayoutParams lp = win.getAttributes();
                lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                win.setAttributes(lp);
            }
            win.getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            );
        }

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#09090B"));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setFitsSystemWindows(false);
        setContentView(webView);

        // Auto-pause when Bluetooth headphones / car audio disconnect (#19)
        noisyReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (intent != null && AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) {
                    dispatchMediaCommand("pause");
                }
            }
        };
        try {
            registerReceiver(noisyReceiver, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
        } catch (Throwable ignored) {}

        // Android 13/14/15 Predictive Back gesture interception (routes system edge-swipe Back into SeedWave!)
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                new OnBackInvokedCallback() {
                    @Override
                    public void onBackInvoked() {
                        triggerBackNavigation();
                    }
                }
            );
        }
        if (webView.getParent() instanceof View) {
            ((View) webView.getParent()).setFitsSystemWindows(false);
        }

        // Consume system window insets so WebView draws 100% edge-to-edge behind status bar & camera cutout,
        // while injecting exact dp heights into CSS variables so headers/bottom-nav never collide with clock/cutout!
        webView.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override
            public android.view.WindowInsets onApplyWindowInsets(View v, android.view.WindowInsets insets) {
                float density = getResources().getDisplayMetrics().density;
                if (density <= 0f) density = 1f;
                int topPx;
                int bottomPx;
                if (Build.VERSION.SDK_INT >= 30) {
                    android.graphics.Insets bars = insets.getInsets(
                        android.view.WindowInsets.Type.systemBars() | android.view.WindowInsets.Type.displayCutout()
                    );
                    topPx = bars.top;
                    bottomPx = bars.bottom;
                } else {
                    topPx = insets.getSystemWindowInsetTop();
                    bottomPx = insets.getSystemWindowInsetBottom();
                }
                lastSafeTopDp = Math.round(topPx / density);
                lastSafeBottomDp = Math.round(bottomPx / density);
                injectSafeAreaVars();
                if (Build.VERSION.SDK_INT >= 30) {
                    return android.view.WindowInsets.CONSUMED;
                }
                return insets.consumeSystemWindowInsets();
            }
        });
        webView.requestApplyInsets();

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        s.setUserAgentString(s.getUserAgentString() + " SeedWaveAndroidApp/2.1");

        webView.addJavascriptInterface(new SeedWaveBridge(), "SeedWaveAndroid");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String url = uri.toString();
                if (url.startsWith("http://") || url.startsWith("https://")) {
                    String host = uri.getHost();
                    if (host != null && (host.startsWith("100.") || host.startsWith("192.168.") || host.startsWith("10.") || host.equals("localhost") || host.equals("injast") || host.endsWith(".ts.net"))) {
                        return false;
                    }
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                        return true;
                    } catch (Exception ignored) {
                    }
                }
                return false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                injectSafeAreaVars();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    discoverAndConnect(false);
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> filePathCallback, FileChooserParams fileChooserParams) {
                if (MainActivity.this.filePathCallback != null) {
                    MainActivity.this.filePathCallback.onReceiveValue(null);
                }
                MainActivity.this.filePathCallback = filePathCallback;
                try {
                    Intent intent = fileChooserParams.createIntent();
                    startActivityForResult(intent, FILE_CHOOSER_REQ);
                    return true;
                } catch (Exception e) {
                    MainActivity.this.filePathCallback = null;
                    return false;
                }
            }
        });

        showLoadingScreen();
        discoverAndConnect(true);
    }

    private List<String> getCandidateServers() {
        Set<String> set = new LinkedHashSet<String>();
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        String saved = prefs.getString(KEY_SERVER_URL, "");
        if (saved != null && !saved.trim().isEmpty()) set.add(saved.trim());
        String json = prefs.getString(KEY_KNOWN_SERVERS, "[]");
        try {
            JSONArray arr = new JSONArray(json);
            for (int i = 0; i < arr.length(); i++) {
                String u = arr.optString(i, "").trim().replaceAll("/+$", "");
                if (!u.isEmpty() && !u.contains("localhost") && !u.contains("127.0.0.1")) {
                    set.add(u);
                }
            }
        } catch (Exception ignored) {
        }
        for (String d : DEFAULT_SERVERS) set.add(d);
        return new ArrayList<String>(set);
    }

    private boolean isServerReachable(String baseUrl) {
        HttpURLConnection conn = null;
        try {
            URL u = new URL(baseUrl + "/api/network");
            conn = (HttpURLConnection) u.openConnection();
            conn.setConnectTimeout(1800);
            conn.setReadTimeout(1800);
            conn.setRequestMethod("GET");
            return conn.getResponseCode() == 200;
        } catch (Exception e) {
            return false;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private void discoverAndConnect(final boolean preferSaved) {
        new Thread(new Runnable() {
            @Override
            public void run() {
                final List<String> candidates = getCandidateServers();
                if (preferSaved && !candidates.isEmpty() && isServerReachable(candidates.get(0))) {
                    final String okUrl = candidates.get(0);
                    runOnUiThread(new Runnable() {
                        @Override public void run() { webView.loadUrl(okUrl); }
                    });
                    return;
                }
                final AtomicReference<String> winner = new AtomicReference<String>(null);
                final CountDownLatch latch = new CountDownLatch(candidates.size());
                for (final String url : candidates) {
                    new Thread(new Runnable() {
                        @Override
                        public void run() {
                            try {
                                if (winner.get() == null && isServerReachable(url)) {
                                    winner.compareAndSet(null, url);
                                }
                            } finally {
                                latch.countDown();
                            }
                        }
                    }).start();
                }
                try {
                    latch.await(2500, TimeUnit.MILLISECONDS);
                } catch (InterruptedException ignored) {
                }
                final String found = winner.get();
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        if (found != null) {
                            saveServerUrl(found);
                            webView.loadUrl(found);
                        } else {
                            showOfflineScreen(getSavedServerUrl());
                        }
                    }
                });
            }
        }).start();
    }

    private void showLoadingScreen() {
        String html = "<!doctype html><html><head><meta charset='utf-8'/>"
            + "<meta name='viewport' content='width=device-width,initial-scale=1'/>"
            + "<style>body{margin:0;height:100vh;background:radial-gradient(circle at 50% 35%,#2b120a,#09090b 65%);color:#fff;font-family:sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;}"
            + "h1{font-size:28px;margin:0 0 8px;} p{color:#a1a1aa;font-size:14px;margin:0;}</style></head>"
            + "<body><h1>SeedWave</h1><p>Поиск доступного сервера...</p></body></html>";
        webView.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
    }

    private void sendIslandIntent(String action) {
        try {
            Intent i = new Intent(this, IslandService.class);
            i.setAction(action);
            i.putExtra("title", lastTitle);
            i.putExtra("artist", lastArtist);
            i.putExtra("playing", lastPlaying);
            i.putExtra("liked", lastLiked);
            i.putExtra("progressPct", lastProgressPct);
            i.putExtra("elapsedLabel", lastElapsedLabel);
            i.putExtra("remainLabel", lastRemainLabel);
            IslandService.sharedCoverB64 = lastCoverB64 != null ? lastCoverB64 : "";
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(i);
            } else {
                startService(i);
            }
        } catch (Exception ignored) {
        }
    }

    private boolean canOverlay() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(this);
    }

    @Override
    protected void onResume() {
        super.onResume();
        activeInstance = this;
        if (hasTrackLoaded) {
            sendIslandIntent(IslandService.ACTION_HIDE);
        }
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (canOverlay() && hasTrackLoaded) {
            sendIslandIntent(IslandService.ACTION_SHOW);
        }
    }

    @Override
    protected void onStop() {
        super.onStop();
        if (canOverlay() && hasTrackLoaded) {
            sendIslandIntent(IslandService.ACTION_SHOW);
        }
    }

    @Override
    protected void onDestroy() {
        if (activeInstance == this) activeInstance = null;
        if (noisyReceiver != null) {
            try { unregisterReceiver(noisyReceiver); } catch (Throwable ignored) {}
            noisyReceiver = null;
        }
        try {
            Intent i = new Intent(this, IslandService.class);
            i.setAction(IslandService.ACTION_STOP);
            startService(i);
        } catch (Exception ignored) {
        }
        super.onDestroy();
    }

    private String getSavedServerUrl() {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        return prefs.getString(KEY_SERVER_URL, DEFAULT_SERVERS[0]);
    }

    private void saveServerUrl(String raw) {
        String clean = raw == null ? "" : raw.trim().replaceAll("/+$", "");
        if (clean.isEmpty()) clean = DEFAULT_SERVERS[0];
        if (!clean.startsWith("http://") && !clean.startsWith("https://")) {
            clean = clean.contains(":") ? "http://" + clean : "http://" + clean + ":3001";
        }
        getSharedPreferences(PREFS_NAME, MODE_PRIVATE).edit().putString(KEY_SERVER_URL, clean).apply();
    }

    private void showOfflineScreen(String url) {
        String safeUrl = url.replace("'", "").replace("<", "").replace(">", "");
        String html = "<!doctype html><html><head><meta charset='utf-8'/>"
            + "<meta name='viewport' content='width=device-width,initial-scale=1'/>"
            + "<style>"
            + "body{margin:0;min-height:100vh;background:radial-gradient(circle at 50% 20%,#2a120a,#09090b 65%);color:#f4f4f5;font-family:sans-serif;display:flex;align-items:center;justify-content:center;padding:24px;box-sizing:border-box;}"
            + ".card{width:100%;max-width:360px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.1);border-radius:22px;padding:24px;text-align:center;}"
            + "h1{margin:0 0 8px;font-size:22px;} p{margin:0 0 18px;font-size:13.5px;color:#a1a1aa;line-height:1.45;}"
            + "input{width:100%;box-sizing:border-box;padding:12px 14px;border-radius:12px;border:1px solid rgba(255,255,255,0.14);background:rgba(0,0,0,0.45);color:#fff;font-size:14px;margin-bottom:12px;}"
            + "button{width:100%;padding:13px;border-radius:12px;border:none;font-size:14px;font-weight:700;cursor:pointer;margin-bottom:10px;}"
            + ".pri{background:linear-gradient(135deg,#ff4d1a,#f59e0b);color:#fff;}"
            + ".sec{background:rgba(255,255,255,0.08);color:#f4f4f5;}"
            + "</style></head><body><div class='card'>"
            + "<h1>Нет связи с сервером</h1>"
            + "<p>Убедись, что на телефоне включён <b>Tailscale</b> и запущен сервер SeedWave на ПК.</p>"
            + "<input id='u' value='" + safeUrl + "' placeholder='http://100.104.180.73:3001'/>"
            + "<button class='pri' onclick=\"SeedWaveAndroid.connectTo(document.getElementById('u').value)\">Подключиться</button>"
            + "<button class='sec' onclick='SeedWaveAndroid.autoDiscover()'>Найти открытый сервер</button>"
            + "<button class='sec' onclick='SeedWaveAndroid.openTailscale()'>Открыть Tailscale</button>"
            + "</div></body></html>";
        webView.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER_REQ && filePathCallback != null) {
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int count = data.getClipData().getItemCount();
                    results = new Uri[count];
                    for (int i = 0; i < count; i++) {
                        results[i] = data.getClipData().getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    results = new Uri[]{ data.getData() };
                }
            }
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
        }
    }

    private void handleRootBackExit() {
        long now = System.currentTimeMillis();
        if (now - lastBackPress < 2000) {
            if (canOverlay() && hasTrackLoaded) {
                moveTaskToBack(true);
            } else {
                finish();
            }
        } else {
            lastBackPress = now;
            Toast.makeText(this, "Сделай жест ещё раз, чтобы свернуть", Toast.LENGTH_SHORT).show();
        }
    }

    private void triggerBackNavigation() {
        if (webView != null) {
            webView.evaluateJavascript(
                "(function(){ return Boolean(window.__seedwaveHandleBack && window.__seedwaveHandleBack()); })()",
                new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String value) {
                        if ("true".equals(value)) {
                            return;
                        }
                        if (webView != null && webView.canGoBack()) {
                            webView.goBack();
                            return;
                        }
                        handleRootBackExit();
                    }
                }
            );
            return;
        }
        handleRootBackExit();
    }

    @Override
    public void onBackPressed() {
        triggerBackNavigation();
    }

    public class SeedWaveBridge {
        @JavascriptInterface
        public void connectTo(final String url) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    saveServerUrl(url);
                    webView.loadUrl(getSavedServerUrl());
                }
            });
        }

        @JavascriptInterface
        public void autoDiscover() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    showLoadingScreen();
                    discoverAndConnect(false);
                }
            });
        }

        @JavascriptInterface
        public void saveKnownServers(final String jsonArray) {
            if (jsonArray != null && jsonArray.startsWith("[")) {
                getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                    .edit()
                    .putString(KEY_KNOWN_SERVERS, jsonArray)
                    .apply();
            }
        }

        @JavascriptInterface
        public void openTailscale() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    Intent launch = getPackageManager().getLaunchIntentForPackage("com.tailscale.ipn");
                    if (launch != null) {
                        startActivity(launch);
                    } else {
                        try {
                            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=com.tailscale.ipn")));
                        } catch (Exception ignored) {
                        }
                    }
                }
            });
        }

        @JavascriptInterface
        public void updatePlaybackState(
            final String title,
            final String artist,
            final boolean playing,
            final int progressPct,
            final String elapsedLabel,
            final String remainLabel,
            final boolean liked,
            final String coverB64,
            final String prevCoverB64,
            final String nextCoverB64
        ) {
            lastTitle = (title != null && !title.isEmpty()) ? title : "SeedWave";
            lastArtist = (artist != null && !artist.isEmpty()) ? artist : "Музыка";
            lastPlaying = playing;
            lastLiked = liked;
            lastProgressPct = progressPct;
            lastElapsedLabel = (elapsedLabel != null && !elapsedLabel.isEmpty()) ? elapsedLabel : "0:00";
            lastRemainLabel = (remainLabel != null && !remainLabel.isEmpty()) ? remainLabel : "-0:00";
            if (coverB64 != null) {
                lastCoverB64 = coverB64;
                IslandService.sharedCoverB64 = coverB64;
            }
            if (prevCoverB64 != null) lastPrevCoverB64 = prevCoverB64;
            if (nextCoverB64 != null) lastNextCoverB64 = nextCoverB64;
            hasTrackLoaded = (title != null && !title.isEmpty());
            SeedWaveWidgetProvider.updateAllWidgets(MainActivity.this, lastTitle, lastArtist, lastPlaying);
            if (hasTrackLoaded) {
                sendIslandIntent(IslandService.ACTION_UPDATE);
            }
        }

        @JavascriptInterface
        public void setSystemBarColor(final String colorStr) {
            if (colorStr == null || colorStr.trim().isEmpty()) return;
            final int parsed = parseCssColor(colorStr.trim(), Color.parseColor("#09090B"));
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        Window win = getWindow();
                        win.setStatusBarColor(parsed);
                        win.setNavigationBarColor(parsed);
                        if (webView != null) webView.setBackgroundColor(parsed);
                    } catch (Exception ignored) {
                    }
                }
            });
        }

        private int parseCssColor(String s, int fallback) {
            try {
                if (s.startsWith("#")) return Color.parseColor(s);
                if (s.startsWith("rgb")) {
                    int open = s.indexOf('(');
                    int close = s.indexOf(')');
                    if (open > 0 && close > open) {
                        String[] parts = s.substring(open + 1, close).split(",");
                        if (parts.length >= 3) {
                            int r = Math.max(0, Math.min(255, Integer.parseInt(parts[0].trim())));
                            int g = Math.max(0, Math.min(255, Integer.parseInt(parts[1].trim())));
                            int b = Math.max(0, Math.min(255, Integer.parseInt(parts[2].trim())));
                            return Color.rgb(r, g, b);
                        }
                    }
                }
            } catch (Exception ignored) {
            }
            return fallback;
        }

        @JavascriptInterface
        public boolean hasOverlayPermission() {
            return canOverlay();
        }

        @JavascriptInterface
        public void shareText(final String title, final String text) {
            if (text == null || text.trim().isEmpty()) return;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        Intent sendIntent = new Intent(Intent.ACTION_SEND);
                        sendIntent.setType("text/plain");
                        if (title != null && !title.trim().isEmpty()) {
                            sendIntent.putExtra(Intent.EXTRA_SUBJECT, title);
                        }
                        sendIntent.putExtra(Intent.EXTRA_TEXT, text);
                        Intent chooser = Intent.createChooser(sendIntent, "Поделиться треком");
                        startActivity(chooser);
                    } catch (Throwable ignored) {}
                }
            });
        }

        @JavascriptInterface
        public void requestOverlayPermission() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(MainActivity.this)) {
                        Intent intent = new Intent(
                            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                            Uri.parse("package:" + getPackageName())
                        );
                        startActivity(intent);
                        Toast.makeText(MainActivity.this, "Включи «Поверх других приложений» для SeedWave", Toast.LENGTH_LONG).show();
                    } else {
                        Toast.makeText(MainActivity.this, "Плавающий остров уже разрешён! Сверни приложение во время музыки.", Toast.LENGTH_LONG).show();
                    }
                }
            });
        }

        @JavascriptInterface
        public void startNativeQrScan() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                        && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                        requestPermissions(new String[] { Manifest.permission.CAMERA }, CAMERA_PERM_REQ);
                        return;
                    }
                    openNativeQrScanner();
                }
            });
        }

        @JavascriptInterface
        public void stopNativeQrScan() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    closeNativeQrScanner();
                }
            });
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == CAMERA_PERM_REQ) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                openNativeQrScanner();
            } else {
                Toast.makeText(this, "Нужно разрешение на камеру для сканирования QR", Toast.LENGTH_LONG).show();
            }
        }
    }

    @SuppressWarnings("deprecation")
    private void openNativeQrScanner() {
        closeNativeQrScanner();
        try {
            final FrameLayout root = (FrameLayout) findViewById(android.R.id.content);
            if (root == null) return;

            final FrameLayout overlay = new FrameLayout(this);
            overlay.setBackgroundColor(Color.BLACK);
            overlay.setClickable(true);

            final SurfaceView surfaceView = new SurfaceView(this);
            overlay.addView(surfaceView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ));

            // Orange viewfinder square in the center
            float density = getResources().getDisplayMetrics().density;
            int boxSize = Math.round(240 * density);
            View reticle = new View(this);
            GradientDrawable border = new GradientDrawable();
            border.setColor(Color.TRANSPARENT);
            border.setCornerRadius(20 * density);
            border.setStroke(Math.round(3 * density), Color.parseColor("#FF4D1A"));
            reticle.setBackground(border);
            FrameLayout.LayoutParams reticleLp = new FrameLayout.LayoutParams(boxSize, boxSize, Gravity.CENTER);
            overlay.addView(reticle, reticleLp);

            // Top title hint
            TextView hint = new TextView(this);
            hint.setText("Наведи камеру на QR-код");
            hint.setTextColor(Color.WHITE);
            hint.setTextSize(17);
            hint.setGravity(Gravity.CENTER);
            hint.setPadding(Math.round(16 * density), Math.round(48 * density), Math.round(16 * density), Math.round(12 * density));
            overlay.addView(hint, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.TOP
            ));

            // Bottom close button
            TextView closeBtn = new TextView(this);
            closeBtn.setText("Закрыть");
            closeBtn.setTextColor(Color.WHITE);
            closeBtn.setTextSize(15);
            closeBtn.setGravity(Gravity.CENTER);
            GradientDrawable btnBg = new GradientDrawable();
            btnBg.setColor(Color.parseColor("#CC141417"));
            btnBg.setCornerRadius(99 * density);
            btnBg.setStroke(Math.round(1 * density), Color.parseColor("#44FFFFFF"));
            closeBtn.setBackground(btnBg);
            closeBtn.setPadding(Math.round(28 * density), Math.round(12 * density), Math.round(28 * density), Math.round(12 * density));
            closeBtn.setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    closeNativeQrScanner();
                }
            });
            FrameLayout.LayoutParams closeLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL
            );
            closeLp.bottomMargin = Math.round(46 * density);
            overlay.addView(closeBtn, closeLp);

            qrOverlay = overlay;
            root.addView(overlay, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ));

            SurfaceHolder holder = surfaceView.getHolder();
            holder.addCallback(new SurfaceHolder.Callback() {
                @Override
                public void surfaceCreated(SurfaceHolder h) {
                    try {
                        qrCamera = Camera.open(Camera.CameraInfo.CAMERA_FACING_BACK);
                        qrCamera.setDisplayOrientation(90);
                        Camera.Parameters params = qrCamera.getParameters();
                        List<String> focusModes = params.getSupportedFocusModes();
                        if (focusModes != null && focusModes.contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE)) {
                            params.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE);
                        }
                        List<Camera.Size> sizes = params.getSupportedPreviewSizes();
                        if (sizes != null && !sizes.isEmpty()) {
                            Camera.Size best = sizes.get(0);
                            int bestDiff = Integer.MAX_VALUE;
                            for (Camera.Size s : sizes) {
                                int diff = Math.abs(s.width - 720);
                                if (diff < bestDiff) {
                                    bestDiff = diff;
                                    best = s;
                                }
                            }
                            params.setPreviewSize(best.width, best.height);
                        }
                        qrCamera.setParameters(params);
                        qrCamera.setPreviewDisplay(h);
                        qrCamera.setPreviewCallback(new Camera.PreviewCallback() {
                            @Override
                            public void onPreviewFrame(byte[] data, Camera camera) {
                                long now = System.currentTimeMillis();
                                if (now - lastQrFrameTs < 350 || data == null || webView == null) return;
                                lastQrFrameTs = now;
                                try {
                                    Camera.Size sz = camera.getParameters().getPreviewSize();
                                    YuvImage yuv = new YuvImage(data, ImageFormat.NV21, sz.width, sz.height, null);
                                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                                    yuv.compressToJpeg(new Rect(0, 0, sz.width, sz.height), 65, out);
                                    final String b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
                                    runOnUiThread(new Runnable() {
                                        @Override
                                        public void run() {
                                            if (webView != null && qrOverlay != null) {
                                                webView.evaluateJavascript(
                                                    "window.__seedwaveOnQrFrame && window.__seedwaveOnQrFrame('" + b64 + "');",
                                                    null
                                                );
                                            }
                                        }
                                    });
                                } catch (Throwable ignored) {}
                            }
                        });
                        qrCamera.startPreview();
                    } catch (Throwable e) {
                        Toast.makeText(MainActivity.this, "Не удалось открыть камеру", Toast.LENGTH_SHORT).show();
                        closeNativeQrScanner();
                    }
                }

                @Override
                public void surfaceChanged(SurfaceHolder h, int format, int width, int height) {}

                @Override
                public void surfaceDestroyed(SurfaceHolder h) {
                    releaseQrCamera();
                }
            });
        } catch (Throwable e) {
            closeNativeQrScanner();
        }
    }

    @SuppressWarnings("deprecation")
    private void releaseQrCamera() {
        if (qrCamera != null) {
            try {
                qrCamera.setPreviewCallback(null);
                qrCamera.stopPreview();
                qrCamera.release();
            } catch (Throwable ignored) {}
            qrCamera = null;
        }
    }

    private void closeNativeQrScanner() {
        releaseQrCamera();
        if (qrOverlay != null) {
            try {
                ViewGroup parent = (ViewGroup) qrOverlay.getParent();
                if (parent != null) parent.removeView(qrOverlay);
            } catch (Throwable ignored) {}
            qrOverlay = null;
        }
    }
}
