package kr.bloodnote.verify;

import android.accessibilityservice.AccessibilityServiceInfo;
import android.app.Activity;
import android.app.UiAutomation;
import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.graphics.Rect;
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
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/** Verifies the signed APK without loading any app-internal or AndroidX test classes. */
public final class ReleaseSmokeTest extends Instrumentation {
    private String mode;
    private boolean profileOnly;
    private boolean warmOnly;
    private final Set<Integer> rendererPids = new LinkedHashSet<>();
    private static final Pattern PROCESS = Pattern.compile("ProcessRecord\\{[^ }]+\\s+(\\d+):");
    private static final Pattern TOTAL_ROW = Pattern.compile("(?m)^\\s+TOTAL\\s+([0-9,]+)\\b");
    private static final Pattern TOTAL_PSS = Pattern.compile("TOTAL PSS:\\s*([0-9,]+)");

    @Override public void onCreate(Bundle args) {
        super.onCreate(args);
        mode = args.getString("version");
        profileOnly = "true".equals(args.getString("profileOnly"));
        warmOnly = "true".equals(args.getString("warmOnly"));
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
            if (warmOnly) {
                if ("candidate".equals(mode)) {
                    java.io.File marker = new java.io.File(app.getNoBackupFilesDir(), "legacy-web-cleanup-v1");
                    long deadline = SystemClock.elapsedRealtime() + 15000;
                    while (!marker.isFile() && SystemClock.elapsedRealtime() < deadline) SystemClock.sleep(100);
                    if (!marker.isFile()) throw new AssertionError("Verified cleanup did not complete");
                }
                result.putString("warmLaunch", "true");
                status = Activity.RESULT_OK;
                return;
            }
            if ("seed".equals(mode)) {
                addTestRecord(web);
                seedBenchData(web);
                result.putString("seeded", "true");
                status = Activity.RESULT_OK;
                return;
            }
            // Verify disk persistence after a fresh process launch and again after the in-place update.
            expectJs(web, "(()=>{const box=JSON.parse(BloodNoteAndroid.readSecureData());"
                + "const records=JSON.parse(JSON.parse(box.data).values['blood-note-v1']).records;return records.length===203 && records.some("
                + "r=>r.date==='2020-01-15'&&r.type==='whole');})()");
            if (profileOnly && "candidate".equals(mode)) {
                expectJs(web, "!BloodNoteAndroid.needsLegacyWebStorage()");
                runOnMainSync(() -> { if (web.getSettings().getDomStorageEnabled()) throw new AssertionError("Legacy store still active"); });
            }
            findRenderers(result, app.getPackageName());
            sampleMemory(result, "dashboard");
            js(web, "document.querySelector('nav [data-page=planner]').click()");
            expectJs(web, "document.querySelector('.calendar-period #planner-date')?.type==='date'");
            chooseDate(web, "2025-12-11");
            if (!profileOnly) {
                verifyNativePicker(web);
                verifyResize(web);
                verifyDateDetail(web);
            } else {
                sampleMemory(result, "simulatorIdle");
                result.putString("calendarTapMedianMs", measureDateTaps(web));
                sampleMemory(result, "simulator");
            }
            js(web, "document.querySelector('dialog[open]')?.close();"
                + "document.querySelector('nav [data-page=records]').click()");
            expectJs(web, "getComputedStyle(document.querySelector('.records-widgets')).rowGap==='12px'");
            sampleMemory(result, "records");
            js(web, "document.querySelector('#settings-toggle').click()");
            expectJs(web, "document.querySelectorAll('#certificate-donation-guide a').length===5");
            expectJs(web, "!document.querySelector('[data-action=demo],#demo-banner')"
                + "&& !document.querySelector('#app').textContent.includes('예시로 둘러보기')");
            sampleMemory(result, "settings");
            if (profileOnly || "candidate".equals(mode)) {
                js(web, "document.querySelector('nav [data-page=records]').click()");
                String browse = js(web, "(()=>{const root=document.querySelector('#screen-widgets'), card=root.querySelector('[data-layout-id=volunteer]'),"
                    + "total=root.querySelector('[data-record-total]').textContent, t=[];"
                    + "for(let i=0;i<12;i++){const start=performance.now(),f=document.querySelector('#record-filter');"
                    + "f.value=i%2?'all':'mixed';f.dispatchEvent(new Event('change',{bubbles:true}));"
                    + "document.querySelector('[data-action=records-next]').click();"
                    + "const table=document.querySelector('.record-table');if(!table||table.rows.length<2||table.offsetHeight<1)return -1;"
                    + "t.push(performance.now()-start);}"
                    + "if(total!==document.querySelector('[data-record-total]').textContent)return -2;"
                    + ("candidate".equals(mode) ? "if(card!==document.querySelector('[data-layout-id=volunteer]'))return -3;" : "")
                    + "return t.slice(2).sort((a,b)=>a-b).slice(4,6).reduce((a,b)=>a+b,0)/2;})()");
                double elapsed = Double.parseDouble(browse);
                if (!(elapsed > 0 && Double.isFinite(elapsed))) throw new AssertionError("Record browsing failed: " + browse);
                result.putString("recordBrowseMedianMs", browse);
            }
            result.putString("optimizedWebSmokePassed", "true");
            result.putString("mode", mode);
            status = Activity.RESULT_OK;
        } catch (Throwable error) {
            result.putString("failure", Log.getStackTraceString(error));
        } finally {
            Activity launched = activity;
            if (launched != null) runOnMainSync(launched::finish);
            finish(status, result);
        }
    }

    // Only the disposable CI emulator receives this fixed fixture, before either APK is measured.
    private void seedBenchData(WebView web) throws Exception {
        String saved = js(web, "(()=>{const box=JSON.parse(JSON.parse(BloodNoteAndroid.readSecureData()).data);"
            + "const state=JSON.parse(box.values['blood-note-v1']);"
            + "for(let i=0;i<202;i++){const date=new Date(Date.UTC(2018,0,5+i*14)).toISOString().slice(0,10);"
            + "state.records.push({id:'benchmark-'+i,date,type:i%4?'mixed':'plasma'});}"
            + "box.values['blood-note-v1']=JSON.stringify(state);"
            + "return JSON.parse(BloodNoteAndroid.writeSecureData(JSON.stringify(box))).ok===true;})()");
        if (!"true".equals(saved)) throw new AssertionError("Could not seed donation data");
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
            + "input.scrollIntoView({block:'center',behavior:'instant'});const r=input.getBoundingClientRect();"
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

    private void findRenderers(Bundle result, String host) throws Exception {
        String services = shell("dumpsys activity services " + host);
        boolean owned = false;
        for (String line : services.split("\\n")) {
            if (line.trim().startsWith("* ServiceRecord{")) {
                owned = line.contains(host + "/") && line.contains("SandboxedProcessService");
            } else if (owned && line.trim().startsWith("app=ProcessRecord{")) {
                Matcher m = PROCESS.matcher(line);
                if (m.find()) rendererPids.add(Integer.valueOf(m.group(1)));
            }
        }
        if (rendererPids.isEmpty()) {
            String processes = shell("dumpsys activity processes " + host);
            for (String line : processes.split("\\n")) {
                if (!line.contains("Isolated #") || !line.contains("SandboxedProcessService")) continue;
                Matcher m = PROCESS.matcher(line);
                if (m.find()) rendererPids.add(Integer.valueOf(m.group(1)));
            }
            // A single isolated WebView on this dedicated emulator also identifies its renderer.
            if (rendererPids.size() > 1) rendererPids.clear();
            if (rendererPids.isEmpty()) {
                Set<Integer> seen = new LinkedHashSet<>();
                StringBuilder diagnostic = new StringBuilder();
                for (String line : shell("ps -A").split("\\n")) {
                    if (!line.contains("webview") && !line.contains("sandboxed_process")) continue;
                    diagnostic.append(line).append('\n');
                    String[] fields = line.trim().split("\\s+");
                    if (line.contains(":sandboxed_process") && fields.length > 1) seen.add(Integer.valueOf(fields[1]));
                }
                if (seen.size() == 1) rendererPids.addAll(seen);
                else result.putString("rendererProcesses", diagnostic.toString());
            }
        }
        result.putString("rendererPids", rendererPids.toString());
        if (rendererPids.isEmpty()) {
            result.putString("webViewProvider", shell("dumpsys webviewupdate").trim());
            StringBuilder lines = new StringBuilder();
            for (String line : services.split("\\n"))
                if (line.contains("SandboxedProcessService")) lines.append(line).append('\n');
            result.putString("rendererServices", lines.toString());
        }
    }

    private int rendererPss(Bundle result, int pid) throws Exception {
        String dump = shell("dumpsys meminfo --local " + pid);
        Matcher match = TOTAL_PSS.matcher(dump);
        if (match.find()) return Integer.parseInt(match.group(1).replace(",", ""));
        match = TOTAL_ROW.matcher(dump);
        if (match.find()) return Integer.parseInt(match.group(1).replace(",", ""));
        // Fall back if this system image does not print local per-process totals.
        String local = shell("dumpsys meminfo " + pid);
        match = TOTAL_PSS.matcher(local);
        if (match.find()) return Integer.parseInt(match.group(1).replace(",", ""));
        match = TOTAL_ROW.matcher(local);
        if (match.find()) return Integer.parseInt(match.group(1).replace(",", ""));
        result.putString("rendererMeminfo", (dump + local).substring(0, Math.min(1800, dump.length() + local.length())));
        return 0;
    }

    private void sampleMemory(Bundle result, String screen) throws Exception {
        Debug.MemoryInfo info = new Debug.MemoryInfo();
        int[] host = new int[3], renderer = new int[3], total = new int[3];
        boolean hasRenderer = !rendererPids.isEmpty();
        SystemClock.sleep(1500);
        for (int i = 0; i < host.length; i++) {
            Debug.getMemoryInfo(info);
            host[i] = info.getTotalPss();
            if (hasRenderer) {
                for (int pid : rendererPids) {
                    int pss = rendererPss(result, pid);
                    if (pss == 0) hasRenderer = false;
                    renderer[i] += pss;
                }
                total[i] = host[i] + renderer[i];
            }
            SystemClock.sleep(300);
        }
        Arrays.sort(host);
        result.putInt(screen + "HostKiB", host[1]);
        if (hasRenderer) {
            Arrays.sort(renderer);
            Arrays.sort(total);
            result.putInt(screen + "RendererKiB", renderer[1]);
            result.putInt(screen + "TotalKiB", total[1]);
        }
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

    private String shell(String command) throws Exception {
        ParcelFileDescriptor pipe = getUiAutomation().executeShellCommand(command);
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(
                new ParcelFileDescriptor.AutoCloseInputStream(pipe), java.nio.charset.StandardCharsets.UTF_8))) {
            StringBuilder result = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) result.append(line).append('\n');
            return result.toString();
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
