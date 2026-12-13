package com.seedwave.tv;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.media.AudioManager;
import android.os.Bundle;
import android.speech.RecognizerIntent;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;

public class MainActivity extends Activity {
    private static final String PREFS_NAME = "seedwave_tv_prefs";
    private static final String KEY_SERVER_URL = "server_url";
    private static final int VOICE_REQ_CODE = 2026;
    private static final String[] DEFAULT_CANDIDATES = new String[] {
        "http://192.168.0.232:3001",
        "http://100.104.180.73:3001",
        "http://192.168.0.115:3001"
    };

    private WebView webView;
    private long lastBackPress = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#09090B"));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);
        setContentView(webView);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        s.setUserAgentString(s.getUserAgentString() + " SeedWaveTVApp/1.0 AndroidTV");

        webView.addJavascriptInterface(new TVBridge(), "SeedWaveTV");
        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    showOfflineScreen(getSavedServerUrl());
                }
            }
        });

        showLoadingScreen();
        discoverAndConnect();
    }

    private String getSavedServerUrl() {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        return prefs.getString(KEY_SERVER_URL, DEFAULT_CANDIDATES[0]);
    }

    private void saveServerUrl(String raw) {
        String clean = raw == null ? "" : raw.trim().replaceAll("/+$", "");
        if (clean.isEmpty()) clean = DEFAULT_CANDIDATES[0];
        if (!clean.startsWith("http://") && !clean.startsWith("https://")) {
            clean = clean.contains(":") ? "http://" + clean : "http://" + clean + ":3001";
        }
        getSharedPreferences(PREFS_NAME, MODE_PRIVATE).edit().putString(KEY_SERVER_URL, clean).apply();
    }

    private boolean isOnline(String baseUrl) {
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

    private void discoverAndConnect() {
        new Thread(new Runnable() {
            @Override
            public void run() {
                String saved = getSavedServerUrl();
                if (isOnline(saved)) {
                    loadOnUi(saved);
                    return;
                }
                for (String cand : DEFAULT_CANDIDATES) {
                    if (cand.equals(saved)) continue;
                    if (isOnline(cand)) {
                        saveServerUrl(cand);
                        loadOnUi(cand);
                        return;
                    }
                }
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        showOfflineScreen(saved);
                    }
                });
            }
        }).start();
    }

    private void loadOnUi(final String url) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                webView.loadUrl(url);
                webView.requestFocus();
            }
        });
    }

    private void showLoadingScreen() {
        String html = "<!doctype html><html><head><meta charset='utf-8'/>"
            + "<style>body{margin:0;height:100vh;background:radial-gradient(circle at 50% 45%,#2e1209,#09090b 65%);color:#fff;font-family:sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;}"
            + "h1{font-size:44px;margin:0 0 12px;letter-spacing:-0.02em;} p{color:#a1a1aa;font-size:20px;margin:0;}</style></head>"
            + "<body><h1>SeedWave TV</h1><p>Поиск сервера в домашней сети...</p></body></html>";
        webView.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
    }

    private void showOfflineScreen(String url) {
        String safeUrl = url.replace("'", "").replace("<", "").replace(">", "");
        String html = "<!doctype html><html><head><meta charset='utf-8'/>"
            + "<style>"
            + "body{margin:0;height:100vh;background:radial-gradient(circle at 50% 30%,#2e1209,#09090b 70%);color:#f4f4f5;font-family:sans-serif;display:flex;align-items:center;justify-content:center;}"
            + ".card{width:620px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.12);border-radius:28px;padding:40px;text-align:center;}"
            + "h1{margin:0 0 12px;font-size:34px;} p{margin:0 0 24px;font-size:18px;color:#a1a1aa;line-height:1.45;}"
            + "input{width:100%;box-sizing:border-box;padding:16px 20px;border-radius:14px;border:2px solid rgba(255,255,255,0.18);background:rgba(0,0,0,0.5);color:#fff;font-size:20px;margin-bottom:18px;outline:none;}"
            + "input:focus,button:focus{border-color:#ff4d1a;box-shadow:0 0 0 4px rgba(255,77,26,0.4);}"
            + "button{width:100%;padding:16px;border-radius:14px;border:2px solid transparent;font-size:20px;font-weight:700;cursor:pointer;margin-bottom:12px;background:linear-gradient(135deg,#ff4d1a,#f59e0b);color:#fff;outline:none;}"
            + ".sec{background:rgba(255,255,255,0.08);color:#fff;}"
            + "</style></head><body><div class='card'>"
            + "<h1>Сервер SeedWave не найден</h1>"
            + "<p>Убедись, что телевизор и ПК в одном Wi-Fi и на ПК запущен SeedWave.<br/>Введи IP-адрес ПК (например 192.168.0.232:3001):</p>"
            + "<input id='u' value='" + safeUrl + "'/>"
            + "<button id='btnGo' onclick=\"SeedWaveTV.connectTo(document.getElementById('u').value)\">Подключиться</button>"
            + "<button class='sec' onclick='SeedWaveTV.autoDiscover()'>Найти сервер автоматически</button>"
            + "</div><script>document.getElementById('btnGo').focus();</script></body></html>";
        webView.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getAction() == KeyEvent.ACTION_DOWN) {
            int code = event.getKeyCode();
            if (code == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE || code == KeyEvent.KEYCODE_MEDIA_PLAY || code == KeyEvent.KEYCODE_MEDIA_PAUSE) {
                webView.evaluateJavascript("window.__seedwaveTVKey && window.__seedwaveTVKey('playpause')", null);
                return true;
            }
            if (code == KeyEvent.KEYCODE_MEDIA_NEXT || code == KeyEvent.KEYCODE_CHANNEL_UP) {
                webView.evaluateJavascript("window.__seedwaveTVKey && window.__seedwaveTVKey('next')", null);
                return true;
            }
            if (code == KeyEvent.KEYCODE_MEDIA_PREVIOUS || code == KeyEvent.KEYCODE_CHANNEL_DOWN) {
                webView.evaluateJavascript("window.__seedwaveTVKey && window.__seedwaveTVKey('prev')", null);
                return true;
            }
            if (code == KeyEvent.KEYCODE_SEARCH || code == KeyEvent.KEYCODE_VOICE_ASSIST || code == KeyEvent.KEYCODE_ASSIST) {
                launchVoiceRecognizer();
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }

    private void launchVoiceRecognizer() {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                    intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                    intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ru-RU");
                    intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "Скажи: «Включи мою волну», «Дальше» или название трека...");
                    startActivityForResult(intent, VOICE_REQ_CODE);
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "Голосовой ввод не поддерживается на этом ТВ", Toast.LENGTH_SHORT).show();
                }
            }
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == VOICE_REQ_CODE && resultCode == RESULT_OK && data != null) {
            ArrayList<String> matches = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            if (matches != null && !matches.isEmpty()) {
                String text = matches.get(0);
                if (text != null && !text.trim().isEmpty()) {
                    String escaped = text.replace("\\", "\\\\").replace("'", "\\'").replace("\n", " ");
                    webView.evaluateJavascript("window.__seedwaveTVVoice && window.__seedwaveTVVoice('" + escaped + "')", null);
                }
            }
        }
    }

    @Override
    public void onBackPressed() {
        long now = System.currentTimeMillis();
        if (now - lastBackPress < 1800) {
            super.onBackPressed();
        } else {
            lastBackPress = now;
            webView.evaluateJavascript("window.__seedwaveTVKey && window.__seedwaveTVKey('back')", null);
            Toast.makeText(this, "Нажми «Назад» ещё раз для выхода", Toast.LENGTH_SHORT).show();
        }
    }

    public class TVBridge {
        @JavascriptInterface
        public void connectTo(final String url) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    saveServerUrl(url);
                    showLoadingScreen();
                    loadOnUi(getSavedServerUrl());
                }
            });
        }

        @JavascriptInterface
        public void autoDiscover() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    showLoadingScreen();
                    discoverAndConnect();
                }
            });
        }

        @JavascriptInterface
        public void startVoiceSearch() {
            launchVoiceRecognizer();
        }
    }
}
