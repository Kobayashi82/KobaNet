package net.kobayashi82.kobanet;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.Window;
import android.webkit.CookieManager;
import android.content.pm.PackageManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.Locale;

/**
 * KobaNet's page in its own window. Inside it stay: the domain and its subdomains (the hub, Authelia's login, the
 * services) and the house's network (the PC's services in «Local» mode). Anything else opens in the browser. Back goes
 * back in the page (KobaNet closes its panels with it); with nothing behind, the app leaves.
 */
public class MainActivity extends Activity {
    private static final int FILE_CHOOSER = 1;
    private static final int MICROPHONE = 2;
    private PermissionRequest pendingMic;      // a page asked for the mic while Android's own permission was asked
    private static final String OFFLINE = "file:///android_asset/offline.html";

    private WebView web;
    private String home;
    private String domain;
    /** The last address that failed to load: «Reintentar» on the offline page goes back there. */
    private String failedUrl;
    private ValueCallback<Uri[]> pendingFiles;
    /** After «Reintentar»: the offline page leaves the history (back mustn't land on it again). */
    private boolean forgetOffline;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        home = getString(R.string.server);
        domain = Uri.parse(home).getHost().toLowerCase(Locale.ROOT).replaceFirst("^www\\.", "");
        paintBars();

        web = new WebView(this);
        // -- See-through until the page draws: the window shows the logo (res/drawable/splash.xml) meanwhile.
        web.setBackgroundColor(Color.TRANSPARENT);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        // -- The page can tell it runs in the app (and Authelia's list of sessions shows it).
        s.setUserAgentString(s.getUserAgentString() + " KobaNetApp/" + versionName());
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);

        web.addJavascriptInterface(new Bridge(), "KobaNetApp");
        web.setWebChromeClient(new Chrome());
        web.setWebViewClient(new Client());
        web.setDownloadListener((url, userAgent, disposition, mime, length) -> download(url, disposition, mime));

        if (state != null && web.restoreState(state) != null) return;
        web.loadUrl(home);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onPause() {
        web.onPause();
        // -- The session (Authelia's cookie) on disk now: Android may close the app without asking.
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        // -- KobaNet's panels and menus are history entries: back closes them first, then goes back in the page.
        if (web.canGoBack() && !OFFLINE.equals(web.getUrl())) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (web != null) web.destroy();
        super.onDestroy();
    }

    private void paintBars() {
        Window w = getWindow();
        int bar = Color.rgb(11, 15, 20); // -- the page's background, #0b0f14
        w.setStatusBarColor(bar);
        w.setNavigationBarColor(bar);
    }

    private String versionName() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "1";
        }
    }

    // ── where an address opens ───────────────────────────────────────

    /** Inside the app: the domain and its subdomains, and the house's network (private addresses). */
    private boolean inside(Uri url) {
        String scheme = url.getScheme();
        if (!"https".equals(scheme) && !"http".equals(scheme)) return false;
        String host = url.getHost();
        if (host == null) return false;
        host = host.toLowerCase(Locale.ROOT);
        if (host.equals(domain) || host.endsWith("." + domain)) return true;
        return host.equals("localhost") || host.startsWith("192.168.") || host.startsWith("10.")
            || host.matches("^172\\.(1[6-9]|2\\d|3[01])\\..*");
    }

    private void openOutside(Uri url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, url));
        } catch (Exception e) {
            Toast.makeText(this, getString(R.string.no_app), Toast.LENGTH_SHORT).show();
        }
    }

    private void offline(String url) {
        failedUrl = url;
        web.loadUrl(OFFLINE);
    }

    // ── downloads ────────────────────────────────────────────────────

    /** A file from a service: Android's downloads (with the session's cookie). A file made by the page (blob:): read here. */
    private void download(String url, String disposition, String mime) {
        if (url.startsWith("blob:")) {
            // -- The page names it with <a download>: the name is caught by the script added on each page (see Client).
            web.evaluateJavascript("(function(){fetch(" + quote(url) + ").then(function(r){return r.blob()}).then(function(b){"
                + "var f=new FileReader();f.onload=function(){KobaNetApp.save(f.result,window.__knName||'',b.type||'')};f.readAsDataURL(b)})"
                + ".catch(function(e){KobaNetApp.failed(String(e))})})()", null);
            return;
        }
        if (url.startsWith("data:")) {
            save(url, "", mime);
            return;
        }
        try {
            String name = URLUtil.guessFileName(url, disposition, mime);
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
            String cookie = CookieManager.getInstance().getCookie(url);
            if (cookie != null) request.addRequestHeader("Cookie", cookie);
            request.setTitle(name);
            request.setMimeType(mime);
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
            ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(request);
            Toast.makeText(this, getString(R.string.downloading, name), Toast.LENGTH_SHORT).show();
        } catch (Exception e) {
            Toast.makeText(this, String.valueOf(e.getMessage()), Toast.LENGTH_LONG).show();
        }
    }

    /** A data: address into Downloads (MediaStore from Android 10; before, the app's own Downloads folder). */
    private void save(String dataUrl, String name, String mime) {
        try {
            int comma = dataUrl.indexOf(',');
            String head = dataUrl.substring(0, comma);
            if (mime == null || mime.isEmpty()) mime = head.substring(5).split(";")[0];
            if (mime.isEmpty()) mime = "application/octet-stream";
            byte[] bytes = head.endsWith(";base64")
                ? Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT)
                : Uri.decode(dataUrl.substring(comma + 1)).getBytes("UTF-8");
            if (name == null || name.isEmpty()) name = URLUtil.guessFileName("", null, mime);
            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.Downloads.DISPLAY_NAME, name);
                v.put(MediaStore.Downloads.MIME_TYPE, mime);
                Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                try (OutputStream out = getContentResolver().openOutputStream(uri)) { out.write(bytes); }
            } else {
                File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                try (OutputStream out = new FileOutputStream(new File(dir, name))) { out.write(bytes); }
            }
            Toast.makeText(this, getString(R.string.saved, name), Toast.LENGTH_LONG).show();
        } catch (Exception e) {
            Toast.makeText(this, String.valueOf(e.getMessage()), Toast.LENGTH_LONG).show();
        }
    }

    private static String quote(String s) {
        return "'" + s.replace("\\", "\\\\").replace("'", "\\'") + "'";
    }

    // ── choosing a file (pictures for the cards, importing services) ─

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode != FILE_CHOOSER) {
            super.onActivityResult(requestCode, resultCode, data);
            return;
        }
        ValueCallback<Uri[]> callback = pendingFiles;
        pendingFiles = null;
        if (callback != null) callback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        if (requestCode != MICROPHONE || pendingMic == null) {
            super.onRequestPermissionsResult(requestCode, permissions, results);
            return;
        }
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED)
            pendingMic.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
        else
            pendingMic.deny();
        pendingMic = null;
    }

    private class Chrome extends WebChromeClient {
        /** The microphone, for the domain's own pages only (Echo's talk button); the camera and the rest, never. */
        @Override
        public void onPermissionRequest(PermissionRequest request) {
            runOnUiThread(() -> {
                boolean audio = false;
                for (String r : request.getResources()) if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) audio = true;
                if (!audio || !inside(request.getOrigin())) {
                    request.deny();
                    return;
                }
                if (Build.VERSION.SDK_INT < 23 || checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    request.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
                    return;
                }
                if (pendingMic != null) pendingMic.deny();
                pendingMic = request;
                requestPermissions(new String[] { android.Manifest.permission.RECORD_AUDIO }, MICROPHONE);
            });
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (pendingFiles != null) pendingFiles.onReceiveValue(null);
            pendingFiles = callback;
            try {
                startActivityForResult(params.createIntent(), FILE_CHOOSER);
            } catch (Exception e) {
                pendingFiles = null;
                callback.onReceiveValue(null);
            }
            return true;
        }
    }

    private class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if ("file".equals(url.getScheme())) return false;
            if (inside(url)) return false;
            openOutside(url);
            return true;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (forgetOffline && !url.startsWith("file:")) {
                forgetOffline = false;
                view.clearHistory();
            }
            // -- The name of a file the page makes (<a download="…">), for download() above.
            view.evaluateJavascript("(function(){if(window.__knHook)return;window.__knHook=1;"
                + "var c=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(this.download)window.__knName=this.download;return c.apply(this,arguments)};"
                + "document.addEventListener('click',function(e){var a=e.target&&e.target.closest&&e.target.closest('a[download]');if(a)window.__knName=a.download},true)})()", null);
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            // -- Only the page itself (no network, the VPS not answering): the offline page, with «Reintentar».
            if (!request.isForMainFrame()) return;
            String url = request.getUrl().toString();
            if (url.startsWith("file:")) return;
            offline(url);
        }

        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            // -- The hub down (Caddy answers 502/503/504) on KobaNet's own page: the same.
            if (!request.isForMainFrame() || response.getStatusCode() < 502 || response.getStatusCode() > 504) return;
            Uri url = request.getUrl();
            if (url.getHost() != null && url.getHost().equalsIgnoreCase(Uri.parse(home).getHost())) offline(url.toString());
        }
    }

    /** What the pages can ask the app: window.KobaNetApp. */
    private class Bridge {
        @JavascriptInterface
        public String version() {
            return versionName();
        }

        @JavascriptInterface
        public void retry() {
            runOnUiThread(() -> {
                forgetOffline = true;
                web.loadUrl(failedUrl != null ? failedUrl : home);
            });
        }

        @JavascriptInterface
        public void save(String dataUrl, String name, String mime) {
            runOnUiThread(() -> MainActivity.this.save(dataUrl, name, mime));
        }

        @JavascriptInterface
        public void failed(String why) {
            runOnUiThread(() -> Toast.makeText(MainActivity.this, why, Toast.LENGTH_LONG).show());
        }
    }
}
