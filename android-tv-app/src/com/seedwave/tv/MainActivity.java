package com.seedwave.tv;

import android.Manifest;
import android.app.Activity;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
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
    private static final String PREFS_NAME = "seedwave_tv_prefs";
    private static final String KEY_SERVER_URL = "server_url";
    private static final String KEY_KNOWN_SERVERS = "known_servers_json";
    private static final int AUDIO_PERM_REQ = 2027;
    private static final String[] DEFAULT_CANDIDATES = new String[] {
        "http://192.168.0.232:3001",
        "http://192.168.0.115:3001",
        "http://100.104.180.73:3001",
        "http://100.76.100.67:3001"
    };

    private WebView webView;
    private volatile boolean isRecordingVoice = false;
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
        s.setUserAgentString(s.getUserAgentString() + " SeedWaveTVApp/2.1 AndroidTV");

        webView.addJavascriptInterface(new TVBridge(), "SeedWaveTV");
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        request.grant(request.getResources());
                    }
                });
            }
        });
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    discoverAndConnect();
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
        for (String cand : DEFAULT_CANDIDATES) set.add(cand);
        return new ArrayList<String>(set);
    }

    private void discoverAndConnect() {
        new Thread(new Runnable() {
            @Override
            public void run() {
                final List<String> candidates = getCandidateServers();
                final AtomicReference<String> winner = new AtomicReference<String>(null);
                final CountDownLatch latch = new CountDownLatch(candidates.size());
                for (final String cand : candidates) {
                    new Thread(new Runnable() {
                        @Override
                        public void run() {
                            try {
                                if (winner.get() == null && isOnline(cand)) {
                                    winner.compareAndSet(null, cand);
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
                if (found != null) {
                    saveServerUrl(found);
                    loadOnUi(found);
                } else {
                    runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            showOfflineScreen(getSavedServerUrl());
                        }
                    });
                }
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
                startVoiceWithPermission();
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }

    private void showToastUi(final String msg) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Toast.makeText(MainActivity.this, msg, Toast.LENGTH_SHORT).show();
            }
        });
    }

    private void deliverVoiceText(final String text) {
        if (text == null || text.trim().isEmpty()) {
            showToastUi("Команда не распознана — попробуй ещё раз");
            return;
        }
        final String escaped = text.replace("\\", "\\\\").replace("'", "\\'").replace("\n", " ");
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                webView.evaluateJavascript("window.__seedwaveTVVoice && window.__seedwaveTVVoice('" + escaped + "')", null);
            }
        });
    }

    private void startVoiceWithPermission() {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (Build.VERSION.SDK_INT >= 23 && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{ Manifest.permission.RECORD_AUDIO }, AUDIO_PERM_REQ);
                    return;
                }
                recordAndRecognizeOnServer();
            }
        });
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == AUDIO_PERM_REQ) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                recordAndRecognizeOnServer();
            } else {
                showToastUi("Нужен доступ к микрофону пульта для голосовых команд");
            }
        }
    }

    // Direct 16kHz PCM recording via Android AudioRecord -> SeedWave local Whisper server (works on Yandex TV YaOS without Google!)
    private void recordAndRecognizeOnServer() {
        if (isRecordingVoice) return;
        isRecordingVoice = true;

        new Thread(new Runnable() {
            @Override
            public void run() {
                AudioRecord recorder = null;
                try {
                    int[] rates = new int[] { 16000, 44100, 48000 };
                    int[] sources = new int[] {
                        MediaRecorder.AudioSource.VOICE_RECOGNITION,
                        MediaRecorder.AudioSource.MIC,
                        MediaRecorder.AudioSource.DEFAULT
                    };
                    int usedRate = 16000;
                    for (int rate : rates) {
                        int minBuf = AudioRecord.getMinBufferSize(
                            rate,
                            AudioFormat.CHANNEL_IN_MONO,
                            AudioFormat.ENCODING_PCM_16BIT
                        );
                        if (minBuf <= 0) continue;
                        int bufSize = Math.max(minBuf * 2, 8192);
                        for (int src : sources) {
                            try {
                                AudioRecord candidate = new AudioRecord(
                                    src,
                                    rate,
                                    AudioFormat.CHANNEL_IN_MONO,
                                    AudioFormat.ENCODING_PCM_16BIT,
                                    bufSize
                                );
                                if (candidate.getState() == AudioRecord.STATE_INITIALIZED) {
                                    recorder = candidate;
                                    usedRate = rate;
                                    break;
                                } else {
                                    candidate.release();
                                }
                            } catch (Exception ignored) {
                            }
                        }
                        if (recorder != null) break;
                    }

                    if (recorder == null) {
                        showToastUi("Не удалось открыть микрофон пульта");
                        return;
                    }

                    showToastUi("Говорите в пульт (3.5 сек)...");
                    recorder.startRecording();

                    ByteArrayOutputStream pcmOut = new ByteArrayOutputStream();
                    byte[] chunk = new byte[4096];
                    long endAt = System.currentTimeMillis() + 3500;
                    while (System.currentTimeMillis() < endAt) {
                        int n = recorder.read(chunk, 0, chunk.length);
                        if (n > 0) pcmOut.write(chunk, 0, n);
                    }
                    recorder.stop();
                    recorder.release();
                    recorder = null;

                    byte[] pcmBytes = pcmOut.toByteArray();
                    if (pcmBytes.length < 3200) {
                        showToastUi("Микрофон не передал звук");
                        return;
                    }

                    showToastUi("Распознаю команду...");
                    String baseUrl = getSavedServerUrl();
                    try {
                        final String[] cur = new String[1];
                        final Object lock = new Object();
                        runOnUiThread(new Runnable() {
                            @Override
                            public void run() {
                                synchronized (lock) {
                                    cur[0] = webView != null ? webView.getUrl() : null;
                                    lock.notifyAll();
                                }
                            }
                        });
                        synchronized (lock) {
                            lock.wait(500);
                        }
                        if (cur[0] != null && cur[0].startsWith("http")) {
                            URL parsed = new URL(cur[0]);
                            baseUrl = parsed.getProtocol() + "://" + parsed.getHost() + (parsed.getPort() > 0 ? ":" + parsed.getPort() : "");
                        }
                    } catch (Exception ignored) {
                    }
                    URL url = new URL(baseUrl.replaceAll("/+$", "") + "/api/voice/recognize");
                    HttpURLConnection conn = (HttpURLConnection) url.openConnection();
                    conn.setRequestMethod("POST");
                    conn.setDoOutput(true);
                    conn.setConnectTimeout(5000);
                    conn.setReadTimeout(35000);
                    conn.setRequestProperty("Content-Type", "application/octet-stream");
                    conn.setRequestProperty("x-sample-rate", String.valueOf(usedRate));
                    OutputStream os = conn.getOutputStream();
                    os.write(pcmBytes);
                    os.flush();
                    os.close();

                    int status = conn.getResponseCode();
                    BufferedReader br = new BufferedReader(
                        new InputStreamReader(status >= 200 && status < 300 ? conn.getInputStream() : conn.getErrorStream(), "UTF-8")
                    );
                    StringBuilder sb = new StringBuilder();
                    String line;
                    while ((line = br.readLine()) != null) sb.append(line);
                    br.close();
                    conn.disconnect();

                    if (status == 200) {
                        JSONObject json = new JSONObject(sb.toString());
                        if (json.optBoolean("silent", false)) {
                            showToastUi("Микрофон не услышал голос — удерживайте кнопку микрофона или проверьте пульт");
                            return;
                        }
                        String text = json.optString("text", "").trim();
                        deliverVoiceText(text);
                    } else {
                        showToastUi("Ошибка распознавания на сервере (" + status + ")");
                    }
                } catch (Exception e) {
                    showToastUi("Ошибка голоса: " + e.getMessage());
                } finally {
                    if (recorder != null) {
                        try {
                            recorder.stop();
                        } catch (Exception ignored) {
                        }
                        try {
                            recorder.release();
                        } catch (Exception ignored) {
                        }
                    }
                    isRecordingVoice = false;
                }
            }
        }).start();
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
        public void saveKnownServers(final String jsonArray) {
            if (jsonArray != null && jsonArray.startsWith("[")) {
                getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                    .edit()
                    .putString(KEY_KNOWN_SERVERS, jsonArray)
                    .apply();
            }
        }

        @JavascriptInterface
        public void startVoiceSearch() {
            startVoiceWithPermission();
        }
    }
}
