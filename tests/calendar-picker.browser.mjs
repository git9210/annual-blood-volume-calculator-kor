// Real Chromium layout check. PLAYWRIGHT_MODULE and CHROMIUM_PATH are optional overrides.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {resolve,extname} from 'node:path';
import {fileURLToPath} from 'node:url';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=fileURLToPath(new URL('../assets/',import.meta.url));
const server=createServer(async(req,res)=>{
  try {
    const file=resolve(root,new URL(req.url,'http://localhost').pathname.slice(1));
    if(!file.startsWith(root))throw Error('Invalid asset path');
    const mime={'.html':'text/html','.mjs':'application/javascript','.css':'text/css','.webp':'image/webp'};
    res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream'});
    res.end(await readFile(file));
  } catch {
    res.end();
  }
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
try {
  for(const width of [320,412,768,1280]){
    const context=await browser.newContext({viewport:{width,height:880},hasTouch:true});
    try {
      const page=await context.newPage();
      await page.addInitScript(()=>{
        let vault=JSON.stringify({version:1,values:{'blood-note-onboarding-v1':'seen'}});
        window.BloodNoteAndroid={readSecureData:()=>JSON.stringify({ok:true,data:vault}),
          writeSecureData:data=>(vault=data,'{"ok":true}'),clearLegacyStorage(){}};
      });
      await page.goto(`http://127.0.0.1:${server.address().port}/index.html#planner`);
      const picker=page.locator('.calendar-period input[type=date]');
      await picker.waitFor();
      assert.equal(await page.locator('#sim-date,.calendar-picker-modes').count(),0);
      const pickerBox=await picker.boundingBox();
      assert.ok(pickerBox?.width>=44&&pickerBox.height>=44);
      const checkDate=async date=>{
        await picker.fill(date);
        assert.equal(await page.locator(`[data-calendar-date="${date}"].selected`).count(),1);
      };
      await checkDate('2028-02-29');
      await checkDate('2028-02-18');
      await picker.fill('');
      assert.equal(await picker.inputValue(),'2028-02-18');
      assert.equal(await page.locator('dialog[open]').count(),0);
      await page.locator('nav [data-page=records]').click();
      assert.equal(await page.locator('.records-widgets').evaluate(el=>getComputedStyle(el).rowGap),'12px');
      assert.equal(await page.locator('#app').evaluate(el=>getComputedStyle(el).paddingTop),width<=1023?'4px':'12px');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      console.log(`PASS: native date input and record spacing at ${width}px`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
  await new Promise(done=>server.close(done));
}
