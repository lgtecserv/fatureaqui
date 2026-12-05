-keep class com.fatureaqui.app.** { *; }
-keepclassmembers class com.fatureaqui.app.** {
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes JavascriptInterface,RuntimeVisibleAnnotations
-dontwarn com.google.errorprone.annotations.**
