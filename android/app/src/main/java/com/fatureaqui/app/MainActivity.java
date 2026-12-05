package com.fatureaqui.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.text.TextUtils;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AlertDialog;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.google.firebase.messaging.FirebaseMessaging;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.lang.ref.WeakReference;
import org.json.JSONObject;

public class MainActivity extends AppCompatActivity {

    private static final String BASE_ORIGIN = "https://www.fatureaqui.com";
    private static final String DEFAULT_HOME_URL = BASE_ORIGIN + "/painel";

    private static WeakReference<MainActivity> activeInstance = new WeakReference<>(null);

    private WebView webView;
    private View statusBarSpacer;
    private FrameLayout contentContainer;
    private LinearLayout splashOverlay;
    private LinearLayout offlineOverlay;
    private ProgressBar loadingIndicator;

    private ValueCallback<Uri[]> fileUploadCallback;
    private boolean isForeground = false;
    private boolean splashDismissed = false;
    private String lastFcmToken = "";

    private ActivityResultLauncher<Intent> fileChooserLauncher;
    private ActivityResultLauncher<String> notificationPermissionLauncher;

    public static void notifyTokenRefreshed(String token) {
        MainActivity activity = activeInstance.get();
        if (activity != null && !TextUtils.isEmpty(token)) {
            activity.runOnUiThread(() -> activity.emitTokenToWeb(token));
        }
    }

    public static boolean dispatchForegroundNotification(String title, String body, String url, String type) {
        MainActivity activity = activeInstance.get();
        if (activity == null || !activity.isForeground || activity.webView == null) {
            return false;
        }
        activity.runOnUiThread(() -> {
            try {
                JSONObject payload = new JSONObject();
                payload.put("title", title);
                payload.put("body", body);
                payload.put("link", url);
                payload.put("type", type);
                String js = "window.__onFatureAquiPushReceived && window.__onFatureAquiPushReceived("
                        + payload.toString() + ");";
                activity.webView.evaluateJavascript(js, null);
            } catch (Exception ignored) {
                // Keep native notification fallback if JS evaluation fails
            }
        });
        return true;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        activeInstance = new WeakReference<>(this);

        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat insetsController =
                WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (insetsController != null) {
            insetsController.setAppearanceLightStatusBars(false);
            insetsController.setAppearanceLightNavigationBars(true);
        }

        SharedPreferences prefs = getSharedPreferences(
                FatureAquiFirebaseMessagingService.PREFS_NAME, MODE_PRIVATE);
        lastFcmToken = prefs.getString(FatureAquiFirebaseMessagingService.KEY_FCM_TOKEN, "");

        setupActivityLaunchers();
        buildNativeLayout();
        configureWebView();
        configureBackNavigation();
        refreshFcmTokenAsync();

        String initialUrl = resolveTargetUrl(getIntent());
        webView.loadUrl(initialUrl);
    }

    @Override
    protected void onNewIntent(@NonNull Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String nextUrl = resolveTargetUrl(intent);
        if (webView != null && !TextUtils.isEmpty(nextUrl)) {
            webView.loadUrl(nextUrl);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        isForeground = true;
        if (webView != null) {
            webView.onResume();
        }
    }

    @Override
    protected void onPause() {
        isForeground = false;
        CookieManager.getInstance().flush();
        if (webView != null) {
            webView.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (activeInstance.get() == this) {
            activeInstance.clear();
        }
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }

    private void setupActivityLaunchers() {
        fileChooserLauncher = registerForActivityResult(
                new ActivityResultContracts.StartActivityForResult(),
                result -> {
                    if (fileUploadCallback == null) return;
                    Uri[] results = null;
                    if (result.getResultCode() == RESULT_OK && result.getData() != null) {
                        Intent data = result.getData();
                        if (data.getClipData() != null) {
                            ClipData clip = data.getClipData();
                            results = new Uri[clip.getItemCount()];
                            for (int i = 0; i < clip.getItemCount(); i++) {
                                results[i] = clip.getItemAt(i).getUri();
                            }
                        } else if (data.getData() != null) {
                            results = new Uri[]{data.getData()};
                        }
                    }
                    fileUploadCallback.onReceiveValue(results);
                    fileUploadCallback = null;
                }
        );

        notificationPermissionLauncher = registerForActivityResult(
                new ActivityResultContracts.RequestPermission(),
                granted -> {
                    if (granted) {
                        refreshFcmTokenAsync();
                    }
                    String state = getNativePermissionState();
                    emitPermissionResultToWeb(state, lastFcmToken);
                }
        );
    }

    private void buildNativeLayout() {
        LinearLayout outerColumn = new LinearLayout(this);
        outerColumn.setOrientation(LinearLayout.VERTICAL);
        outerColumn.setBackgroundColor(Color.WHITE);
        outerColumn.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        statusBarSpacer = new View(this);
        statusBarSpacer.setBackgroundColor(Color.parseColor("#02664D"));
        outerColumn.addView(statusBarSpacer, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0));

        contentContainer = new FrameLayout(this);
        LinearLayout.LayoutParams contentParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f);
        outerColumn.addView(contentContainer, contentParams);

        webView = new WebView(this);
        contentContainer.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        loadingIndicator = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        loadingIndicator.setMax(100);
        loadingIndicator.setVisibility(View.GONE);
        FrameLayout.LayoutParams barParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(3));
        barParams.gravity = Gravity.TOP;
        contentContainer.addView(loadingIndicator, barParams);

        offlineOverlay = createOfflineOverlay();
        contentContainer.addView(offlineOverlay, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        splashOverlay = createSplashOverlay();
        contentContainer.addView(splashOverlay, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        ViewCompat.setOnApplyWindowInsetsListener(outerColumn, (view, windowInsets) -> {
            Insets sysBars = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars());
            Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());

            ViewGroup.LayoutParams spacerParams = statusBarSpacer.getLayoutParams();
            spacerParams.height = sysBars.top;
            statusBarSpacer.setLayoutParams(spacerParams);

            int bottomPadding = Math.max(sysBars.bottom, ime.bottom);
            contentContainer.setPadding(sysBars.left, 0, sysBars.right, bottomPadding);
            return WindowInsetsCompat.CONSUMED;
        });

        setContentView(outerColumn);
    }

    private LinearLayout createSplashOverlay() {
        LinearLayout splash = new LinearLayout(this);
        splash.setOrientation(LinearLayout.VERTICAL);
        splash.setGravity(Gravity.CENTER);
        splash.setBackgroundColor(Color.WHITE);
        splash.setPadding(dp(32), dp(32), dp(32), dp(32));

        ImageView logo = new ImageView(this);
        logo.setImageResource(R.mipmap.ic_launcher);
        LinearLayout.LayoutParams logoParams = new LinearLayout.LayoutParams(dp(96), dp(96));
        logoParams.bottomMargin = dp(18);
        splash.addView(logo, logoParams);

        TextView title = new TextView(this);
        title.setText("FatureAqui");
        title.setTextColor(Color.parseColor("#02664D"));
        title.setTextSize(26);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        splash.addView(title);

        TextView subtitle = new TextView(this);
        subtitle.setText("Faturação & Gestão Inteligente");
        subtitle.setTextColor(Color.parseColor("#64748B"));
        subtitle.setTextSize(14);
        LinearLayout.LayoutParams subParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        subParams.topMargin = dp(4);
        subParams.bottomMargin = dp(24);
        splash.addView(subtitle, subParams);

        ProgressBar spinner = new ProgressBar(this);
        splash.addView(spinner);

        return splash;
    }

    private LinearLayout createOfflineOverlay() {
        LinearLayout offline = new LinearLayout(this);
        offline.setOrientation(LinearLayout.VERTICAL);
        offline.setGravity(Gravity.CENTER);
        offline.setBackgroundColor(Color.parseColor("#F8FBF9"));
        offline.setPadding(dp(32), dp(32), dp(32), dp(32));
        offline.setVisibility(View.GONE);

        ImageView logo = new ImageView(this);
        logo.setImageResource(R.mipmap.ic_launcher);
        LinearLayout.LayoutParams logoParams = new LinearLayout.LayoutParams(dp(72), dp(72));
        logoParams.bottomMargin = dp(16);
        offline.addView(logo, logoParams);

        TextView title = new TextView(this);
        title.setText("Sem ligação à internet");
        title.setTextColor(Color.parseColor("#0F172A"));
        title.setTextSize(20);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setGravity(Gravity.CENTER);
        offline.addView(title);

        TextView desc = new TextView(this);
        desc.setText("Verifique os dados móveis ou Wi-Fi para aceder às suas faturas e notificações.");
        desc.setTextColor(Color.parseColor("#475569"));
        desc.setTextSize(14);
        desc.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams descParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        descParams.topMargin = dp(8);
        descParams.bottomMargin = dp(22);
        offline.addView(desc, descParams);

        Button retryBtn = new Button(this);
        retryBtn.setText("Tentar novamente");
        retryBtn.setTextColor(Color.WHITE);
        retryBtn.setBackgroundColor(Color.parseColor("#02664D"));
        retryBtn.setPadding(dp(24), dp(12), dp(24), dp(12));
        retryBtn.setOnClickListener(v -> {
            offlineOverlay.setVisibility(View.GONE);
            webView.reload();
        });
        offline.addView(retryBtn);

        return offline;
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);

        String defaultUa = settings.getUserAgentString();
        String cleanUa = defaultUa.replace("; wv", "") + " FatureAquiAndroid/" + BuildConfig.VERSION_NAME;
        settings.setUserAgentString(cleanUa);

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, true);

        webView.addJavascriptInterface(new NativeBridge(), "FatureAquiAndroid");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                return handleNavigationUri(uri);
            }

            @Override
            public void onPageCommitVisible(WebView view, String url) {
                super.onPageCommitVisible(view, url);
                offlineOverlay.setVisibility(View.GONE);
                dismissSplash();
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                dismissSplash();
                injectNativeWebHelpers();
                if (!TextUtils.isEmpty(lastFcmToken)) {
                    emitTokenToWeb(lastFcmToken);
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                super.onReceivedError(view, request, error);
                if (request.isForMainFrame()) {
                    dismissSplash();
                    offlineOverlay.setVisibility(View.VISIBLE);
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                if (newProgress < 100) {
                    loadingIndicator.setVisibility(View.VISIBLE);
                    loadingIndicator.setProgress(newProgress);
                } else {
                    loadingIndicator.setVisibility(View.GONE);
                }
            }

            @Override
            public boolean onShowFileChooser(
                    WebView view,
                    ValueCallback<Uri[]> filePathCallback,
                    FileChooserParams fileChooserParams) {
                if (fileUploadCallback != null) {
                    fileUploadCallback.onReceiveValue(null);
                }
                fileUploadCallback = filePathCallback;

                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                String[] acceptTypes = fileChooserParams != null ? fileChooserParams.getAcceptTypes() : null;
                if (acceptTypes != null && acceptTypes.length > 0 && !TextUtils.isEmpty(acceptTypes[0])) {
                    intent.setType(acceptTypes[0]);
                } else {
                    intent.setType("*/*");
                }
                if (fileChooserParams != null
                        && fileChooserParams.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                }

                try {
                    fileChooserLauncher.launch(Intent.createChooser(intent, "Selecionar ficheiro"));
                } catch (Exception e) {
                    fileUploadCallback = null;
                    Toast.makeText(MainActivity.this,
                            "Não foi possível abrir o seletor de ficheiros.", Toast.LENGTH_SHORT).show();
                    return false;
                }
                return true;
            }
        });

        webView.setDownloadListener(createDownloadListener());
    }

    private DownloadListener createDownloadListener() {
        return (url, userAgent, contentDisposition, mimetype, contentLength) -> {
            if (url == null) return;
            String filename = URLUtil.guessFileName(url, contentDisposition, mimetype);
            if (url.startsWith("data:")) {
                saveDataOrBase64File(url, filename, mimetype);
                return;
            }
            if (url.startsWith("blob:")) {
                String safeUrl = JSONObject.quote(url);
                String safeName = JSONObject.quote(filename);
                String safeMime = JSONObject.quote(TextUtils.isEmpty(mimetype) ? "application/pdf" : mimetype);
                String js = "(function(){fetch(" + safeUrl + ").then(function(r){return r.blob();})"
                        + ".then(function(b){var fr=new FileReader();fr.onloadend=function(){"
                        + "window.FatureAquiAndroid&&window.FatureAquiAndroid.saveDownloadedFile(fr.result,"
                        + safeName + ",b.type||" + safeMime + ");};fr.readAsDataURL(b);});})();";
                webView.evaluateJavascript(js, null);
                return;
            }
            openExternalUri(Uri.parse(url));
        };
    }

    private boolean handleNavigationUri(Uri uri) {
        if (uri == null) return false;
        String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase() : "";
        String host = uri.getHost() != null ? uri.getHost().toLowerCase() : "";

        if ("http".equals(scheme) || "https".equals(scheme)) {
            if (host.equals("www.fatureaqui.com")
                    || host.equals("fatureaqui.com")
                    || host.endsWith(".supabase.co")
                    || host.equals("accounts.google.com")) {
                return false;
            }
            openExternalUri(uri);
            return true;
        }

        openExternalUri(uri);
        return true;
    }

    private void openExternalUri(Uri uri) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            startActivity(intent);
        } catch (Exception e) {
            Toast.makeText(this, "Nenhuma aplicação encontrada para abrir este link.", Toast.LENGTH_SHORT).show();
        }
    }

    private void configureBackNavigation() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView != null && webView.canGoBack()) {
                    webView.goBack();
                } else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                }
            }
        });
    }

    private String resolveTargetUrl(Intent intent) {
        if (intent != null) {
            String extraPath = intent.getStringExtra("url");
            if (!TextUtils.isEmpty(extraPath)) {
                return extraPath.startsWith("http") ? extraPath : BASE_ORIGIN + extraPath;
            }
            Uri data = intent.getData();
            if (data != null && !TextUtils.isEmpty(data.toString())) {
                return data.toString();
            }
        }
        return DEFAULT_HOME_URL;
    }

    private void dismissSplash() {
        if (splashDismissed || splashOverlay == null) return;
        splashDismissed = true;
        splashOverlay.animate()
                .alpha(0f)
                .setDuration(220)
                .withEndAction(() -> splashOverlay.setVisibility(View.GONE))
                .start();
    }

    private void injectNativeWebHelpers() {
        String js = "(function(){"
                + "if(window.__fatureAquiBridgeReady)return;"
                + "window.__fatureAquiBridgeReady=true;"
                + "if(window.FatureAquiAndroid){"
                + "window.print=function(){window.FatureAquiAndroid.printPage();};"
                + "}"
                + "var origClick=HTMLAnchorElement.prototype.click;"
                + "HTMLAnchorElement.prototype.click=function(){"
                + "var href=this.getAttribute('href')||'';"
                + "var hasDownload=this.hasAttribute('download');"
                + "if(window.FatureAquiAndroid&&(href.indexOf('blob:')===0||href.indexOf('data:')===0)&&hasDownload){"
                + "var fname=this.getAttribute('download')||'documento-fatureaqui.pdf';"
                + "if(href.indexOf('data:')===0){"
                + "window.FatureAquiAndroid.saveDownloadedFile(href,fname,'application/octet-stream');return;"
                + "}"
                + "fetch(href).then(function(r){return r.blob();}).then(function(b){"
                + "var fr=new FileReader();fr.onloadend=function(){"
                + "window.FatureAquiAndroid.saveDownloadedFile(fr.result,fname,b.type||'application/pdf');"
                + "};fr.readAsDataURL(b);"
                + "}).catch(function(){origClick.call(this);}.bind(this));return;"
                + "}"
                + "return origClick.apply(this,arguments);"
                + "};"
                + "})();";
        webView.evaluateJavascript(js, null);
    }

    private void refreshFcmTokenAsync() {
        FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
            if (!task.isSuccessful() || TextUtils.isEmpty(task.getResult())) return;
            String token = task.getResult();
            lastFcmToken = token;
            getSharedPreferences(FatureAquiFirebaseMessagingService.PREFS_NAME, MODE_PRIVATE)
                    .edit()
                    .putString(FatureAquiFirebaseMessagingService.KEY_FCM_TOKEN, token)
                    .apply();
            emitTokenToWeb(token);
        });
    }

    private void emitTokenToWeb(String token) {
        if (webView == null || TextUtils.isEmpty(token)) return;
        String js = "window.__onFatureAquiNativePushToken && window.__onFatureAquiNativePushToken("
                + JSONObject.quote(token) + ");";
        webView.evaluateJavascript(js, null);
    }

    private void emitPermissionResultToWeb(String state, String token) {
        if (webView == null) return;
        String js = "window.__onFatureAquiNativePermResult && window.__onFatureAquiNativePermResult("
                + JSONObject.quote(state) + "," + JSONObject.quote(token == null ? "" : token) + ");";
        webView.evaluateJavascript(js, null);
    }

    private String getNativePermissionState() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                    == PackageManager.PERMISSION_GRANTED) {
                return "granted";
            }
            if (shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) {
                return "default";
            }
            SharedPreferences prefs = getSharedPreferences(
                    FatureAquiFirebaseMessagingService.PREFS_NAME, MODE_PRIVATE);
            boolean askedOnce = prefs.getBoolean("asked_post_notifications", false);
            return askedOnce ? "denied" : "default";
        }
        return NotificationManagerCompat.from(this).areNotificationsEnabled() ? "granted" : "denied";
    }

    private void saveDataOrBase64File(String dataUrl, String rawFilename, String rawMime) {
        try {
            String mimeType = TextUtils.isEmpty(rawMime) ? "application/pdf" : rawMime;
            String base64Part = dataUrl;
            int commaIdx = dataUrl.indexOf(",");
            if (dataUrl.startsWith("data:") && commaIdx > 0) {
                String meta = dataUrl.substring(5, commaIdx);
                int semi = meta.indexOf(";");
                if (semi > 0) {
                    mimeType = meta.substring(0, semi);
                }
                base64Part = dataUrl.substring(commaIdx + 1);
            }

            byte[] bytes = Base64.decode(base64Part, Base64.DEFAULT);
            String filename = sanitizeFilename(rawFilename, mimeType);

            File exportDir = new File(getCacheDir(), "exports");
            if (!exportDir.exists() && !exportDir.mkdirs()) {
                return;
            }
            File cachedFile = new File(exportDir, filename);
            try (FileOutputStream fos = new FileOutputStream(cachedFile)) {
                fos.write(bytes);
                fos.flush();
            }

            saveCopyToPublicDownloads(bytes, filename, mimeType);

            Uri contentUri = FileProvider.getUriForFile(
                    this, getPackageName() + ".fileprovider", cachedFile);
            showFileActionDialog(contentUri, filename, mimeType);
        } catch (Exception e) {
            Toast.makeText(this, "Erro ao guardar documento: " + e.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    private void saveCopyToPublicDownloads(byte[] bytes, String filename, String mimeType) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return;
        try {
            ContentResolver resolver = getContentResolver();
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, filename);
            values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
            values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/FatureAqui");
            Uri inserted = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (inserted != null) {
                try (OutputStream os = resolver.openOutputStream(inserted)) {
                    if (os != null) {
                        os.write(bytes);
                        os.flush();
                    }
                }
            }
        } catch (Exception ignored) {
            // File remains accessible via FileProvider cache for viewing/sharing
        }
    }

    private void showFileActionDialog(Uri fileUri, String filename, String mimeType) {
        new AlertDialog.Builder(this)
                .setTitle("Documento pronto")
                .setMessage(filename + " foi guardado em Transferências / FatureAqui.")
                .setPositiveButton("Abrir", (dialog, which) -> {
                    Intent openIntent = new Intent(Intent.ACTION_VIEW);
                    openIntent.setDataAndType(fileUri, mimeType);
                    openIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    try {
                        startActivity(Intent.createChooser(openIntent, "Abrir documento"));
                    } catch (Exception e) {
                        Toast.makeText(this,
                                "Instale um leitor de PDF para abrir este ficheiro.", Toast.LENGTH_LONG).show();
                    }
                })
                .setNeutralButton("Partilhar (WhatsApp / Email)", (dialog, which) -> {
                    Intent shareIntent = new Intent(Intent.ACTION_SEND);
                    shareIntent.setType(mimeType);
                    shareIntent.putExtra(Intent.EXTRA_STREAM, fileUri);
                    shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(Intent.createChooser(shareIntent, "Partilhar documento"));
                })
                .setNegativeButton("Fechar", null)
                .show();
    }

    private String sanitizeFilename(String name, String mime) {
        String clean = TextUtils.isEmpty(name) ? "documento-fatureaqui" : name.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (!clean.contains(".")) {
            if (mime.contains("wordprocessingml") || mime.contains("msword")) {
                clean += ".docx";
            } else if (mime.contains("csv")) {
                clean += ".csv";
            } else {
                clean += ".pdf";
            }
        }
        return clean;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private class NativeBridge {
        @JavascriptInterface
        public String getNotificationPermissionState() {
            return getNativePermissionState();
        }

        @JavascriptInterface
        public String getFcmToken() {
            runOnUiThread(MainActivity.this::refreshFcmTokenAsync);
            return lastFcmToken == null ? "" : lastFcmToken;
        }

        @JavascriptInterface
        public void requestNotificationPermission() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    getSharedPreferences(FatureAquiFirebaseMessagingService.PREFS_NAME, MODE_PRIVATE)
                            .edit()
                            .putBoolean("asked_post_notifications", true)
                            .apply();
                    if (ContextCompat.checkSelfPermission(
                            MainActivity.this, Manifest.permission.POST_NOTIFICATIONS)
                            != PackageManager.PERMISSION_GRANTED) {
                        notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS);
                        return;
                    }
                }
                refreshFcmTokenAsync();
                emitPermissionResultToWeb(getNativePermissionState(), lastFcmToken);
            });
        }

        @JavascriptInterface
        public void saveDownloadedFile(String dataUrl, String filename, String mimeType) {
            runOnUiThread(() -> saveDataOrBase64File(dataUrl, filename, mimeType));
        }

        @JavascriptInterface
        public void printPage() {
            runOnUiThread(() -> {
                PrintManager printManager = (PrintManager) getSystemService(PRINT_SERVICE);
                if (printManager == null || webView == null) return;
                PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter("FatureAqui Documento");
                printManager.print("FatureAqui Documento", adapter, new PrintAttributes.Builder().build());
            });
        }

        @JavascriptInterface
        public void playSystemSound() {
            runOnUiThread(() -> {
                try {
                    Uri notification = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
                    Ringtone ringtone = RingtoneManager.getRingtone(getApplicationContext(), notification);
                    if (ringtone != null) ringtone.play();
                } catch (Exception ignored) {
                    // System ringer may be silent
                }
            });
        }
    }
}
