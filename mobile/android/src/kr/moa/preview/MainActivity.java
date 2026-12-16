package kr.moa.preview;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.AssetFileDescriptor;
import android.content.res.AssetManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PersistableBundle;
import android.os.Process;
import android.util.JsonReader;
import android.util.JsonToken;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.OutputStreamWriter;
import java.io.StringReader;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/index.html";
    private static final int EXPORT = 1;
    private static final Pattern RANGE = Pattern.compile("bytes=([0-9]+)-([0-9]*)");
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private WebView web;
    private String pendingExport;

    @Override
    @SuppressLint("SetJavaScriptEnabled")
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets safe = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        if (Build.VERSION.SDK_INT >= 33) {
            // Keep chat previews out of Recents without blocking user screenshots.
            setRecentsScreenshotEnabled(false);
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }

        WebView.setWebContentsDebuggingEnabled(false);
        web = new WebView(this);
        web.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setGeolocationEnabled(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        // The default WebChromeClient rejects new windows instead of navigating this WebView.
        settings.setSupportMultipleWindows(true);
        web.setWebViewClient(new LocalAssets());
        web.setWebChromeClient(new WebChromeClient());
        web.addJavascriptInterface(new Bridge(), "MoaAndroid");
        root.addView(web);
        setContentView(root);
        // Keep a single HTTPS origin across launches for the app's IndexedDB.
        web.loadUrl(HOME);
    }

    private static boolean home(Uri uri) {
        return uri != null && HOME.equals(uri.buildUpon().fragment(null).build().toString());
    }

    private boolean ready() {
        return web != null && !isFinishing() && !isDestroyed()
                && web.getUrl() != null && home(Uri.parse(web.getUrl()));
    }

    private static String mime(String path) {
        switch (path.substring(path.lastIndexOf('.') + 1)) {
            case "html": return "text/html";
            case "js":
            case "mjs": return "text/javascript";
            case "css": return "text/css";
            case "svg": return "image/svg+xml";
            case "png": return "image/png";
            case "webp": return "image/webp";
            case "ico": return "image/x-icon";
            case "woff2": return "font/woff2";
            case "woff": return "font/woff";
            case "wasm": return "application/wasm";
            case "json": return "application/json";
            case "webmanifest": return "application/manifest+json";
            default: return null;
        }
    }

    private final class LocalAssets extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return !request.isForMainFrame() || !home(request.getUrl());
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String path = uri.getEncodedPath();
            boolean model = "/qwen.gguf".equals(path);
            boolean head = model && "HEAD".equals(request.getMethod());
            if ((!head && !"GET".equals(request.getMethod())) || !"https".equals(uri.getScheme())
                    || !HOST.equals(uri.getEncodedAuthority()) || path == null
                    || !path.matches("/([A-Za-z0-9_-]+/)*[A-Za-z0-9_-][A-Za-z0-9._-]*")
                    || (request.isForMainFrame() && !home(uri))) return denied();
            String type = model ? "application/octet-stream" : mime(path);
            if (type == null || ("text/html".equals(type) && !home(uri))) return denied();

            // The bundled HTML defines its script/worker/Wasm policy. The bridge is exposed
            // to all frames, so also enforce the frame restrictions at the response boundary.
            Map<String, String> headers = new HashMap<>();
            headers.put("Content-Security-Policy", "frame-ancestors 'none'; frame-src 'none'");
            headers.put("Cross-Origin-Opener-Policy", "same-origin");
            headers.put("Cross-Origin-Embedder-Policy", "require-corp");
            headers.put("X-Content-Type-Options", "nosniff");
            headers.put("Cache-Control", "no-store");
            try {
                if (model) return modelResponse(request, headers, head);
                InputStream body = getAssets().open(path.substring(1), AssetManager.ACCESS_STREAMING);
                return new WebResourceResponse(type, type.startsWith("text/") ? "UTF-8" : null,
                        200, "OK", headers, body);
            } catch (IOException missing) {
                return denied();
            }
        }

        // The APK stores the model uncompressed. Stream only the requested bytes from its
        // descriptor so that neither a full Java byte[] nor a second file is needed here.
        private WebResourceResponse modelResponse(WebResourceRequest request,
                Map<String, String> headers, boolean head) throws IOException {
            AssetFileDescriptor model = getAssets().openFd("qwen.gguf");
            boolean transferred = false;
            try {
                long size = model.getLength();
                long start = 0;
                long end = size - 1;
                headers.put("Accept-Ranges", "bytes");
                String range = null;
                for (Map.Entry<String, String> entry : request.getRequestHeaders().entrySet()) {
                    if ("Range".equalsIgnoreCase(entry.getKey())) range = entry.getValue();
                }
                boolean partial = !head && range != null;
                if (partial) {
                    Matcher match = RANGE.matcher(range);
                    if (!match.matches()) return denied();
                    start = Long.parseLong(match.group(1));
                    if (!match.group(2).isEmpty()) end = Math.min(end, Long.parseLong(match.group(2)));
                    if (start > end) {
                        headers.put("Content-Range", "bytes */" + size);
                        return new WebResourceResponse("text/plain", "UTF-8", 416,
                                "Range Not Satisfiable", headers, new ByteArrayInputStream(new byte[0]));
                    }
                    headers.put("Content-Range", "bytes " + start + "-" + end + "/" + size);
                }
                long length = end - start + 1;
                headers.put("Content-Length", Long.toString(length));
                InputStream body = new ByteArrayInputStream(new byte[0]);
                if (!head) {
                    AssetFileDescriptor part = new AssetFileDescriptor(model.getParcelFileDescriptor(),
                            model.getStartOffset() + start, length);
                    body = part.createInputStream();
                    transferred = true; // WebView closes the stream and its shared descriptor.
                }
                return new WebResourceResponse("application/octet-stream", null,
                        partial ? 206 : 200, partial ? "Partial Content" : "OK", headers, body);
            } catch (NumberFormatException invalidRange) {
                return denied();
            } finally {
                if (!transferred) model.close();
            }
        }

        private WebResourceResponse denied() {
            return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden",
                    null, new ByteArrayInputStream(new byte[0]));
        }
    }

    public final class Bridge {
        @JavascriptInterface
        public boolean hasLocalModel() {
            try (AssetFileDescriptor model = getAssets().openFd("qwen.gguf")) {
                return model.getLength() > 0;
            } catch (IOException missing) {
                return false;
            }
        }

        @JavascriptInterface
        public void exportVault(String json) {
            // WebView invokes bridge methods off the UI thread. Never put the vault in an Intent.
            boolean valid = validVault(json);
            runOnUiThread(() -> {
                if (!ready() || pendingExport != null) return;
                if (!valid) {
                    toast(R.string.export_failed);
                    return;
                }
                pendingExport = json;
                Intent save = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType("application/json")
                        .putExtra(Intent.EXTRA_LOCAL_ONLY, true)
                        .putExtra(Intent.EXTRA_TITLE, "moa-vault.json");
                if (!launch(save, EXPORT)) pendingExport = null;
            });
        }

        @JavascriptInterface
        public void copyText(String text) {
            runOnUiThread(() -> {
                if (!ready() || text == null) return;
                try {
                    ClipData clip = ClipData.newPlainText(getString(R.string.app_name), text);
                    PersistableBundle extras = new PersistableBundle();
                    extras.putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true);
                    clip.getDescription().setExtras(extras);
                    getSystemService(ClipboardManager.class).setPrimaryClip(clip);
                    if (Build.VERSION.SDK_INT < 33) toast(R.string.copied);
                } catch (RuntimeException error) {
                    toast(R.string.copy_failed);
                }
            });
        }
    }

    private static boolean validVault(String json) {
        if (json == null) return false;
        try (JsonReader reader = new JsonReader(new StringReader(json))) {
            JsonToken first = reader.peek();
            if (first != JsonToken.BEGIN_OBJECT && first != JsonToken.BEGIN_ARRAY) return false;
            reader.skipValue();
            return reader.peek() == JsonToken.END_DOCUMENT;
        } catch (IOException | IllegalStateException malformed) {
            return false;
        }
    }

    private boolean launch(Intent intent, int code) {
        try {
            startActivityForResult(intent, code);
            return true;
        } catch (android.content.ActivityNotFoundException | SecurityException error) {
            toast(R.string.picker_missing);
            return false;
        }
    }

    private boolean granted(Uri uri, int flag) {
        return uri != null && "content".equals(uri.getScheme()) && uri.getAuthority() != null
                && checkUriPermission(uri, Process.myPid(), Process.myUid(), flag)
                == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (code == EXPORT && pendingExport != null) {
            String json = pendingExport;
            pendingExport = null;
            if (result != RESULT_OK) return;
            if (!granted(uri, Intent.FLAG_GRANT_WRITE_URI_PERMISSION)) {
                toast(R.string.export_failed);
                return;
            }
            io.execute(() -> {
                boolean saved = writeVault(uri, json);
                runOnUiThread(() -> toast(saved ? R.string.export_done : R.string.export_failed));
            });
        }
    }

    private boolean writeVault(Uri uri, String json) {
        try (OutputStream stream = getContentResolver().openOutputStream(uri, "wt")) {
            if (stream == null) return false;
            try (OutputStreamWriter writer = new OutputStreamWriter(stream, StandardCharsets.UTF_8)) {
                writer.write(json);
            }
            return true;
        } catch (IOException | RuntimeException error) {
            return false;
        }
    }

    private void toast(int message) {
        if (web != null && !isDestroyed()) Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
    }

    @Override
    public void onBackPressed() {
        handleBack();
    }

    private void handleBack() {
        if (!ready()) {
            moveTaskToBack(true);
            return;
        }
        web.evaluateJavascript("(() => {"
                + "if (typeof window.moaBack === 'function' && window.moaBack()) return true;"
                + "const dialogs = document.querySelectorAll('dialog[open]');"
                + "const d = dialogs[dialogs.length - 1]; if (!d) return false;"
                + "if (d.requestClose) d.requestClose(); else d.close(); return true;"
                + "})()", handled -> {
                    if (web != null && !"true".equals(handled)) moveTaskToBack(true);
                });
    }

    @Override
    protected void onDestroy() {
        pendingExport = null;
        io.shutdown();
        if (web != null) {
            web.removeJavascriptInterface("MoaAndroid");
            ((FrameLayout) web.getParent()).removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
