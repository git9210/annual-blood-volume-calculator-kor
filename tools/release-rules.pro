-keep,allowoptimization class kr.bloodnote.app.MainActivity {
    public <init>();
}
-keep,allowoptimization class kr.bloodnote.app.CertificateService {
    public <init>();
}
-keepclassmembers class kr.bloodnote.app.MainActivity$NativeBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes RuntimeVisibleAnnotations,InnerClasses,EnclosingMethod
