package com.kanalyric.qqmusic;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.net.Uri;
import android.os.SystemClock;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(
    name = "QQMusicNative",
    permissions = {
        @Permission(
            alias = "microphone",
            strings = { Manifest.permission.RECORD_AUDIO }
        )
    }
)
public class QQMusicNativePlugin extends Plugin {

    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final AtomicBoolean cancelRecordingFlag = new AtomicBoolean(false);

    @PluginMethod
    public void recordMicPcm16k(PluginCall call) {
        cancelRecordingFlag.set(false);
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "micPermissionCallback");
            return;
        }
        startNativeMicCapture(call);
    }

    @PermissionCallback
    private void micPermissionCallback(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            startNativeMicCapture(call);
        } else {
            call.reject("需要授予麦克风权限才能听取环境音乐并自动对轨");
        }
    }

    @PluginMethod
    public void stopMicRecording(PluginCall call) {
        cancelRecordingFlag.set(true);
        call.resolve();
    }

    @SuppressLint("MissingPermission")
    private void startNativeMicCapture(final PluginCall call) {
        final int limit = call.getBoolean("fullTrack", false) ? 600000 : 10000;
        final int durationMs = Math.max(1500, Math.min(limit, call.getInt("durationMs", 4200)));

        executor.execute(() -> {
            final int sampleRate = 16000;
            final int targetBytes = (sampleRate * durationMs / 1000) * 2; // 16-bit mono = 2 bytes/sample
            int minBuf = AudioRecord.getMinBufferSize(
                sampleRate,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT
            );
            if (minBuf <= 0) {
                minBuf = 4096;
            }
            int bufferSize = Math.max(minBuf * 2, 8192);
            if (cancelRecordingFlag.get()) { call.reject("CANCELLED"); return; }

            AudioRecord recorder = null;
            try {
                recorder = new AudioRecord(
                    MediaRecorder.AudioSource.MIC,
                    sampleRate,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    bufferSize
                );

                if (recorder.getState() != AudioRecord.STATE_INITIALIZED) {
                    call.reject("初始化手机麦克风失败，请检查是否有其他应用正在独占麦克风");
                    return;
                }

                long startRealtime = SystemClock.elapsedRealtime();
                recorder.startRecording();

                ByteArrayOutputStream baos = new ByteArrayOutputStream(targetBytes + 1024);
                byte[] chunk = new byte[2048];

                while (baos.size() < targetBytes && !cancelRecordingFlag.get()) {
                    int remaining = targetBytes - baos.size();
                    int toRead = Math.min(chunk.length, remaining);
                    int readBytes = recorder.read(chunk, 0, toRead);
                    if (readBytes > 0) {
                        baos.write(chunk, 0, readBytes);
                    } else if (readBytes < 0) {
                        break;
                    }
                }

                long captureDurationMs = SystemClock.elapsedRealtime() - startRealtime;
                recorder.stop();

                if (cancelRecordingFlag.get()) {
                    call.reject("CANCELLED");
                    return;
                }

                byte[] pcmBytes = baos.toByteArray();
                String b64 = Base64.encodeToString(pcmBytes, Base64.NO_WRAP);

                JSObject ret = new JSObject();
                ret.put("pcmBase64", b64);
                ret.put("byteLength", pcmBytes.length);
                ret.put("captureDurationMs", captureDurationMs);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("麦克风采样异常: " + e.getMessage(), e);
            } finally {
                if (recorder != null) {
                    try {
                        recorder.release();
                    } catch (Exception ignored) {}
                }
            }
        });
    }

    @PluginMethod
    public void httpRequest(PluginCall call) {
        final String initialUrl = call.getString("url");
        if (initialUrl == null || initialUrl.isEmpty()) {
            call.reject("Missing url");
            return;
        }
        final String method = call.getString("method", "GET");
        final JSObject headers = call.getObject("headers", new JSObject());
        final String body = call.getString("body");
        final boolean audio = call.getBoolean("audio", false);
        if (audio && !initialUrl.matches("https://music[.]163[.]com/song/media/outer/url[?]id=[0-9]{1,15}[.]mp3")) {
            call.reject("Invalid audio source");
            return;
        }

        executor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                String currentUrl = initialUrl;
                String currentMethod = method;
                String currentBody = body;
                int status = 0;

                for (int hop = 0; hop < 6; hop++) {
                    URL urlObj = new URL(currentUrl);
                    conn = (HttpURLConnection) urlObj.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(20000);
                    conn.setRequestMethod(currentMethod);

                    if (headers != null) {
                        Iterator<String> keys = headers.keys();
                        while (keys.hasNext()) {
                            String k = keys.next();
                            String v = headers.getString(k);
                            if (v != null && !v.isEmpty()) {
                                conn.setRequestProperty(k, v);
                            }
                        }
                    }

                    if ("POST".equalsIgnoreCase(currentMethod) && currentBody != null) {
                        conn.setDoOutput(true);
                        byte[] outBytes = currentBody.getBytes(StandardCharsets.UTF_8);
                        try (OutputStream os = conn.getOutputStream()) {
                            os.write(outBytes);
                        }
                    }

                    status = conn.getResponseCode();
                    if (
                        status == HttpURLConnection.HTTP_MOVED_PERM ||
                        status == HttpURLConnection.HTTP_MOVED_TEMP ||
                        status == HttpURLConnection.HTTP_SEE_OTHER ||
                        status == 307 ||
                        status == 308
                    ) {
                        String location = conn.getHeaderField("Location");
                        conn.disconnect();
                        conn = null;
                        if (location == null || location.isEmpty()) {
                            break;
                        }
                        URL nextUrl = new URL(urlObj, location);
                        if (headers.has("Authorization") || (headers.has("Cookie") &&
                            (!urlObj.getHost().equalsIgnoreCase(nextUrl.getHost()) ||
                             !urlObj.getProtocol().equalsIgnoreCase(nextUrl.getProtocol()) ||
                             urlObj.getPort() != nextUrl.getPort()))) {
                            call.reject("Refused authenticated redirect");
                            return;
                        }
                        if (audio) {
                            if (!nextUrl.getHost().endsWith(".music.126.net") ||
                                nextUrl.getUserInfo() != null || nextUrl.getPort() != -1) {
                                throw new Exception("No public audio available");
                            }
                            nextUrl = new URL("https", nextUrl.getHost(), nextUrl.getFile());
                        }
                        currentUrl = nextUrl.toString();
                        if (status == HttpURLConnection.HTTP_SEE_OTHER || status == HttpURLConnection.HTTP_MOVED_TEMP) {
                            currentMethod = "GET";
                            currentBody = null;
                        }
                        continue;
                    }
                    break;
                }

                if (audio) {
                    final int max = 20 * 1024 * 1024;
                    if (conn == null || status != 200 || conn.getContentLengthLong() > max ||
                        conn.getContentType() == null || !conn.getContentType().startsWith("audio/")) {
                        throw new Exception("No full audio available");
                    }
                    try (InputStream in = conn.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                        byte[] buf = new byte[16384];
                        int n;
                        while ((n = in.read(buf)) != -1) {
                            if (out.size() + n > max) throw new Exception("Audio too large");
                            out.write(buf, 0, n);
                        }
                        JSObject result = new JSObject();
                        result.put("data", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
                        result.put("status", status);
                        result.put("finalUrl", initialUrl);
                        call.resolve(result);
                    }
                    return;
                }
                String responseText = "";
                if (conn != null) {
                    InputStream is = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                    if (is != null) {
                        StringBuilder sb = new StringBuilder();
                        try (
                            BufferedReader reader = new BufferedReader(
                                new InputStreamReader(is, StandardCharsets.UTF_8)
                            )
                        ) {
                            char[] buf = new char[4096];
                            int n;
                            while ((n = reader.read(buf)) != -1) {
                                sb.append(buf, 0, n);
                            }
                        }
                        responseText = sb.toString();
                    }
                }

                JSObject ret = new JSObject();
                ret.put("status", status);
                ret.put("data", responseText);
                ret.put("finalUrl", currentUrl);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("HTTP request failed: " + e.getMessage(), e);
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        });
    }

    @PluginMethod
    public void openMusicLink(PluginCall call) {
        Uri link = Uri.parse(call.getString("url", ""));
        String host = link.getHost();
        if (!"https".equals(link.getScheme()) || !("music.163.com".equals(host) ||
                "music.apple.com".equals(host) || "open.spotify.com".equals(host))) {
            call.reject("Unsupported music link");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, link);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("No music app or browser available", e);
        }
    }

    @PluginMethod
    public void openInQQMusic(PluginCall call) {
        String songMid = call.getString("songMid", "");
        int songId = call.getInt("songId", 0);

        try {
            String payload;
            if (songMid != null && !songMid.isEmpty() && !songMid.startsWith("id_")) {
                payload = "{\"song\":[{\"songmid\":\"" + songMid + "\"}],\"action\":\"play\"}";
            } else {
                payload = "{\"song\":[{\"songid\":" + songId + "}],\"action\":\"play\"}";
            }

            Uri deepUri = Uri.parse(
                "qqmusic://qq.com/media/playSonglist?p=" + Uri.encode(payload)
            );
            Intent intent = new Intent(Intent.ACTION_VIEW, deepUri);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);

            JSObject ret = new JSObject();
            ret.put("openedApp", true);
            call.resolve(ret);
        } catch (ActivityNotFoundException notFound) {
            try {
                String webUrl =
                    "https://i.y.qq.com/v8/playsong.html?songmid=" +
                    Uri.encode(songMid != null ? songMid : "") +
                    "&songid=" +
                    songId +
                    "&ADTAG=myqq";
                Intent browserIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(webUrl));
                browserIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(browserIntent);

                JSObject ret = new JSObject();
                ret.put("openedApp", false);
                call.resolve(ret);
            } catch (Exception e2) {
                call.reject("Unable to launch QQ Music or browser: " + e2.getMessage(), e2);
            }
        } catch (Exception e) {
            call.reject("Failed to open QQ Music: " + e.getMessage(), e);
        }
    }
}
