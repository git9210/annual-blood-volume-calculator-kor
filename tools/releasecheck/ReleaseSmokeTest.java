package kr.bloodnote.verify;

import android.accessibilityservice.AccessibilityServiceInfo;
import android.app.Activity;
import android.app.UiAutomation;
import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.Debug;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.util.Log;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.accessibility.AccessibilityNodeInfo;
import android.webkit.WebView;
import org.json.JSONArray;
import java.io.InputStream;
import java.util.Arrays;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/** Verifies the signed APK without loading any app-internal or AndroidX test classes. */
public final class ReleaseSmokeTest extends Instrumentation {
    private boolean baseline;

    @Override public void onCreate(Bundle args) {
        super.onCreate(args);
        baseline = "baseline".equals(args.getString("version"));
        start();
    }

    @Override public void onStart() {
        Bundle result = new Bundle();
        Activity activity = null;
        int status = Activity.RESULT_CANCELED;
        try {
            Context app = getTargetContext();
            Intent intent = app.getPackageManager().getLaunchIntentForPackage(app.getPackageName());
            if (intent == null) throw new IllegalStateException("Missing app launcher");
            activity = startActivitySync(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            Activity launched = activity;
            AtomicReference<WebView> located = new AtomicReference<>();
            runOnMainSync(() -> located.set(findWeb(launched.findViewById(android.R.id.content))));
            WebView web = located.get();
            if (web == null) throw new IllegalStateException("Missing app WebView");
            expectJs(web, "document.querySelector('#app .balance-card') && typeof window.bloodNoteHandleBack==='function'");
            js(web, "document.querySelector('dialog[open]')?.close()");
            if (baseline) addTestRecord(web);
            expectJs(web, "(()=>{const box=JSON.parse(BloodNoteAndroid.readSecureData());"
                + "return JSON.parse(JSON.parse(box.data).values['blood-note-v1']).records.some("
                + "r=>r.date==='2020-01-15'&&r.type==='whole');})()");
            js(web, "document.querySelector('nav [data-page=planner]').click()");
            if (baseline) selectDecember2025(web);
            else {
                expectJs(web, "document.querySelector('.calendar-period #planner-date')?.type==='date' && "
                    + "!document.querySelector('#sim-date,[data-action=calendar-date]')");
                chooseDate(web, "2025-12-11");
            }
            result.putString("calendarTapMedianMs", measureDateTaps(web));
            result.putInt("hostMedianPssKiB", sampleHostMemory());
            if (!baseline) {
                verifyNativePicker(web);
                verifyResize(web);
                verifyDateDetail(web);
            }
            if (!baseline) {
                js(web, "document.querySelector('dialog[open]')?.close();"
                    + "document.querySelector('nav [data-page=records]').click()");
                expectJs(web, "getComputedStyle(document.querySelector('.records-widgets')).rowGap==='12px'");
            }
            result.putString("optimizedWebSmokePassed", "true");
            result.putString("mode", baseline ? "baseline" : "candidate");
            status = Activity.RESULT_OK;
        } catch (Throwable error) {
            result.putString("failure", Log.getStackTraceString(error));
        } finally {
            Activity launched = activity;
            if (launched != null) runOnMainSync(launched::finish);
            finish(status, result);
        }
    }

    private void addTestRecord(WebView web) throws Exception {
        js(web, "document.querySelector('nav [data-page=records]').click()");
        expectJs(web, "document.querySelector('#app [data-action=add-record]')");
        js(web, "document.querySelector('#app [data-action=add-record]').click()");
        expectJs(web, "document.querySelector('#event-form')");
        js(web, "(()=>{const form=document.querySelector('#event-form');"
            + "form.elements.date.value='2020-01-15';form.elements.type.value='whole';form.requestSubmit();})()");
        expectJs(web, "!document.querySelector('dialog[open]')");
    }

    private void selectDecember2025(WebView web) throws Exception {
        js(web, "document.querySelector('[data-action=calendar-date]').click()");
        expectJs(web, "document.querySelector('#calendar-picker-apply')");
        js(web, "document.querySelector('[data-action=calendar-picker-part][data-part=year]').click();"
            + "document.querySelector('[data-action=calendar-picker-value][data-value=\"2025\"]').click();"
            + "document.querySelector('[data-action=calendar-picker-part][data-part=month]').click();"
            + "document.querySelector('[data-action=calendar-picker-value][data-value=\"12\"]').click();"
            + "document.querySelector('#calendar-picker-apply').click()");
        expectJs(web, "document.querySelector('[data-calendar-date=\"2025-12-11\"]') && !document.querySelector('dialog[open]')");
    }

    private void chooseDate(WebView web, String date) throws Exception {
        js(web, "(()=>{const input=document.querySelector('#planner-date');"
            + "input.value='" + date + "';input.dispatchEvent(new Event('change',{bubbles:true}));})()");
        expectJs(web, "document.querySelector('#planner-date')?.value==='" + date + "'");
    }

    private void verifyNativePicker(WebView web) throws Exception {
        // Start with a known selection, then use the real Android touch and dialog controls.
        UiAutomation automation = getUiAutomation();
        AccessibilityServiceInfo service = automation.getServiceInfo();
        service.flags |= AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS;
        automation.setServiceInfo(service);
        chooseDate(web, "2025-12-11");
        tapDateInput(web);
        tapNativeButton("android:id/button2");
        expectJs(web, "document.querySelector('#planner-date')?.value==='2025-12-11' && "
            + "!document.querySelector('dialog[open]')");
        tapDateInput(web);
        tapNativeButton("android:id/button3");
        expectJs(web, "document.querySelector('#planner-date')?.value==='2025-12-11'");
        js(web, "(()=>{const cell=document.querySelector('[data-calendar-date=\"2025-12-12\"]');"
            + "cell.focus({preventScroll:true});cell.click();document.querySelector('dialog[open]').close();})()");
        expectJs(web, "document.querySelector('#planner-date')?.value==='2025-12-11'");
        tapDateInput(web);
        tapNativeButton("android:id/button1");
        expectJs(web, "document.querySelector('#planner-date')?.value==='2025-12-12'");
        chooseDate(web, "2025-12-11");
    }

    private void tapDateInput(WebView web) throws Exception {
        JSONArray rect = new JSONArray(js(web, "(()=>{const input=document.querySelector('#planner-date');"
            + "input.scrollIntoView({block:'center'});const r=input.getBoundingClientRect();"
            + "return [(r.left+r.right)/2,(r.top+r.bottom)/2,innerWidth];})()"));
        int[] location = new int[2];
        int[] width = new int[1];
        runOnMainSync(() -> {
            web.getLocationOnScreen(location);
            width[0] = web.getWidth();
        });
        double scale = width[0] / rect.getDouble(2);
        float x = (float) (location[0] + scale * rect.getDouble(0));
        float y = (float) (location[1] + scale * rect.getDouble(1));
        long time = SystemClock.uptimeMillis();
        for (int action : new int[]{MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP}) {
            MotionEvent event = MotionEvent.obtain(time, SystemClock.uptimeMillis(), action, x, y, 0);
            try {
                event.setSource(InputDevice.SOURCE_TOUCHSCREEN);
                if (!getUiAutomation().injectInputEvent(event, true))
                    throw new AssertionError("Could not tap the calendar header");
            } finally {
                event.recycle();
            }
        }
    }

    private void tapNativeButton(String id) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + 15_000;
        do {
            AccessibilityNodeInfo root = getUiAutomation().getRootInActiveWindow();
            if (root != null) {
                for (AccessibilityNodeInfo button : root.findAccessibilityNodeInfosByViewId(id)) {
                    if (button.isVisibleToUser() && button.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                        getUiAutomation().waitForIdle(250, 5000);
                        return;
                    }
                }
            }
            SystemClock.sleep(150);
        } while (SystemClock.elapsedRealtime() < deadline);
        throw new AssertionError("Missing date picker button " + id);
    }

    private String measureDateTaps(WebView web) throws Exception {
        js(web, "(()=>{const times=[];let iteration=0;"
            + "function tap(){const id='2025-12-'+String(9+iteration%4).padStart(2,'0');"
            + "const cell=document.querySelector('[data-calendar-date=\"'+id+'\"]');const start=performance.now();"
            + "cell.click();times.push(performance.now()-start);document.querySelector('dialog[open]').close();"
            + "if(++iteration<32)requestAnimationFrame(tap);else{const measured=times.slice(8).sort((a,b)=>a-b);"
            + "window.releaseTapMedian=(measured[11]+measured[12])/2;}}requestAnimationFrame(tap);})()");
        expectJs(web, "Number.isFinite(window.releaseTapMedian)");
        return js(web, "window.releaseTapMedian");
    }

    private static int sampleHostMemory() {
        int[] samples = new int[7];
        Debug.MemoryInfo info = new Debug.MemoryInfo();
        SystemClock.sleep(1500);
        for (int i = 0; i < samples.length; i++) {
            Debug.getMemoryInfo(info);
            samples[i] = info.getTotalPss();
            SystemClock.sleep(300);
        }
        Arrays.sort(samples);
        return samples[samples.length / 2];
    }

    private void verifyResize(WebView web) throws Exception {
        js(web, "window.savedViewportWidth=innerWidth;window.savedApp=document.querySelector('#app')");
        try {
            shell("wm size 1968x2184");
            expectJs(web, "innerWidth>window.savedViewportWidth && document.querySelector('#app')===window.savedApp");
            expectJs(web, "document.querySelector('[data-calendar-date=\"2025-12-11\"]')");
        } finally {
            shell("wm size reset");
        }
        expectJs(web, "innerWidth===window.savedViewportWidth && document.querySelector('#app')===window.savedApp");
    }

    private void shell(String command) throws Exception {
        ParcelFileDescriptor result = getUiAutomation().executeShellCommand(command);
        try (InputStream output = new ParcelFileDescriptor.AutoCloseInputStream(result)) {
            byte[] buffer = new byte[128];
            while (output.read(buffer) != -1) {
                // Consume the output so the configuration change can complete.
            }
        }
    }

    private void verifyDateDetail(WebView web) throws Exception {
        String date = "document.querySelector('[data-calendar-date=\"2025-12-11\"]')";
        js(web, "window.originalDateCell=" + date + ";window.originalDateCell.click()");
        expectJs(web, "document.querySelector('dialog[open] #date-popup-title') && "
            + date + "===window.originalDateCell && window.originalDateCell.getAttribute('aria-pressed')==='true'");

    }

    private static WebView findWeb(View view) {
        if (view instanceof WebView) return (WebView) view;
        if (view instanceof ViewGroup) {
            ViewGroup group = (ViewGroup) view;
            for (int i = 0; i < group.getChildCount(); i++) {
                WebView web = findWeb(group.getChildAt(i));
                if (web != null) return web;
            }
        }
        return null;
    }

    private String js(WebView web, String expression) throws InterruptedException {
        CountDownLatch latch = new CountDownLatch(1);
        AtomicReference<String> reply = new AtomicReference<>();
        runOnMainSync(() -> web.evaluateJavascript(expression, value -> {
            reply.set(value);
            latch.countDown();
        }));
        if (!latch.await(45, TimeUnit.SECONDS)) throw new AssertionError(expression + " timed out");
        return reply.get();
    }

    private void expectJs(WebView web, String expression) throws InterruptedException {
        long deadline = SystemClock.elapsedRealtime() + 45_000;
        do {
            if ("true".equals(js(web, "Boolean(" + expression + ")"))) return;
            SystemClock.sleep(150);
        } while (SystemClock.elapsedRealtime() < deadline);
        throw new AssertionError("Expected: " + expression);
    }
}
