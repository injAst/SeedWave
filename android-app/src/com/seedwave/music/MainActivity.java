package com.seedwave.music;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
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
import android.widget.Toast;

public class MainActivity extends Activity {
    private static final String PREFS_NAME = "seedwave_prefs";
    private static final String KEY_SERVER_URL = "server_url";
    private static final String DEFAULT_SERVER_URL = "http://100.104.180.73:3001";
    private static final int FILE_CHOOSER_REQ = 1001;

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private long lastBackPress = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setVolumeControlStream(AudioManager.STREAM_MUSIC);

        Window win = getWindow();
        win.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        win.setStatusBarColor(Color.parseColor("#09090B"));
        win.setNavigationBarColor(Color.parseColor("#09090B"));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#09090B"));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        setContentView(webView);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        s.setUserAgentString(s.getUserAgentString() + " SeedWaveAndroidApp/1.0");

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
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    showOfflineScreen(getSavedServerUrl());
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

        webView.loadUrl(getSavedServerUrl());
    }

    private String getSavedServerUrl() {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        return prefs.getString(KEY_SERVER_URL, DEFAULT_SERVER_URL);
    }

    private void saveServerUrl(String raw) {
        String clean = raw == null ? "" : raw.trim().replaceAll("/+$", "");
        if (clean.isEmpty()) clean = DEFAULT_SERVER_URL;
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
            + "<div style='font-size:40px;margin-bottom:10px'>🌊</div>"
            + "<h1>Нет связи с сервером</h1>"
            + "<p>Убедись, что на телефоне включён <b>Tailscale</b> и запущен сервер SeedWave на ПК.</p>"
            + "<input id='u' value='" + safeUrl + "' placeholder='http://100.104.180.73:3001'/>"
            + "<button class='pri' onclick=\"SeedWaveAndroid.connectTo(document.getElementById('u').value)\">Подключиться</button>"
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

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        long now = System.currentTimeMillis();
        if (now - lastBackPress < 1800) {
            super.onBackPressed();
        } else {
            lastBackPress = now;
            Toast.makeText(this, "Нажми ещё раз для выхода", Toast.LENGTH_SHORT).show();
        }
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
    }
}
