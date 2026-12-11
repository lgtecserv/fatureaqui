package com.fatureaqui.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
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
import androidx.core.app.NotificationCompat;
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
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

public class MainActivity extends AppCompatActivity {

    private static final String DEFAULT_HOME_URL = TrustedAppUrlValidator.DEFAULT_HOME_URL;

    private static WeakReference<MainActivity> activeInstance = new WeakReference<>(null);

    private WebView webView;
    private View statusBarSpacer;
    private FrameLayout contentContainer;
    private LinearLayout splashOverlay;
    private LinearLayout offlineOverlay;
    private ProgressBar loadingIndicator;

    private ValueCallback<Uri[]> fileUploadCallback;
    private boolean isForeground = false;
    private volatile boolean trustedOriginActive = false;
    private boolean splashDismissed = false;
    private String lastFcmToken = "";
    private final ExecutorService downloadExecutor = Executors.newSingleThreadExecutor();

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
        if (activity == null || !activity.isForeground || !activity.trustedOriginActive || activity.webView == null) {
            return false;
        }
        String safeUrl = TrustedAppUrlValidator.buildTrustedUrlFromNotificationPath(url);
        activity.runOnUiThread(() -> {
            if (!activity.isTrustedCurrentOrigin()) return;
            try {
                JSONObject payload = new JSONObject();
                payload.put("title", title);
                payload.put("body", body);
                payload.put("link", safeUrl);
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

        loadTrustedIntentUrl(getIntent(), true);
    }

    @Override
    protected void onNewIntent(@NonNull Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent != null && intent.getData() != null) {
            loadTrustedIntentUrl(intent, false);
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
        downloadExecutor.shutdownNow();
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
    @SuppressWarnings("deprecation")
    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setGeolocationEnabled(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            settings.setSafeBrowsingEnabled(true);
        }

        String defaultUa = settings.getUserAgentString();
        String cleanUa = defaultUa.replace("; wv", "") + " FatureAquiAndroid/" + BuildConfig.VERSION_NAME;
        settings.setUserAgentString(cleanUa);

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, true);

        webView.addJavascriptInterface(new NativeBridge(), "FatureAquiAndroid");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                trustedOriginActive = TrustedAppUrlValidator.isTrustedOriginUrl(url);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request != null ? request.getUrl() : null;
                return handleNavigationUri(uri);
            }

            @Override
            public void onPageCommitVisible(WebView view, String url) {
                super.onPageCommitVisible(view, url);
                trustedOriginActive = TrustedAppUrlValidator.isTrustedOriginUrl(url);
                offlineOverlay.setVisibility(View.GONE);
                dismissSplash();
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                trustedOriginActive = TrustedAppUrlValidator.isTrustedOriginUrl(url);
                dismissSplash();
                if (trustedOriginActive) {
                    injectNativeWebHelpers();
                    if (!TextUtils.isEmpty(lastFcmToken)) {
                        emitTokenToWeb(lastFcmToken);
                    }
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
            if (url == null || !isTrustedCurrentOrigin()) return;
            String resolvedMime = TextUtils.isEmpty(mimetype) ? "application/pdf" : mimetype;
            String filename = URLUtil.guessFileName(url, contentDisposition, resolvedMime);
            if (filename != null && (filename.equals("download.bin") || filename.equals("download"))) {
                filename = sanitizeFilename("documento-fatureaqui", resolvedMime);
            }
            if (url.startsWith("data:")) {
                saveDataOrBase64File(url, filename, resolvedMime);
                return;
            }
            if (TrustedAppUrlValidator.isTrustedBlobUrl(url)) {
                String safeUrl = JSONObject.quote(url);
                String safeName = JSONObject.quote(filename);
                String safeMime = JSONObject.quote(resolvedMime);
                String js = "(function(){var nameMap=window.__fatureAquiPendingNames||{};"
                        + "var resolvedName=nameMap[" + safeUrl + "]||" + safeName + ";"
                        + "fetch(" + safeUrl + ").then(function(r){return r.blob();})"
                        + ".then(function(b){var fr=new FileReader();fr.onloadend=function(){"
                        + "if(window.FatureAquiAndroid&&fr.result){"
                        + "window.FatureAquiAndroid.saveDownloadedFile(fr.result,resolvedName,b.type||" + safeMime + ");}};"
                        + "fr.readAsDataURL(b);}).catch(function(e){"
                        + "if(window.FatureAquiAndroid&&window.FatureAquiAndroid.reportDownloadError){"
                        + "window.FatureAquiAndroid.reportDownloadError(String(e));}});})();";
                webView.evaluateJavascript(js, null);
                return;
            }
            openExternalUri(Uri.parse(url));
        };
    }

    private boolean handleNavigationUri(Uri uri) {
        if (uri == null) return true;
        if (TrustedAppUrlValidator.isTrustedOriginUrl(uri.toString())) {
            return false;
        }
        openExternalUri(uri);
        return true;
    }

    private void openExternalUri(Uri uri) {
        if (uri == null || !TrustedAppUrlValidator.isAllowedExternalScheme(uri.getScheme())) {
            return;
        }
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

    private void loadTrustedIntentUrl(Intent intent, boolean fallbackToDefaultHome) {
        if (webView == null) return;
        Uri data = intent != null ? intent.getData() : null;
        if (data == null && !fallbackToDefaultHome) {
            return;
        }
        String safeUrl = TrustedAppUrlValidator.sanitizeIncomingIntentUrl(data != null ? data.toString() : null);
        trustedOriginActive = TrustedAppUrlValidator.isTrustedOriginUrl(safeUrl);
        webView.loadUrl(safeUrl);
    }

    private boolean isTrustedCurrentOrigin() {
        if (webView == null) return false;
        String currentUrl = webView.getUrl();
        boolean trusted = TrustedAppUrlValidator.isTrustedOriginUrl(currentUrl);
        trustedOriginActive = trusted;
        return trusted;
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
        if (!isTrustedCurrentOrigin()) return;
        String js = "(function(){"
                + "if(window.__fatureAquiBridgeReady)return;"
                + "window.__fatureAquiBridgeReady=true;"
                + "window.__fatureAquiPendingNames=window.__fatureAquiPendingNames||{};"
                + "if(window.FatureAquiAndroid){"
                + "window.print=function(){window.FatureAquiAndroid.printPage();};"
                + "}"
                + "function handleAnchorNativeDownload(el){"
                + "if(!window.FatureAquiAndroid||!el)return false;"
                + "var href=el.getAttribute('href')||'';"
                + "if(!href)return false;"
                + "var fname=el.getAttribute('download')||'';"
                + "if(fname){window.__fatureAquiPendingNames[href]=fname;}"
                + "if(!(href.indexOf('blob:')===0||href.indexOf('data:')===0))return false;"
                + "if(!el.hasAttribute('download')&&href.indexOf('blob:')!==0)return false;"
                + "var outName=fname||'documento-fatureaqui.pdf';"
                + "if(href.indexOf('data:')===0){"
                + "window.FatureAquiAndroid.saveDownloadedFile(href,outName,'application/octet-stream');return true;"
                + "}"
                + "fetch(href).then(function(r){return r.blob();}).then(function(b){"
                + "var fr=new FileReader();fr.onloadend=function(){"
                + "if(fr.result){window.FatureAquiAndroid.saveDownloadedFile(fr.result,outName,b.type||'application/pdf');}"
                + "};fr.readAsDataURL(b);"
                + "}).catch(function(err){"
                + "window.FatureAquiAndroid.reportDownloadError&&window.FatureAquiAndroid.reportDownloadError(String(err));"
                + "});return true;"
                + "}"
                + "var origClick=HTMLAnchorElement.prototype.click;"
                + "HTMLAnchorElement.prototype.click=function(){"
                + "if(handleAnchorNativeDownload(this))return;"
                + "return origClick.apply(this,arguments);"
                + "};"
                + "var origDispatch=EventTarget.prototype.dispatchEvent;"
                + "EventTarget.prototype.dispatchEvent=function(ev){"
                + "if(this instanceof HTMLAnchorElement&&ev&&ev.type==='click'&&handleAnchorNativeDownload(this)){return true;}"
                + "return origDispatch.apply(this,arguments);"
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
        if (webView == null || TextUtils.isEmpty(token) || !isTrustedCurrentOrigin()) return;
        String js = "window.__onFatureAquiNativePushToken && window.__onFatureAquiNativePushToken("
                + JSONObject.quote(token) + ");";
        webView.evaluateJavascript(js, null);
    }

    private void emitPermissionResultToWeb(String state, String token) {
        if (webView == null || !isTrustedCurrentOrigin()) return;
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
        if (TextUtils.isEmpty(dataUrl)) {
            Toast.makeText(this, "Conteúdo de ficheiro vazio para transferência.", Toast.LENGTH_SHORT).show();
            return;
        }
        downloadExecutor.execute(() -> {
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
                    throw new IllegalStateException("Não foi possível criar diretório temporário.");
                }
                File cachedFile = new File(exportDir, filename);
                try (FileOutputStream fos = new FileOutputStream(cachedFile)) {
                    fos.write(bytes);
                    fos.flush();
                }

                boolean savedToPublic = saveCopyToPublicDownloads(bytes, filename, mimeType);
                Uri contentUri = FileProvider.getUriForFile(
                        this, getPackageName() + ".fileprovider", cachedFile);

                final String finalMime = mimeType;
                final String finalName = filename;
                runOnUiThread(() -> {
                    if (isFinishing() || isDestroyed()) return;
                    postDownloadSystemNotification(contentUri, finalName, finalMime);
                    Toast.makeText(
                            this,
                            savedToPublic
                                    ? finalName + " guardado em Transferências/FatureAqui."
                                    : finalName + " pronto.",
                            Toast.LENGTH_SHORT
                    ).show();
                    showFileActionDialog(contentUri, finalName, finalMime);
                });
            } catch (Exception e) {
                runOnUiThread(() -> {
                    if (!isFinishing() && !isDestroyed()) {
                        Toast.makeText(this, "Erro ao guardar documento: " + e.getMessage(), Toast.LENGTH_LONG).show();
                    }
                });
            }
        });
    }

    private boolean saveCopyToPublicDownloads(byte[] bytes, String filename, String mimeType) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, filename);
                values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/FatureAqui");
                values.put(MediaStore.Downloads.IS_PENDING, 1);
                Uri inserted = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (inserted != null) {
                    try (OutputStream os = resolver.openOutputStream(inserted)) {
                        if (os != null) {
                            os.write(bytes);
                            os.flush();
                        }
                    }
                    values.clear();
                    values.put(MediaStore.Downloads.IS_PENDING, 0);
                    resolver.update(inserted, values, null, null);
                    return true;
                }
            } else {
                File downloadsRoot = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                File targetDir = new File(downloadsRoot, "FatureAqui");
                if (targetDir.exists() || targetDir.mkdirs()) {
                    File outFile = new File(targetDir, filename);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(bytes);
                        fos.flush();
                    }
                    return true;
                }
            }
        } catch (Exception ignored) {
            // File remains accessible via FileProvider cache for viewing/sharing
        }
        return false;
    }

    private void postDownloadSystemNotification(Uri fileUri, String filename, String mimeType) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                return;
            }
        }
        try {
            Intent openIntent = new Intent(Intent.ACTION_VIEW);
            openIntent.setDataAndType(fileUri, mimeType);
            openIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);

            PendingIntent pendingIntent = PendingIntent.getActivity(
                    this,
                    (int) (System.currentTimeMillis() & 0x7fffffff),
                    Intent.createChooser(openIntent, "Abrir documento"),
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );

            NotificationCompat.Builder builder = new NotificationCompat.Builder(this, FatureAquiApp.CHANNEL_ID)
                    .setSmallIcon(R.drawable.ic_stat_fatureaqui)
                    .setLargeIcon(BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher))
                    .setColor(ContextCompat.getColor(this, R.color.colorPrimary))
                    .setContentTitle("Transferência concluída")
                    .setContentText(filename + " · Toque para abrir")
                    .setAutoCancel(true)
                    .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                    .setContentIntent(pendingIntent);

            NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (manager != null) {
                manager.notify((int) (System.currentTimeMillis() & 0x7fffffff), builder.build());
            }
        } catch (Exception ignored) {
            // File dialog remains shown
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
            } else if (mime.contains("spreadsheetml") || mime.contains("excel")) {
                clean += ".xlsx";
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
            if (!trustedOriginActive) return "denied";
            return getNativePermissionState();
        }

        @JavascriptInterface
        public String getFcmToken() {
            if (!trustedOriginActive) return "";
            runOnUiThread(() -> {
                if (isTrustedCurrentOrigin()) {
                    refreshFcmTokenAsync();
                }
            });
            return lastFcmToken == null ? "" : lastFcmToken;
        }

        @JavascriptInterface
        public void requestNotificationPermission() {
            runOnUiThread(() -> {
                if (!isTrustedCurrentOrigin()) return;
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
            runOnUiThread(() -> {
                if (!isTrustedCurrentOrigin()) return;
                saveDataOrBase64File(dataUrl, filename, mimeType);
            });
        }

        @JavascriptInterface
        public void reportDownloadError(String message) {
            runOnUiThread(() -> {
                if (!isTrustedCurrentOrigin()) return;
                Toast.makeText(
                        MainActivity.this,
                        "Não foi possível transferir o ficheiro: " + message,
                        Toast.LENGTH_LONG
                ).show();
            });
        }

        @JavascriptInterface
        public void printPage() {
            runOnUiThread(() -> {
                if (!isTrustedCurrentOrigin()) return;
                PrintManager printManager = (PrintManager) getSystemService(PRINT_SERVICE);
                if (printManager == null || webView == null) return;
                PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter("FatureAqui Documento");
                printManager.print("FatureAqui Documento", adapter, new PrintAttributes.Builder().build());
            });
        }

        @JavascriptInterface
        public void playSystemSound() {
            runOnUiThread(() -> {
                if (!isTrustedCurrentOrigin()) return;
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
