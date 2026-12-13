package com.soheil.orbit;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

public class MainActivity extends Activity {
    private static final String TAG = "ORBIT_AUDIO_DIAG";
    private static final String START_URL = "http://127.0.0.1:3100/";
    private static final String LOCAL_HOST = "127.0.0.1";
    private static final int LOCAL_PORT = 3100;
    private static final int REQUEST_RECORD_AUDIO = 4101;

    private WebView webView;
    private View backendErrorView;
    private PermissionRequest pendingAudioRequest;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        android.content.pm.PackageInfo webViewPackage = WebView.getCurrentWebViewPackage();
        Log.i(TAG, "WebView package: " +
                (webViewPackage == null ? "unknown" :
                webViewPackage.packageName + " / " + webViewPackage.versionName));

        Window window = getWindow();
        window.setStatusBarColor(Color.rgb(8, 11, 22));
        window.setNavigationBarColor(Color.rgb(8, 11, 22));

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(8, 11, 22));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(8, 11, 22));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setGeolocationEnabled(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSafeBrowsingEnabled(true);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !isTrustedUrl(request.getUrl());
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                if (isTrustedUrl(Uri.parse(url))) {
                    webView.setVisibility(View.VISIBLE);
                    backendErrorView.setVisibility(View.GONE);
                }
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (isTrustedUrl(Uri.parse(url))) {
                    webView.setVisibility(View.VISIBLE);
                    backendErrorView.setVisibility(View.GONE);
                }
            }

            @Override
            public void onReceivedError(
                    WebView view,
                    WebResourceRequest request,
                    WebResourceError error) {
                if (request.isForMainFrame()) {
                    showBackendError();
                }
            }

            @Override
            public void onReceivedHttpError(
                    WebView view,
                    WebResourceRequest request,
                    android.webkit.WebResourceResponse response) {
                if (request.isForMainFrame() && response.getStatusCode() >= 400) {
                    showBackendError();
                }
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler,
                                           android.net.http.SslError error) {
                handler.cancel();
                showBackendError();
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                Log.i(TAG, "Web permission request: origin=" + request.getOrigin()
                        + ", resources=" + java.util.Arrays.toString(request.getResources()));
                runOnUiThread(() -> handleWebPermissionRequest(request));
            }

            @Override
            public boolean onConsoleMessage(android.webkit.ConsoleMessage message) {
                Log.i(TAG, "WebConsole: " + message.message()
                        + " source=" + message.sourceId()
                        + " line=" + message.lineNumber()
                        + " level=" + message.messageLevel());
                return true;
            }

            @Override
            public void onPermissionRequestCanceled(PermissionRequest request) {
                if (pendingAudioRequest == request) {
                    pendingAudioRequest = null;
                }
            }
        });

        backendErrorView = createBackendErrorView();

        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        root.addView(backendErrorView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));

        setContentView(root);
        showBackendError();

        if (savedInstanceState == null) {
            webView.loadUrl(START_URL);
        } else {
            webView.restoreState(savedInstanceState);
            if (webView.getUrl() == null) {
                webView.loadUrl(START_URL);
            }
        }
    }

    private boolean isTrustedUrl(Uri uri) {
        return uri != null
                && "http".equalsIgnoreCase(uri.getScheme())
                && LOCAL_HOST.equalsIgnoreCase(uri.getHost())
                && uri.getPort() == LOCAL_PORT;
    }

    private boolean isTrustedOrigin(Uri origin) {
        return isTrustedUrl(origin);
    }

    private void handleWebPermissionRequest(PermissionRequest request) {
        Log.i(TAG, "Checking origin: " + request.getOrigin());

        if (!isTrustedOrigin(request.getOrigin())) {
            Log.w(TAG, "Permission denied: untrusted origin");
            request.deny();
            return;
        }

        String[] resources = request.getResources();
        if (resources == null || resources.length != 1
                || !PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resources[0])) {
            Log.w(TAG, "Permission denied: unexpected resources="
                    + java.util.Arrays.toString(resources));
            request.deny();
            return;
        }

        int audioPermission = checkSelfPermission(Manifest.permission.RECORD_AUDIO);
        Log.i(TAG, "Android RECORD_AUDIO permission=" + audioPermission);

        if (audioPermission == PackageManager.PERMISSION_GRANTED) {
            Log.i(TAG, "Granting WebView audio capture");
            request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
            return;
        }

        if (pendingAudioRequest != null) {
            pendingAudioRequest.deny();
        }
        pendingAudioRequest = request;
        Log.i(TAG, "Requesting Android runtime RECORD_AUDIO permission");
        requestPermissions(
                new String[]{Manifest.permission.RECORD_AUDIO},
                REQUEST_RECORD_AUDIO);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions,
                                           int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);

        if (requestCode != REQUEST_RECORD_AUDIO || pendingAudioRequest == null) {
            return;
        }

        PermissionRequest request = pendingAudioRequest;
        pendingAudioRequest = null;

        Log.i(TAG, "Runtime permission result: " +
                (grantResults.length > 0 ? grantResults[0] : "empty"));

        if (grantResults.length > 0
                && grantResults[0] == PackageManager.PERMISSION_GRANTED
                && isTrustedOrigin(request.getOrigin())) {
            Log.i(TAG, "Runtime permission granted; granting WebView audio capture");
            request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
        } else {
            Log.w(TAG, "Runtime permission denied or origin no longer trusted");
            request.deny();
        }
    }

    private View createBackendErrorView() {
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER);
        panel.setPadding(dp(28), dp(28), dp(28), dp(28));
        panel.setBackgroundColor(Color.rgb(8, 11, 22));

        TextView title = new TextView(this);
        title.setText("ORBIT BACKEND NOT RUNNING");
        title.setTextColor(Color.rgb(53, 215, 255));
        title.setTextSize(20);
        title.setGravity(Gravity.CENTER);

        TextView details = new TextView(this);
        details.setText(
                "Start the local server in Termux, then tap Retry.\n\n"
                + "cd ~/Orbit\n"
                + "PORT=3100 NODE_ENV=production node dist/server.cjs");
        details.setTextColor(Color.WHITE);
        details.setTextSize(14);
        details.setGravity(Gravity.CENTER);
        details.setPadding(0, dp(20), 0, dp(20));

        Button retry = new Button(this);
        retry.setText("RETRY CONNECTION");
        retry.setOnClickListener(view -> {
            backendErrorView.setVisibility(View.GONE);
            webView.setVisibility(View.VISIBLE);
            webView.loadUrl(START_URL);
        });

        panel.addView(title);
        panel.addView(details);
        panel.addView(retry);
        return panel;
    }

    private void showBackendError() {
        if (webView != null) {
            webView.setVisibility(View.INVISIBLE);
        }
        if (backendErrorView != null) {
            backendErrorView.setVisibility(View.VISIBLE);
        }
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        if (webView != null) {
            webView.saveState(outState);
        }
        super.onSaveInstanceState(outState);
    }

    @Override
    protected void onPause() {
        if (webView != null) {
            webView.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()
                && isTrustedUrl(Uri.parse(webView.getUrl()))) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (pendingAudioRequest != null) {
            pendingAudioRequest.deny();
            pendingAudioRequest = null;
        }

        if (webView != null) {
            webView.stopLoading();
            webView.setWebChromeClient(null);
            webView.setWebViewClient(null);
            webView.removeAllViews();
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
