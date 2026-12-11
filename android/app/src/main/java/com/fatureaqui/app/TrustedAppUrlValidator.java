package com.fatureaqui.app;

import java.net.URI;
import java.util.Locale;

/**
 * Pure URL and Intent sanitization utility to prevent Cross-App Scripting (WebView UXSS)
 * when handling deep links, notification intents, external navigation, and blob downloads.
 */
public final class TrustedAppUrlValidator {

    public static final String BASE_HOST = "www.fatureaqui.com";
    public static final String APEX_HOST = "fatureaqui.com";
    public static final String BASE_ORIGIN = "https://" + BASE_HOST;
    public static final String DEFAULT_HOME_URL = BASE_ORIGIN + "/painel";

    private TrustedAppUrlValidator() {
    }

    /**
     * Validates an external Intent URL (from Android App Links or PendingIntent data) and
     * reconstructs a canonical https://www.fatureaqui.com/... URL. Any untrusted scheme,
     * host, userInfo, backslash bypass, or port falls back to DEFAULT_HOME_URL.
     */
    public static String sanitizeIncomingIntentUrl(String rawUrl) {
        String safe = parseCanonicalTrustedUrl(rawUrl);
        return safe != null ? safe : DEFAULT_HOME_URL;
    }

    /**
     * Builds a canonical trusted URL from an internal notification path (e.g. "/painel/pagamentos")
     * or an already-qualified FatureAqui HTTPS URL. Any invalid value falls back to DEFAULT_HOME_URL.
     */
    public static String buildTrustedUrlFromNotificationPath(String rawPathOrUrl) {
        if (rawPathOrUrl == null) {
            return DEFAULT_HOME_URL;
        }
        String trimmed = rawPathOrUrl.trim();
        if (trimmed.isEmpty() || hasUnsafeControlOrBackslash(trimmed)) {
            return DEFAULT_HOME_URL;
        }

        if (trimmed.startsWith("/")) {
            if (trimmed.startsWith("//")) {
                return DEFAULT_HOME_URL;
            }
            String safe = parseCanonicalTrustedUrl(BASE_ORIGIN + trimmed);
            return safe != null ? safe : DEFAULT_HOME_URL;
        }

        String safe = parseCanonicalTrustedUrl(trimmed);
        return safe != null ? safe : DEFAULT_HOME_URL;
    }

    /**
     * Returns true iff the given URL strictly belongs to https://www.fatureaqui.com or
     * https://fatureaqui.com on standard HTTPS port with no userInfo or parser-bypass tokens.
     */
    public static boolean isTrustedOriginUrl(String url) {
        return parseCanonicalTrustedUrl(url) != null;
    }

    /**
     * Returns true iff a blob: URL originated strictly from the trusted FatureAqui origin.
     */
    public static boolean isTrustedBlobUrl(String url) {
        if (url == null || hasUnsafeControlOrBackslash(url)) {
            return false;
        }
        return url.startsWith("blob:https://www.fatureaqui.com/")
                || url.startsWith("blob:https://fatureaqui.com/");
    }

    /**
     * Allowlist of external Intent URI schemes safe to delegate outside the WebView.
     * Excludes file:, content:, javascript:, data:, and intent: schemes.
     */
    public static boolean isAllowedExternalScheme(String scheme) {
        if (scheme == null) {
            return false;
        }
        switch (scheme.toLowerCase(Locale.US)) {
            case "https":
            case "http":
            case "whatsapp":
            case "tel":
            case "mailto":
                return true;
            default:
                return false;
        }
    }

    private static String parseCanonicalTrustedUrl(String rawUrl) {
        if (rawUrl == null) {
            return null;
        }
        String trimmed = rawUrl.trim();
        if (trimmed.isEmpty() || hasUnsafeControlOrBackslash(trimmed)) {
            return null;
        }

        try {
            URI rawParsed = new URI(trimmed);
            String rawInputPath = rawParsed.getRawPath();
            if (rawInputPath != null && (rawInputPath.startsWith("//") || rawInputPath.contains("/../") || rawInputPath.endsWith("/.."))) {
                return null;
            }
            URI parsed = rawParsed.normalize();
            String scheme = parsed.getScheme();
            String host = parsed.getHost();
            String rawAuthority = parsed.getRawAuthority();
            int port = parsed.getPort();

            if (!"https".equalsIgnoreCase(scheme)) {
                return null;
            }
            if (host == null || (!BASE_HOST.equalsIgnoreCase(host) && !APEX_HOST.equalsIgnoreCase(host))) {
                return null;
            }
            if (parsed.getUserInfo() != null || rawAuthority == null || rawAuthority.contains("@")) {
                return null;
            }
            if (port != -1 && port != 443) {
                return null;
            }

            String rawPath = parsed.getRawPath();
            if (rawPath == null || rawPath.isEmpty()) {
                rawPath = "/";
            } else if (!rawPath.startsWith("/") || rawPath.startsWith("//") || rawPath.contains("/../") || rawPath.endsWith("/..")) {
                return null;
            }

            StringBuilder rebuilt = new StringBuilder(BASE_ORIGIN).append(rawPath);
            if (parsed.getRawQuery() != null && !parsed.getRawQuery().isEmpty()) {
                rebuilt.append('?').append(parsed.getRawQuery());
            }
            if (parsed.getRawFragment() != null && !parsed.getRawFragment().isEmpty()) {
                rebuilt.append('#').append(parsed.getRawFragment());
            }
            return rebuilt.toString();
        } catch (Exception e) {
            return null;
        }
    }

    private static boolean hasUnsafeControlOrBackslash(String input) {
        for (int i = 0; i < input.length(); i++) {
            char c = input.charAt(i);
            if (c <= 0x1F || c == 0x7F || c == '\\') {
                return true;
            }
        }
        return false;
    }
}
