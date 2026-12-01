import * as licenses from '../assets/licenses.mjs';
import * as backupCrypto from '../assets/backup-crypto.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import * as engine from '../assets/engine.mjs';
import * as calendar from '../assets/calendar-view.mjs';
import * as screenLayout from '../assets/screen-layout.mjs';
import * as layoutDrag from '../assets/layout-drag.mjs';
import * as certificate from '../assets/certificate-import.mjs';
import {createHolidayStore,HOLIDAY_CACHE_KEY,HOLIDAY_URL} from '../assets/holidays.mjs';
import {HOLIDAY_SNAPSHOT} from '../assets/holiday-snapshot.mjs';

const assets=new URL('../assets/',import.meta.url);
const source=readFileSync(new URL('app.mjs',assets),'utf8').replace(/^import .*;\n/gm,'');
const fixture=count=>({version:1,rules:engine.clone(engine.DEFAULT_RULES),complete:true,plans:[],appliedImports:['kept-receipt'],
  records:Array.from({length:count},(_,i)=>({id:'record-'+i,date:engine.addDays('2020-01-01',i),type:['whole','mixed','plasma'][i%3]}))});
function harness(count=201,{savedState,date='2026-10-18',hash='#records',freshInstall=false,savedMarker,denyMarker=false}={}){
  const initial=savedState??fixture(count),events={},elements=new Map(),prompts=[],finished=[],requests=[],exports=[],timers=new Map();let timerId=0,currentDate=date;
  let networkFailure=false,release=null;
  const node=key=>({innerHTML:'',textContent:'',dataset:{},style:{},classList:{add(){},remove(){},toggle(){}},
    addEventListener:(event,fn,capture)=>events[key+':'+event+(capture?':capture':'')]=fn,removeEventListener(){},setAttribute(){},querySelectorAll:()=>[],
    scrollIntoView(){},focus(){},showModal(){this.open=true;},close(){this.open=false;events[key+':close']?.();}});
  for(const match of readFileSync(new URL('index.html',assets),'utf8').matchAll(/id="([^"]+)"/g))elements.set('#'+match[1],node('#'+match[1]));
  for(const key of ['#event-change-feedback','#confirm-event-change','#records-list','#record-page','#holiday-status','[data-action="refresh-holidays"]','#backup-current','#confirm-restore','#backup-password-form','#backup-password-status','#screen-widgets','#event-form','#event-feedback','#import-text','#save-import','#parse-import','#import-preview'])elements.set(key,node(key));
  // Replacing the page creates fresh native details elements with their markup defaults.
  const detailsKeys=new Set();let pageHTML='';
  Object.defineProperty(elements.get('#app'),'innerHTML',{get:()=>pageHTML,set:html=>{
    pageHTML=html;for(const key of detailsKeys)elements.delete(key);detailsKeys.clear();
    for(const match of html.matchAll(/<details\b([^>]*)>/g)){
      const id=match[1].match(/\bid="([^"]+)"/)?.[1];if(!id)continue;
      const key='#'+id,element=node(key);element.id=id;element.tagName='DETAILS';element.open=/\bopen(?:\s|$|=)/.test(match[1]);elements.set(key,element);detailsKeys.add(key);
    }
  }});
  elements.get('#event-form').elements={date:{value:'2026-10-01'},type:{value:'plasma'}};
  const form=elements.get('#backup-password-form');form.elements={password:{value:''},confirm:{value:''}};
  form.querySelector=()=>({disabled:false});form.reset=()=>{form.elements.password.value='';form.elements.confirm.value='';};
  const cache=new Map(freshInstall?[]:[['blood-note-v1',JSON.stringify(initial)]]);
  if(savedMarker!==undefined)cache.set('blood-note-onboarding-v1',savedMarker);
  const storage={getItem:key=>cache.get(key)||null,setItem:(key,value)=>{if(denyMarker&&key==='blood-note-onboarding-v1')throw Error('marker write denied');cache.set(key,value);}};
  const body={attributes:{},setAttribute(key,value){this.attributes[key]=value;}};
  const document={body,querySelector:key=>elements.get(key)||null,querySelectorAll:()=>[],addEventListener:(event,fn,capture)=>events['document:'+event+(capture?':capture':'')]=fn,removeEventListener(){}};
  const window={localStorage:storage,matchMedia:()=>({matches:true,addEventListener(){}}),addEventListener:(type,fn)=>events['window:'+type]=fn,removeEventListener(){},scrollTo(){},BloodNoteAndroid:{
    requestHolidayConsent:id=>prompts.push(id),finishHolidayRefresh:id=>finished.push(id),saveText:(name,mime,text)=>exports.push({name,mime,text})}};
  const payload=engine.clone(HOLIDAY_SNAPSHOT.years);payload[2026]['2026-10-20']=['임시공휴일 테스트'];
  const context=vm.createContext({...licenses,...backupCrypto,createProtectedStorage:({legacyStorage})=>legacyStorage,...engine,...calendar,...screenLayout,...layoutDrag,...certificate,today:()=>currentDate,
    createHolidayStore:opts=>createHolidayStore({...opts,fetcher:async(url,options)=>{
      requests.push({url,options});await new Promise(resolve=>release=resolve);
      if(networkFailure)throw Error('offline');return {ok:true,text:async()=>JSON.stringify(payload)};
    }}),window,document,localStorage:storage,navigator:{},URL,location:{hash,href:'https://appassets.androidplatform.net/assets/index.html'+hash,origin:'https://appassets.androidplatform.net'},crypto:webcrypto,
    setTimeout:(fn,delay)=>{timers.set(++timerId,{fn,delay});return timerId;},clearTimeout:id=>timers.delete(id),requestAnimationFrame:()=>1,cancelAnimationFrame(){}});
  vm.runInContext(source,context);
  const run=code=>vm.runInContext(code,context);
  return {initial,events,elements,prompts,finished,requests,exports,window,run,storage,timers,body,
    setToday:value=>{currentDate=value;run('refreshLocalDay()');},
    relaunch:(hash='')=>harness(count,{savedState:JSON.parse(storage.getItem('blood-note-v1')),date:currentDate,hash,savedMarker:storage.getItem('blood-note-onboarding-v1')}),
    html:()=>elements.get('#app').innerHTML,read:()=>JSON.parse(storage.getItem('blood-note-v1')),
    fold:(id,open)=>{const target=elements.get('#'+(id==='long-term-plans'||id==='restriction-periods'?id:'dashboard-'+id));target.open=open;events['#app:toggle:capture']({target});},
    ids:()=>[...elements.get('#app').innerHTML.matchAll(/data-action="edit-record" data-id="([^"]+)"/g)].map(match=>match[1]),
    click:(action,data={})=>{const button={dataset:{action,...data},disabled:false};events['document:click']({target:{closest:selector=>selector==='[data-action]'?button:null},preventDefault(){}});},
    change:(id,value)=>events['#app:change']({target:{id,value,dataset:{}}}),
    sort:(key,value,insideDialog=false)=>events[insideDialog?'#dialog:change':'#app:change']({target:{value,dataset:{listSort:key}}}),
    service:value=>events['#app:change']({target:{value,checked:true,matches:selector=>selector==='[data-donation-service]',dataset:{}}}),
    theme:value=>events['#app:change']({target:{value,checked:true,matches:selector=>selector==='[data-theme-option]',dataset:{}}}),
    display:(key,checked)=>events['#app:change']({target:{id:'display-'+key,checked,dataset:{displayOption:key}}}),
    password:async(value,confirm=value)=>{form.elements.password.value=value;form.elements.confirm.value=confirm;await events['#backup-password-form:submit']({preventDefault(){}});},
    consent:(allowed,id=prompts.at(-1))=>window.bloodNoteHolidayConsent(id,allowed),
    release:async(fail=false)=>{networkFailure=fail;release();await new Promise(resolve=>setImmediate(resolve));}
  };
}

function submitRulesDraft(h,rules){
  const form={id:'rules-form',elements:{}};
  for(const key of ['cap','wholeLimit','componentLimit','boundary'])form.elements[key]={value:String(rules[key])};
  for(const type of Object.keys(engine.TYPES))for(const [prefix,field] of [['volume','volumes'],['wait','waits']])form.elements[prefix+'-'+type]={value:String(rules[field][type])};
  h.elements.set('#rules-form',form);h.elements.set('#rules-save-feedback',{hidden:true,textContent:''});h.elements.set('#confirm-save-rules',{disabled:false});
  h.events['#app:submit']({target:form,preventDefault(){}});return form;
}

test('Record deletion requires explicit confirmation; cancelling and stale confirm actions never write',()=>{
  const h=harness(2),before=h.read();let writes=0;const save=h.storage.setItem;
  h.storage.setItem=(...args)=>{writes++;return save(...args);};
  h.click('delete-record',{id:'record-0'});
  assert.match(h.elements.get('#dialog-content').innerHTML,/이 헌혈 기록을 삭제할까요/);
  assert.equal(writes,0);assert.deepEqual(h.read(),before);
  h.click('close-dialog');h.click('confirm-event-change');assert.equal(writes,0);
  h.click('delete-record',{id:'record-0'});h.click('confirm-event-change');
  assert.equal(writes,1);assert.equal(h.read().records.length,1);assert.equal(h.read().complete,false);
  h.click('confirm-event-change');assert.equal(writes,1);h.run('undoAction()');assert.deepEqual(h.read(),before);
});

test('Single, selected and all plan deletion confirm only the displayed targets and preserve completed records',()=>{
  const initial={...fixture(1),plans:[{id:'p1',date:'2026-11-01',type:'plasma'},{id:'p2',date:'2026-12-01',type:'mixed'}]};
  for(const mode of ['single','selected','all']){
    const h=harness(0,{savedState:initial,hash:'#planner'}),before=h.read();
    if(mode==='selected')h.run("selectedPlanIds.add('p1')");
    const request=()=>h.click(mode==='single'?'delete-plan':mode==='selected'?'delete-selected-plans':'delete-all-plans',{id:'p1'});
    request();assert.deepEqual(h.read(),before);h.click('close-dialog');h.click('confirm-event-change');assert.deepEqual(h.read(),before);
    request();h.click('confirm-event-change');assert.equal(h.read().plans.length,mode==='all'?0:1);
    assert.deepEqual(h.read().records,before.records);assert.equal(h.read().complete,true);
    h.run('undoAction()');assert.deepEqual(h.read(),before);assert.equal(h.requests.length,0);
  }
});

test('Record edit previews dates and types before saving, and closing returns to the unchanged draft',()=>{
  const h=harness(1),before=h.read();h.click('edit-record',{id:'record-0'});
  const form=h.elements.get('#event-form');form.elements.date.value='2025-12-31';form.elements.type.value='mixed';
  h.events['#event-form:submit']({preventDefault(){}});
  const html=h.elements.get('#dialog-content').innerHTML;
  assert.match(html,/헌혈 기록을 수정할까요/);assert.match(html,/2020\. 1\. 1\./);assert.match(html,/2025\. 12\. 31\./);assert.match(html,/혈소판 혈장/);
  assert.deepEqual(h.read(),before);h.click('close-dialog');
  assert.match(h.elements.get('#dialog-content').innerHTML,/id="event-form"/);
  assert.match(h.elements.get('#dialog-content').innerHTML,/value="2025-12-31"/);
  assert.match(h.elements.get('#dialog-content').innerHTML,/value="mixed" selected/);
  h.click('confirm-event-change');assert.deepEqual(h.read(),before);
  h.events['#event-form:submit']({preventDefault(){}});h.click('confirm-event-change');
  assert.deepEqual(h.read().records,[{id:'record-0',date:'2025-12-31',type:'mixed'}]);
  assert.deepEqual(h.relaunch().read(),h.read());h.run('undoAction()');assert.deepEqual(h.read(),before);
});

test('Failed edit and deletion confirmations preserve saved data and stay retryable without duplicate writes',()=>{
  for(const kind of ['record-edit','record-delete','plan-delete']){
    const h=harness(1,{savedState:{...fixture(1),plans:[{id:'p',date:'2026-11-01',type:'plasma'}]}}),before=h.read();
    if(kind==='record-edit'){
      h.click('edit-record',{id:'record-0'});const form=h.elements.get('#event-form');form.elements.date.value='2025-12-31';form.elements.type.value='mixed';h.events['#event-form:submit']({preventDefault(){}});
    }else h.click(kind==='plan-delete'?'delete-plan':'delete-record',{id:kind==='plan-delete'?'p':'record-0'});
    const save=h.storage.setItem;h.storage.setItem=()=>{throw Error('full');};h.click('confirm-event-change');
    assert.deepEqual(h.read(),before);assert.equal(h.elements.get('#dialog').open,true);
    assert.match(h.elements.get('#event-change-feedback').textContent,/저장하지 못했습니다/);
    assert.equal(h.elements.get('#confirm-event-change').disabled,false);
    h.storage.setItem=save;h.click('confirm-event-change');const after=h.read();assert.notDeepEqual(after,before);
    h.click('confirm-event-change');assert.deepEqual(h.read(),after);
  }
});

test('Confirmations reject changed or removed targets and newly conflicting dates instead of overwriting them',()=>{
  for(const kind of ['record-edit','record-delete','plan-delete']){
    const h=harness(1,{savedState:{...fixture(1),plans:[{id:'p',date:'2026-11-01',type:'plasma'}]}});
    if(kind==='record-edit'){
      h.click('edit-record',{id:'record-0'});h.events['#event-form:submit']({preventDefault(){}});
    }else h.click(kind==='plan-delete'?'delete-plan':'delete-record',{id:kind==='plan-delete'?'p':'record-0'});
    h.run(kind==='plan-delete'?"state.plans[0].type='mixed';persist()":"state.records[0].type='platelet';persist()");
    const changed=h.read();h.click('confirm-event-change');assert.deepEqual(h.read(),changed);assert.match(h.elements.get('#event-change-feedback').textContent,/바뀌었습니다/);
  }
  const h=harness(1);h.click('edit-record',{id:'record-0'});h.events['#event-form:submit']({preventDefault(){}});
  h.run("state.plans.push({id:'conflict',date:'2026-10-01',type:'plasma'});persist()");
  const changed=h.read();h.click('confirm-event-change');assert.deepEqual(h.read(),changed);assert.match(h.elements.get('#event-change-feedback').textContent,/같은 날짜/);
});

test('Total donation count uses all completed history, remains visible beside annual records, and follows confirmed mutations',()=>{
  const h=harness(7,{savedState:{...fixture(7),plans:[{id:'future',date:'2027-01-01',type:'whole'}]}});
  const count=()=>Number(h.html().match(/data-record-total>([\d,]+)</)?.[1].replaceAll(',',''));
  assert.equal(count(),7);h.change('record-filter','whole');assert.equal(count(),7);h.change('record-page','1');assert.equal(count(),7);
  h.click('delete-record',{id:'record-0'});assert.equal(count(),7);h.click('confirm-event-change');assert.equal(count(),6);
  h.run('undoAction()');assert.equal(count(),7);assert.equal(h.relaunch('#records').html().match(/data-record-total>(\d+)</)[1],'7');
  const empty=harness(0);assert.match(empty.html(),/data-record-total>0<\/strong>회/);
  const saved=h.read();h.click('demo');h.click('records');h.click('delete-record',{id:h.run('state.records[0].id')});h.click('confirm-event-change');assert.deepEqual(h.read(),saved);
});

test('Rules submit previews changed values without a write, and cancelling preserves the draft',()=>{
  const h=harness(0,{hash:'#settings'}),before=JSON.stringify(h.read()),rules=engine.clone(engine.DEFAULT_RULES);rules.cap=2500;rules.waits.whole=60;
  const form=submitRulesDraft(h,rules),html=h.elements.get('#dialog-content').innerHTML;
  assert.match(html,/계산 기준을 저장할까요/);assert.match(html,/2,160mL/);assert.match(html,/2,500mL/);assert.match(html,/56일/);assert.match(html,/60일/);assert.match(html,/등록한 기록과 계획은 유지/);
  assert.equal(JSON.stringify(h.read()),before);assert.equal(h.run('state.rules.cap'),2160);
  h.click('close-dialog');assert.equal(form.elements.cap.value,'2500');assert.equal(h.run('pendingRules'),null);
  h.click('confirm-rules');assert.equal(JSON.stringify(h.read()),before);
});

test('Confirmed rules persist once, recalculate balances and dates, retain records/plans, and support undo',()=>{
  const initial={...fixture(0),records:[{id:'r',date:'2026-10-01',type:'whole'}],plans:[{id:'p',date:'2026-12-10',type:'plasma'}]};
  const h=harness(0,{savedState:initial,hash:'#settings'}),before=h.read(),rules=engine.clone(before.rules);rules.cap=2500;rules.volumes.whole=450;rules.waits.whole=60;
  const write=h.storage.setItem;let writes=0;h.storage.setItem=(key,value)=>{if(key==='blood-note-v1')writes++;write(key,value);};
  submitRulesDraft(h,rules);assert.equal(writes,0);h.click('confirm-rules');assert.equal(writes,1);
  const saved=h.read();assert.deepEqual(saved.rules,rules);assert.deepEqual(saved.records,before.records);assert.deepEqual(saved.plans,before.plans);
  assert.equal(h.run("stats(state.records,'2026-10-18',state.rules).remaining"),2050);
  assert.equal(h.run("earliest('whole','2026-10-18',state.records,[],state.rules)"),'2026-11-30');
  assert.equal(h.elements.get('#dialog').open,false);h.click('confirm-rules');assert.equal(writes,1);
  const again=h.relaunch('#settings');assert.deepEqual(again.read().rules,rules);
  h.events['#toast:click']({target:{id:'undo'}});assert.deepEqual(h.read().rules,before.rules);
});

test('Rejected rules write keeps saved data, retains the draft and dialog, and permits a successful retry',()=>{
  const h=harness(0,{hash:'#settings'}),before=h.read(),rules=engine.clone(before.rules);rules.cap=2400;rules.volumes.plasma=50;
  const form=submitRulesDraft(h,rules),write=h.storage.setItem;h.storage.setItem=()=>{throw Error('quota');};h.click('confirm-rules');
  assert.deepEqual(h.read(),before);assert.equal(h.run('state.rules.cap'),before.rules.cap);assert.equal(form.elements.cap.value,'2400');
  assert.equal(h.elements.get('#dialog').open,true);assert.equal(h.elements.get('#confirm-save-rules').disabled,false);assert.equal(h.elements.get('#rules-save-feedback').hidden,false);
  h.storage.setItem=write;h.click('confirm-rules');assert.deepEqual(h.read().rules,rules);assert.equal(h.elements.get('#dialog').open,false);
});

test('Invalid rules never open confirmation or alter saved data; unchanged valid rules still ask for confirmation',()=>{
  for(const value of [0,1.5,100001,NaN]){
    const h=harness(0,{hash:'#settings'}),before=h.read(),rules=engine.clone(before.rules);rules.cap=value;submitRulesDraft(h,rules);
    assert.equal(h.run('pendingRules'),null);assert.deepEqual(h.read(),before);assert.notEqual(h.elements.get('#dialog').open,true);
  }
  const h=harness(0,{hash:'#settings'}),before=h.read();submitRulesDraft(h,before.rules);
  assert.match(h.elements.get('#dialog-content').innerHTML,/변경된 항목이 없습니다/);assert.deepEqual(h.read(),before);h.click('confirm-rules');assert.deepEqual(h.read().rules,before.rules);
});

test('Stale rules confirmation cannot overwrite a newer setting and demo confirmation does not persist',()=>{
  const h=harness(0,{hash:'#settings'}),before=h.read(),rules=engine.clone(before.rules);rules.cap=2500;submitRulesDraft(h,rules);
  h.run('state.rules.cap=2600');h.click('confirm-rules');assert.deepEqual(h.read(),before);assert.equal(h.run('state.rules.cap'),2600);assert.match(h.elements.get('#rules-save-feedback').textContent,/기준이 바뀌었습니다/);
  h.click('close-dialog');h.click('demo');const real=JSON.stringify(h.read());submitRulesDraft(h,rules);h.click('confirm-rules');assert.equal(JSON.stringify(h.read()),real);h.click('demo');assert.equal(JSON.stringify(h.read()),real);
});

test('Calendar avoids unused eligibility work for past/completed/restricted cells, retaining labels and saved data',()=>{
  const initial={...fixture(0),records:[{id:'done',date:'2026-10-18',type:'platelet'}],
    plans:[{id:'past-plan',date:'2026-10-10',type:'plasma'},{id:'next-plan',date:'2026-10-25',type:'plasma'}],
    restrictions:[{id:'pause',start:'2026-10-20',end:'2026-10-21',reason:'薬 / test'}]};
  const h=harness(0,{savedState:initial,hash:'#records'}),before=h.read();
  h.run('let eligibilityCalls=0;const originalChoices=simulateChoices;simulateChoices=(...args)=>{eligibilityCalls++;return originalChoices(...args);};');
  const past=h.run("calendarHTML('month',calendarWindow('2026-09-01','month'))");
  assert.equal(h.run('eligibilityCalls'),0);assert.match(past,/>과거</);assert.doesNotMatch(past,/can-donate/);
  const current=h.run("calendarHTML('month',calendarWindow('2026-10-01','month'))");
  // Future cells 19 and 22–31 need eligibility; today's completed cell and 20–21 do not.
  assert.equal(h.run('eligibilityCalls'),11);
  assert.match(current,/data-calendar-date="2026-10-18"[^>]*highlighted-record/);
  assert.match(current,/completed-record[^>]*data-type="platelet"[^]*?<strong>완료<\/strong>/);
  assert.match(current,/data-calendar-date="2026-10-20"[^>]*manually-restricted/);
  assert.match(current,/data-calendar-date="2026-10-25"[^>]*planned/);
  assert.match(current,/chosen-plan[^>]*data-type="plasma"/);
  assert.deepEqual(h.read(),before);assert.equal(h.requests.length,0);
});
test('A restricted calendar date still calculates complete volume and reasons when its popup is opened',()=>{
  const initial={...fixture(0),records:[{id:'last',date:'2026-09-01',type:'whole'}],
    restrictions:[{id:'pause',start:'2026-10-20',end:'2026-10-21',reason:'약 복용'}]};
  const h=harness(0,{savedState:initial,hash:'#records'}),before=h.read();
  h.run('let eligibilityCalls=0;const originalAvailability=availabilityForDate;availabilityForDate=(...args)=>{eligibilityCalls++;return originalAvailability(...args);};');
  const cell=h.run("calendarHTML('month',{offset:0,dates:['2026-10-20']})");
  assert.equal(h.run('eligibilityCalls'),0);assert.equal((cell.match(/<strong>제한<\/strong>/g)||[]).length,4);
  h.click('day',{date:'2026-10-20'});h.click('day-type',{type:'plasma'});
  assert.equal(h.run('eligibilityCalls'),1,'selecting a type reuses the four calculated results');
  const popup=h.elements.get('#dialog-content').innerHTML;
  assert.match(popup,/선택 후 연간 계산량/);assert.match(popup,/475/);assert.match(popup,/1,685/);
  assert.match(popup,/약 복용/);assert.match(popup,/간격 필요/);
  assert.match(popup,/제한 있는 가정으로 저장/);assert.deepEqual(h.read(),before);assert.equal(h.requests.length,0);
  h.click('close-dialog');assert.equal(h.elements.get('#dialog-content').innerHTML,'');
  assert.equal(h.run('dayPopup'),null);
});
test('Three offline themes save from the settings radio group and preserve all user data across relaunch',()=>{
  const h=harness(),before=h.read();
  assert.equal(h.body.attributes['data-theme'],'blood');assert.equal(h.read().theme,undefined);
  h.click('settings');
  assert.match(h.html(),/role="radiogroup" aria-labelledby="theme-title"/);
  assert.deepEqual([...h.html().matchAll(/data-theme-option value="([^"]+)"/g)].map(m=>m[1]),['blood','pastel','initial']);
  for(const theme of ['pastel','blood','initial']){
    h.theme(theme);assert.equal(h.body.attributes['data-theme'],theme);assert.equal(h.read().theme,theme);
    assert.match(h.html(),new RegExp(`data-theme-option value="${theme}" checked`));
    const stored=h.read();delete stored.theme;assert.deepEqual(stored,before);
    for(const page of ['dashboard','planner','records','settings']){h.click(page);assert.equal(h.body.attributes['data-theme'],theme);}
    const restarted=h.relaunch();assert.equal(restarted.body.attributes['data-theme'],theme);assert.deepEqual(restarted.read(),h.read());
  }
  assert.equal(h.requests.length,0);
});
test('Theme input is allowlisted; failed writes and demo mode preserve the saved theme',()=>{
  const h=harness();h.theme('blood');const before=h.read();
  for(const theme of ['__proto__','constructor','<img src=x>',null,{},['blood']]){
    h.theme(theme);assert.deepEqual(h.read(),before);assert.equal(h.body.attributes['data-theme'],'blood');
  }
  h.storage.setItem=()=>{throw Error('full');};h.theme('pastel');
  assert.deepEqual(h.read(),before);assert.equal(h.body.attributes['data-theme'],'blood');
  const demo=h.relaunch();demo.click('demo');demo.click('settings');
  assert.match(demo.html(),/data-theme-option value="blood" checked disabled/);
  demo.theme('pastel');assert.deepEqual(demo.read(),before);assert.equal(demo.body.attributes['data-theme'],'blood');
  demo.click('demo');assert.equal(demo.body.attributes['data-theme'],'blood');
  assert.equal(demo.requests.length,0);
});
test('Theme is included in encrypted backups; old or invalid-theme backups keep the current choice',async()=>{
  const h=harness();h.theme('pastel');const before=h.read();
  h.click('export-backup');await h.password('theme-backup-test');
  const encrypted=JSON.parse(h.exports.at(-1).text),restored=await backupCrypto.decryptBackup(encrypted,'theme-backup-test');
  assert.equal(JSON.parse(restored).theme,'pastel');
  h.theme('blood');h.run(`confirmBackupRestore(validateState(${restored}))`);h.elements.get('#confirm-restore').onclick();
  assert.deepEqual(h.read(),before);assert.equal(h.body.attributes['data-theme'],'pastel');
  for(const value of [undefined,'invalid','__proto__',[]]){
    const backup={...before};if(value===undefined)delete backup.theme;else backup.theme=value;
    h.run(`confirmBackupRestore(validateState(${JSON.stringify(backup)}))`);h.elements.get('#confirm-restore').onclick();
    assert.deepEqual(h.read(),before);assert.equal(h.body.attributes['data-theme'],'pastel');
  }
  assert.equal(h.requests.length,0);
});
test('Blood red becomes progressively darker from 39 to 430 mL and every shade has readable text',()=>{
  const h=harness();
  const luminance=rgb=>rgb.map(v=>v/255).reduce((sum,v,i)=>sum+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4),0);
  const parse=color=>color.startsWith('rgb')?color.match(/\d+/g).map(Number):color.slice(1).match(/../g).map(v=>parseInt(v,16));
  let previous=1,minimum=Infinity;
  for(let remaining=39;remaining<=430;remaining+=.25){
    const palette=h.run(`bloodBalancePalette(${remaining})`),background=luminance(parse(palette.surface)),foreground=luminance(parse(palette.ink));
    assert.ok(background<=previous,`Intensity must increase at ${remaining} mL`);previous=background;
    const contrast=(Math.max(background,foreground)+.05)/(Math.min(background,foreground)+.05);
    minimum=Math.min(minimum,contrast);assert.ok(contrast>=4.5,`Contrast ${contrast} at ${remaining} mL`);
  }
  assert.equal(h.run('bloodBalancePalette(39).surface'),'rgb(255,240,238)');
  assert.equal(h.run('bloodBalancePalette(430).surface'),'rgb(177,37,66)');
  assert.equal(h.run('bloodBalancePalette(-100).surface'),h.run('bloodBalancePalette(39).surface'));
  assert.equal(h.run('bloodBalancePalette(2160).surface'),h.run('bloodBalancePalette(430).surface'));
  assert.equal(h.run('bloodBalancePalette(NaN).surface'),h.run('bloodBalancePalette(39).surface'));
  h.click('dashboard');h.theme('blood');assert.match(h.html(),/--balance-surface:rgb\(/);
  const saved=h.read();h.display('balanceHighlight',false);assert.doesNotMatch(h.html(),/--balance-surface:rgb\(|class="balance-status"/);
  h.display('balanceHighlight',true);assert.match(h.html(),/--balance-surface:rgb\(/);assert.deepEqual(h.read().rules,saved.rules);
  assert.deepEqual(h.read().records,saved.records);assert.equal(h.requests.length,0);
});
test('Changing themes keeps calendar status, restrictions, completed markers and layout preferences intact',()=>{
  const savedState={...fixture(0),records:[{id:'recent',date:'2026-10-01',type:'plasma'}],plans:[{id:'future',date:'2026-10-26',type:'plasma'}],
    restrictions:[{id:'pause',start:'2026-10-20',end:'2026-10-21',reason:'薬 / test'}],screenHidden:{dashboard:['recent']},screenLayouts:{planner:['plans','calendar','restrictions','annual']}};
  const h=harness(0,{savedState,hash:'#planner'}),baseline=h.html();
  assert.match(baseline,/highlighted-record/);assert.match(baseline,/manually-restricted/);
  for(const theme of ['blood','pastel','initial']){
    h.theme(theme);assert.equal(h.html(),baseline);
    h.click('dashboard');assert.doesNotMatch(h.html(),/data-layout-id="recent"/);
    h.click('planner');assert.equal(h.html(),baseline);
    const persisted=h.read();delete persisted.theme;assert.deepEqual(persisted,savedState);
  }
  assert.equal(h.requests.length,0);
});
test('Dashboard always uses today after relaunch and Korean midnight, without changing records or using network',()=>{
  const h=harness();h.click('dashboard');const saved=h.read();
  assert.doesNotMatch(h.html(),/anchor-mode|anchor-date|dashboard-controls|잔여량 계산 기준일/);
  assert.equal(h.run('anchorDate()'),'2026-10-18');
  h.run("Date.now=()=>Date.parse('2026-10-18T14:59:59.000Z');refreshLocalDay()");
  assert.equal(h.timers.get(h.run('dayRefreshTimer')).delay,1100);
  let reopened=h.relaunch();reopened.click('dashboard');
  assert.equal(reopened.run('anchorDate()'),'2026-10-18');
  reopened.setToday('2026-10-19');assert.equal(reopened.run('anchorDate()'),'2026-10-19');
  assert.doesNotMatch(reopened.html(),/2026\. 10\. 19\. 월요일 기준/);
  assert.match(reopened.html(),/2025-10-20 ~ 2026-10-19/);
  assert.equal(reopened.elements.get('#date-label').textContent,'2026. 10. 19. 월요일');
  reopened.click('settings');reopened.setToday('2026-10-20');
  assert.equal(reopened.elements.get('#date-label').textContent,'2026. 10. 20. 화요일');
  reopened=reopened.relaunch();assert.equal(reopened.run('anchorDate()'),'2026-10-20');
  assert.deepEqual(reopened.read(),saved);assert.equal(h.requests.length+reopened.requests.length,0);
});

test('Previously saved last/custom choices cannot change the today balance or the independent planning date',()=>{
  for(const mode of ['last','custom','today']){
    const initial={...fixture(0),calculationAnchor:{mode,customDate:'2025-06-07'},
      records:[{id:'expired',date:'2025-10-01',type:'whole'},{id:'recent',date:'2026-09-01',type:'mixed'}],
      plans:[{id:'future',date:'2026-10-30',type:'plasma'}]};
    const h=harness(0,{savedState:initial});h.click('dashboard');
    assert.equal(h.run('anchorDate()'),'2026-10-18');assert.match(h.html(),/누적 90mL/);
    assert.match(h.html(),/2,070<span>mL/);assert.match(h.html(),/2025-10-19 ~ 2026-10-18/);
    assert.doesNotMatch(h.html(),/anchor-mode|anchor-date/);assert.deepEqual(h.read(),initial);
    h.click('planner');h.run("selected='2027-02-01';moveCalendar(selected);render()");assert.equal(h.run('selected'),'2027-02-01');
    h.click('dashboard');assert.equal(h.run('anchorDate()'),'2026-10-18');assert.match(h.html(),/누적 90mL/);
    assert.deepEqual(h.read(),initial);assert.equal(h.requests.length,0);
  }
});

test('Missing or invalid legacy preferences never block today calculations or lose donation data',()=>{
  const h=harness(2);assert.deepEqual(h.read(),h.initial);assert.equal(h.run('anchorDate()'),'2026-10-18');
  for(const calculationAnchor of [null,[],{mode:'invalid',customDate:'2026-02-30'}]){
    const loaded=harness(2,{savedState:{...h.initial,calculationAnchor}});
    assert.equal(loaded.run('anchorDate()'),'2026-10-18');assert.deepEqual(loaded.read().records,h.initial.records);
    assert.equal(loaded.run('storageFailed'),false);
  }
  h.change('anchor-mode','custom');h.change('anchor-date','2025-06-07');
  assert.equal(h.run('anchorDate()'),'2026-10-18');assert.deepEqual(h.read(),h.initial);
});

test('Failed record writes preserve history while the today header and balance remain available',()=>{
  const h=harness(2);h.click('dashboard');const saved=h.read();
  const write=h.storage.setItem;h.storage.setItem=()=>{throw Error('Storage full');};
  h.click('delete-record',{id:'record-0'});h.click('confirm-event-change');assert.deepEqual(h.read(),saved);
  assert.equal(h.run('anchorDate()'),'2026-10-18');assert.match(h.elements.get('#toast').innerHTML,/저장하지 못했습니다/);
  h.storage.setItem=write;h.setToday('2026-10-19');
  assert.equal(h.elements.get('#date-label').textContent,'2026. 10. 19. 월요일');
  assert.deepEqual(h.read(),saved);
});

test('Demo, record editing and undo keep the today reference and preserve the real saved data',()=>{
  const initial={...fixture(2),calculationAnchor:{mode:'custom',customDate:'2025-06-07'}};
  const h=harness(2,{savedState:initial});const saved=h.read();
  h.click('demo');assert.equal(h.run('anchorDate()'),'2026-10-18');assert.deepEqual(h.read(),saved);
  h.click('demo');assert.equal(h.run('anchorDate()'),'2026-10-18');
  h.click('delete-record',{id:'record-0'});h.click('confirm-event-change');h.run('undoAction()');
  assert.deepEqual(h.read(),saved);assert.equal(h.relaunch().run('anchorDate()'),'2026-10-18');
});

test('Encrypted and legacy backups restore records while previous date preferences remain inactive',async()=>{
  const initial={...fixture(2),calculationAnchor:{mode:'custom',customDate:'2025-06-07'}};
  const h=harness(2,{savedState:initial});h.click('export-backup');await h.password('valid-test-password');
  const encrypted=h.exports[0].text;
  assert.deepEqual(JSON.parse(await backupCrypto.decryptBackup(JSON.parse(encrypted),'valid-test-password')),initial);
  h.click('delete-record',{id:'record-0'});h.click('confirm-event-change');
  await h.run(`restoreBackup({size:1000,text:async()=>${JSON.stringify(encrypted)}})`);
  await h.password('valid-test-password');h.elements.get('#confirm-restore').onclick();
  assert.deepEqual(h.read(),initial);assert.equal(h.relaunch().run('anchorDate()'),'2026-10-18');
  h.run('undoAction()');assert.equal(h.read().records.length,1);assert.equal(h.run('anchorDate()'),'2026-10-18');
  const legacy=fixture(2);
  await h.run(`restoreBackup({size:1000,text:async()=>${JSON.stringify(JSON.stringify(legacy))}})`);
  h.elements.get('#confirm-restore').onclick();assert.equal(h.relaunch().run('anchorDate()'),'2026-10-18');
  assert.deepEqual(h.read().records,legacy.records);assert.equal(h.requests.length,0);
});

test('Restriction reasons/dates survive encrypted export, restoration and relaunch with existing settings and records',async()=>{
  const saved={...fixture(4),startPage:'planner',displayOptions:{balanceHighlight:false},restrictions:[{id:'restriction',start:'2026-10-23',end:'2026-11-05',reason:'약 / 药 & <b>café</b> № 2'}]};
  const h=harness(0,{savedState:saved});h.click('export-backup');await h.password('valid-test-password');
  const encrypted=h.exports[0].text;assert.doesNotMatch(encrypted,/café|药|2026-10-23/);
  assert.deepEqual(JSON.parse(await backupCrypto.decryptBackup(JSON.parse(encrypted),'valid-test-password')),saved);
  h.run('change(()=>{state.restrictions=[];})');assert.deepEqual(h.read().restrictions,[]);
  await h.run(`restoreBackup({size:1000,text:async()=>${JSON.stringify(encrypted)}})`);
  await h.password('valid-test-password');assert.match(h.elements.get('#dialog-content').innerHTML,/헌혈 제한 기간 <strong>1건/);
  h.elements.get('#confirm-restore').onclick();assert.deepEqual(h.read(),saved);assert.deepEqual(h.relaunch().read(),saved);
  h.click('demo');h.run("change(()=>{state.restrictions=[{id:'demo',start:'2026-10-01',end:'2026-10-02',reason:''}];})");
  assert.deepEqual(h.read(),saved);h.click('demo');assert.deepEqual(h.read(),saved);assert.equal(h.requests.length,0);
});

test('201 records are reachable once across 41 pages of five; paging and filtering never change saved history',()=>{
  const h=harness(),seen=[];
  assert.match(h.html(),/1 \/ 41 페이지/);
  assert.match(h.html(),/data-action="records-prev" disabled/);
  for(let page=0;page<41;page++){
    const ids=h.ids();assert.equal(ids.length,page===40?1:5);seen.push(...ids);
    h.click('records-next');
  }
  assert.deepEqual(seen,[...h.initial.records].reverse().map(row=>row.id));
  assert.match(h.html(),/data-action="records-next" disabled/);
  assert.equal(h.run('recordPageIndex'),40);
  h.change('record-filter','plasma');
  assert.equal(h.run('recordPageIndex'),0);assert.equal(h.ids().length,5);
  assert.match(h.html(),/선택한 종류 67건 중 1–5건/);
  h.change('record-page','13');assert.equal(h.ids().length,2);
  h.change('record-filter','all');assert.equal(h.run('recordPageIndex'),0);
  h.click('records-prev');assert.equal(h.run('recordPageIndex'),0);
  h.change('record-page','NaN');assert.equal(h.run('recordPageIndex'),0);
  assert.deepEqual(h.read(),h.initial);assert.equal(h.requests.length,0);
});

test('Deleting the final page clamps navigation, undo restores data, and removed export controls stay absent',()=>{
  const h=harness();h.change('record-page','40');h.click('delete-record',{id:'record-0'});h.click('confirm-event-change');
  assert.equal(h.run('recordPageIndex'),39);assert.equal(h.ids().length,5);
  assert.equal(h.read().records.length,200);assert.ok(!h.read().records.some(row=>row.id==='record-0'));
  h.run('undoAction()');assert.deepEqual(h.read(),h.initial);
  assert.doesNotMatch(h.html(),/export-csv|CSV 저장/);h.click('planner');
  assert.doesNotMatch(h.html(),/export-calendar|휴대폰 달력용 파일/);
  assert.deepEqual(h.read(),h.initial);
  assert.equal(h.requests.length,0);
});

test('Empty and exact-five lists stay bounded; restoration resets the page without seeding extra history',async()=>{
  const empty=harness(0);assert.equal(empty.ids().length,0);assert.doesNotMatch(empty.html(),/id="record-page"/);
  const five=harness(5);assert.equal(five.ids().length,5);assert.match(five.html(),/1 \/ 1 페이지/);
  assert.match(five.html(),/data-action="records-next" disabled/);
  const h=harness();h.change('record-page','40');
  await h.run('restoreBackup({size:100,text:async()=>JSON.stringify({...state,records:state.records.slice(0,3)})})');
  h.elements.get('#confirm-restore').onclick();
  assert.equal(h.run('recordPageIndex'),0);assert.equal(h.ids().length,3);assert.equal(h.read().records.length,3);
});

test('Decorative headings and date selector disappear while today and settings remain available',()=>{
  const h=harness(0);
  for(const page of ['dashboard','planner','records']){
    h.click(page);
    assert.doesNotMatch(h.html(),/MY DONATION JOURNAL|PLAN YOUR NEXT|YOUR RECORDS|다음 나눔을, 가볍게|날짜를 바꿔, 미리 확인해요|나눔의 기록/);
    assert.match(h.html(),/<h1 class="sr-only">/);
  }
  h.click('dashboard');assert.doesNotMatch(h.html(),/anchor-mode|anchor-date|dashboard-controls/);
  assert.equal(h.run('anchorDate()'),'2026-10-18');
  assert.match(readFileSync(new URL('index.html',assets),'utf8'),/<strong id="date-label"><\/strong>/);
  h.click('settings');assert.match(h.html(),/계산 기준과 보관/);assert.match(h.html(),/안드로이드 4.5.6/);
  assert.equal(h.requests.length,0);
});

test('App updates are manual, separate from holiday consent and never mutate records or preferences',()=>{
  const h=harness(201);let updates=0;
  h.window.BloodNoteAndroid.requestAppUpdate=()=>updates++;
  const saved=h.read();
  for(const page of ['dashboard','planner','records','settings'])h.click(page);
  assert.equal(updates,0);assert.equal(h.requests.length,0);
  assert.match(h.html(),/data-action="check-update"/);
  assert.match(h.html(),/현재 v4.5.6/);
  assert.match(h.html(),/데이터 사용 안내에 동의/);
  assert.match(h.html(),/보안 설정·앱 설치 제한/);
  assert.match(h.html(),/이용자 본인의 판단과 책임/);
  h.click('check-update');assert.equal(updates,1);
  assert.equal(h.prompts.length,0);assert.equal(h.requests.length,0);
  assert.deepEqual(h.read(),saved);
  const reopened=h.relaunch();assert.deepEqual(reopened.read(),saved);assert.equal(reopened.requests.length,0);
});

test('Demo and absent Android update bridge do not start update work or alter saved data',()=>{
  const h=harness(2);let updates=0;
  h.window.BloodNoteAndroid.requestAppUpdate=()=>updates++;
  const saved=h.read();h.click('demo');h.click('settings');
  assert.match(h.html(),/data-action="check-update" disabled/);
  h.click('check-update');assert.equal(updates,0);assert.deepEqual(h.read(),saved);
  h.click('demo');delete h.window.BloodNoteAndroid.requestAppUpdate;
  h.click('check-update');assert.match(h.elements.get('#toast').innerHTML,/업데이트 기능을 열지 못했습니다/);
  assert.deepEqual(h.read(),saved);assert.equal(h.requests.length,0);
});

test('Holiday requests wait for approval; cancel, stale replies and missing bridge use no network',async()=>{
  const h=harness(0),cached=h.storage.getItem(HOLIDAY_CACHE_KEY);h.click('planner');
  h.click('refresh-holidays');h.click('refresh-holidays');
  assert.equal(h.prompts.length,1);await Promise.resolve();assert.equal(h.requests.length,0);
  h.consent(true,'stale-id');assert.equal(h.requests.length,0);
  h.consent(false);await Promise.resolve();assert.equal(h.requests.length,0);
  assert.equal(h.storage.getItem(HOLIDAY_CACHE_KEY),cached);
  assert.equal(h.elements.get('[data-action="refresh-holidays"]').disabled,false);
  h.click('refresh-holidays');assert.equal(h.prompts.length,2);
  h.consent(true,h.prompts[0]);assert.equal(h.requests.length,0);
  h.consent(false);delete h.window.BloodNoteAndroid.requestHolidayConsent;
  h.click('refresh-holidays');assert.equal(h.requests.length,0);assert.equal(h.prompts.length,2);
});

test('Each approval permits one refresh, repeat taps do not queue requests, and failures preserve the cache',async()=>{
  const h=harness(7);h.click('planner');h.click('refresh-holidays');const id=h.prompts[0];
  h.consent(true);h.consent(true);await Promise.resolve();
  assert.equal(h.requests.length,1);assert.equal(h.requests[0].url,HOLIDAY_URL);
  assert.equal(h.requests[0].options.credentials,'omit');assert.equal(h.requests[0].options.body,undefined);
  h.click('refresh-holidays');assert.equal(h.prompts.length,1);
  await h.release();assert.deepEqual(h.finished,[id]);
  assert.equal(h.run("holidays.day('2026-10-20').names[0]"),'임시공휴일 테스트');
  const cached=h.storage.getItem(HOLIDAY_CACHE_KEY);
  h.click('refresh-holidays');assert.equal(h.prompts.length,2);assert.equal(h.requests.length,1);
  h.consent(true);await Promise.resolve();assert.equal(h.requests.length,2);await h.release(true);
  assert.equal(h.storage.getItem(HOLIDAY_CACHE_KEY),cached);assert.equal(h.finished.length,2);
  assert.equal(h.run('holidays.info().error'),true);assert.deepEqual(h.read(),h.initial);
});


test('Plan/record notices expire after exactly two seconds and discard the undo action',()=>{
  const h=harness(1);h.click('delete-record',{id:'record-0'});h.click('confirm-event-change');
  const timer=h.timers.get(h.run('toastTimer'));assert.equal(timer.delay,2000);
  assert.equal(typeof h.run('undoAction'),'function');timer.fn();assert.equal(h.run('undoAction'),null);
  assert.equal(h.read().records.length,0);
  h.run("toast('계획을 추가했습니다.',()=>{})");assert.equal(h.timers.get(h.run('toastTimer')).delay,2000);
});

test('Encrypted backup UI exports all 201 records and requires password plus confirmation to restore',async()=>{
  const h=harness();h.click('export-backup');assert.equal(h.exports.length,0);
  await h.password('valid-test-password','not-matching');assert.equal(h.exports.length,0);
  await h.password('valid-test-password');assert.equal(h.exports.length,1);
  const envelope=JSON.parse(h.exports[0].text);
  assert.deepEqual(JSON.parse(await backupCrypto.decryptBackup(envelope,'valid-test-password')),h.initial);
  const restored={...h.initial,records:h.initial.records.slice(0,2)};
  const encrypted=await backupCrypto.encryptBackup(JSON.stringify(restored),'valid-test-password');
  await h.run(`restoreBackup({size:1000,text:async()=>${JSON.stringify(encrypted)}})`);
  await h.password('wrong-test-password');assert.deepEqual(h.read(),h.initial);
  assert.match(h.elements.get('#backup-password-status').textContent,/비밀번호/);
  await h.password('valid-test-password');assert.deepEqual(h.read(),h.initial);
  assert.match(h.elements.get('#dialog-content').innerHTML,/백업을 복원할까요/);
  h.elements.get('#confirm-restore').onclick();assert.deepEqual(h.read(),restored);
  assert.equal(h.requests.length,0);
});

test('Closing the password dialog before encryption completes prevents file export',async()=>{
  const h=harness(2);h.click('export-backup');const pending=h.password('valid-test-password');
  h.click('close-dialog');await pending;assert.equal(h.exports.length,0);assert.deepEqual(h.read(),h.initial);
});

test('License menu shows the entire unchanged local notice, closes normally, and never requests network or changes history',()=>{
  const h=harness(201),before=h.storage.getItem('blood-note-v1'),cacheBefore=h.storage.getItem(HOLIDAY_CACHE_KEY);
  h.click('settings');assert.match(h.html(),/data-action="open-licenses"/);
  assert.match(h.html(),/승인·인증을 받은 앱이 아닙니다/);
  h.click('open-licenses');assert.equal(h.elements.get('#dialog').open,true);
  const modal=h.elements.get('#dialog-content').innerHTML;
  const full=readFileSync(new URL('holiday-data-license.txt',assets),'utf8');
  const encoded=full.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  assert.equal(licenses.HOLIDAY_DATA_LICENSE,full);
  assert.ok(modal.includes(encoded));
  assert.match(modal,/Copyright \(c\) 2023 Hyunbin Seo/);
  assert.match(modal,/OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE\nSOFTWARE\./);
  assert.match(modal,/https:\/\/github.com\/hyunbinseo\/holidays-kr/);
  h.click('close-dialog');assert.equal(h.elements.get('#dialog').open,false);
  assert.equal(h.storage.getItem('blood-note-v1'),before);
  assert.equal(h.storage.getItem(HOLIDAY_CACHE_KEY),cacheBefore);
  assert.equal(h.requests.length,0);assert.equal(h.prompts.length,0);
});

test('Calendar always shows one compact month, with seven headings and four status labels per date',()=>{
  const h=harness(7),before=h.storage.getItem('blood-note-v1');h.click('planner');
  const html=h.html();
  assert.match(html,/class="calendar calendar-month"/);
  assert.doesNotMatch(html,/calendar-view-switch|data-action="calendar-view"|calendar-week|quick-plan/);
  assert.equal((html.match(/class="weekday /g)||[]).length,7);
  assert.equal((html.match(/data-calendar-date=/g)||[]).length,31);
  assert.equal((html.match(/class="day-status /g)||[]).length,124);
  const types=[...html.matchAll(/class="day-status [^>]+data-type="([^"]+)"/g)].map(m=>m[1]);
  assert.deepEqual(types.slice(0,4),['whole','plasma','platelet','mixed']);
  h.click('day',{date:'2026-11-01'});assert.equal(h.elements.get('#dialog').open,true);
  assert.match(h.elements.get('#dialog-content').innerHTML,/id="date-popup-title"/);
  h.click('close-dialog');assert.equal(h.storage.getItem('blood-note-v1'),before);assert.equal(h.requests.length,0);
});

test('Every start-page choice survives a cold launch, navigation and record edits without changing history',()=>{
  const h=harness(7,{hash:''}),initial=h.read();assert.equal(h.run('page'),'dashboard');
  for(const page of ['planner','records','dashboard']){
    h.click('settings');h.change('start-page',page);
    assert.equal(h.run('page'),'settings');assert.equal(h.read().startPage,page);
    assert.deepEqual({...h.read(),startPage:undefined},{...initial,startPage:undefined});
    assert.match(h.html(),new RegExp(`<option value="${page}" selected>`));
    h.click('dashboard');h.click('records');
    h.click('delete-record',{id:'record-0'});h.click('confirm-event-change');h.run('undoAction()');
    const reopened=h.relaunch();assert.equal(reopened.run('page'),page);
    assert.deepEqual(reopened.read(),h.read());assert.equal(reopened.requests.length,0);
    assert.equal(h.relaunch('#settings').run('page'),'settings');
  }
  assert.equal(h.requests.length,0);
});

test('Last screen starts on the actual last main or settings page after a cold launch, with no network',()=>{
  const h=harness(201,{hash:''}),original=h.read();
  h.click('settings');h.change('start-page','last');
  assert.match(h.html(),/<option value="last" selected>마지막 화면<\/option>/);
  assert.match(h.html(),/설정 포함/);
  assert.equal(h.read().lastPage,'settings');
  for(const page of ['dashboard','planner','records','settings']){
    h.click(page);
    const saved=h.read(),reopened=h.relaunch();
    assert.equal(saved.startPage,'last');assert.equal(saved.lastPage,page);
    assert.equal(reopened.run('page'),page);assert.deepEqual(reopened.read(),saved);
    assert.deepEqual(saved.records,original.records);assert.deepEqual(saved.plans,original.plans);
    assert.deepEqual(saved.rules,original.rules);assert.equal(reopened.requests.length,0);
    assert.equal(reopened.elements.get('#dialog').open,undefined);
  }
  assert.equal(h.requests.length,0);
});

test('Last-screen navigation writes only on actual page changes; undo preserves the currently viewed screen',()=>{
  const h=harness(3,{hash:''});h.click('settings');h.change('start-page','last');
  let writes=0;const write=h.storage.setItem;
  h.storage.setItem=(key,value)=>{writes++;write(key,value);};
  h.click('records');assert.equal(writes,1);
  h.click('records');h.run('render();refreshLocalDay()');assert.equal(writes,1);
  h.click('delete-record',{id:'record-0'});h.click('confirm-event-change');h.click('planner');h.run('undoAction()');
  assert.equal(h.read().records.length,3);assert.equal(h.read().lastPage,'planner');
  assert.equal(h.relaunch().run('page'),'planner');
  h.run("location.hash='#records'");h.events['window:hashchange']();
  assert.equal(h.read().lastPage,'records');assert.equal(h.relaunch().run('page'),'records');
  h.click('settings');h.change('start-page','dashboard');const saved=h.read(),previousWrites=writes;
  h.click('records');h.click('planner');assert.equal(writes,previousWrites);
  assert.deepEqual(h.read(),saved);assert.equal(h.relaunch().run('page'),'dashboard');
});

test('Last-screen mode closes dialogs first then exits from the current page instead of forcing a different page',()=>{
  const h=harness(3,{hash:''});h.click('settings');h.change('start-page','last');
  for(const page of ['dashboard','planner','records','settings']){
    h.click(page);h.elements.get('#dialog').showModal();
    assert.equal(h.window.bloodNoteHandleBack(),true);assert.equal(h.elements.get('#dialog').open,false);
    assert.equal(h.window.bloodNoteHandleBack(),false);assert.equal(h.run('page'),page);
    assert.equal(h.relaunch().run('page'),page);
  }
});

test('Missing or unsafe remembered pages fall back safely; failed navigation writes retain existing records',()=>{
  for(const lastPage of [undefined,null,'last','__proto__','https://example.com',{},[]]){
    const h=harness(0,{savedState:{...fixture(3),startPage:'last',lastPage},hash:''});
    assert.equal(h.run('page'),'dashboard');assert.equal(h.read().records.length,3);
    assert.equal(h.read().lastPage,'dashboard');assert.equal(h.run('storageFailed'),false);
  }
  const h=harness(3,{hash:''});h.click('settings');h.change('start-page','last');h.click('planner');
  const saved=h.read(),write=h.storage.setItem;h.storage.setItem=()=>{throw Error('full');};
  h.click('records');assert.equal(h.run('page'),'records');assert.deepEqual(h.read(),saved);
  assert.equal(h.relaunch().run('page'),'planner');
  assert.equal(h.window.bloodNoteHandleBack(),false);
  h.storage.setItem=write;h.click('records');assert.equal(h.relaunch().run('page'),'records');
  assert.equal(h.read().records.length,3);assert.equal(h.requests.length,0);
});

test('Last-screen preference survives encrypted backup, restore, Activity recreation and isolated demo browsing',async()=>{
  const h=harness(3,{hash:''});h.click('settings');h.change('start-page','last');h.click('planner');
  h.click('export-backup');await h.password('valid-test-password');
  const encrypted=h.exports[0].text;
  const exported=JSON.parse(await backupCrypto.decryptBackup(JSON.parse(encrypted),'valid-test-password'));
  assert.equal(exported.startPage,'last');assert.equal(exported.lastPage,'planner');
  h.click('settings');h.change('start-page','records');
  await h.run(`restoreBackup({size:1000,text:async()=>${JSON.stringify(encrypted)}})`);
  await h.password('valid-test-password');h.elements.get('#confirm-restore').onclick();
  assert.equal(h.read().startPage,'last');assert.equal(h.read().lastPage,'settings');
  assert.deepEqual(h.read().records,exported.records);assert.equal(h.relaunch().run('page'),'settings');
  const restored=h.relaunch('#records');assert.equal(restored.run('page'),'records');assert.equal(restored.read().lastPage,'records');
  h.click('planner');const saved=h.read();h.click('demo');h.click('records');h.click('settings');
  h.change('start-page','last');assert.deepEqual(h.read(),saved);assert.equal(h.relaunch().run('page'),'planner');
  assert.equal(h.requests.length,0);
});

test('Missing, invalid and failed start-page preferences preserve records and use a safe fallback',()=>{
  const initial=fixture(3);
  for(const startPage of [undefined,null,'invalid','settings','__proto__']){
    const h=harness(0,{savedState:{...initial,startPage},hash:''});
    assert.equal(h.run('page'),'dashboard');assert.deepEqual(h.read().records,initial.records);
    assert.equal(h.run('storageFailed'),false);
  }
  const h=harness(3,{hash:''});h.click('settings');h.change('start-page','planner');const saved=h.read();
  const write=h.storage.setItem;h.storage.setItem=()=>{throw Error('full');};
  h.change('start-page','records');assert.deepEqual(h.read(),saved);
  assert.equal(h.run('state.startPage'),'planner');assert.equal(h.relaunch().run('page'),'planner');
  assert.match(h.elements.get('#toast').innerHTML,/저장하지 못했습니다/);
  h.storage.setItem=write;h.change('start-page','invalid');assert.deepEqual(h.read(),saved);
  h.click('demo');h.change('start-page','records');h.click('demo');assert.deepEqual(h.read(),saved);
});

test('Start-page preference crosses encrypted backup and restore; pending undo cannot revert a later choice',async()=>{
  const h=harness(3);h.click('settings');h.change('start-page','planner');
  h.click('export-backup');await h.password('valid-test-password');
  const encrypted=h.exports[0].text;
  const exported=JSON.parse(await backupCrypto.decryptBackup(JSON.parse(encrypted),'valid-test-password'));
  assert.equal(exported.startPage,'planner');
  h.change('start-page','records');h.click('delete-record',{id:'record-0'});h.click('confirm-event-change');
  await h.run(`restoreBackup({size:1000,text:async()=>${JSON.stringify(encrypted)}})`);
  await h.password('valid-test-password');h.elements.get('#confirm-restore').onclick();
  assert.deepEqual(h.read(),exported);assert.equal(h.relaunch().run('page'),'planner');
  h.click('delete-record',{id:'record-0'});h.click('confirm-event-change');h.click('settings');h.change('start-page','records');
  assert.equal(h.run('undoAction'),undefined);assert.equal(h.relaunch().run('page'),'records');
  assert.equal(h.read().records.length,2);assert.equal(h.requests.length,0);
});

test('Android back closes dialogs, returns to the configured start page, and lets native exit handle that page',()=>{
  const native=readFileSync(new URL('../src/kr/bloodnote/app/MainActivity.java',import.meta.url),'utf8');
  const script=native.match(/web\.evaluateJavascript\("([^"\n]*window\.bloodNoteHandleBack[^"\n]*)"/)[1];
  for(const startPage of ['dashboard','planner','records']){
    const h=harness(0,{savedState:{...fixture(0),startPage},hash:''});
    assert.equal(h.run(script),false);
    h.click('settings');h.elements.get('#dialog').showModal();
    assert.equal(h.run(script),true);assert.equal(h.elements.get('#dialog').open,false);assert.equal(h.run('page'),'settings');
    assert.equal(h.run(script),true);assert.equal(h.run('page'),startPage);
    assert.equal(h.run(script),false);assert.equal(h.requests.length,0);
    h.click('dashboard');assert.equal(h.run('page'),'dashboard');
    assert.equal(h.read().startPage,startPage);
  }
});

test('Balance colors and text switch at 45, 90 and 430 mL; zero/negative balance is low and no-history is neutral',()=>{
  for(const [remaining,tone] of [[-1,'low'],[0,'low'],[44,'low'],[45,'plasma'],[89,'plasma'],[90,'component'],[429,'component'],[430,'whole'],[2160,'whole']]){
    const initial={...fixture(0),rules:{...engine.clone(engine.DEFAULT_RULES),cap:45+remaining},records:[{id:'test',date:'2026-09-01',type:'plasma'}]};
    const h=harness(0,{savedState:initial,hash:''});
    assert.match(h.html(),new RegExp(`balance-card balance-${tone}`));assert.doesNotMatch(h.html(),/balance-band-label|mL 구간/);
    assert.doesNotMatch(h.html(),/계산량 기준 · 간격·횟수 조건은 별도로 확인/);
    assert.deepEqual(h.read(),initial);assert.equal(h.requests.length,0);
  }
  const empty=harness(0,{hash:''});assert.match(empty.html(),/balance-card balance-empty/);
  assert.match(empty.html(),/balance-number">—/);assert.doesNotMatch(empty.html(),/balance-band-label/);
});

test('Volume text respects custom calculation settings and never treats volume alone as donation eligibility',()=>{
  const initial={...fixture(0),rules:{...engine.clone(engine.DEFAULT_RULES),cap:169,volumes:{whole:500,plasma:50,platelet:100,mixed:120}},records:[{id:'today',date:'2026-10-18',type:'plasma'}]};
  const h=harness(0,{savedState:initial,hash:''});
  assert.match(h.html(),/balance-card balance-component/);assert.match(h.html(),/계산량 충족: 혈장 · 혈소판<\/p>/);
  assert.doesNotMatch(h.html(),/간격·횟수 조건은 별도로|오늘부터 계산 조건 충족/);
  h.run('state.rules.cap=170;render()');assert.doesNotMatch(h.html(),/balance-band-label|mL 구간/);
  assert.match(h.html(),/계산량 충족: 혈장 · 혈소판 · 혈소판 혈장/);
  assert.deepEqual(h.read(),initial);assert.equal(h.requests.length,0);
});

test('The two display switches are independent and never change calculations, actual records or plans',()=>{
  const initial={...fixture(0),rules:{...engine.clone(engine.DEFAULT_RULES),cap:270},
    records:[{id:'holiday',date:'2026-10-03',type:'plasma'},{id:'recent',date:'2026-10-08',type:'mixed'}],
    plans:[{id:'future',date:'2026-10-30',type:'plasma'}],startPage:'planner'};
  const h=harness(0,{savedState:initial,hash:''});
  const baseline=h.run('JSON.stringify(stats(state.records,today(),state.rules))');
  for(const [balance,record] of [[true,true],[false,true],[false,false],[true,false],[true,true]]){
    h.click('settings');h.display('balanceHighlight',balance);h.display('recordHighlight',record);
    for(const [key,enabled] of [['balanceHighlight',balance],['recordHighlight',record]]){
      const input=h.html().match(new RegExp(`<input[^>]*id="display-${key}"[^>]*>`))[0];
      assert.match(input,/role="switch"/);assert.equal(/\bchecked\b/.test(input),enabled);
    }
    h.click('dashboard');assert.match(h.html(),/135<span>mL/);
    assert.match(h.html(),new RegExp('balance-card balance-'+(balance?'component':'plain')));
    assert.equal(h.html().includes('class="balance-status"'),balance);
    assert.doesNotMatch(h.html(),/balance-band-label|90~429mL 구간/);
    h.click('planner');
    const actual=h.html().match(/data-calendar-date="2026-10-03"[\s\S]*?<\/button>/)[0];
    const plan=h.html().match(/data-calendar-date="2026-10-30"[\s\S]*?<\/button>/)[0];
    for(const marker of ['highlighted-record','day-recorded-mark','completed-record']){
      assert.equal(actual.includes(marker),record);assert.equal(plan.includes(marker),false);
    }
    assert.match(actual,/개천절/);assert.match(actual,/혈장 완료/);assert.match(actual,/>완료<\/strong>/);
    assert.equal(h.html().includes('<i class="done"'),record);
    assert.equal(h.run('JSON.stringify(stats(state.records,today(),state.rules))'),baseline);
    const {displayOptions,...saved}=h.read();assert.deepEqual(saved,initial);
  }
  assert.equal(h.requests.length,0);
});

test('Disabled display settings survive relaunch, encrypted backup/restore and later record undo',async()=>{
  const h=harness(4);h.click('settings');h.display('balanceHighlight',false);h.display('recordHighlight',false);
  h.change('start-page','records');const saved=h.read();
  let reopened=h.relaunch();assert.deepEqual(reopened.read(),saved);
  for(const key of ['balanceHighlight','recordHighlight'])assert.equal(reopened.run(`displayEnabled('${key}')`),false);
  h.click('export-backup');await h.password('valid-test-password');
  const encrypted=h.exports[0].text;
  assert.deepEqual(JSON.parse(await backupCrypto.decryptBackup(JSON.parse(encrypted),'valid-test-password')),saved);
  h.display('balanceHighlight',true);h.display('recordHighlight',true);
  await h.run(`restoreBackup({size:1000,text:async()=>${JSON.stringify(encrypted)}})`);
  await h.password('valid-test-password');h.elements.get('#confirm-restore').onclick();
  assert.deepEqual(h.read(),saved);
  h.click('delete-record',{id:'record-0'});h.click('confirm-event-change');h.run('undoAction()');assert.deepEqual(h.read(),saved);
  reopened=h.relaunch();assert.equal(reopened.run('page'),'records');assert.deepEqual(reopened.read(),saved);
  assert.equal(h.requests.length+reopened.requests.length,0);
});

test('Legacy display settings default on; invalid values and failed writes cannot corrupt records or preferences',()=>{
  for(const displayOptions of [undefined,null,[],{balanceHighlight:'false',recordHighlight:0},{unexpected:false}]){
    const initial={...fixture(2),displayOptions},h=harness(0,{savedState:initial});
    assert.equal(h.run('storageFailed'),false);
    assert.equal(h.run("displayEnabled('balanceHighlight')"),true);assert.equal(h.run("displayEnabled('recordHighlight')"),true);
    assert.deepEqual(h.read().records,initial.records);assert.deepEqual(h.read().plans,initial.plans);
  }
  const h=harness(2);h.click('settings');h.display('recordHighlight',false);const saved=h.read();
  const write=h.storage.setItem;h.storage.setItem=()=>{throw Error('full');};h.display('balanceHighlight',false);
  assert.deepEqual(h.read(),saved);assert.equal(h.run("displayEnabled('balanceHighlight')"),true);
  assert.match(h.elements.get('#toast').innerHTML,/저장하지 못했습니다/);
  h.storage.setItem=write;h.display('unrecognized',false);h.display('balanceHighlight','false');assert.deepEqual(h.read(),saved);
  h.click('demo');assert.equal(h.run("displayEnabled('recordHighlight')"),false);
  h.click('settings');assert.match(h.html(),/data-display-option="recordHighlight"[^>]*disabled/);
  h.display('recordHighlight',true);h.click('demo');assert.deepEqual(h.read(),saved);
  h.click('delete-record',{id:'record-0'});h.click('confirm-event-change');h.click('settings');h.display('balanceHighlight',false);
  assert.equal(h.run('undoAction'),undefined);assert.equal(h.read().records.length,1);
  const reopened=h.relaunch();assert.deepEqual(reopened.read().displayOptions,{recordHighlight:false,balanceHighlight:false});
  assert.equal(h.requests.length,0);
});

test('Legacy reservation switches are ignored on upgrade and backup, preserving unrelated choices and plans',async()=>{
  const initial={...fixture(2),startPage:'planner',displayOptions:{redConnectCalendar:false,redConnectPlan:true,balanceHighlight:false},
    plans:[{id:'nearest',date:'2026-10-30',type:'plasma'}]};
  const h=harness(0,{savedState:initial,hash:''}),expected={...initial,displayOptions:{balanceHighlight:false}};
  assert.deepEqual(h.read(),expected);
  assert.doesNotMatch(h.html(),/plan-red-connect|월별 초안|auto-plan/);
  h.click('settings');assert.doesNotMatch(h.html(),/redConnectCalendar|redConnectPlan|헌혈 예약\/증명서/);
  h.click('export-backup');await h.password('valid-test-password');
  const decoded=JSON.parse(await backupCrypto.decryptBackup(JSON.parse(h.exports[0].text),'valid-test-password'));
  assert.deepEqual(decoded,expected);assert.deepEqual(h.relaunch().read(),expected);
  h.run(`confirmBackupRestore(validateState(${JSON.stringify(initial)}))`);
  h.elements.get('#confirm-restore').onclick();assert.deepEqual(h.read(),expected);
  assert.equal(h.requests.length,0);
});

test('Badge thresholds use all completed donations; 100 whole blood donations can unlock the house alone',()=>{
  const h=harness(0),levels=(total,whole)=>JSON.parse(h.run(`JSON.stringify(donationMilestones(Array.from({length:${total}},(_,i)=>({type:i<${whole}?'whole':'mixed'}))).earned.map(badge=>badge.id))`));
  const ids=['silver','gold','honor','grand','highest','house'];
  for(const [i,threshold] of [30,50,100,200,300,400].entries()){
    assert.deepEqual(levels(threshold-1,0),ids.slice(0,i));
    assert.deepEqual(levels(threshold,0),ids.slice(0,i+1));
  }
  assert.deepEqual(levels(110,99),ids.slice(0,3));
  assert.deepEqual(levels(110,100),['silver','gold','honor','house']);
});

test('A badge is detected from completed history only and a stale selection falls back to an earned badge',()=>{
  const saved={...fixture(29),plans:[{id:'p1',date:'2026-10-29',type:'whole'}],milestoneBadge:'house'};
  const h=harness(0,{savedState:saved,hash:'#dashboard'});
  assert.doesNotMatch(h.html(),/data-action="view-milestones"/);
  h.run(`change(()=>state.records.push({id:'done',date:'2026-10-14',type:'plasma'}))`);
  assert.match(h.html(),/data-action="view-milestones" aria-label="은장/);
  assert.doesNotMatch(h.html(),/data-milestone-art="house"/);
  h.click('view-milestones');
  const gallery=h.elements.get('#dialog-content').innerHTML;
  assert.match(gallery,/전체 30회/);
  assert.doesNotMatch(gallery,/data-id="(?:highest|house)"/);
  assert.equal(h.requests.length,0);
});

test('Validated badge preference persists in encrypted backups without storing an award count',async()=>{
  for(const malformed of ['__proto__','<img src=x>',null,['silver'],{id:'silver'}]){
    const local=harness(2,{savedState:{...fixture(2),milestoneBadge:malformed}});
    assert.equal(local.read().milestoneBadge,undefined);
  }
  const h=harness(80,{savedState:{...fixture(80),milestoneBadge:'silver'}});
  h.click('dashboard');assert.match(h.html(),/data-milestone-art="silver"/);
  h.click('export-backup');await h.password('milestone-backup-test');
  const saved=JSON.parse(await backupCrypto.decryptBackup(JSON.parse(h.exports.at(-1).text),'milestone-backup-test'));
  assert.deepEqual(saved,h.read());assert.equal(saved.milestoneBadge,'silver');assert.equal(saved.milestoneCount,undefined);
  assert.deepEqual(h.relaunch().read(),saved);
});

test('Hidden badge stays off through restart and encrypted restore, then can be re-enabled from appearance settings',async()=>{
  const h=harness(80,{hash:'#dashboard'}),original=h.read(),password='badge-hidden-backup-test';
  h.click('view-milestones');
  assert.match(h.elements.get('#dialog-content').innerHTML,/data-id="none" aria-pressed="false">표시 안 함/);
  h.click('pick-milestone',{id:'none'});
  const hidden=h.read();assert.deepEqual(hidden,{...original,milestoneBadge:'none'});
  const again=h.relaunch('#dashboard');assert.doesNotMatch(again.html(),/id="dashboard-milestone"|has-milestone|data-milestone-art/);
  again.click('settings');assert.match(again.html(),/id="settings-milestone-status">표시 안 함</);
  again.click('view-milestones');assert.match(again.elements.get('#dialog-content').innerHTML,/data-id="none" aria-pressed="true"/);
  again.click('pick-milestone',{id:'plasma'});assert.deepEqual(again.read(),hidden);
  again.click('pick-milestone',{id:'house'});assert.deepEqual(again.read(),hidden);
  again.click('pick-milestone',{id:'auto'});assert.deepEqual(again.read(),original);
  again.click('dashboard');assert.match(again.html(),/data-milestone-art="gold"/);
  h.click('export-backup');await h.password(password);
  const encrypted=h.exports.at(-1).text;
  await again.run(`restoreBackup({size:1000,text:async()=>${JSON.stringify(encrypted)}})`);
  await again.password(password);again.elements.get('#confirm-restore').onclick();
  assert.deepEqual(again.read(),hidden);assert.doesNotMatch(again.html(),/id="dashboard-milestone"/);
});

test('Appearance settings can disable the badge before the first award without storing any art or matched count',()=>{
  const h=harness(0,{hash:'#settings'});
  h.click('view-milestones');assert.doesNotMatch(h.elements.get('#dialog-content').innerHTML,/class="milestone-choice"/);
  h.click('pick-milestone',{id:'none'});assert.equal(h.relaunch('#dashboard').read().milestoneBadge,'none');
  const noScan=h.run(`displayedMilestone({milestoneBadge:'none',get records(){throw Error('Do not inspect history for hidden badges')}})`);
  assert.equal(noScan,null);
  h.click('demo');h.click('settings');h.click('view-milestones');assert.equal(h.elements.get('#dialog').open,false);assert.equal(h.read().milestoneBadge,'none');
});

test('Screen editing is offered on all three content pages and requires current-page confirmation',()=>{
  const h=harness(2),before=h.read();
  for(const page of ['settings']){h.click(page);assert.equal(h.elements.get('#layout-toggle').hidden,true);h.click('layout-request');assert.equal(h.run('screenEditor'),null);}
  for(const page of ['dashboard','planner','records']){
    h.click(page);assert.equal(h.elements.get('#layout-toggle').hidden,false);h.click('layout-request');
    assert.match(h.elements.get('#dialog-content').innerHTML,/화면을 편집할까요/);assert.equal(h.run('screenEditor'),null);
    h.click('close-dialog');assert.deepEqual(h.read(),before);
  }
  h.click('dashboard');h.click('layout-request');h.click('settings');h.click('layout-begin',{layoutPage:'dashboard'});assert.equal(h.run('screenEditor'),null);
  h.click('close-dialog');h.run('toggleDemo()');h.click('layout-request');assert.equal(h.run('screenEditor'),null);assert.deepEqual(h.read(),before);
});
test('Draft widget moves never save records; cancel/back restore order and each page saves independently across restart',()=>{
  const h=harness(3),before=h.read(),ids=()=>[...h.html().matchAll(/data-layout-id="([^"]+)"/g)].map(m=>m[1]);
  h.click('dashboard');const original=ids();h.click('layout-request');h.click('layout-begin',{layoutPage:'dashboard'});
  assert.equal(h.elements.get('#layout-toolbar').hidden,false);assert.equal(h.elements.has('#quick-add'),false);
  h.click('layout-up',{id:'recent'});assert.notDeepEqual(ids(),original);assert.deepEqual(h.read(),before);
  h.click('layout-cancel');assert.deepEqual(ids(),original);assert.deepEqual(h.read(),before);
  h.click('layout-request');h.click('layout-begin',{layoutPage:'dashboard'});h.click('layout-down',{id:'balance'});
  h.click('records');assert.equal(h.run('page'),'dashboard');assert.equal(h.window.bloodNoteHandleBack(),true);assert.deepEqual(ids(),original);assert.deepEqual(h.read(),before);
  h.click('layout-request');h.click('layout-begin',{layoutPage:'dashboard'});h.click('layout-down',{id:'balance'});const dashboard=ids();h.click('layout-save');
  assert.deepEqual(h.read().screenLayouts.dashboard,dashboard);assert.equal(h.run('undoAction'),undefined);assert.equal(h.run('screenEditor'),null);
  h.click('planner');h.click('layout-request');h.click('layout-begin',{layoutPage:'planner'});assert.equal(ids().length,4);
  h.click('layout-up',{id:'annual'});const planner=ids();h.click('layout-save');
  assert.deepEqual(h.read().screenLayouts.planner,planner);assert.deepEqual(h.read().screenLayouts.dashboard,dashboard);
  const reopened=h.relaunch();reopened.click('dashboard');assert.deepEqual([...reopened.html().matchAll(/data-layout-id="([^"]+)"/g)].map(m=>m[1]),dashboard);
  const {screenLayouts,...rest}=h.read();assert.deepEqual(rest,before);assert.equal(h.requests.length,0);
});
test('Layout save failure preserves the previous stored state and leaves the draft retryable',()=>{
  const h=harness(2),before=h.read();h.click('dashboard');h.click('layout-request');h.click('layout-begin',{layoutPage:'dashboard'});h.click('layout-down',{id:'balance'});
  const write=h.storage.setItem;h.storage.setItem=()=>{throw Error('full');};h.click('layout-save');
  assert.deepEqual(h.read(),before);assert.ok(h.run('screenEditor'));assert.match(h.elements.get('#toast').innerHTML,/저장하지 못했습니다/);
  h.storage.setItem=write;h.click('layout-save');assert.equal(h.run('screenEditor'),null);assert.equal(h.read().screenLayouts.dashboard[0],'next');
  assert.deepEqual(h.read().records,before.records);assert.deepEqual(h.read().plans,before.plans);assert.equal(h.requests.length,0);
});
test('Default layout reset requires the edit menu and a second current-page confirmation; cancel/back and stale clicks preserve data',()=>{
  const saved={...fixture(2),screenLayouts:{dashboard:[...screenLayout.layoutOrder('dashboard')].reverse(),planner:[...screenLayout.layoutOrder('planner')].reverse()}};
  const h=harness(2,{savedState:saved,hash:'#dashboard'}),before=h.read();
  h.click('layout-reset-confirm',{layoutPage:'dashboard'});assert.deepEqual(h.read(),before);
  h.click('layout-request');assert.match(h.elements.get('#dialog-content').innerHTML,/layout-reset-row[\s\S]*기본 배치로 초기화/);
  h.click('layout-reset-request',{layoutPage:'dashboard'});
  assert.match(h.elements.get('#dialog-content').innerHTML,/현재 화면의 배치가 즉시 초기화/);assert.deepEqual(h.read(),before);
  h.click('layout-begin',{layoutPage:'dashboard'});assert.equal(h.run('screenEditor'),null);
  h.click('layout-reset-cancel',{layoutPage:'dashboard'});assert.match(h.elements.get('#dialog-content').innerHTML,/화면을 편집할까요/);
  h.click('layout-reset-confirm',{layoutPage:'dashboard'});assert.deepEqual(h.read(),before);
  h.click('layout-reset-request',{layoutPage:'dashboard'});assert.equal(h.window.bloodNoteHandleBack(),true);
  h.click('layout-reset-confirm',{layoutPage:'dashboard'});assert.deepEqual(h.read(),before);
  h.click('layout-request');h.click('layout-reset-request',{layoutPage:'dashboard'});h.click('planner');
  h.click('layout-reset-confirm',{layoutPage:'dashboard'});h.click('layout-reset-confirm',{layoutPage:'planner'});assert.deepEqual(h.read(),before);
  h.click('close-dialog');h.click('records');h.click('layout-reset-request',{layoutPage:'records'});assert.deepEqual(h.read(),before);assert.equal(h.requests.length,0);
});
test('Reset restores only the selected screen, preserves donation data/settings and survives restart and encrypted backup',async()=>{
  const saved={...fixture(3),startPage:'planner',displayOptions:{balanceHighlight:false},restrictions:[{id:'pause',start:'2026-10-23',end:'2026-10-24',reason:'ㄱ 약 복용'}],
    screenLayouts:{dashboard:[...screenLayout.layoutOrder('dashboard')].reverse(),planner:[...screenLayout.layoutOrder('planner')].reverse()}};
  const h=harness(3,{savedState:saved,hash:'#dashboard'}),before=h.read();
  h.click('layout-request');h.click('layout-reset-request',{layoutPage:'dashboard'});h.click('layout-reset-confirm',{layoutPage:'dashboard'});
  assert.deepEqual(h.read().screenLayouts.dashboard,screenLayout.layoutOrder('dashboard'));
  assert.deepEqual(h.read().screenLayouts.planner,before.screenLayouts.planner);
  const {screenLayouts:ignored,...after}=h.read(),{screenLayouts:old,...previous}=before;assert.deepEqual(after,previous);
  assert.equal(h.run('screenEditor'),null);assert.equal(h.elements.get('#dialog').open,false);
  let reopened=h.relaunch();assert.equal(reopened.run('page'),'planner');assert.deepEqual(reopened.read(),h.read());
  reopened.click('layout-request');reopened.click('layout-reset-request',{layoutPage:'planner'});reopened.click('layout-reset-confirm',{layoutPage:'planner'});
  assert.deepEqual(reopened.read().screenLayouts.planner,screenLayout.layoutOrder('planner'));
  assert.deepEqual(reopened.read().screenLayouts.dashboard,screenLayout.layoutOrder('dashboard'));
  reopened.click('settings');reopened.click('export-backup');await reopened.password('safe-backup-password');
  const restored=JSON.parse(await backupCrypto.decryptBackup(JSON.parse(reopened.exports[0].text),'safe-backup-password'));
  assert.deepEqual(restored,reopened.read());assert.equal(h.requests.length+reopened.requests.length,0);
});
test('A failed layout reset leaves the saved layout intact and can be retried, while demo and unreadable storage cannot reset',()=>{
  const saved={...fixture(2),screenLayouts:{dashboard:[...screenLayout.layoutOrder('dashboard')].reverse()}},h=harness(2,{savedState:saved,hash:'#dashboard'}),before=h.read();
  h.click('layout-request');h.click('layout-reset-request',{layoutPage:'dashboard'});
  const write=h.storage.setItem;h.storage.setItem=()=>{throw Error('full');};h.click('layout-reset-confirm',{layoutPage:'dashboard'});
  assert.deepEqual(h.read(),before);assert.equal(h.elements.get('#dialog').open,true);assert.equal(h.run('layoutPrompt.kind'),'reset');
  h.storage.setItem=write;h.click('layout-reset-confirm',{layoutPage:'dashboard'});assert.deepEqual(h.read().records,before.records);
  const reset=h.read();h.click('layout-reset-confirm',{layoutPage:'dashboard'});assert.deepEqual(h.read(),reset);
  h.click('demo');h.click('layout-request');h.click('layout-reset-request',{layoutPage:'dashboard'});h.click('layout-reset-confirm',{layoutPage:'dashboard'});assert.deepEqual(h.read(),reset);
  h.click('demo');h.run('storageFailed=true');h.click('layout-request');h.click('layout-reset-confirm',{layoutPage:'dashboard'});assert.deepEqual(h.read(),reset);
});
test('Encrypted backups retain both saved layouts; restoring an old backup preserves existing screen preferences',async()=>{
  const saved={...fixture(2),screenLayouts:{dashboard:screenLayout.layoutOrder('dashboard').reverse(),planner:screenLayout.layoutOrder('planner').reverse()}};
  const h=harness(2,{savedState:saved});h.click('export-backup');await h.password('valid-test-password');
  const envelope=h.exports[0].text;assert.doesNotMatch(envelope,/screenLayouts|component-count/);
  assert.deepEqual(JSON.parse(await backupCrypto.decryptBackup(JSON.parse(envelope),'valid-test-password')),saved);
  const legacy=fixture(1);await h.run(`restoreBackup({size:1000,text:async()=>${JSON.stringify(JSON.stringify(legacy))}})`);h.elements.get('#confirm-restore').onclick();
  assert.deepEqual(h.read().screenLayouts,saved.screenLayouts);assert.deepEqual(h.read().records,legacy.records);
  assert.deepEqual(h.relaunch().read().screenLayouts,saved.screenLayouts);assert.equal(h.requests.length,0);
});

const visibleWidgetIds=html=>[...html.matchAll(/data-layout-id="([^"]+)"/g)].map(match=>match[1]);
const hiddenWidgetIdsInHTML=html=>[...html.matchAll(/data-hidden-layout-id="([^"]+)"/g)].map(match=>match[1]);
test('Record widgets move, hide and restore across restart in every theme without changing records, other layouts or volunteer totals',()=>{
  for(const theme of ['blood','pastel','initial']){
    const saved={...fixture(201),theme,screenLayouts:{dashboard:screenLayout.layoutOrder('dashboard').reverse(),planner:screenLayout.layoutOrder('planner').reverse()},dashboardSections:{recent:false},plannerSections:{plans:true,restrictions:false}};
    const h=harness(201,{savedState:saved}),before=h.read();assert.deepEqual(visibleWidgetIds(h.html()),screenLayout.layoutOrder('records'));assert.equal(h.elements.get('#layout-toggle').hidden,false);
    h.click('layout-request');assert.equal(h.run('screenEditor'),null);h.click('layout-begin',{layoutPage:'records'});
    h.run("moveScreenWidget('volunteer',0,'history-status')");h.click('layout-up',{id:'history'});h.click('layout-hide',{id:'counts'});
    const expected=visibleWidgetIds(h.html());assert.equal(expected[0],'volunteer');assert.deepEqual(hiddenWidgetIdsInHTML(h.html()),['counts']);assert.deepEqual(h.read(),before);
    h.click('layout-save');assert.deepEqual(visibleWidgetIds(h.html()),expected);assert.doesNotMatch(h.html(),/data-count-type=/);assert.deepEqual(volunteerHours(h),{total:804,year:0});
    const restarted=h.relaunch('#records');assert.deepEqual(visibleWidgetIds(restarted.html()),expected);assert.deepEqual(restarted.read().screenHidden.records,['counts']);
    restarted.change('record-filter','plasma');restarted.click('records-next');assert.equal(restarted.ids().length,5);assert.deepEqual(volunteerHours(restarted),{total:804,year:0});
    assert.deepEqual(restarted.read().screenLayouts.dashboard,before.screenLayouts.dashboard);assert.deepEqual(restarted.read().screenLayouts.planner,before.screenLayouts.planner);
    const after=restarted.read();delete after.screenLayouts.records;delete after.screenHidden;assert.deepEqual(after,before);assert.equal(h.requests.length+restarted.requests.length,0);
  }
});

test('A failed records layout save preserves the old state and can be retried, while cancel and back discard the draft',()=>{
  const h=harness(2),before=h.read();h.click('layout-request');h.click('layout-begin',{layoutPage:'records'});h.click('layout-up',{id:'volunteer'});h.click('layout-hide',{id:'entry'});
  const draft=visibleWidgetIds(h.html()),write=h.storage.setItem;h.storage.setItem=()=>{throw Error('full');};h.click('layout-save');
  assert.deepEqual(h.read(),before);assert.equal(h.run('screenEditor.page'),'records');assert.deepEqual(visibleWidgetIds(h.html()),draft);assert.match(h.elements.get('#toast').innerHTML,/저장하지 못했습니다/);
  h.storage.setItem=write;h.click('layout-save');const saved=h.read();assert.deepEqual(h.relaunch('#records').read(),saved);
  for(const cancel of ['button','back']){
    h.click('layout-request');h.click('layout-begin',{layoutPage:'records'});h.click('layout-show',{id:'entry'});h.click('layout-down',{id:'history-status'});
    if(cancel==='button')h.click('layout-cancel');else assert.equal(h.window.bloodNoteHandleBack(),true);
    assert.deepEqual(h.read(),saved);assert.deepEqual(visibleWidgetIds(h.html()),draft);
  }
  assert.equal(h.requests.length,0);
});

test('Encrypted backups include records layouts and legacy backups lacking that page preserve the current records order and visibility',async()=>{
  const layouts={dashboard:screenLayout.layoutOrder('dashboard').reverse(),planner:screenLayout.layoutOrder('planner').reverse(),records:screenLayout.layoutOrder('records').reverse()};
  const saved={...fixture(2),screenLayouts:layouts,screenHidden:{dashboard:['recent'],planner:['calendar'],records:['entry','counts']}};
  const h=harness(2,{savedState:saved});h.click('export-backup');await h.password('records-layout-backup');const encrypted=h.exports.at(-1).text;
  assert.doesNotMatch(encrypted,/screenLayouts|screenHidden/);assert.deepEqual(JSON.parse(await backupCrypto.decryptBackup(JSON.parse(encrypted),'records-layout-backup')),saved);
  h.click('layout-request');h.click('layout-reset-request',{layoutPage:'records'});h.click('layout-reset-confirm',{layoutPage:'records'});assert.deepEqual(h.read().screenHidden.records,[]);
  await h.run(`restoreBackup({size:${encrypted.length},text:async()=>${JSON.stringify(encrypted)}})`);await h.password('records-layout-backup');h.elements.get('#confirm-restore').onclick();assert.deepEqual(h.read(),saved);
  const legacy={...fixture(1),screenLayouts:{dashboard:screenLayout.layoutOrder('dashboard'),planner:screenLayout.layoutOrder('planner')},screenHidden:{dashboard:[],planner:[]}};
  await h.run(`restoreBackup({size:1000,text:async()=>${JSON.stringify(JSON.stringify(legacy))}})`);h.elements.get('#confirm-restore').onclick();
  assert.deepEqual(h.read().screenLayouts.records,layouts.records);assert.deepEqual(h.read().screenHidden.records,['entry','counts']);assert.deepEqual(h.read().screenLayouts.dashboard,legacy.screenLayouts.dashboard);assert.deepEqual(h.read().screenHidden.planner,[]);
  const restarted=h.relaunch('#records');assert.deepEqual(visibleWidgetIds(restarted.html()),['volunteer','history','history-status']);assert.equal(restarted.read().records.length,1);assert.equal(h.requests.length+restarted.requests.length,0);
});

test('Records reset requires its confirmation, restores only its own widgets, and retains the pending reset if storage fails',()=>{
  const saved={...fixture(2),screenLayouts:Object.fromEntries(['dashboard','planner','records'].map(view=>[view,screenLayout.layoutOrder(view).reverse()])),screenHidden:{dashboard:['recent'],planner:['calendar'],records:['entry','history','volunteer']}};
  const h=harness(2,{savedState:saved}),before=h.read();h.click('layout-reset-confirm',{layoutPage:'records'});assert.deepEqual(h.read(),before);
  h.click('layout-request');h.click('layout-reset-request',{layoutPage:'records'});assert.match(h.elements.get('#dialog-content').innerHTML,/헌혈 기록 화면/);h.click('layout-reset-cancel',{layoutPage:'records'});assert.deepEqual(h.read(),before);
  h.click('layout-reset-request',{layoutPage:'records'});const write=h.storage.setItem;h.storage.setItem=()=>{throw Error('full');};h.click('layout-reset-confirm',{layoutPage:'records'});assert.deepEqual(h.read(),before);assert.equal(h.run('layoutPrompt.kind'),'reset');
  h.storage.setItem=write;h.click('layout-reset-confirm',{layoutPage:'records'});assert.deepEqual(visibleWidgetIds(h.html()),screenLayout.layoutOrder('records'));assert.deepEqual(h.read().screenHidden.records,[]);
  const after=h.read();after.screenLayouts.records=before.screenLayouts.records;after.screenHidden.records=before.screenHidden.records;assert.deepEqual(after,before);assert.equal(h.requests.length,0);
});

test('Hidden record widgets skip rendering until an inert editor preview is needed, and preview links cannot open external apps',()=>{
  const h=harness(2,{savedState:{...fixture(2),screenHidden:{records:['entry','counts','history','volunteer']}}}),before=h.read();
  assert.deepEqual(visibleWidgetIds(h.html()),['history-status']);assert.doesNotMatch(h.html(),/data-action="add-record"|data-count-type=|id="records-list"|data-volunteer-hours=/);
  h.run('let recordWidgetRenderCalls=0;const savedRecordCounts=recordCounts,savedRecordHistory=recordHistorySection,savedVolunteerSection=volunteerHoursSection;recordCounts=(...args)=>{recordWidgetRenderCalls++;return savedRecordCounts(...args);};recordHistorySection=(...args)=>{recordWidgetRenderCalls++;return savedRecordHistory(...args);};volunteerHoursSection=(...args)=>{recordWidgetRenderCalls++;return savedVolunteerSection(...args);};render();');
  assert.equal(h.run('recordWidgetRenderCalls'),0);h.click('layout-request');h.click('layout-begin',{layoutPage:'records'});assert.equal(h.run('recordWidgetRenderCalls'),3);
  assert.equal((h.html().match(/data-widget-preview inert/g)||[]).length,5);assert.equal((h.html().match(/id="records-list"/g)||[]).length,1);
  const calls=[];h.window.BloodNoteAndroid.openLink=url=>calls.push(url);let prevented=false,stopped=false;
  h.events['document:click:capture']({target:{closest:selector=>selector==='[data-widget-preview]'?{}:{href:'https://www.vms.or.kr/auth/blood.do'}},preventDefault(){prevented=true;},stopPropagation(){stopped=true;}});
  assert.equal(prevented,true);assert.equal(stopped,true);assert.deepEqual(calls,[]);assert.deepEqual(h.read(),before);h.click('layout-cancel');assert.deepEqual(visibleWidgetIds(h.html()),['history-status']);assert.equal(h.requests.length,0);
});

test('Minus hides draft items below the draggable list, plus restores them at the end, and cancel/back discard both changes',()=>{
  for(const view of ['dashboard','planner','records']){
    const h=harness(2,{hash:'#'+view}),before=h.read(),original=visibleWidgetIds(h.html()),id=original[0];
    h.click('layout-request');h.click('layout-begin',{layoutPage:view});h.click('layout-hide',{id});
    assert.deepEqual(visibleWidgetIds(h.html()),original.slice(1));assert.deepEqual(hiddenWidgetIdsInHTML(h.html()),[id]);
    assert.ok(h.html().indexOf('layout-hidden-panel')>h.html().lastIndexOf('data-layout-id='));
    assert.match(h.html(),new RegExp(`data-action="layout-show" data-id="${id}"`));assert.deepEqual(h.read(),before);
    h.click('layout-hide',{id});h.click('layout-hide',{id:'<script>'});assert.deepEqual(hiddenWidgetIdsInHTML(h.html()),[id]);
    h.click('layout-show',{id});assert.deepEqual(visibleWidgetIds(h.html()),[...original.slice(1),id]);assert.deepEqual(hiddenWidgetIdsInHTML(h.html()),[]);
    h.click('layout-show',{id});assert.deepEqual(visibleWidgetIds(h.html()),[...original.slice(1),id]);
    h.click('layout-hide',{id});h.click('layout-cancel');assert.deepEqual(visibleWidgetIds(h.html()),original);assert.deepEqual(h.read(),before);
    h.click('layout-request');h.click('layout-begin',{layoutPage:view});h.click('layout-hide',{id});
    assert.equal(h.window.bloodNoteHandleBack(),true);assert.deepEqual(visibleWidgetIds(h.html()),original);assert.deepEqual(h.read(),before);
    assert.equal(h.requests.length,0);
  }
});
test('Hidden items cannot enter arrow/drag targets, and saving each page keeps its visibility across restart without changing data',()=>{
  const saved={...fixture(3),startPage:'planner',restrictions:[{id:'pause',start:'2026-10-18',end:'2026-10-19',reason:'약 / 药'}]};
  const h=harness(3,{savedState:saved,hash:'#dashboard'}),before=h.read();
  h.click('layout-hide',{id:'balance'});assert.deepEqual(h.read(),before);
  h.click('layout-request');h.click('layout-begin',{layoutPage:'dashboard'});h.click('layout-hide',{id:'next'});
  const order=visibleWidgetIds(h.html());h.click('layout-up',{id:'next'});h.run("moveScreenWidget('recent',0,'next')");assert.deepEqual(visibleWidgetIds(h.html()),order);
  h.click('layout-down',{id:'balance'});assert.equal(visibleWidgetIds(h.html())[0],'whole-count');h.click('layout-save');
  assert.deepEqual(h.read().screenHidden.dashboard,['next']);assert.doesNotMatch(h.html(),/data-layout-id="next"/);
  assert.match(h.html(),/등록한 헌혈 제한이 적용 중/);
  h.click('planner');h.click('layout-request');h.click('layout-begin',{layoutPage:'planner'});h.click('layout-hide',{id:'calendar'});h.click('layout-save');
  assert.deepEqual(h.read().screenHidden,{dashboard:['next'],planner:['calendar']});assert.doesNotMatch(h.html(),/class="calendar-card"|data-calendar-date=/);
  const reopened=h.relaunch();assert.equal(reopened.run('page'),'planner');assert.deepEqual(reopened.read().screenHidden,h.read().screenHidden);
  assert.doesNotMatch(reopened.html(),/data-layout-id="calendar"/);reopened.click('dashboard');assert.doesNotMatch(reopened.html(),/data-layout-id="next"/);
  const {screenLayouts,screenHidden,...rest}=h.read();assert.deepEqual(rest,before);assert.equal(h.requests.length+reopened.requests.length,0);
});
test('A failed visibility save keeps the previous saved state and the draft can be retried',()=>{
  const saved={...fixture(2),screenHidden:{dashboard:['recent'],planner:['annual']}},h=harness(2,{savedState:saved,hash:'#dashboard'}),before=h.read();
  h.click('layout-request');h.click('layout-begin',{layoutPage:'dashboard'});h.click('layout-show',{id:'recent'});h.click('layout-hide',{id:'next'});
  const write=h.storage.setItem;h.storage.setItem=()=>{throw Error('full');};h.click('layout-save');
  assert.deepEqual(h.read(),before);assert.ok(h.run('screenEditor'));assert.deepEqual(hiddenWidgetIdsInHTML(h.html()),['next']);
  h.storage.setItem=write;h.click('layout-save');assert.equal(h.run('screenEditor'),null);
  assert.deepEqual(h.read().screenHidden,{dashboard:['next'],planner:['annual']});assert.deepEqual(h.read().records,before.records);
  assert.deepEqual(h.relaunch().read(),h.read());assert.equal(h.requests.length,0);
});
test('All widgets may be hidden while editing and restoration remain available on all three screens',()=>{
  for(const view of ['dashboard','planner','records']){
    const h=harness(1,{hash:'#'+view}),before=h.read(),ids=visibleWidgetIds(h.html());
    h.click('layout-request');h.click('layout-begin',{layoutPage:view});for(const id of ids)h.click('layout-hide',{id});
    assert.deepEqual(visibleWidgetIds(h.html()),[]);assert.equal(hiddenWidgetIdsInHTML(h.html()).length,ids.length);
    h.click('layout-save');assert.match(h.html(),/표시 중인 항목이 없습니다/);assert.deepEqual(visibleWidgetIds(h.html()),[]);
    assert.equal(h.elements.get('#layout-toggle').hidden,false);assert.equal(h.elements.has('#quick-add'),false);
    const reopened=h.relaunch();reopened.click(view);assert.deepEqual(visibleWidgetIds(reopened.html()),[]);
    reopened.click('layout-request');reopened.click('layout-begin',{layoutPage:view});assert.equal(hiddenWidgetIdsInHTML(reopened.html()).length,ids.length);
    reopened.click('layout-show',{id:ids[0]});reopened.click('layout-save');assert.deepEqual(visibleWidgetIds(reopened.html()),[ids[0]]);
    assert.deepEqual(reopened.read().records,before.records);assert.deepEqual(reopened.read().plans,before.plans);
    assert.equal(h.requests.length+reopened.requests.length,0);
  }
});
test('Visibility survives encrypted export/restore, and a legacy backup preserves the current hidden choices',async()=>{
  const saved={...fixture(2),screenLayouts:{planner:['annual','calendar','plans','restrictions']},screenHidden:{dashboard:['next','recent'],planner:['calendar']}};
  const h=harness(2,{savedState:saved});h.click('export-backup');await h.password('valid-test-password');
  const encrypted=h.exports[0].text;assert.doesNotMatch(encrypted,/screenHidden|screenLayouts/);
  assert.deepEqual(JSON.parse(await backupCrypto.decryptBackup(JSON.parse(encrypted),'valid-test-password')),saved);
  h.run('change(()=>{state.screenHidden={dashboard:[]};})');
  await h.run(`restoreBackup({size:1000,text:async()=>${JSON.stringify(encrypted)}})`);await h.password('valid-test-password');h.elements.get('#confirm-restore').onclick();
  assert.deepEqual(h.read(),saved);assert.deepEqual(h.relaunch().read(),saved);
  const legacy=fixture(1);await h.run(`restoreBackup({size:1000,text:async()=>${JSON.stringify(JSON.stringify(legacy))}})`);h.elements.get('#confirm-restore').onclick();
  assert.deepEqual(h.read().screenHidden,saved.screenHidden);assert.deepEqual(h.read().screenLayouts,saved.screenLayouts);assert.deepEqual(h.read().records,legacy.records);
  assert.equal(h.requests.length,0);
});
test('Confirmed default reset shows all widgets on that screen only, and failed reset or cancellation preserves hidden choices',()=>{
  const saved={...fixture(2),screenHidden:{dashboard:['balance','next'],planner:['calendar']},screenLayouts:{dashboard:screenLayout.layoutOrder('dashboard').reverse(),planner:screenLayout.layoutOrder('planner').reverse()}};
  const h=harness(2,{savedState:saved,hash:'#dashboard'}),before=h.read();h.click('layout-request');h.click('layout-reset-request',{layoutPage:'dashboard'});
  assert.match(h.elements.get('#dialog-content').innerHTML,/숨긴 항목도 다시 표시/);h.click('layout-reset-cancel',{layoutPage:'dashboard'});assert.deepEqual(h.read(),before);
  h.click('layout-reset-request',{layoutPage:'dashboard'});const write=h.storage.setItem;h.storage.setItem=()=>{throw Error('full');};h.click('layout-reset-confirm',{layoutPage:'dashboard'});assert.deepEqual(h.read(),before);
  h.storage.setItem=write;h.click('layout-reset-confirm',{layoutPage:'dashboard'});
  assert.deepEqual(visibleWidgetIds(h.html()),screenLayout.layoutOrder('dashboard'));assert.deepEqual(h.read().screenHidden,{dashboard:[],planner:['calendar']});
  assert.deepEqual(h.read().screenLayouts.planner,before.screenLayouts.planner);assert.deepEqual(h.read().records,before.records);
  assert.deepEqual(h.relaunch().read(),h.read());assert.equal(h.requests.length,0);
});
test('Hidden choices ignore stale actions outside editing, unknown IDs, example mode and unreadable storage',()=>{
  const h=harness(2),before=h.read();for(const action of ['layout-hide','layout-show'])for(const id of ['balance','calendar','<script>'])h.click(action,{id});assert.deepEqual(h.read(),before);
  h.click('dashboard');h.click('demo');h.click('layout-request');h.click('layout-begin',{layoutPage:'dashboard'});h.click('layout-hide',{id:'balance'});assert.deepEqual(h.read(),before);
  h.click('demo');h.run('storageFailed=true');h.click('layout-request');h.click('layout-begin',{layoutPage:'dashboard'});h.click('layout-hide',{id:'balance'});assert.deepEqual(h.read(),before);assert.equal(h.requests.length,0);
});
test('Hidden calendar and next-date widgets skip their expensive render calculations until the editor needs a preview',()=>{
  const saved={...fixture(2),screenHidden:{dashboard:['next'],planner:['calendar','annual']}};
  const h=harness(2,{savedState:saved,hash:'#planner'});
  h.run('let calendarCalls=0;const originalCalendar=calendarHTML;calendarHTML=(...args)=>{calendarCalls++;return originalCalendar(...args)};render()');assert.equal(h.run('calendarCalls'),0);
  h.click('layout-request');h.click('layout-begin',{layoutPage:'planner'});assert.equal(h.run('calendarCalls'),1);h.click('layout-cancel');assert.equal(h.run('calendarCalls'),1);
  h.click('dashboard');h.run('let nextCalls=0;const originalEarliest=earliestWithoutPlans;earliestWithoutPlans=(...args)=>{nextCalls++;return originalEarliest(...args)};render()');assert.equal(h.run('nextCalls'),0);
  h.click('layout-request');h.click('layout-begin',{layoutPage:'dashboard'});assert.equal(h.run('nextCalls'),1);
  assert.deepEqual(h.read(),saved);assert.equal(h.requests.length,0);
});


test('Failed direct entry keeps the editor and its values available for a successful retry',()=>{
  const h=harness(2),before=h.read();h.click('add-record');
  const form=h.elements.get('#event-form');form.elements.date.value='2026-10-01';form.elements.type.value='platelet';
  const write=h.storage.setItem;h.storage.setItem=()=>{throw Error('full');};
  h.events['#event-form:submit']({preventDefault(){}});
  assert.deepEqual(h.read(),before);assert.equal(h.elements.get('#dialog').open,true);
  assert.equal(form.elements.date.value,'2026-10-01');assert.equal(form.elements.type.value,'platelet');
  h.storage.setItem=write;h.events['#event-form:submit']({preventDefault(){}});
  assert.equal(h.elements.get('#dialog').open,false);assert.equal(h.read().records.length,3);
  assert.equal(h.read().records.at(-1).type,'platelet');assert.deepEqual(h.relaunch().read(),h.read());
});

test('Failed pasted-record commit preserves reviewed rows for retry',()=>{
  const h=harness(2),before=h.read();
  h.click('import-text');h.elements.get('#import-text').value='2026-10-01 혈장';h.elements.get('#parse-import').onclick();
  const commit=h.elements.get('#save-import');assert.equal(commit.disabled,false);
  const write=h.storage.setItem;h.storage.setItem=()=>{throw Error('full');};commit.onclick();
  assert.deepEqual(h.read(),before);assert.equal(h.elements.get('#dialog').open,true);
  h.storage.setItem=write;commit.onclick();assert.equal(h.elements.get('#dialog').open,false);
  assert.equal(h.read().records.length,before.records.length+1);
  assert.deepEqual(h.relaunch().read(),h.read());assert.equal(h.requests.length,0);
});

test('Manual and batch additions cannot exceed 3000 events or make the next launch unreadable',()=>{
  for(const mode of ['manual','text']){
    const count=mode==='text'?2999:3000;
    const saved={...fixture(0),records:Array.from({length:count},(_,i)=>({id:'historical-'+i,date:engine.addDays('2010-01-01',i),type:'plasma'}))};
    const h=harness(count,{savedState:saved}),before=h.read();
    if(mode==='manual'){h.click('add-record');h.events['#event-form:submit']({preventDefault(){}});}
    else if(mode==='text'){
      h.click('import-text');h.elements.get('#import-text').value='2026-10-01 혈장\n2026-10-02 혈장';h.elements.get('#parse-import').onclick();h.elements.get('#save-import').onclick();
    }
    assert.deepEqual(h.read(),before,mode);assert.deepEqual(h.relaunch().read(),before);
    assert.equal(h.elements.get('#dialog').open,true,mode);assert.match(h.elements.get('#toast').innerHTML,/3,000/);
  }
});

test('Backups reject inherited object keys and non-string donation types before the restore confirmation',async()=>{
  for(const type of ['constructor','toString','__proto__',['whole']]){
    const h=harness(2),before=h.read(),bad=fixture(1);bad.records[0].type=type;
    await h.run(`restoreBackup({size:1000,text:async()=>${JSON.stringify(JSON.stringify(bad))}})`);
    assert.equal(!!h.elements.get('#dialog').open,false);
    assert.deepEqual(h.read(),before);assert.match(h.elements.get('#toast').innerHTML,/복원하지 못했습니다/);
  }
});


test('Record actions form four ordered entries and the issuance button launches Red Connect only by explicit request without changing records',()=>{
  const saved=fixture(3),h=harness(3,{savedState:saved}),before=h.read();
  assert.equal(h.elements.has('#quick-add'),false);
  const group=h.html().match(/class="record-entry-grid"[\s\S]*?<\/div>/)[0];
  assert.deepEqual([...group.matchAll(/data-action="([^"]+)"/g)].map(m=>m[1]),['add-record','issue-certificate','import-text','import-certificate']);
  assert.match(group,/헌혈증명서 발급받기<\/span>/);assert.doesNotMatch(group,/레드커넥트 실행/);
  assert.match(group,/여러 기록 추가하기/);assert.match(group,/증명서 PDF 등록하기/);
  let launches=0;h.window.BloodNoteAndroid.requestDonationService=()=>launches++;
  h.click('records');assert.equal(launches,0);h.click('issue-certificate');assert.equal(launches,1);assert.deepEqual(h.read(),before);
  h.window.BloodNoteAndroid.requestDonationService=()=>{throw Error('unavailable')};h.click('issue-certificate');assert.match(h.elements.get('#toast').innerHTML,/열지 못했습니다/);assert.deepEqual(h.read(),before);
  h.window.BloodNoteAndroid.requestDonationService=()=>launches++;h.click('demo');h.click('records');
  assert.match(h.html(),/data-action="issue-certificate" disabled/);h.click('issue-certificate');assert.equal(launches,1);assert.deepEqual(h.read(),before);assert.equal(h.requests.length,0);
});

test('Compact four-type totals count all completed records, ignore plans and filtering, and follow delete/undo',()=>{
  const initial={...fixture(12),plans:[{id:'future',date:'2026-12-01',type:'whole'}]};
  initial.records.forEach((r,i)=>r.type=['whole','plasma','platelet','mixed'][i%4]);
  const h=harness(0,{savedState:initial}),before=h.read();
  const counts=()=>[...h.html().matchAll(/data-count-type="([^"]+)"><strong>([\d,]+)<\/strong>회/g)].map(m=>[m[1],Number(m[2].replaceAll(',',''))]);
  assert.deepEqual(counts(),[['whole',3],['plasma',3],['platelet',3],['mixed',3]]);
  assert.match(h.html(),/<th scope="col">혈소판<br>혈장<\/th>/);
  h.change('record-filter','mixed');assert.deepEqual(counts(),[['whole',3],['plasma',3],['platelet',3],['mixed',3]]);
  h.click('delete-record',{id:'record-0'});h.click('confirm-event-change');assert.equal(counts()[0][1],2);
  h.run('undoAction()');assert.deepEqual(h.read(),before);assert.equal(counts()[0][1],3);
  assert.equal(h.requests.length,0);
  const empty=harness(0);assert.equal((empty.html().match(/<strong>0<\/strong>회/g)||[]).length,4);
});

test('Header reservation starts Red Connect; certificate service preference remains independent and sends no data',()=>{
  const initial={...fixture(2),plans:[{id:'nearest',date:'2026-12-01',type:'plasma'}]},h=harness(0,{savedState:initial});
  assert.equal(h.run('donationServiceOf(state)'),'redconnect');assert.equal(h.body.attributes['data-theme'],'blood');
  const calls=[];h.window.BloodNoteAndroid.requestDonationService=(...args)=>calls.push(args);
  h.click('issue-certificate');assert.deepEqual(calls,[['redconnect']]);
  h.click('settings');assert.match(h.html(),/data-donation-service value="redconnect" checked/);
  h.service('browser');assert.deepEqual(calls,[['redconnect']]);assert.equal(h.read().donationService,'browser');
  h.click('records');h.click('issue-certificate');
  h.click('planner');h.click('header-reservation');
  h.click('day',{date:'2026-12-15'});h.click('day-red-connect');
  assert.deepEqual(calls,[['redconnect'],['browser'],['redconnect']]);
  assert.deepEqual(h.read().records,initial.records);assert.deepEqual(h.read().plans,initial.plans);
  const reopened=h.relaunch();assert.equal(reopened.read().donationService,'browser');assert.equal(reopened.requests.length+h.requests.length,0);
  const green=harness(0,{savedState:{...fixture(0),theme:'initial'}});assert.equal(green.body.attributes['data-theme'],'initial');
});

test('Service preferences allow only known values, roll back failed writes, and cannot change in demo mode',()=>{
  const h=harness(2);h.service('browser');const before=h.read();
  for(const value of ['__proto__','constructor','https://example.com',null,{},['redconnect']]){h.service(value);assert.deepEqual(h.read(),before);}
  h.storage.setItem=()=>{throw Error('full');};h.service('redconnect');assert.deepEqual(h.read(),before);assert.equal(h.run('donationServiceOf(state)'),'browser');
  const demo=h.relaunch();demo.click('demo');demo.click('settings');assert.match(demo.html(),/data-donation-service value="browser" checked disabled/);
  demo.service('redconnect');assert.deepEqual(demo.read(),before);assert.equal(demo.requests.length,0);
});

test('Encrypted backup round-trips the service choice and legacy backups retain an existing selection',async()=>{
  const h=harness(2);h.service('browser');const before=h.read();
  h.click('export-backup');await h.password('service-backup-test');
  const raw=await backupCrypto.decryptBackup(JSON.parse(h.exports.at(-1).text),'service-backup-test');assert.equal(JSON.parse(raw).donationService,'browser');
  h.service('redconnect');h.run(`confirmBackupRestore(validateState(${raw}))`);h.elements.get('#confirm-restore').onclick();assert.deepEqual(h.read(),before);
  for(const value of [undefined,'constructor','other']){
    const old={...before};if(value===undefined)delete old.donationService;else old.donationService=value;
    h.run(`confirmBackupRestore(validateState(${JSON.stringify(old)}))`);h.elements.get('#confirm-restore').onclick();assert.deepEqual(h.read(),before);
  }
  assert.deepEqual(h.relaunch().read(),before);assert.equal(h.requests.length,0);
});

const volunteerHours=sample=>Object.fromEntries(['total','year'].map(key=>[key,Number(sample.html().match(new RegExp(`data-volunteer-hours="${key}">([\\d,]+)`))?.[1].replaceAll(',',''))]));

test('Volunteer hours count all four completed donation types equally, respect the VMS start date and calendar year, and show zero for empty history',()=>{
  const records=[['2009-12-31','whole'],['2010-06-30','plasma'],['2010-07-01','mixed'],['2025-12-31','whole'],['2026-01-01','plasma'],['2026-08-01','platelet'],['2026-10-18','mixed']].map(([date,type],i)=>({id:'volunteer-'+i,date,type}));
  for(const theme of ['blood','pastel','initial']){
    const h=harness(0,{savedState:{...fixture(0),theme,records,plans:[{id:'future',date:'2026-11-06',type:'whole'}]}}),before=h.read();
    assert.deepEqual(volunteerHours(h),{total:20,year:12});assert.match(h.html(),/2026년 봉사시간/);assert.match(h.html(),/2010[.] 7[.] 1[.] 이후 완료 기록 기준/);
    assert.ok(h.html().indexOf('aria-labelledby="volunteer-title"')>h.html().indexOf('id="records-list"'));assert.deepEqual(h.read(),before);assert.equal(h.requests.length,0);
    const empty=harness(0,{savedState:{...fixture(0),theme}});assert.deepEqual(volunteerHours(empty),{total:0,year:0});assert.match(empty.html(),/헌혈실적연계하러가기/);
  }
});

test('Volunteer totals include the full history regardless of record filter or pagination, including the maximum supported record count',()=>{
  const h=harness(201),before=h.read();assert.deepEqual(volunteerHours(h),{total:804,year:0});
  h.click('records-next');h.change('record-page','40');h.change('record-filter','plasma');assert.deepEqual(volunteerHours(h),{total:804,year:0});
  h.change('record-filter','all');assert.deepEqual(volunteerHours(h),{total:804,year:0});assert.deepEqual(h.read(),before);assert.equal(h.requests.length,0);
  const records=Array.from({length:3000},(_,i)=>({id:'max-'+i,date:engine.addDays('2026-10-18',-i),type:'plasma'}));
  const large=harness(0,{savedState:{...fixture(0),records}});assert.equal(volunteerHours(large).total,12000);assert.match(large.html(),/data-volunteer-hours="total">12,000<span>시간/);
});

test('Volunteer year changes at Korean local New Year without altering total hours, saved data, or using the rolling annual calculation window',()=>{
  const records=[{id:'last-year',date:'2025-12-31',type:'whole'},{id:'this-year',date:'2026-01-01',type:'mixed'}];
  const h=harness(0,{date:'2026-12-31',savedState:{...fixture(0),records,plans:[{id:'planned',date:'2027-01-02',type:'plasma'}]}}),before=h.read();
  assert.deepEqual(volunteerHours(h),{total:8,year:4});let writes=0;const save=h.storage.setItem;h.storage.setItem=(...args)=>{writes++;save(...args);};
  h.setToday('2027-01-01');assert.deepEqual(volunteerHours(h),{total:8,year:0});assert.match(h.html(),/2027년 봉사시간/);
  assert.equal(writes,0);assert.deepEqual(h.read(),before);assert.equal(h.requests.length,0);
});

test('Volunteer hours follow record creation, date/type edits, deletion, undo, encrypted backup restore and a fresh launch without storing duplicate totals',async()=>{
  const h=harness(0);assert.deepEqual(volunteerHours(h),{total:0,year:0});
  const saveForm=(date,type)=>{const form=h.elements.get('#event-form');form.elements.date.value=date;form.elements.type.value=type;h.events['#event-form:submit']({preventDefault(){}});};
  h.click('add-record');saveForm('2026-10-18','plasma');assert.deepEqual(volunteerHours(h),{total:4,year:4});const id=h.read().records[0].id;
  h.click('edit-record',{id});saveForm('2025-12-31','whole');h.click('confirm-event-change');assert.deepEqual(volunteerHours(h),{total:4,year:0});
  h.click('delete-record',{id});h.click('confirm-event-change');assert.deepEqual(volunteerHours(h),{total:0,year:0});h.run('undoAction()');assert.deepEqual(volunteerHours(h),{total:4,year:0});
  const before=h.read();assert.equal(Object.hasOwn(before,'volunteerHours'),false);h.click('export-backup');await h.password('volunteer-backup');const encrypted=h.exports.at(-1).text;
  h.click('delete-record',{id});h.click('confirm-event-change');await h.run(`restoreBackup({size:${encrypted.length},text:async()=>${JSON.stringify(encrypted)}})`);await h.password('volunteer-backup');h.elements.get('#confirm-restore').onclick();
  assert.deepEqual(volunteerHours(h),{total:4,year:0});assert.deepEqual(h.read(),before);const restarted=h.relaunch('#records');assert.deepEqual(volunteerHours(restarted),{total:4,year:0});assert.equal(h.requests.length+restarted.requests.length,0);
});

test('VMS link routes through native consent, with a cancellable warning and exact URL in the browser fallback, and never forwards donation data',()=>{
  const h=harness(2),url='https://www.vms.or.kr/auth/blood.do',before=h.read(),calls=[],opens=[],warnings=[];
  assert.match(h.html(),/class="volunteer-link" href="https:\/\/www[.]vms[.]or[.]kr\/auth\/blood[.]do" target="_blank" rel="noopener noreferrer"/);
  const capture=()=>h.events['document:click:capture']({target:{closest:()=>({href:url})},preventDefault(){}});
  h.window.BloodNoteAndroid.openLink=target=>calls.push(target);h.window.open=(...args)=>opens.push(args);capture();assert.deepEqual(calls,[url]);assert.deepEqual(opens,[]);
  delete h.window.BloodNoteAndroid.openLink;h.window.confirm=message=>{warnings.push(message);return false;};capture();assert.deepEqual(opens,[]);
  assert.match(warnings[0],/인터넷과 데이터 요금/);assert.match(warnings[0],/실제 인정·연계 내역과 다를 수 있습니다/);assert.match(warnings[0],/VMS에서 직접 진행/);assert.match(warnings[0],/자동으로 연계되지 않습니다/);
  h.window.confirm=message=>{warnings.push(message);return true;};capture();assert.equal(warnings.length,2);assert.deepEqual(opens,[[url,'_blank','noopener,noreferrer']]);
  assert.deepEqual(h.read(),before);assert.equal(h.requests.length,0);
});

test('Volunteer summary appears only at the bottom of donation history and demo hours cannot change real records',()=>{
  const h=harness(2),before=h.read();assert.deepEqual(volunteerHours(h),{total:8,year:0});
  for(const page of ['dashboard','planner','settings']){h.click(page);assert.doesNotMatch(h.html(),/id="volunteer-title"/);}
  h.click('demo');h.click('records');assert.deepEqual(volunteerHours(h),{total:24,year:20});assert.deepEqual(h.read(),before);
  h.click('demo');h.click('records');assert.deepEqual(volunteerHours(h),{total:8,year:0});assert.deepEqual(h.read(),before);assert.equal(h.requests.length,0);
});

test('Questionnaire and qualification links have the same exact destination; external links route to native consent or a cancelable browser warning',()=>{
  const html=readFileSync(new URL('index.html',assets),'utf8'),h=harness(2);h.click('settings');
  const url=html.match(/class="header-shortcut questionnaire-link" href="([^"]+)"/)[1];
  assert.equal(url,'https://emi.bloodinfo.net/emi4.do?lang=ko');assert.ok(h.html().includes(`href="${url}"`));
  assert.match(html,/<span>전자<br>문진<\/span>/);assert.match(html,/<title>헌혈 계산기<\/title>/);
  const calls=[],opens=[],before=h.read();let warned=0;
  h.window.BloodNoteAndroid.openLink=target=>calls.push(target);h.window.open=(...args)=>opens.push(args);
  const capture=target=>h.events['document:click:capture']({target:{closest:()=>({href:target})},preventDefault(){}});
  capture(url);capture('https://github.com/hyunbinseo/holidays-kr');assert.deepEqual(calls,[url,'https://github.com/hyunbinseo/holidays-kr']);assert.deepEqual(opens,[]);
  delete h.window.BloodNoteAndroid.openLink;
  h.window.confirm=message=>{warned++;assert.match(message,/인터넷과 데이터 요금/);return false;};capture(url);assert.equal(warned,1);assert.deepEqual(opens,[]);
  h.window.confirm=()=>true;capture(url);assert.deepEqual(opens,[[url,'_blank','noopener,noreferrer']]);
  assert.deepEqual(h.read(),before);assert.equal(h.requests.length,0);
});

test('Plan and recent restriction sort independently without changing simulation order, records or plans',()=>{
 const initial={...fixture(2),plans:[{id:'later',date:'2027-01-01',type:'plasma'},{id:'sooner',date:'2026-12-01',type:'platelet'}],restrictions:[{id:'first',start:'2026-01-02',end:'2026-01-02',reason:'first'},{id:'last',start:'2026-09-02',end:'2026-09-02',reason:'last'}]};
 const h=harness(0,{savedState:initial,hash:'#planner'}),before=h.read(),assessment=h.run('JSON.stringify(inspectPlan(state.records,state.plans,state.rules,restrictions()))');
 const ids=()=>[...h.html().matchAll(/class="plan-row[^>]*data-plan-id="([^"]+)"/g)].map(m=>m[1]);
 assert.deepEqual(ids(),['later','sooner']);h.sort('plans','newest');assert.deepEqual(ids(),['sooner','later']);
 h.sort('restrictions','oldest');assert.ok(h.html().indexOf('data-action="restriction-edit" data-id="first"')<h.html().indexOf('data-action="restriction-edit" data-id="last"'));
 assert.equal(h.run('JSON.stringify(inspectPlan(state.records,state.plans,state.rules,restrictions()))'),assessment);
 assert.deepEqual(h.read().records,before.records);assert.deepEqual(h.read().plans,before.plans);assert.deepEqual(h.read().restrictions,before.restrictions);
 const reopened=h.relaunch();assert.equal(reopened.read().listSort.plans,'newest');assert.equal(reopened.read().listSort.restrictions,'oldest');assert.equal(h.requests.length,0);
});

test('Archive partitions by restriction end and annual boundary, retains all data, and can sort or delete/undo from its popup',()=>{
 const rows=[{id:'old',start:'2024-12-01',end:'2024-12-02',reason:'旧 <b>薬</b>'},{id:'exact',start:'2025-10-17',end:'2025-10-18',reason:'exact'},{id:'current',start:'2025-10-19',end:'2025-10-19',reason:'current'},{id:'crossing',start:'2025-01-01',end:'2026-12-01',reason:'crossing'}];
 const initial={...fixture(0),restrictions:rows},h=harness(0,{savedState:initial,hash:'#planner'}),before=h.read();
 const groups=JSON.parse(h.run('JSON.stringify(restrictionGroups())'));assert.deepEqual(groups.archived.map(x=>x.id),['old','exact']);assert.deepEqual(groups.current.map(x=>x.id),['current','crossing']);
 assert.match(h.html(),/과거 전체보기 ↗/);assert.doesNotMatch(h.html(),/data-action="restriction-edit" data-id="old"/);
 h.click('restriction-archive');let popup=h.elements.get('#dialog-content').innerHTML;
 assert.match(popup,/과거 헌혈 제한 내역/);assert.ok(popup.indexOf('data-id="exact"')<popup.indexOf('data-id="old"'));assert.match(popup,/旧 &lt;b&gt;薬&lt;\/b&gt;/);
 h.sort('archivedRestrictions','oldest',true);popup=h.elements.get('#dialog-content').innerHTML;assert.ok(popup.indexOf('data-id="old"')<popup.indexOf('data-id="exact"'));assert.equal(h.elements.get('#dialog').open,true);
 h.click('restriction-delete',{id:'old'});assert.match(h.elements.get('#dialog-content').innerHTML,/1건/);h.run('undoAction()');assert.match(h.elements.get('#dialog-content').innerHTML,/2건/);
 assert.deepEqual(h.read().restrictions,before.restrictions);assert.deepEqual(h.read().records,before.records);
 const inclusive={...initial,rules:{...initial.rules,boundary:'include'}},inc=harness(0,{savedState:inclusive});assert.deepEqual(JSON.parse(inc.run('JSON.stringify(restrictionGroups().archived.map(x=>x.id))')),['old']);
 const leap=harness(0,{savedState:{...fixture(0),restrictions:[{id:'leap',start:'2023-02-28',end:'2023-02-28',reason:''}]},date:'2024-02-29'});assert.equal(leap.run('restrictionGroups().archived.length'),1);
 assert.equal(h.requests.length+inc.requests.length+leap.requests.length,0);
});

test('Sort choices survive encrypted backup; legacy backups, failed writes and invalid controls preserve current choices',async()=>{
 const h=harness(2);h.sort('plans','newest');h.sort('restrictions','oldest');h.sort('archivedRestrictions','oldest');const before=h.read();
 h.click('export-backup');await h.password('sort-backup-test');const raw=await backupCrypto.decryptBackup(JSON.parse(h.exports.at(-1).text),'sort-backup-test');assert.deepEqual(JSON.parse(raw).listSort,before.listSort);
 h.sort('plans','oldest');h.run(`confirmBackupRestore(validateState(${raw}))`);h.elements.get('#confirm-restore').onclick();assert.deepEqual(h.read(),before);
 const legacy={...before};delete legacy.listSort;h.run(`confirmBackupRestore(validateState(${JSON.stringify(legacy)}))`);h.elements.get('#confirm-restore').onclick();assert.deepEqual(h.read(),before);
 for(const [key,value] of [['plans','<script>'],['constructor','newest'],['plans',null]]){h.sort(key,value);assert.deepEqual(h.read(),before);}
 h.storage.setItem=()=>{throw Error('full');};h.sort('plans','oldest');assert.deepEqual(h.read(),before);
 const demo=h.relaunch();demo.click('demo');demo.sort('plans','oldest');assert.deepEqual(demo.read(),before);assert.equal(h.requests.length+demo.requests.length,0);
});

test('Fresh-install welcome is marked before display and never repeats after close, relaunch or backup restore',()=>{
 const h=harness(0,{freshInstall:true,hash:''});assert.equal(h.elements.get('#dialog').open,true);assert.match(h.elements.get('#dialog-content').innerHTML,/처음 이용하시는 분께/);assert.match(h.elements.get('#dialog-content').innerHTML,/제작자는 개인정보를 수집하지 않으며/);
 assert.match(h.elements.get('#dialog-content').innerHTML,/비전공자가 만든 비공식 앱입니다/);assert.doesNotMatch(h.elements.get('#dialog-content').innerHTML,/개발자/);
 const welcome=h.elements.get('#dialog-content').innerHTML;
 assert.match(welcome,/<strong>헌혈이 처음이라면<\/strong>[^]*?일정 시뮬레이터[^]*?계획을 등록하세요[^]*?실제 헌혈을 마친 뒤[^]*?나의 장기 계획[^]*?헌혈 기록으로 남기기/);
 assert.match(welcome,/<strong>헌혈 경험이 있다면<\/strong>[^]*?헌혈증명서 발급받기[^]*?증명서 PDF 등록하기[^]*?기존 기록을 한 번에 입력/);
 assert.equal(h.storage.getItem('blood-note-onboarding-v1'),'1');assert.equal(h.read().records.length,0);assert.equal(h.read().plans.length,0);assert.equal(h.requests.length,0);
 h.click('close-dialog');h.run('showFirstRunNotice()');assert.equal(h.elements.get('#dialog').open,false);
 h.run(`confirmBackupRestore(validateState(${JSON.stringify(fixture(0))}))`);h.elements.get('#confirm-restore').onclick();h.run('showFirstRunNotice()');assert.equal(h.elements.get('#dialog').open,false);
 const reopened=h.relaunch();assert.equal(!!reopened.elements.get('#dialog').open,false);assert.equal(reopened.storage.getItem('blood-note-onboarding-v1'),'1');assert.equal(reopened.requests.length,0);
});

test('Updating an earlier installation skips the welcome even with zero records; marker failure never overwrites data or disables editing',()=>{
 for(const count of [0,3]){const h=harness(count);assert.equal(!!h.elements.get('#dialog').open,false);assert.equal(h.storage.getItem('blood-note-onboarding-v1'),'1');assert.equal(h.read().records.length,count);}
 const h=harness(0,{freshInstall:true,denyMarker:true});assert.equal(h.run('storageFailed'),false);assert.equal(h.read().records.length,0);assert.match(h.elements.get('#toast').innerHTML,/최초 안내 표시 여부를 저장하지 못했습니다/);assert.equal(h.requests.length,0);
});

test('Monthly donor labels and official June 14 observance appear without changing weekday backgrounds; one switch controls header and calendar',()=>{
 const h=harness(0,{date:'2026-11-13',hash:'#planner'});
 assert.equal(h.elements.get('#date-occasion').textContent,'헌혈의 날');
 let month=h.run("calendarHTML('month',calendarWindow('2026-11-01','month'))"),cell=month.match(/data-calendar-date="2026-11-13"[^]*?<\/button>/)[0];assert.match(cell,/class="day is-weekday/);assert.match(cell,/헌혈의 날/);
 h.setToday('2027-06-14');assert.equal(h.elements.get('#date-occasion').textContent,'세계 헌혈자의 날');
 month=h.run("calendarHTML('month',calendarWindow('2027-06-01','month'))");cell=month.match(/data-calendar-date="2027-06-14"[^]*?<\/button>/)[0];assert.match(cell,/class="day is-weekday/);assert.match(cell,/세계 헌혈자의 날/);
 assert.match(month.match(/data-calendar-date="2027-06-13"[^]*?<\/button>/)[0],/헌혈의 날/);
 h.display('donorDay',false);assert.equal(h.elements.get('#date-occasion').hidden,true);assert.doesNotMatch(h.run("calendarHTML('month',calendarWindow('2027-06-01','month'))"),/세계 헌혈자의 날|헌혈의 날/);
 const restarted=h.relaunch();assert.equal(restarted.read().displayOptions.donorDay,false);
 h.run(`confirmBackupRestore(validateState(${JSON.stringify(fixture(0))}))`);h.elements.get('#confirm-restore').onclick();assert.equal(h.read().displayOptions.donorDay,false);
 h.setToday('2026-05-05');assert.match(h.elements.get('#date-occasion').textContent,/어린이날/);h.setToday('2026-10-24');assert.equal(h.elements.get('#date-occasion').hidden,true);assert.equal(h.requests.length,0);
});

test('Confirmed holiday refresh updates today header from the existing cache without a new automatic fetch',async()=>{
 const h=harness(0,{date:'2026-10-20',hash:'#planner'});assert.equal(h.elements.get('#date-occasion').hidden,true);
 h.click('refresh-holidays');assert.equal(h.requests.length,0);h.consent(true);await new Promise(resolve=>setImmediate(resolve));await h.release();assert.equal(h.requests.length,1);assert.match(h.elements.get('#date-occasion').textContent,/임시공휴일 테스트/);
 h.click('records');assert.equal(h.requests.length,1);assert.match(h.elements.get('#date-occasion').textContent,/임시공휴일 테스트/);
});

test('Sorting a visible list or an archive popup does not rebuild the calendar or collapse its list',()=>{
 const h=harness(0,{hash:'#planner',savedState:{...fixture(0),plans:[{id:'next',date:'2026-12-01',type:'plasma'}]}});
 const detail={open:true},target={innerHTML:'',querySelector:()=>detail};h.elements.set('[data-layout-id="plans"] .screen-widget-content',target);
 h.run('let calendarBuilds=0;const renderCalendarBeforeSort=calendarHTML;calendarHTML=(...args)=>{calendarBuilds++;return renderCalendarBeforeSort(...args);};');
 h.sort('plans','newest');assert.equal(h.run('calendarBuilds'),0);assert.equal(detail.open,true);assert.match(target.innerHTML,/data-list-sort="plans"/);assert.match(target.innerHTML,/data-plan-id="next"/);
 h.elements.set('[data-layout-id="restrictions"] .screen-widget-content',target);h.sort('restrictions','oldest');assert.equal(h.run('calendarBuilds'),0);assert.equal(detail.open,true);
 h.click('restriction-archive');h.sort('archivedRestrictions','oldest',true);assert.equal(h.run('calendarBuilds'),0);assert.equal(h.elements.get('#dialog').open,true);assert.equal(h.requests.length,0);
 h.click('close-dialog');h.run(`state.screenHidden={planner:['plans','restrictions']};let hiddenListBuilds=0;const listBeforeHide=planListSection,restrictionsBeforeHide=restrictionList;planListSection=(...args)=>{hiddenListBuilds++;return listBeforeHide(...args);};restrictionList=(...args)=>{hiddenListBuilds++;return restrictionsBeforeHide(...args);};render();`);assert.equal(h.run('hiddenListBuilds'),0);
});

test('Ordinary past, completed and future dates have no popup subtitle; observances replace the old instruction without changing data',()=>{
 const initial={...fixture(0),records:[{id:'done',date:'2026-10-01',type:'plasma'}]},h=harness(0,{savedState:initial,hash:'#planner'}),before=h.read();
 const content=()=>h.elements.get('#dialog-content').innerHTML;
 for(const date of ['2026-09-30','2026-10-01','2026-11-12']){
  h.click('day',{date});assert.match(content(),/id="date-popup-title"/);
  assert.doesNotMatch(content(),/date-popup-subtitle|date-popup-holiday|헌혈 방식을 선택해 주세요|이 날짜의 헌혈 내역을 확인하세요|저장된 헌혈 기록을 확인하세요/);
 }
 for(const [date,name] of [['2026-11-13','헌혈의 날'],['2027-06-14','세계 헌혈자의 날'],['2026-05-05','어린이날']]){
  h.click('day',{date});assert.match(content(),new RegExp(`<p class="date-popup-holiday">${name}</p>`));assert.doesNotMatch(content(),/date-popup-subtitle/);
 }
 assert.deepEqual(h.read(),before);assert.equal(h.requests.length,0);
});

test('Holiday names precede donor observances in the header, calendar and popup; the donor switch leaves public holidays visible',()=>{
 const h=harness(0,{date:'2026-11-13',hash:'#planner'}),content=()=>h.elements.get('#dialog-content').innerHTML;
 h.run(`const holidayDayBefore=holidays.day;holidays.day=date=>date==='2026-11-13'?{names:['임시공휴일 <시험>'],known:true,kind:'holiday'}:holidayDayBefore(date);updateHeaderDate();`);
 assert.equal(h.elements.get('#date-occasion').textContent,'임시공휴일 <시험> · 헌혈의 날');
 const month=h.run("calendarHTML('month',calendarWindow('2026-11-01','month'))");
 assert.match(month.match(/data-calendar-date="2026-11-13"[^]*?<\/button>/)[0],/임시공휴일 &lt;시험&gt; · 헌혈의 날/);
 h.click('day',{date:'2026-11-13'});assert.match(content(),/<p class="date-popup-holiday">임시공휴일 &lt;시험&gt; · 헌혈의 날<\/p>/);assert.doesNotMatch(content(),/<시험>/);
 h.display('donorDay',false);h.click('day',{date:'2026-11-13'});assert.match(content(),/<p class="date-popup-holiday">임시공휴일 &lt;시험&gt;<\/p>/);assert.doesNotMatch(content(),/헌혈의 날/);
 assert.equal(h.elements.get('#date-occasion').textContent,'임시공휴일 <시험>');
 h.click('day',{date:'2027-06-14'});assert.doesNotMatch(content(),/date-popup-holiday/);assert.equal(h.requests.length,0);
});

test('Past restriction entry uses the same short label at zero or nonzero counts and retains its actual count in the popup',()=>{
 for(const count of [0,2]){
  const rows=Array.from({length:count},(_,i)=>({id:'archived-'+i,start:'2024-10-0'+(i+1),end:'2024-10-0'+(i+1),reason:'過去 '+i}));
  const h=harness(0,{savedState:{...fixture(0),restrictions:rows},hash:'#planner'}),before=h.read();
  assert.match(h.html(),/>과거 전체보기 ↗<\/button>/);assert.doesNotMatch(h.html(),/과거 내역 \d+건/);
  h.click('restriction-archive');assert.match(h.elements.get('#dialog-content').innerHTML,new RegExp(`<span class="badge">${count}건</span>`));
  assert.deepEqual(h.read(),before);assert.equal(h.requests.length,0);
 }
});

test('Only the header icon follows saved themes; launcher changes are never requested, including demo and relaunch',()=>{
 const h=harness(2,{savedState:{...fixture(2),theme:'initial'}}),original=h.read(),calls=[];
 h.window.BloodNoteAndroid.requestLauncherIcon=theme=>calls.push(theme);
 h.click('settings');assert.equal(h.elements.get('#brand-icon').src,'./brand-initial.webp');assert.deepEqual(calls,[]);
 for(const page of ['dashboard','planner','records','settings'])h.click(page);assert.deepEqual(calls,[]);
 h.theme('pastel');assert.equal(h.elements.get('#brand-icon').src,'./brand-pastel.webp');assert.deepEqual(calls,[]);
 h.click('demo');h.click('settings');h.theme('blood');assert.equal(h.elements.get('#brand-icon').src,'./brand-pastel.webp');assert.deepEqual(calls,[]);h.click('demo');
 const restart=h.relaunch();assert.equal(restart.elements.get('#brand-icon').src,'./brand-pastel.webp');assert.deepEqual(restart.read(),h.read());
 const saved=h.read();delete saved.theme;delete original.theme;assert.deepEqual(saved,original);assert.equal(h.requests.length+restart.requests.length,0);
});

test('Failed theme saves keep the header unchanged; the favicon stays red and no native launcher API is used',()=>{
 const h=harness(2,{savedState:{...fixture(2),theme:'blood'}}),before=h.read(),calls=[];
 h.window.BloodNoteAndroid.requestLauncherIcon=theme=>calls.push(theme);
 h.run('applyTheme()');h.run('applyTheme()');assert.deepEqual(calls,[]);assert.equal(h.elements.get('#brand-icon').src,'./brand-blood.webp');assert.deepEqual(h.read(),before);
 h.storage.setItem=()=>{throw Error('full');};h.theme('pastel');assert.equal(h.elements.get('#brand-icon').src,'./brand-blood.webp');assert.deepEqual(calls,[]);assert.deepEqual(h.read(),before);assert.equal(h.requests.length,0);
 assert.match(readFileSync(new URL('index.html',assets),'utf8'),/<link id="app-icon" rel="icon" href="[.]\/brand-blood[.]webp"/);
 assert.doesNotMatch(source,/requestLauncherIcon|launcherThemeSent|favicon[.]href/);
});

test('Popup donor dates follow the saved switch in all three themes, including July 13 and completed records',()=>{
 for(const theme of ['blood','pastel','initial'])for(const enabled of [true,false]){
  const initial={...fixture(0),theme,displayOptions:{donorDay:enabled},records:[{id:'past-donor',date:'2026-06-14',type:'plasma'}],plans:[{id:'future-donor',date:'2027-07-13',type:'whole'}]};
  const h=harness(0,{savedState:initial,hash:'#planner'}),before=h.read();
  for(const [date,label] of [['2027-07-13','헌혈의 날'],['2027-06-14','세계 헌혈자의 날'],['2026-06-14','세계 헌혈자의 날']]){
   h.click('day',{date});const popup=h.elements.get('#dialog-content').innerHTML;
   assert.match(popup,/id="date-popup-occasion" aria-live="polite"/);
   if(enabled)assert.ok(popup.includes(`<p class="date-popup-holiday">${label}</p>`));else assert.doesNotMatch(popup,/date-popup-holiday|세계 헌혈자의 날|헌혈의 날/);
   h.click('close-dialog');
  }
  assert.deepEqual(h.read(),before);const restarted=h.relaunch();restarted.click('day',{date:'2027-07-13'});
  assert.equal(restarted.elements.get('#dialog-content').innerHTML.includes('<p class="date-popup-holiday">헌혈의 날</p>'),enabled);
  assert.deepEqual(restarted.read(),before);assert.equal(h.requests.length+restarted.requests.length,0);
 }
});

test('An open popup caption updates with the donor switch and holiday data without recalculating or losing its choice',()=>{
 const h=harness(0,{hash:'#planner'}),before=h.read();h.click('day',{date:'2027-07-13'});h.click('day-type',{type:'plasma'});
 const caption={innerHTML:'<p class="date-popup-holiday">헌혈의 날</p>'};h.elements.set('#date-popup-occasion',caption);
 h.run('let popupReassessments=0;const oldPopupAvailability=availabilityForDate;availabilityForDate=(...args)=>{popupReassessments++;return oldPopupAvailability(...args);};');
 h.display('donorDay',false);assert.equal(caption.innerHTML,'');assert.equal(h.run('dayPopup.type'),'plasma');
 h.display('donorDay',true);assert.equal(caption.innerHTML,'<p class="date-popup-holiday">헌혈의 날</p>');
 h.run(`const oldDayLookup=holidays.day;holidays.day=date=>date==='2027-07-13'?{names:['임시공휴일 <가상>'],known:true,kind:'holiday'}:oldDayLookup(date);updateHolidayUI();`);
 assert.equal(caption.innerHTML,'<p class="date-popup-holiday">임시공휴일 &lt;가상&gt; · 헌혈의 날</p>');
 h.display('donorDay',false);assert.equal(caption.innerHTML,'<p class="date-popup-holiday">임시공휴일 &lt;가상&gt;</p>');
 h.display('donorDay',true);assert.equal(h.run('popupReassessments'),0);assert.equal(h.run('dayPopup.type'),'plasma');
 const enabledCaption=caption.innerHTML;h.storage.setItem=()=>{throw Error('full');};h.display('donorDay',false);assert.equal(h.read().displayOptions.donorDay,true);assert.equal(caption.innerHTML,enabledCaption);
 assert.deepEqual(h.read().records,before.records);assert.deepEqual(h.read().plans,before.plans);
 h.click('close-dialog');caption.innerHTML='unrelated content';h.run('updateHolidayUI()');assert.equal(caption.innerHTML,'unrelated content');assert.equal(h.requests.length,0);
});

test('Dashboard folds save immediately and survive a fresh app launch, navigation and layout editing in every theme',()=>{
  for(const theme of ['blood','pastel','initial']){
    const initial={...fixture(201),theme,plans:[{id:'next',date:'2026-11-06',type:'plasma'}]},h=harness(201,{savedState:initial,hash:'#dashboard'}),before=h.read();
    const ids=['next','upcoming','releases','recent'],node=id=>h.elements.get('#dashboard-'+id);
    const openStates=()=>ids.map(id=>node(id).open);
    assert.deepEqual(openStates(),[true,true,true,true]);
    for(const [id,title] of [['next','다음 헌혈 예상일'],['upcoming','다가오는 계획'],['releases','계산에서 빠지는 기록'],['recent','최근 헌혈 기록']]){
      const content=h.html().match(new RegExp(`<details id="dashboard-${id}"[^>]*>([\\s\\S]*?)</details>`))?.[1];
      assert.ok(content);assert.ok(content.indexOf(title)<content.indexOf('</summary>'));assert.match(content,/class="dashboard-section-body"/);
    }
    let writes=0;const save=h.storage.setItem;h.storage.setItem=(...args)=>{writes++;save(...args);};
    h.fold('next',false);h.fold('releases',false);h.fold('recent',false);
    assert.equal(writes,3);assert.deepEqual(h.read().dashboardSections,{next:false,releases:false,recent:false});
    const expected=[false,true,false,false];h.run('render()');assert.deepEqual(openStates(),expected);
    h.click('planner');h.fold('restriction-periods',true);h.fold('long-term-plans',true);
    h.click('records');h.click('dashboard');assert.deepEqual(openStates(),expected);
    h.click('layout-request');h.click('layout-begin',{layoutPage:'dashboard'});h.click('layout-down',{id:'next'});
    h.click('layout-hide',{id:'recent'});h.click('layout-show',{id:'recent'});assert.deepEqual(openStates(),expected);
    h.click('layout-cancel');assert.deepEqual(openStates(),expected);
    h.fold('next',true);h.run('render()');assert.deepEqual(openStates(),[true,true,false,false]);
    h.click('planner');assert.equal(h.elements.get('#restriction-periods').open,true);assert.equal(h.elements.get('#long-term-plans').open,true);
    assert.equal(writes,6);const stored=h.read();delete stored.dashboardSections;delete stored.plannerSections;assert.deepEqual(stored,before);assert.equal(h.requests.length,0);
    h.click('dashboard');assert.equal(h.relaunch('#dashboard').run("sectionIds.slice(0,4).map(id=>document.querySelector('#'+id).open)").join(','),'true,true,false,false');
  }
});

test('Dashboard fold restoration ignores stale memory and invalid preferences without changing default-open sections',()=>{
  const h=harness(0,{hash:'#dashboard',savedState:{...fixture(0),dashboardSections:{next:false,upcoming:'false',releases:0,recent:true,unknown:false}}});
  assert.deepEqual(h.read().dashboardSections,{next:false,recent:true});
  assert.equal(h.elements.get('#dashboard-next').open,false);assert.equal(h.elements.get('#dashboard-upcoming').open,true);assert.equal(h.elements.get('#dashboard-releases').open,true);
  let writes=0;const save=h.storage.setItem;h.storage.setItem=(...args)=>{writes++;save(...args);};
  h.run("sectionOpen.set('dashboard-next',true);sectionOpen.set('dashboard-recent',false);render();");
  assert.equal(h.elements.get('#dashboard-next').open,false);assert.equal(h.elements.get('#dashboard-recent').open,true);
  for(const id of ['next','upcoming','releases','recent'])h.events['#app:toggle:capture']({target:h.elements.get('#dashboard-'+id)});
  assert.equal(writes,0);assert.equal(h.requests.length,0);
  for(const value of [null,[],false,'closed']){const sample=harness(0,{hash:'#dashboard',savedState:{...fixture(0),dashboardSections:value}});assert.equal(sample.read().dashboardSections,undefined);assert.equal(sample.elements.get('#dashboard-next').open,true);}
});

test('Failed dashboard fold writes restore the saved display; detached or unrelated toggle events do not save',()=>{
  const h=harness(0,{hash:'#dashboard'});h.fold('recent',false);const before=h.read(),detached=h.elements.get('#dashboard-recent');
  h.run('render()');let writes=0;const save=h.storage.setItem;h.storage.setItem=(...args)=>{writes++;save(...args);};
  detached.open=true;h.events['#app:toggle:capture']({target:detached});
  for(const target of [{id:'dashboard-unknown',tagName:'DETAILS',open:false},{id:'dashboard-next',tagName:'DIV',open:false},null])h.events['#app:toggle:capture']({target});
  assert.equal(writes,0);assert.deepEqual(h.read(),before);
  h.storage.setItem=()=>{throw Error('full');};h.fold('recent',true);
  assert.equal(h.elements.get('#dashboard-recent').open,false);assert.deepEqual(h.read(),before);assert.match(h.elements.get('#toast').innerHTML,/저장하지 못했습니다/);
  assert.equal(h.relaunch('#dashboard').elements.get('#dashboard-recent').open,false);assert.equal(h.requests.length,0);
});

test('Demo and screen-editor previews cannot overwrite real dashboard folds or trigger record undo',()=>{
  const h=harness(2,{hash:'#dashboard'});h.fold('upcoming',false);const before=h.read();
  h.click('layout-request');h.click('layout-begin',{layoutPage:'dashboard'});h.fold('upcoming',true);assert.deepEqual(h.read(),before);
  h.click('layout-cancel');assert.equal(h.elements.get('#dashboard-upcoming').open,false);
  h.click('demo');h.fold('upcoming',true);h.fold('recent',false);assert.deepEqual(h.read(),before);
  h.click('demo');assert.equal(h.elements.get('#dashboard-upcoming').open,false);assert.equal(h.elements.get('#dashboard-recent').open,true);
  h.click('delete-record',{id:'record-0'});h.click('confirm-event-change');assert.equal(h.run('typeof undoAction'),'function');h.fold('recent',false);assert.equal(h.run('undoAction'),null);
  assert.equal(h.read().records.length,1);assert.equal(h.read().dashboardSections.recent,false);assert.equal(h.requests.length,0);
});

test('Dashboard folds are included in encrypted backups and restored canonically; older backups retain current folds',async()=>{
  const h=harness(2,{hash:'#dashboard'});h.fold('next',false);h.fold('upcoming',false);h.fold('releases',false);h.fold('recent',false);const before=h.read();
  h.click('export-backup');await h.password('dashboard-fold-backup');
  const raw=await backupCrypto.decryptBackup(JSON.parse(h.exports.at(-1).text),'dashboard-fold-backup');assert.deepEqual(JSON.parse(raw),before);
  for(const id of ['next','upcoming','releases','recent'])h.fold(id,true);
  h.run(`confirmBackupRestore(validateState(${raw}))`);h.elements.get('#confirm-restore').onclick();
  assert.deepEqual(h.read(),before);for(const id of ['next','upcoming','releases','recent'])assert.equal(h.elements.get('#dashboard-'+id).open,false);
  const legacy={...before};delete legacy.dashboardSections;h.run(`confirmBackupRestore(validateState(${JSON.stringify(legacy)}))`);h.elements.get('#confirm-restore').onclick();
  assert.deepEqual(h.read(),before);const reopened=h.relaunch('#dashboard');assert.deepEqual(reopened.read(),before);assert.equal(reopened.elements.get('#dashboard-next').open,false);assert.equal(h.requests.length+reopened.requests.length,0);
});

test('Planner folds restore all independent open/closed combinations on a fresh launch for empty and populated lists in every theme',()=>{
  for(const theme of ['blood','pastel','initial'])for(const populated of [false,true]){
    const initial={...fixture(2),theme,dashboardSections:{recent:false},
      plans:populated?[{id:'planned',date:'2026-11-06',type:'plasma'}]:[],
      restrictions:populated?[{id:'pause',start:'2026-10-20',end:'2026-10-21',reason:'약 복용'}]:[]};
    const h=harness(2,{hash:'#planner',savedState:initial}),before=h.read();
    const openStates=sample=>['long-term-plans','restriction-periods'].map(id=>sample.elements.get('#'+id).open);
    assert.deepEqual(openStates(h),[false,false]);
    for(const [plans,restrictions] of [[true,false],[false,true],[true,true],[false,false]]){
      h.fold('long-term-plans',plans);h.fold('restriction-periods',restrictions);
      h.click('calendar-next');h.click('calendar-prev');h.click('records');h.click('dashboard');h.click('settings');h.click('planner');
      assert.deepEqual(openStates(h),[plans,restrictions]);
      const restarted=h.relaunch('#planner');assert.deepEqual(openStates(restarted),[plans,restrictions]);
      assert.equal(restarted.read().plannerSections?.plans??false,plans);assert.equal(restarted.read().plannerSections?.restrictions??false,restrictions);assert.equal(restarted.requests.length,0);
    }
    const after=h.read();delete after.plannerSections;assert.deepEqual(after,before);assert.equal(h.requests.length,0);
  }
});

test('Planner fold validation preserves default-closed lists, ignores invalid or stale values, and avoids duplicate writes or recalculation',()=>{
  const h=harness(0,{hash:'#planner',savedState:{...fixture(0),plannerSections:{plans:true,restrictions:'true',unknown:true}}});
  assert.deepEqual(h.read().plannerSections,{plans:true});
  assert.equal(h.elements.get('#long-term-plans').open,true);assert.equal(h.elements.get('#restriction-periods').open,false);
  h.run("sectionOpen.set('long-term-plans',false);sectionOpen.set('restriction-periods',true);render();");
  assert.equal(h.elements.get('#long-term-plans').open,true);assert.equal(h.elements.get('#restriction-periods').open,false);
  let writes=0;const save=h.storage.setItem;h.storage.setItem=(...args)=>{writes++;save(...args);};
  h.run('let foldRenderCalls=0;const renderBeforeFold=render;render=(...args)=>{foldRenderCalls++;return renderBeforeFold(...args);};');
  for(const id of ['long-term-plans','restriction-periods'])h.events['#app:toggle:capture']({target:h.elements.get('#'+id)});
  assert.equal(writes,0);h.fold('long-term-plans',false);h.fold('restriction-periods',true);assert.equal(writes,2);assert.equal(h.run('foldRenderCalls'),0);
  for(const value of [null,[],false,'closed',{plans:0,restrictions:1}]){
    const sample=harness(0,{hash:'#planner',savedState:{...fixture(0),plannerSections:value}});
    assert.equal(sample.read().plannerSections,undefined);assert.equal(sample.elements.get('#long-term-plans').open,false);assert.equal(sample.elements.get('#restriction-periods').open,false);
  }
  assert.equal(h.requests.length,0);
});

test('Failed planner fold saves restore the last display, while detached nodes and unrelated toggle events cannot write preferences',()=>{
  for(const savedOpen of [false,true])for(const id of ['long-term-plans','restriction-periods']){
    const h=harness(0,{hash:'#planner',savedState:{...fixture(0),plannerSections:{plans:savedOpen,restrictions:savedOpen}}});
    const before=h.read(),detached=h.elements.get('#'+id);h.run('render()');
    let writes=0;const save=h.storage.setItem;h.storage.setItem=(...args)=>{writes++;save(...args);};
    detached.open=!savedOpen;h.events['#app:toggle:capture']({target:detached});
    for(const target of [{id,tagName:'DIV',open:!savedOpen},{id:'toString',tagName:'DETAILS',open:true},{id:'unknown',tagName:'DETAILS',open:true},null])h.events['#app:toggle:capture']({target});
    assert.equal(writes,0);assert.deepEqual(h.read(),before);
    h.storage.setItem=()=>{throw Error('full');};h.fold(id,!savedOpen);
    assert.equal(h.elements.get('#'+id).open,savedOpen);assert.deepEqual(h.read(),before);assert.match(h.elements.get('#toast').innerHTML,/저장하지 못했습니다/);
    assert.equal(h.relaunch('#planner').elements.get('#'+id).open,savedOpen);assert.equal(h.requests.length,0);
  }
});

test('Planner screen editing and demo previews preserve real folds through hide, restore, reorder and save',()=>{
  const h=harness(2,{hash:'#planner'});h.fold('long-term-plans',true);h.fold('restriction-periods',true);const before=h.read();
  h.click('layout-request');h.click('layout-begin',{layoutPage:'planner'});h.fold('long-term-plans',false);h.fold('restriction-periods',false);
  assert.deepEqual(h.read(),before);h.click('layout-hide',{id:'plans'});h.click('layout-show',{id:'plans'});h.click('layout-down',{id:'restrictions'});h.click('layout-save');
  assert.equal(h.elements.get('#long-term-plans').open,true);assert.equal(h.elements.get('#restriction-periods').open,true);assert.deepEqual(h.read().plannerSections,before.plannerSections);
  const restarted=h.relaunch('#planner');assert.equal(restarted.elements.get('#long-term-plans').open,true);assert.equal(restarted.elements.get('#restriction-periods').open,true);
  const saved=h.read();h.click('demo');h.click('planner');h.fold('long-term-plans',false);h.fold('restriction-periods',false);assert.deepEqual(h.read(),saved);
  h.click('demo');h.click('planner');assert.equal(h.elements.get('#long-term-plans').open,true);assert.equal(h.elements.get('#restriction-periods').open,true);
  h.click('delete-record',{id:'record-0'});h.click('confirm-event-change');assert.equal(h.run('typeof undoAction'),'function');h.fold('long-term-plans',false);assert.equal(h.run('undoAction'),null);
  assert.equal(h.read().records.length,1);assert.equal(h.read().plannerSections.plans,false);assert.equal(h.requests.length,0);
});

test('Planner folds are encrypted in backups, restored without stale state, and retained when restoring a v4.0.4 backup',async()=>{
  const h=harness(2,{hash:'#planner'});h.fold('long-term-plans',true);h.fold('restriction-periods',true);const before=h.read();
  h.click('export-backup');await h.password('planner-fold-backup');
  const raw=await backupCrypto.decryptBackup(JSON.parse(h.exports.at(-1).text),'planner-fold-backup');assert.deepEqual(JSON.parse(raw),before);
  h.fold('long-term-plans',false);h.fold('restriction-periods',false);
  h.run(`confirmBackupRestore(validateState(${raw}))`);h.elements.get('#confirm-restore').onclick();
  assert.deepEqual(h.read(),before);assert.equal(h.elements.get('#long-term-plans').open,true);assert.equal(h.elements.get('#restriction-periods').open,true);
  const older={...before};delete older.plannerSections;older.dashboardSections={recent:false};h.run(`confirmBackupRestore(validateState(${JSON.stringify(older)}))`);h.elements.get('#confirm-restore').onclick();
  assert.deepEqual(h.read().plannerSections,before.plannerSections);assert.deepEqual(h.read().dashboardSections,{recent:false});
  const restarted=h.relaunch('#planner');assert.equal(restarted.elements.get('#long-term-plans').open,true);assert.equal(restarted.elements.get('#restriction-periods').open,true);assert.equal(h.requests.length+restarted.requests.length,0);
});

test('Planner folds restore on the selected start page and stay independent from dashboard fold preferences',()=>{
  for(const startPage of ['planner','last']){
    const h=harness(0,{hash:'#planner',savedState:{...fixture(0),startPage,lastPage:'planner',dashboardSections:{next:false,recent:false}}});
    h.fold('long-term-plans',true);h.fold('restriction-periods',true);
    const restarted=h.relaunch();assert.match(restarted.html(),/id="long-term-plans"/);assert.equal(restarted.elements.get('#long-term-plans').open,true);assert.equal(restarted.elements.get('#restriction-periods').open,true);
    restarted.click('dashboard');assert.equal(restarted.elements.get('#dashboard-next').open,false);assert.equal(restarted.elements.get('#dashboard-recent').open,false);restarted.fold('recent',true);
    restarted.click('planner');restarted.sort('plans','newest');restarted.sort('restrictions','oldest');assert.equal(restarted.elements.get('#long-term-plans').open,true);assert.equal(restarted.elements.get('#restriction-periods').open,true);
    assert.deepEqual(restarted.read().plannerSections,{plans:true,restrictions:true});assert.equal(h.requests.length+restarted.requests.length,0);
  }
});

test('Restriction archive link belongs to the collapsible body for zero or many rows and archive operations preserve the expanded state',()=>{
  for(const count of [0,2]){
    const restrictions=Array.from({length:count},(_,i)=>({id:'past-'+i,start:`2024-10-0${i+1}`,end:`2024-10-0${i+1}`,reason:'과거 기록'}));
    const h=harness(201,{savedState:{...fixture(201),restrictions},hash:'#planner'}),before=h.read();
    assert.equal(h.elements.get('#restriction-periods').open,false);
    const content=h.html().match(/<details id="restriction-periods"[^>]*>([\s\S]*?)<\/details>/)?.[1];
    assert.ok(content);assert.ok(content.indexOf('data-action="restriction-archive"')>content.indexOf('</summary>'));
    assert.equal((content.match(/data-action="restriction-archive"/g)||[]).length,1);
    h.fold('restriction-periods',true);h.click('restriction-archive');
    assert.match(h.elements.get('#dialog-content').innerHTML,new RegExp(`<span class="badge">${count}건</span>`));
    h.click('close-dialog');h.run('render()');assert.equal(h.elements.get('#restriction-periods').open,true);
    h.fold('restriction-periods',false);h.run('render()');assert.equal(h.elements.get('#restriction-periods').open,false);
    const stored=h.read();assert.deepEqual(stored.plannerSections,{restrictions:false});delete stored.plannerSections;assert.deepEqual(stored,before);assert.equal(h.requests.length,0);
  }
});

test('Upcoming dashboard plans exclude overdue dates, retain today, and roll forward without deleting historical plans',()=>{
  const plans=['2026-10-01','2026-10-02','2026-10-03','2026-10-18','2026-10-25','2026-11-06','2026-12-04'].map((date,index)=>({id:'upcoming-'+index,date,type:'plasma'}));
  const h=harness(201,{savedState:{...fixture(201),plans},hash:'#dashboard'}),before=h.read();
  const dates=()=>{const content=h.html().match(/<details id="dashboard-upcoming"[^>]*>([\s\S]*?)<\/details>/)?.[1];return [...content.matchAll(/class="date">([^<]+)<p>/g)].map(match=>match[1]);};
  assert.deepEqual(dates(),['2026. 10. 18. 일요일','2026. 10. 25. 일요일','2026. 11. 6. 금요일']);
  h.setToday('2026-10-19');assert.deepEqual(dates(),['2026. 10. 25. 일요일','2026. 11. 6. 금요일','2026. 12. 4. 금요일']);
  h.click('planner');for(let i=0;i<4;i++)assert.match(h.html(),new RegExp(`data-plan-id="upcoming-${i}"`));
  h.setToday('2027-01-01');h.click('dashboard');assert.deepEqual(dates(),[]);assert.match(h.html(),/다음 헌혈을 미리 그려보세요/);
  assert.deepEqual(h.read(),before);assert.equal(h.requests.length,0);
});

test('A slow older backup read cannot replace the newer selected backup or reopen over a manual editor',async()=>{
  const h=harness(201),before=h.read();
  const first=h.run('let completeSlowRead;restoreBackup({size:100,text:()=>new Promise(resolve=>completeSlowRead=resolve)})');
  await h.run('restoreBackup({size:100,text:async()=>JSON.stringify({...state,records:state.records.slice(0,2)})})');
  assert.match(h.elements.get('#dialog-content').innerHTML,/완료 기록 <strong>2건<\/strong>/);
  h.run('completeSlowRead(JSON.stringify({...state,records:state.records.slice(0,1)}))');await first;
  assert.match(h.elements.get('#dialog-content').innerHTML,/완료 기록 <strong>2건<\/strong>/);
  h.click('close-dialog');
  const second=h.run('let completeEditorRead;restoreBackup({size:100,text:()=>new Promise(resolve=>completeEditorRead=resolve)})');
  h.click('add-record');const editor=h.elements.get('#dialog-content').innerHTML;
  h.run('completeEditorRead(JSON.stringify({...state,records:state.records.slice(0,1)}))');await second;
  assert.equal(h.elements.get('#dialog-content').innerHTML,editor);assert.deepEqual(h.read(),before);assert.equal(h.requests.length,0);
});

test('Reused next-date results match uncached calculations after in-place edits, undo, rules, deferrals and midnight',()=>{
  const initial={...fixture(0),records:[{id:'whole',date:'2026-08-01',type:'whole'},{id:'mixed',date:'2026-10-08',type:'mixed'}],plans:[{id:'future',date:'2026-12-10',type:'plasma'}],restrictions:[{id:'pause',start:'2026-10-20',end:'2026-10-22',reason:'복용'}]};
  const h=harness(0,{savedState:initial,hash:'#records'});
  h.run('let dateSearches=0;const uncachedEarliest=earliestWithoutPlans;earliestWithoutPlans=(...args)=>{dateSearches++;return uncachedEarliest(...args);};');
  const assertCurrent=()=>{
    const current=JSON.parse(h.run('JSON.stringify(state)')),date=h.run('today()');
    const actual=JSON.parse(h.run('JSON.stringify(nextDonationDates(today()))'));
    assert.deepEqual(actual,Object.keys(engine.TYPES).map(type=>({type,date:engine.earliest(type,date,current.records,[],current.rules,1098,current.restrictions)})));
  };
  h.click('dashboard');assert.equal(h.run('dateSearches'),1);assertCurrent();
  for(let i=0;i<3;i++){h.run('render()');h.click('records');h.click('dashboard');}
  h.click('settings');h.theme('pastel');h.click('dashboard');assertCurrent();assert.equal(h.run('dateSearches'),1);
  h.run("change(()=>{state.plans[0].date='2026-12-20';},'plan changed')");assertCurrent();assert.equal(h.run('dateSearches'),1);
  h.run("change(()=>{state.records[0].type='plasma';},'record changed')");assertCurrent();assert.equal(h.run('dateSearches'),2);
  h.run('undoAction()');assertCurrent();assert.equal(h.run('dateSearches'),3);
  h.run("change(()=>{state.rules.waits.mixed=30;},'rules changed')");assertCurrent();assert.equal(h.run('dateSearches'),4);
  h.run("change(()=>{state.restrictions[0].end='2026-12-15';},'restriction changed')");assertCurrent();assert.equal(h.run('dateSearches'),5);
  const saved=h.read();h.setToday('2026-10-19');assertCurrent();assert.equal(h.run('dateSearches'),6);assert.deepEqual(h.read(),saved);
  h.run("change(()=>{state.records=[];},'empty')");assert.equal(h.run('nextDatesCache'),null);assert.equal(h.run('dateSearches'),6);
  assert.equal(h.requests.length,0);assert.equal(h.read().plans[0].date,'2026-12-20');
});

test('Replacing a backup password dialog cancels its pending export; stale file failures after navigation stay silent',async()=>{
  const h=harness(201),before=h.read();h.run('exportBackup()');
  const encryption=h.password('valid-test-password');h.click('add-record');const editor=h.elements.get('#dialog-content').innerHTML;
  await encryption;assert.equal(h.elements.get('#dialog-content').innerHTML,editor);assert.equal(h.exports.length,0);
  h.click('close-dialog');
  const read=h.run('let rejectOldFile;restoreBackup({size:100,text:()=>new Promise((resolve,reject)=>rejectOldFile=reject)})');
  h.click('settings');const notification=h.elements.get('#toast').innerHTML;
  h.run("rejectOldFile(Error('stale file failure'))");await read;
  assert.equal(h.elements.get('#toast').innerHTML,notification);assert.equal(h.elements.get('#dialog').open,false);
  const hashRead=h.run('let completeHashRead;restoreBackup({size:100,text:()=>new Promise(resolve=>completeHashRead=resolve)})');
  h.run("location.hash='#planner'");h.events['window:hashchange']();
  h.run('completeHashRead(JSON.stringify({...state,records:[]}))');await hashRead;
  assert.equal(h.elements.get('#dialog').open,false);assert.equal(h.run('page'),'planner');assert.deepEqual(h.read(),before);assert.equal(h.requests.length,0);
});

test('The native date field belongs to the month header and only valid dates move the calendar',()=>{
  const h=harness(2,{hash:'#planner'}),before=h.read(),selected=h.run('selected');
  assert.doesNotMatch(h.html(),/sim-date|다른 날짜로 바로 이동|calendar-picker-mode/);
  assert.match(h.html(),/<h2 class="calendar-period">[^]*?<input type="date" id="planner-date"[^>]*min="1900-01-01" max="2199-12-31"/);
  const choose=value=>{
    const input={id:'planner-date',value,dataset:{}};
    h.events['#app:change']({target:input});
    return input.value;
  };
  for(const date of ['1899-12-31','2200-01-01','2026-02-30','']){
    assert.equal(choose(date),selected);
    assert.equal(h.run('selected'),selected);
    assert.equal(h.run('calendarAnchor'),selected);
  }
  for(const date of ['1900-01-01','2199-12-31','2028-02-29','2026-11-13']){
    assert.equal(choose(date),date);
    assert.equal(h.run('selected'),date);
    assert.match(h.html(),new RegExp(`data-calendar-date="${date}"`));
    assert.ok(!h.elements.get('#dialog').open);
  }
  h.click('month-today');assert.equal(h.run('calendarAnchor'),'2026-10-18');
  assert.deepEqual(h.read(),before);assert.equal(h.requests.length,0);
});

test('The same backup can be selected again after cancel or a read failure, without applying it before confirmation',async()=>{
  const h=harness(3,{hash:'#settings'}),before=h.read(),backup=fixture(1);
  const input={id:'backup-file',value:'',files:[],dataset:{}};
  let fail=false,reads=0;
  const file={size:1000,text:async()=>{reads++;if(fail)throw Error('file unavailable');return JSON.stringify(backup);}};
  // File inputs dispatch change only when their selected file list changes.
  const select=async()=>{
    const path='C:\\fakepath\\backup.json';
    if(input.value!==path){input.value=path;input.files=[file];h.events['#app:change']({target:input});}
    await new Promise(resolve=>setImmediate(resolve));
  };
  await select();assert.equal(h.elements.get('#dialog').open,true);assert.deepEqual(h.read(),before);
  h.click('close-dialog');await select();
  assert.equal(h.elements.get('#dialog').open,true,'Selecting the same cancelled file reopens the confirmation');
  assert.equal(reads,2);assert.deepEqual(h.read(),before);
  h.click('close-dialog');fail=true;await select();assert.equal(h.elements.get('#dialog').open,false);
  assert.match(h.elements.get('#toast').innerHTML,/복원하지 못했습니다/);assert.deepEqual(h.read(),before);
  fail=false;await select();assert.equal(h.elements.get('#dialog').open,true);assert.equal(reads,4);
  h.elements.get('#confirm-restore').onclick();assert.deepEqual(h.read().records,backup.records);
  assert.equal(h.requests.length,0);
});

const statisticsHTML=h=>h.elements.get('#dialog-content').innerHTML;
const statisticsTotals=h=>Object.fromEntries(['count','hours'].map(key=>[key,Number(statisticsHTML(h).match(new RegExp(`data-stat-total="${key}">([\\d,]+)`))[1].replaceAll(',',''))]));
const changeStatisticsYear=(h,value)=>h.events['#dialog:change']({target:{id:'record-statistics-year',value,dataset:{}}});
const statisticsFixture=()=>({...fixture(0),records:[['2009-12-31','whole'],['2010-06-30','plasma'],['2010-07-01','mixed'],['2024-02-29','platelet'],['2026-01-01','whole'],['2026-02-01','plasma'],['2026-02-03','platelet'],['2026-10-18','mixed']].map(([date,type],i)=>({id:'statistics-'+i,date,type})),plans:[{id:'earlier-plan',date:'2026-01-02',type:'whole'},{id:'future-plan',date:'2026-12-01',type:'mixed'}]});

test('Yearly records retain year selection and monthly navigation in all themes without counting plans',()=>{
  for(const theme of ['blood','pastel','initial']){
    const h=harness(0,{savedState:{...statisticsFixture(),theme}}),before=h.read();
    assert.ok(h.html().indexOf('data-action="record-statistics"')>h.html().indexOf('data-count-type="mixed"'));
    h.click('record-statistics');assert.equal(h.elements.get('#dialog').open,true);assert.deepEqual(statisticsTotals(h),{count:4,hours:16});
    let popup=statisticsHTML(h);assert.doesNotMatch(popup,/statistics-tabs|role="tab|record-statistics-tab/);assert.ok(popup.indexOf('data-action="record-statistics-details"')>popup.indexOf('id="record-statistics-year"'));assert.match(popup,/id="record-statistics-details"[^>]*>상세보기<\/button>/);assert.match(popup,/value="2026" selected/);
    for(const type of ['whole','plasma','platelet','mixed'])assert.match(popup,new RegExp(`data-count-type="${type}"><strong>1</strong>회`));
    h.click('record-statistics-details');popup=statisticsHTML(h);assert.match(popup,/id="record-statistics-title"[^>]*>월별 기록<\/h2>/);assert.match(popup,/data-action="record-statistics-summary"/);assert.doesNotMatch(popup,/statistics-tabs|role="tab/);assert.equal((popup.match(/data-stat-month=/g)||[]).length,12);
    const feb=popup.match(/<tr data-stat-month="2"[^]*?<\/tr>/)[0];assert.match(feb,/data-stat-count="plasma">1</);assert.match(feb,/data-stat-count="platelet">1</);assert.match(feb,/data-stat-count="total">2</);assert.match(feb,/data-stat-hours>8</);
    const dec=popup.match(/<tr data-stat-month="12"[^]*?<\/tr>/)[0];assert.match(dec,/data-stat-count="total">0</);assert.match(dec,/data-stat-hours>0</);
    assert.deepEqual(statisticsTotals(h),{count:4,hours:16});assert.deepEqual(h.read(),before);assert.equal(h.requests.length,0);
  }
});

test('Year selection survives details/summary navigation; empty years and pre-recognition history show correct zero volunteer hours',()=>{
  const h=harness(0,{savedState:statisticsFixture()}),before=h.read();h.click('record-statistics');
  changeStatisticsYear(h,'2010');assert.deepEqual(statisticsTotals(h),{count:2,hours:4});h.click('record-statistics-details');
  assert.match(statisticsHTML(h),/value="2010" selected/);assert.match(statisticsHTML(h).match(/<tr data-stat-month="6"[^]*?<\/tr>/)[0],/data-stat-hours>0</);assert.match(statisticsHTML(h).match(/<tr data-stat-month="7"[^]*?<\/tr>/)[0],/data-stat-hours>4</);
  changeStatisticsYear(h,'2009');h.click('record-statistics-summary');assert.deepEqual(statisticsTotals(h),{count:1,hours:0});
  changeStatisticsYear(h,'2025');assert.deepEqual(statisticsTotals(h),{count:0,hours:0});assert.match(statisticsHTML(h),/2025년에 등록된 헌혈 기록이 없습니다/);
  h.click('record-statistics-details');assert.equal((statisticsHTML(h).match(/data-stat-month=/g)||[]).length,12);
  for(const invalid of ['<script>','2027','1900','2026.0','']){const previous=statisticsHTML(h);changeStatisticsYear(h,invalid);assert.equal(statisticsHTML(h),previous);}
  assert.deepEqual(h.read(),before);assert.equal(h.requests.length,0);
});

test('Statistics ignore list filters/pages, reconcile with existing volunteer totals, and do not persist derived values',()=>{
  const rows=Array.from({length:3000},(_,i)=>({id:'max-stats-'+i,date:engine.addDays('2026-10-18',-i),type:['whole','plasma','platelet','mixed'][i%4]}));
  const h=harness(0,{savedState:{...fixture(0),records:rows}}),before=h.read();h.change('record-page','5');h.change('record-filter','plasma');h.click('record-statistics');
  const expected=rows.filter(row=>row.date.startsWith('2026-')).length;
  assert.deepEqual(statisticsTotals(h),{count:expected,hours:expected*4});assert.equal(volunteerHours(h).year,expected*4);
  h.click('record-statistics-details');assert.match(statisticsHTML(h),/2026년 월별 기록/);assert.deepEqual(h.read(),before);
  h.click('close-dialog');h.click('records-next');h.click('record-statistics');assert.deepEqual(statisticsTotals(h),{count:expected,hours:expected*4});assert.equal(h.requests.length,0);
});

test('Statistics handle back, reopening, other dialogs, midnight and details/summary navigation without stale modal state',()=>{
  const h=harness(0,{savedState:statisticsFixture(),date:'2026-12-31'}),before=h.read();h.click('record-statistics');changeStatisticsYear(h,'2024');h.click('record-statistics-details');
  h.setToday('2027-01-01');assert.match(statisticsHTML(h),/value="2027"/);assert.match(statisticsHTML(h),/value="2024" selected/);assert.deepEqual(statisticsTotals(h),{count:1,hours:4});
  h.click('record-statistics-summary');assert.equal(h.run('recordStatistics.mode'),'year');assert.match(statisticsHTML(h),/value="2024" selected/);h.click('record-statistics-details');assert.equal(h.run('recordStatistics.mode'),'month');
  assert.equal(h.window.bloodNoteHandleBack(),true);assert.equal(h.elements.get('#dialog').open,false);assert.equal(h.run('recordStatistics'),null);
  h.click('record-statistics');assert.deepEqual(statisticsTotals(h),{count:0,hours:0});assert.equal(h.run('recordStatistics.mode'),'year');
  h.click('open-licenses');const other=statisticsHTML(h);h.click('record-statistics-details');changeStatisticsYear(h,'2024');assert.equal(statisticsHTML(h),other);assert.equal(h.run('recordStatistics'),null);
  assert.deepEqual(h.read(),before);assert.equal(h.requests.length,0);
});

test('Statistics follow record edits, delete/undo and restored history without retaining stale aggregates',()=>{
  const h=harness(0,{savedState:statisticsFixture()}),before=h.read();h.click('record-statistics');assert.deepEqual(statisticsTotals(h),{count:4,hours:16});h.click('close-dialog');
  h.click('delete-record',{id:'statistics-7'});h.click('confirm-event-change');h.click('record-statistics');assert.deepEqual(statisticsTotals(h),{count:3,hours:12});h.run('undoAction()');assert.deepEqual(statisticsTotals(h),{count:4,hours:16});h.click('close-dialog');
  h.click('edit-record',{id:'statistics-7'});const form=h.elements.get('#event-form');form.elements.date.value='2025-12-31';form.elements.type.value='whole';h.events['#event-form:submit']({preventDefault(){}});h.click('confirm-event-change');
  h.click('record-statistics');assert.deepEqual(statisticsTotals(h),{count:3,hours:12});changeStatisticsYear(h,'2025');assert.deepEqual(statisticsTotals(h),{count:1,hours:4});h.click('close-dialog');
  h.run(`confirmBackupRestore(validateState(${JSON.stringify(before)}))`);h.elements.get('#confirm-restore').onclick();h.click('records');h.click('record-statistics');assert.deepEqual(statisticsTotals(h),{count:4,hours:16});
  const restarted=h.relaunch('#records');restarted.click('record-statistics');assert.deepEqual(statisticsTotals(restarted),{count:4,hours:16});assert.deepEqual(restarted.read(),before);assert.equal(h.requests.length+restarted.requests.length,0);
});

test('The statistics entry follows its counts widget visibility and demo statistics never change saved history',()=>{
  const h=harness(0,{savedState:statisticsFixture()}),before=h.read();h.click('layout-request');h.click('layout-begin',{layoutPage:'records'});h.click('record-statistics');assert.equal(h.elements.get('#dialog').open,false);
  h.click('layout-hide',{id:'counts'});h.click('layout-save');assert.doesNotMatch(h.html(),/data-action="record-statistics"/);
  h.click('layout-request');h.click('layout-begin',{layoutPage:'records'});h.click('layout-show',{id:'counts'});h.click('layout-save');assert.match(h.html(),/data-action="record-statistics"/);
  const saved=h.read();h.click('demo');h.click('records');h.click('record-statistics');assert.deepEqual(statisticsTotals(h),{count:5,hours:20});assert.deepEqual(h.read(),saved);h.click('close-dialog');h.click('demo');h.click('records');h.click('record-statistics');assert.deepEqual(statisticsTotals(h),{count:4,hours:16});assert.deepEqual(h.read().records,before.records);assert.equal(h.requests.length,0);
});

test('Donation guides render last in settings and open only the exact five links via user consent',()=>{
  const h=harness(2),calls=[],opens=[],before=h.read();
  h.window.BloodNoteAndroid.openLink=url=>calls.push(url);
  h.window.open=(...args)=>opens.push(args);
  for(const page of ['dashboard','planner','records']){h.click(page);assert.doesNotMatch(h.html(),/id="certificate-donation-guide"/);}
  h.click('settings');
  const card=h.html().match(/<section[^>]*id="certificate-donation-guide"[^>]*>([\s\S]*?)<\/section>\s*$/)?.[1];
  assert.ok(card,'the donation guide must be the last settings card');
  assert.ok(card.includes("사용하지 않은 헌혈증서를 기부하면 수혈이 필요한 환자의 비용 부담을 덜어줄 수 있습니다."));assert.ok(card.includes("※ 우편비는 별도입니다. 보내기 전에 각 기부처의 접수 안내를 확인해 주세요."));
  const guides=[...card.matchAll(/<a href="([^"]+)" target="_blank" rel="noopener noreferrer">([^<]+)<\/a>/g)]
    .map(([,href,name])=>[name,href.replaceAll('&amp;','&')]);
  assert.deepEqual(guides, [["한국소아암재단", "https://www.soaam.net/donate-blood-certificate"], ["한국백혈병어린이재단", "https://www.kclf.org/donate/participate/view/45784"], ["대한민국사회공헌재단(어머나운동)", "https://www.kwith.org/sub/02-givehair/3.php"], ["한국조혈모세포은행협회", "https://kmdp.or.kr/bulletin/notice.php?BoardMode=view&CURRENT_PAGE=1&UID=2356&UUID=ed09560efd84b89ebc6238399961860fb82b106731849e779ffc032cc0b14338"], ["한국백혈병소아암협회", "https://childhoodcancer.or.kr/donation-card"]]);
  assert.deepEqual(calls,[]);assert.deepEqual(opens,[]);assert.equal(h.requests.length,0);
  for(const [,href] of guides){
    let intercepted=false;
    h.events['document:click:capture']({target:{closest:()=>({href})},preventDefault(){intercepted=true;}});
    assert.equal(intercepted,true);
  }
  assert.deepEqual(calls,guides.map(([,href])=>href));
  assert.deepEqual(opens,[]);assert.equal(h.requests.length,0);assert.deepEqual(h.read(),before);
});
