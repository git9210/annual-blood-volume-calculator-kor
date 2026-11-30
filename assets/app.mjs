import {TYPES,DEFAULT_RULES,clone,validDate,today,addDays,shiftYear,weekday,stats,usedInWindow,amount,assess,simulate,simulateChoices,createSimulationCache,earliestWithoutPlans,releaseDate,inspectPlan,parseLines,migrateLegacyTypes,availabilityForDate,activeRestrictions,validateRestrictions,normalizeRestrictionReason,daysBetween,RESTRICTION_MAX_DAYS,donationHistorySummary} from './engine.mjs';
import {calendarWindow,calendarPartRange,calendarPartValue,calendarWithParts} from './calendar-view.mjs';
import {createHolidayStore} from './holidays.mjs';
import {reviewCertificate,mergeCertificate} from './certificate-import.mjs';
import {createProtectedStorage} from './secure-storage.mjs';
import {encryptBackup,decryptBackup,isEncryptedBackup} from './backup-crypto.mjs';
import {HOLIDAY_DATA_LICENSE} from './licenses.mjs';
import {LAYOUT_WIDGETS,layoutOrder,validateScreenLayouts,hiddenWidgetIds,validateScreenHidden,shiftLayout,insertLayoutBefore,layoutSpans} from './screen-layout.mjs';
import {installLayoutDrag} from './layout-drag.mjs';

const ONBOARDING_KEY='blood-note-onboarding-v1';
const CERTIFICATE_PRIVACY_NOTICE=`<section class="certificate-privacy-notice"><h3>증명서 개인정보 안내</h3><p class="settings-note">제작자는 증명서의 개인정보를 수집하지 않습니다. 저장하는 헌혈 정보는 날짜와 종류이며, 횟수는 등록된 기록 수로 계산합니다. 주소·성명·헌혈 장소(기관)·생년월일·주민등록번호 등 신원정보는 별도 항목으로 추출·저장하거나 외부로 전송하지 않습니다.</p><p class="settings-note">PDF를 읽는 동안 원문은 기기 메모리에서 일시 처리됩니다. 증서번호와 쪽 번호·전체 건수는 중복·누락 확인에만 사용하고 완료 기록에 저장하지 않습니다. 원본 PDF의 복사본을 만들지 않으며, PDF 암호가 생년월일이더라도 이번 파일 열기에만 사용하고 별도로 보관하거나 외부로 전송하지 않습니다.</p></section>`;
const KEY='blood-note-v1', $=s=>document.querySelector(s), app=$('#app'), dialog=$('#dialog');
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>crypto.randomUUID();
const APP_PAGES=['dashboard','planner','records','settings'];
const START_PAGES={dashboard:'한눈에 보기',planner:'일정 시뮬레이터',records:'헌혈 기록',last:'마지막 화면'};
const THEMES={blood:{label:'Blood Donation',description:'따뜻한 레드'},pastel:{label:'Soft Pastel',description:'라벤더 · 살구 · 민트'},initial:{label:'Initial',description:'기존 그린 테마'}};
const THEME_ICONS={blood:'brand-blood.webp',pastel:'brand-pastel.webp',initial:'brand-initial.webp'};
const validTheme=value=>typeof value==='string'&&Object.hasOwn(THEMES,value);
const themeOf=data=>validTheme(data?.theme)?data.theme:'blood';
const QUALIFICATION_URL='https://emi.bloodinfo.net/emi4.do?lang=ko';
const VMS_URL='https://www.vms.or.kr/auth/blood.do';
const VMS_LINK_NOTICE='표시된 봉사시간은 등록한 헌혈 완료 기록을 기준으로 계산한 값이며, VMS의 실제 인정·연계 내역과 다를 수 있습니다. 로그인·본인확인·헌혈실적 연계는 VMS에서 직접 진행해 주세요. 이 링크를 눌러도 실적이 자동으로 연계되지 않습니다.';
const DONATION_SERVICES={browser:{label:'인터넷 브라우저',description:'기본 브라우저로 대한적십자사 혈액관리본부를 엽니다.'},redconnect:{label:'레드커넥트',description:'설치된 레드커넥트 앱의 시작 화면을 엽니다.'}};
const validDonationService=value=>typeof value==='string'&&Object.hasOwn(DONATION_SERVICES,value);
const donationServiceOf=data=>validDonationService(data?.donationService)?data.donationService:'redconnect';
const startPageChoiceOf=data=>Object.hasOwn(START_PAGES,data?.startPage)?data.startPage:'dashboard';
const startPageOf=data=>startPageChoiceOf(data)==='last'?(APP_PAGES.includes(data?.lastPage)?data.lastPage:'dashboard'):startPageChoiceOf(data);
const DONATION_MILESTONES=[
  {id:'silver',total:30,label:'은장'},
  {id:'gold',total:50,label:'금장'},
  {id:'honor',total:100,label:'명예장'},
  {id:'grand',total:200,label:'명예대장'},
  {id:'highest',total:300,label:'최고명예대장'},
  {id:'house',total:400,whole:100,label:'헌혈의 집 배지'}
];
const milestoneById=id=>DONATION_MILESTONES.find(badge=>badge.id===id);
const MILESTONE_HIDDEN='none';
const DISPLAY_OPTIONS={
  balanceHighlight:{label:'잔여량 구간별 표시',description:'잔여량에 따라 카드 색과 계산량 충족 설명을 표시합니다.'},
  donorDay:{label:'헌혈 기념일 표시',description:'달력·날짜 팝업·상단 날짜에 매월 13일 헌혈의 날과 6월 14일 세계 헌혈자의 날을 표시합니다. 평일 배경색은 바꾸지 않습니다.'},
  recordHighlight:{label:'헌혈 완료일 강조',description:'달력의 완료 날짜를 테마에 맞는 배경과 ✓로 표시합니다.'}
};
const displayEnabled=(key,data=demoMode?realState:state)=>data.displayOptions?.[key]!==false;
const LIST_SORT_DEFAULTS={plans:'oldest',restrictions:'newest',archivedRestrictions:'newest'};
const DASHBOARD_SECTION_IDS=['next','upcoming','releases','recent'];
const PLANNER_SECTION_IDS=['plans','restrictions'];
const SECTION_SETTINGS=Object.fromEntries([
  ...DASHBOARD_SECTION_IDS.map(key=>[`dashboard-${key}`,{field:'dashboardSections',key,defaultOpen:true}]),
  ['long-term-plans',{field:'plannerSections',key:'plans',defaultOpen:false}],
  ['restriction-periods',{field:'plannerSections',key:'restrictions',defaultOpen:false}]
]);
const validSort=value=>value==='oldest'||value==='newest';
const listSortOf=(key,data=demoMode?realState:state)=>validSort(data?.listSort?.[key])?data.listSort[key]:LIST_SORT_DEFAULTS[key];
const fresh=()=>({version:1,rules:clone(DEFAULT_RULES),records:[],plans:[],complete:false,appliedImports:[]});
const validAnchorDate=date=>validDate(date)&&date>='1900-01-01'&&date<='2199-12-31';
const anchorModes=['last','today','custom'];
const fmt=(s,year=false)=>{if(!s)return '—';const [y,m,d]=s.split('-');return `${year?y+'. ':''}${Number(m)}. ${Number(d)}.`;};
const full=s=>s?`${fmt(s,true)} ${'일월화수목금토'[weekday(s)]}요일`:'—';
const num=n=>Number(n).toLocaleString('ko-KR');
let storageFailed=false;
function validateState(raw){
  raw=migrateLegacyTypes(raw);
  if(!raw||raw.version!==1||!Array.isArray(raw.records)||!Array.isArray(raw.plans))throw Error('헌혈 계산기 백업 형식이 아닙니다.');
  if(raw.records.length+raw.plans.length>3000)throw Error('헌혈 기록과 계획은 합계 3,000건까지 저장할 수 있습니다.');
  const r=raw.rules;if(!r||!r.volumes||!r.waits)throw Error('계산 기준을 찾을 수 없습니다.');
  for(const [key,max] of [['cap',100000],['wholeLimit',1000],['componentLimit',1000]])if(!Number.isInteger(r[key])||r[key]<1||r[key]>max)throw Error('계산 기준 숫자를 확인해 주세요.');
  const rules={cap:r.cap,wholeLimit:r.wholeLimit,componentLimit:r.componentLimit,boundary:r.boundary==='include'?'include':'exclude',volumes:{},waits:{}};
  for(const t of Object.keys(TYPES)){if(!Number.isInteger(r.volumes[t])||r.volumes[t]<1||r.volumes[t]>10000||!Number.isInteger(r.waits[t])||r.waits[t]<1||r.waits[t]>1000)throw Error('헌혈 종류별 계산 기준을 확인해 주세요.');rules.volumes[t]=r.volumes[t];rules.waits[t]=r.waits[t];}
  const seen=new Set(),dates=new Set(),currentDate=today();
  const clean=(rows,actual)=>rows.map(e=>{if(!e||!validDate(e.date)||e.date<'1900-01-01'||e.date>'2199-12-31'||typeof e.type!=='string'||!Object.hasOwn(TYPES,e.type)||(actual&&e.date>currentDate))throw Error('유효하지 않은 날짜 또는 종류가 있습니다.');if(typeof e.id!=='string'||seen.has(e.id)||dates.has(e.date))throw Error('중복 날짜 또는 기록이 있습니다.');seen.add(e.id);dates.add(e.date);return {id:e.id,date:e.date,type:e.type};});
  const appliedImports=Array.isArray(raw.appliedImports)?[...new Set(raw.appliedImports.filter(id=>typeof id==='string'&&id.length<=150))]:[];
  const result={version:1,rules,records:clean(raw.records,true),plans:clean(raw.plans,false),complete:raw.complete===true,appliedImports};
  if(raw.restrictions!==undefined)result.restrictions=validateRestrictions(raw.restrictions);
  const screenLayouts=validateScreenLayouts(raw.screenLayouts);
  if(Object.keys(screenLayouts).length)result.screenLayouts=screenLayouts;
  const screenHidden=validateScreenHidden(raw.screenHidden);
  if(Object.keys(screenHidden).length)result.screenHidden=screenHidden;
  if(Object.hasOwn(START_PAGES,raw.startPage))result.startPage=raw.startPage;
  if(APP_PAGES.includes(raw.lastPage))result.lastPage=raw.lastPage;
  if(raw.listSort&&typeof raw.listSort==='object'&&!Array.isArray(raw.listSort)){
    const sorts={};for(const key of Object.keys(LIST_SORT_DEFAULTS))if(validSort(raw.listSort[key]))sorts[key]=raw.listSort[key];
    if(Object.keys(sorts).length)result.listSort=sorts;
  }
  for(const [field,ids] of [['dashboardSections',DASHBOARD_SECTION_IDS],['plannerSections',PLANNER_SECTION_IDS]]){
    if(raw[field]&&typeof raw[field]==='object'&&!Array.isArray(raw[field])){
      const sections={};
      for(const id of ids)if(Object.hasOwn(raw[field],id)&&typeof raw[field][id]==='boolean')sections[id]=raw[field][id];
      if(Object.keys(sections).length)result[field]=sections;
    }
  }
  if(validTheme(raw.theme))result.theme=raw.theme;
  if(raw.milestoneBadge===MILESTONE_HIDDEN||milestoneById(raw.milestoneBadge))result.milestoneBadge=raw.milestoneBadge;
  if(validDonationService(raw.donationService))result.donationService=raw.donationService;
  if(raw.displayOptions&&typeof raw.displayOptions==='object'&&!Array.isArray(raw.displayOptions)){
    const options={};
    for(const key of Object.keys(DISPLAY_OPTIONS))if(typeof raw.displayOptions[key]==='boolean')options[key]=raw.displayOptions[key];
    if(Object.keys(options).length)result.displayOptions=options;
  }
  // Preserve legacy anchor metadata for backup compatibility; dashboard calculations always use today.
  const anchor=raw.calculationAnchor;
  if(anchor&&typeof anchor==='object'&&!Array.isArray(anchor))result.calculationAnchor={mode:anchorModes.includes(anchor.mode)?anchor.mode:'last',customDate:validAnchorDate(anchor.customDate)?anchor.customDate:today()};
  return result;
}
function storageNotice(message){storageFailed=true;$('#storage-warning').textContent=message;$('#storage-warning').hidden=false;}
let appStorage;
try{appStorage=createProtectedStorage({bridge:window.BloodNoteAndroid,legacyStorage:window.localStorage,validateRecords:raw=>validateState(JSON.parse(raw))});}
catch{
  appStorage={getItem:()=>null,setItem:()=>{throw Error('암호화 저장소를 사용할 수 없습니다.');}};
  storageNotice('암호화 저장소를 열지 못했습니다. 기존 데이터는 덮어쓰지 않았습니다. 앱을 다시 시작해 주세요.');
}
let state=fresh(),hadSavedState=false;
try{const raw=appStorage.getItem(KEY);hadSavedState=raw!==null;if(raw)state=validateState(JSON.parse(raw));}catch{storageNotice('저장된 기록을 읽지 못했습니다. 기존 저장 내용은 덮어쓰지 않습니다. 설정·백업에서 백업을 복원하거나 저장소를 확인해 주세요.');}
// A restored Activity keeps its current page; a fresh launch opens the saved start page.
let realState=null,demoMode=false,page=APP_PAGES.includes(location.hash.slice(1))?location.hash.slice(1):startPageOf(state);
let selected=today(),calendarMonth=today().slice(0,7),recordFilter='all';
const RECORDS_PER_PAGE=5;
let recordPageIndex=0,holidayConsentId=null;
let calendarAnchor=today(),dayPopup=null,restrictionEditor=null,recordStatistics=null,pendingRules=null,pendingEventChange=null;
let calendarPicker=null,calendarPickerMode='scroll',calendarPickerFrame=null;
let screenEditor=null,layoutDrag=null,layoutPrompt=null,restrictionArchiveOpen=false;
let milestoneDialogPage=null;
let backupTask=0,nextDatesCache=null;
const sectionIds=Object.keys(SECTION_SETTINGS);
const sectionOpen=new Map();
const restrictions=()=>state.restrictions||[];
const calendarView=()=> 'month';
function moveCalendar(date){calendarAnchor=date;calendarMonth=date.slice(0,7);}
let toastTimer,undoAction,holidayFitFrame;
let dayRefreshTimer,displayedDate=today();
const selectedPlanIds=new Set();
const holidays=createHolidayStore({storage:appStorage,onChange:updateHolidayUI});
const typeOptions=selected=>Object.entries(TYPES).map(([key,t])=>`<option value="${key}" ${key===selected?'selected':''}>${t.label}</option>`).join('');
const typeLabel=t=>`<span class="type-label"><i class="dot" style="background:var(--type-${t},${TYPES[t].color})"></i>${TYPES[t].label}</span>`;
function toast(message,undo){clearTimeout(toastTimer);undoAction=undo;$('#toast').innerHTML=escape(message)+(undo?'<button id="undo">되돌리기</button>':'');$('#toast').classList.add('visible');toastTimer=setTimeout(()=>{$('#toast').classList.remove('visible');undoAction=null;},2000);}
$('#toast').addEventListener('click',e=>{if(e.target.id==='undo'&&undoAction){const fn=undoAction;undoAction=null;fn();$('#toast').classList.remove('visible');}});
function persist(){
  if(demoMode)return true;
  if(storageFailed){toast('저장소를 열지 못해 변경 내용을 저장하지 않았습니다.');return false;}
  const next=startPageChoiceOf(state)==='last'?{...state,lastPage:page}:state;
  try{appStorage.setItem(KEY,JSON.stringify(next));state=next;$('#storage-warning').hidden=true;return true;}
  catch{$('#storage-warning').textContent='기기에 저장하지 못했습니다. 저장 공간을 확인한 뒤 다시 시도해 주세요.';$('#storage-warning').hidden=false;toast('저장하지 못했습니다. 기존 기록을 유지합니다.');return false;}
}
function sectionExpanded(id){const {field,key,defaultOpen}=SECTION_SETTINGS[id];return state[field]?.[key]??defaultOpen;}
function saveSection(section){
  // toggle does not bubble. Ignore detached nodes, demo cards and editor previews.
  if(section?.tagName!=='DETAILS'||!Object.hasOwn(SECTION_SETTINGS,section.id)||$('#'+section.id)!==section||demoMode||screenEditor)return;
  if(typeof section.open!=='boolean'||sectionExpanded(section.id)===section.open)return;
  const {field,key}=SECTION_SETTINGS[section.id];
  const before=state;
  state={...state,[field]:{...state[field],[key]:section.open}};
  if(!persist()){state=before;section.open=sectionExpanded(section.id);return;}
  undoAction=null;
}
function change(fn,message){
  const before=clone(state);
  try{fn();validateState(state);}
  catch(error){state=before;render();toast(error.message||'저장할 내용을 확인해 주세요.');return false;}
  if(!persist()){state=before;render();return false;}
  render();if(message)toast(message,()=>{const current=state;state=before;if(!persist())state=current;render();});return true;
}
function rememberPage(){if(!demoMode&&startPageChoiceOf(state)==='last'&&state.lastPage!==page)persist();}
function setPage(p){if(!APP_PAGES.includes(p))return;if(screenEditor){toast('상단의 저장 또는 취소로 화면 편집을 마쳐 주세요.');return;}if(page!==p)backupTask++;page=p;location.hash=p;rememberPage();render();window.scrollTo({top:0});}
window.bloodNoteHandleBack=()=>{
  if(dialog.open){dialog.close();return true;}
  if(screenEditor){cancelScreenEdit();return true;}
  const preference=demoMode?realState:state;
  if(startPageChoiceOf(preference)==='last')return false;
  const home=startPageOf(preference);
  if(page!==home){setPage(home);return true;}
  return false;
};
function saveStartPage(value){
  if(!Object.hasOwn(START_PAGES,value))return;
  if(demoMode){toast('예시 체험을 종료한 뒤 첫 화면을 설정해 주세요.');render();return;}
  if(value===state.startPage)return;
  const before=state;
  state={...state,startPage:value};
  if(!persist())state=before;
  else{
    // A pending record undo must not roll back a subsequently saved preference.
    undoAction=null;
    toast(`첫 화면을 ‘${START_PAGES[value]}’로 저장했습니다.`);
  }
  render();
  $('#start-page')?.focus({preventScroll:true});
}
function saveDisplayOption(key,enabled){
  if(!Object.hasOwn(DISPLAY_OPTIONS,key)||typeof enabled!=='boolean')return;
  if(demoMode){toast('예시 체험을 종료한 뒤 화면 표시를 설정해 주세요.');render();return;}
  if(displayEnabled(key)===enabled)return;
  const before=state;
  state={...state,displayOptions:{...state.displayOptions,[key]:enabled}};
  if(!persist())state=before;
  else toast(`${DISPLAY_OPTIONS[key].label}를 ${enabled?'켰습니다':'껐습니다'}.`);
  render();
  $('#display-'+key)?.focus({preventScroll:true});
}
function saveTheme(value){
  if(!validTheme(value)||themeOf(state)===value)return;
  if(demoMode){toast('예시 체험을 종료한 뒤 테마를 변경해 주세요.');render();return;}
  const before=state;
  state={...state,theme:value};
  if(!persist())state=before;
  else{undoAction=null;toast(`${THEMES[value].label} 테마를 적용했습니다.`);}
  render();
  $(`[data-theme-option][value="${themeOf(state)}"]`)?.focus({preventScroll:true});
}
function saveDonationService(value){
  if(!validDonationService(value)||donationServiceOf(state)===value)return;
  if(demoMode){toast('예시 체험을 종료한 뒤 실행 방식을 변경해 주세요.');render();return;}
  const before=state;
  state={...state,donationService:value};
  if(!persist())state=before;
  else{undoAction=null;toast(`${DONATION_SERVICES[value].label}로 열도록 저장했습니다.`);}
  render();
  $(`[data-donation-service][value="${donationServiceOf(state)}"]`)?.focus({preventScroll:true});
}
function donationServiceSettings(){
  const current=donationServiceOf(demoMode?realState:state);
  return `<section class="card donation-service-card"><div class="card-head"><div><h2 id="donation-service-title">헌혈증명서 발급 연결</h2><p>증명서를 발급받을 때 열 방식을 선택하세요.</p></div></div><div class="donation-service-options" role="radiogroup" aria-labelledby="donation-service-title">${Object.entries(DONATION_SERVICES).map(([value,option])=>`<label class="donation-service-option${value===current?' is-current':''}"><input type="radio" name="donation-service" data-donation-service value="${value}" ${value===current?'checked':''} ${demoMode?'disabled':''}><span><strong>${option.label}</strong><small>${option.description}</small></span></label>`).join('')}</div><p class="settings-note">접속할 때마다 인터넷 연결과 데이터 사용 안내를 확인합니다. 증명서 발급 메뉴는 열린 사이트나 앱에서 직접 선택해 주세요. 레드커넥트를 열 수 없으면 브라우저로 계속할지 묻습니다.</p></section>`;
}
function applyTheme(){
  const theme=themeOf(demoMode?realState:state);
  document.body?.setAttribute('data-theme',theme);
  $('meta[name="theme-color"]')?.setAttribute('content',{initial:'#184d44',blood:'#8e2742',pastel:'#f1c7c5'}[theme]);
  const icon=$('#brand-icon');
  if(icon&&icon.dataset.iconTheme!==theme){icon.src='./'+THEME_ICONS[theme];icon.dataset.iconTheme=theme;}
}
// Presentation only: the 39–430 mL scale never changes donation eligibility.
function bloodBalancePalette(remaining){
  const ratio=Math.max(0,Math.min(1,(Number.isFinite(remaining)?remaining-39:0)/391));
  const rgb=[255,240,238].map((channel,i)=>Math.round(channel+([177,37,66][i]-channel)*ratio));
  const luminance=rgb.reduce((sum,channel,i)=>{const value=channel/255;return sum+[.2126,.7152,.0722][i]*(value<=.04045?value/12.92:((value+.055)/1.055)**2.4);},0);
  const light=1.05/(luminance+.05)>=4.5;
  return {surface:`rgb(${rgb.join(',')})`,ink:light?'#ffffff':'#100006',light};
}
function balanceThemeStyle(remaining,enabled){
  if(themeOf(demoMode?realState:state)!=='blood'||!enabled)return '';
  const palette=bloodBalancePalette(remaining);
  return ` style="--balance-surface:${palette.surface};--balance-ink:${palette.ink};--balance-track:${palette.light?'#ffffff38':'#6c153b22'};--balance-rule:${palette.light?'#ffffff70':'#6c153b40'}"`;
}
function themeSettings(){
  const current=themeOf(demoMode?realState:state);
  return `<section class="card theme-settings-card"><div class="card-head"><div><h2 id="theme-title">앱 테마</h2><p>화면의 색상과 분위기를 선택하세요.</p></div></div><div class="theme-options" role="radiogroup" aria-labelledby="theme-title">${Object.entries(THEMES).map(([value,option])=>`<label class="theme-option${value===current?' is-current':''}"><input type="radio" name="app-theme" data-theme-option value="${value}" ${value===current?'checked':''} ${demoMode?'disabled':''}><span class="theme-swatch theme-swatch-${value}" aria-hidden="true"><i></i><i></i><i></i></span><span class="theme-option-copy"><strong>${option.label}</strong><small>${option.description}</small></span></label>`).join('')}</div><p class="settings-note">${demoMode?'예시 체험을 종료한 뒤 변경할 수 있습니다.':'앱 화면과 왼쪽 상단 아이콘만 테마에 맞춰 바뀝니다. 홈 화면의 앱 아이콘은 빨강으로 고정됩니다. 선택은 저장·백업되며 인터넷을 사용하지 않습니다.'}</p></section>`;
}
function donorObservance(date){
  if(!displayEnabled('donorDay'))return '';
  return date.slice(5)==='06-14'?'세계 헌혈자의 날':date.slice(8)==='13'?'헌혈의 날':'';
}
function dateNames(date,holiday=holidays.day(date)){
  const observance=donorObservance(date);
  // Public holidays precede optional donation observances on every screen.
  return observance?[...new Set([...holiday.names,observance])]:holiday.names;
}
function popupDateNames(date){
  const names=dateNames(date).join(' · ');
  return names?`<p class="date-popup-holiday">${escape(names)}</p>`:'';
}
function syncDayPopupDateNames(){
  if(!dayPopup||!dialog.open)return;
  const target=$('#date-popup-occasion');
  if(!target)return;
  const content=popupDateNames(dayPopup.date);
  // Updating only this caption preserves the choice, focus and calculations.
  if(target.innerHTML!==content)target.innerHTML=content;
}
function updateHeaderDate(){
  const date=today(),label=$('#date-occasion');
  $('#date-label').textContent=full(date);
  if(label){const text=dateNames(date).join(' · ');label.textContent=text;label.hidden=!text;}
}
function sortControl(key,label){
  const value=listSortOf(key);
  return `<label class="summary-sort"><span class="sr-only">${label} 날짜 정렬</span><select data-list-sort="${key}" aria-label="${label} 날짜 정렬" ${demoMode?'disabled':''}><option value="newest" ${value==='newest'?'selected':''}>최신순</option><option value="oldest" ${value==='oldest'?'selected':''}>오래된 순</option></select></label>`;
}
function sortedRows(rows,key,dateOf=row=>row.start){
  // Future plans use the requested farthest-first meaning of "오래된 순".
  // Historical restriction lists retain their usual oldest-date-first order.
  const direction=(listSortOf(key)==='oldest'?1:-1)*(key==='plans'?-1:1);
  return [...rows].sort((a,b)=>direction*(dateOf(a).localeCompare(dateOf(b))||(a.end||'').localeCompare(b.end||'')||(a.id||'').localeCompare(b.id||'')));
}
function saveListSort(key,value){
  if(!Object.hasOwn(LIST_SORT_DEFAULTS,key)||!validSort(value)||listSortOf(key)===value)return;
  if(demoMode){toast('예시 체험을 종료한 뒤 정렬 방식을 변경해 주세요.');return;}
  const before=state;state={...state,listSort:{...state.listSort,[key]:value}};
  if(!persist())state=before;
  else undoAction=null;
  refreshSortedList(key);$(`[data-list-sort="${key}"]`)?.focus({preventScroll:true});
}
function refreshSortedList(key){
  if(key==='archivedRestrictions'&&restrictionArchiveOpen&&dialog.open){openRestrictionArchive();return;}
  const widgetId=key==='plans'?'plans':key==='restrictions'?'restrictions':null;
  const target=widgetId&&$(`[data-layout-id="${widgetId}"] .screen-widget-content`);
  if(page!=='planner'||screenEditor||!target){render();return;}
  const wasOpen=target.querySelector?.('details')?.open;
  target.innerHTML=key==='plans'?planListSection(inspectPlan(state.records,state.plans,state.rules,restrictions())):restrictionList();
  const details=target.querySelector?.('details');if(details&&wasOpen!==undefined)details.open=wasOpen;
  if(key==='plans')updatePlanSelectionUI();
}
function refreshLocalDay(){
  const date=today();
  if(date!==displayedDate){
    displayedDate=date;
    if(page==='planner'||page==='dashboard'||page==='records')render();
    else updateHeaderDate();
    if(dayPopup&&dialog.open)renderDayPopup();
  }
  clearTimeout(dayRefreshTimer);
  const midnight=new Date(date+'T00:00:00+09:00').getTime()+86400000;
  dayRefreshTimer=setTimeout(refreshLocalDay,Math.max(1000,midnight-Date.now()+100));
}
function empty(title,body,action='add-record',label='첫 기록 입력하기'){return `<div class="empty"><span class="symbol">+</span><h3>${title}</h3><p>${body}</p>${action?`<button class="primary small" data-action="${action}">${label}</button>`:''}</div>`;}
function heading(kicker,title,desc,right=''){return `<div class="page-heading"><div><div class="eyebrow">${kicker}</div><h1>${title}</h1><p>${desc}</p></div>${right}</div>`;}
function incompleteNotice(){return state.complete?'':`<div class="notice warning">최근 1년 기록을 모두 입력해야 잔여량과 예상 날짜가 정확해집니다. 현재 결과는 <strong>입력된 기록만으로 계산한 값</strong>입니다. <button class="quiet" data-action="records">기록 확인</button></div>`;}
function anchorDate(){return today();}
function render(){
  applyTheme();
  layoutDrag?.destroy();layoutDrag=null;
  const calendarScrollLeft=$('.calendar-scroll')?.scrollLeft||0;
  if(demoMode)for(const id of sectionIds){const section=$('#'+id);if(section)sectionOpen.set(id,section.open);}
  for(const id of selectedPlanIds)if(!state.plans.some(e=>e.id===id))selectedPlanIds.delete(id);
  document.querySelectorAll('[data-page]').forEach(b=>{b.classList.toggle('active',b.dataset.page===page);b.setAttribute('aria-current',b.dataset.page===page?'page':'false');});
  $('#demo-banner').hidden=!demoMode;
  app.innerHTML=page==='dashboard'?dashboard():page==='planner'?planner():page==='records'?recordsPage():settingsPage();
  updateScreenEditControls();
  const calendarScroll=$('.calendar-scroll');if(calendarScroll)calendarScroll.scrollLeft=calendarScrollLeft;
  if(demoMode)for(const [id,open] of sectionOpen){const section=$('#'+id);if(section)section.open=open;}
  updatePlanSelectionUI();
  updateHolidayUI(false);
  if(restrictionArchiveOpen&&dialog.open)openRestrictionArchive();
  if(recordStatistics&&dialog.open)renderRecordStatistics();
  if(screenEditor&&$('#screen-widgets'))layoutDrag=installLayoutDrag($('#screen-widgets'),{
    view:window,document,setTimer:setTimeout,clearTimer:clearTimeout,requestFrame:requestAnimationFrame,cancelFrame:cancelAnimationFrame,
    onDrop:(id,before)=>moveScreenWidget(id,0,before),
    onActive:active=>{const save=$('#layout-save');if(save)save.disabled=active;},
    onMessage:message=>{const status=$('#layout-status');if(status)status.textContent=message;}
  });
}
function widgetShown(view,id){return screenEditor?.page===view||!hiddenWidgetIds(view,state.screenHidden).includes(id);}
function screenWidgets(view,html){
  const editing=screenEditor?.page===view,order=editing?screenEditor.order:layoutOrder(view,state.screenLayouts);
  const hidden=editing?screenEditor.hidden:hiddenWidgetIds(view,state.screenHidden);
  const visible=order.filter(id=>!hidden.includes(id)&&(html[id]||editing)),spans=layoutSpans(view,visible);
  const contentFor=(id,item)=>html[id]||`<section class="card"><h2>${item.label}</h2><p class="settings-note">등록한 기간이 생기면 이 위치에 표시됩니다.</p></section>`;
  const widgets=visible.map((id,index)=>{
    const item=LAYOUT_WIDGETS[view].find(widget=>widget.id===id);
    const controls=editing?`<div class="layout-handle"><span class="layout-grip" aria-hidden="true">⠿</span><strong>${item.label}</strong><div class="layout-move-actions"><button type="button" class="secondary small" data-action="layout-up" data-id="${id}" aria-label="${item.label} 위로 이동" ${index?'':'disabled'}>↑</button><button type="button" class="secondary small" data-action="layout-down" data-id="${id}" aria-label="${item.label} 아래로 이동" ${index===visible.length-1?'disabled':''}>↓</button><button type="button" class="secondary small layout-hide-button" data-action="layout-hide" data-id="${id}" aria-label="${item.label} 숨기기">−</button></div></div>`:'';
    const content=contentFor(id,item);
    return `<div class="screen-widget widget-${item.kind} widget-span-${spans[id]}" data-layout-id="${id}" data-layout-label="${item.label}">${controls}<div class="screen-widget-content" ${editing?'data-widget-preview inert':''}>${content}</div></div>`;
  }).join('');
  const hiddenPanel=editing&&hidden.length?`<section class="layout-hidden-panel" aria-labelledby="hidden-widgets-title"><h2 id="hidden-widgets-title">숨긴 항목 <span class="badge">${hidden.length}개</span></h2><div id="hidden-widgets" class="layout-hidden-items">${order.filter(id=>hidden.includes(id)).map(id=>{
    const item=LAYOUT_WIDGETS[view].find(widget=>widget.id===id);
    return `<div class="screen-widget layout-hidden-item" data-hidden-layout-id="${id}"><div class="layout-hidden-handle"><strong>${item.label}</strong><button type="button" class="primary small layout-show-button" data-action="layout-show" data-id="${id}" aria-label="${item.label} 다시 표시">＋</button></div><div class="screen-widget-content layout-hidden-preview" data-widget-preview inert>${contentFor(id,item)}</div></div>`;
  }).join('')}</div></section>`:'';
  const emptyState=!editing&&!visible.length?'<div class="empty layout-empty-state"><h3>표시 중인 항목이 없습니다.</h3><p>화면 편집에서 ＋를 누르면 다시 표시할 수 있습니다.</p><button type="button" class="secondary small" data-action="layout-request">화면 편집</button></div>':'';
  return (editing?'<div class="notice layout-edit-note">항목을 길게 누르거나 ↑ ↓로 순서를 바꾸세요. −로 숨긴 항목은 하단의 ＋로 다시 표시할 수 있습니다. 저장을 누르면 적용됩니다.</div>':'')+`<div id="screen-widgets" class="screen-widgets ${view}-widgets ${editing?'layout-editing':''}">${widgets}</div>`+hiddenPanel+emptyState;
}
function updateScreenEditControls(){
  const editing=!!screenEditor,available=Object.hasOwn(LAYOUT_WIDGETS,page),toggle=$('#layout-toggle');
  if(toggle){toggle.hidden=!available;toggle.disabled=editing||demoMode||storageFailed;toggle.setAttribute('aria-pressed',String(editing));}
  const toolbar=$('#layout-toolbar');if(toolbar)toolbar.hidden=!editing;
  const settings=$('#settings-toggle');if(settings)settings.disabled=editing;
  const reservation=$('#header-reservation');if(reservation)reservation.disabled=editing||demoMode;
  document.querySelectorAll('[data-page]').forEach(button=>{if(button.tagName==='BUTTON')button.disabled=editing;});
  document.documentElement?.classList.toggle('screen-layout-enabled',available);
  document.documentElement?.classList.toggle('screen-layout-editing',editing);
}
function requestScreenEdit(){
  if(!Object.hasOwn(LAYOUT_WIDGETS,page)||screenEditor)return;
  if(demoMode||storageFailed){toast('예시 체험 또는 저장소 상태를 확인한 뒤 편집해 주세요.');return;}
  openDialog('화면을 편집할까요?','항목의 순서와 표시 여부를 바꿀 수 있습니다.',`<div class="modal-message"><p>길게 눌러 위아래로 옮기고, −로 숨기거나 ＋로 다시 표시하세요. 저장을 눌러야 이 화면에 반영됩니다.</p></div><div class="card-foot"><button type="button" class="secondary" data-action="close-dialog">취소</button><button type="button" class="primary" data-action="layout-begin" data-layout-page="${page}">확인 · 화면 편집</button></div><div class="layout-reset-row"><button type="button" class="quiet layout-reset-button" data-action="layout-reset-request" data-layout-page="${page}">기본 배치로 초기화</button></div>`);
  layoutPrompt={kind:'edit',page};
}
function beginScreenEdit(view){
  if(screenEditor||!dialog.open||layoutPrompt?.kind!=='edit'||layoutPrompt.page!==view||view!==page||!Object.hasOwn(LAYOUT_WIDGETS,view)||demoMode||storageFailed)return;
  screenEditor={page:view,order:layoutOrder(view,state.screenLayouts),hidden:hiddenWidgetIds(view,state.screenHidden)};
  dialog.close();undoAction=null;clearTimeout(toastTimer);$('#toast').classList.remove('visible');
  render();window.scrollTo({top:0,behavior:'auto'});$('#layout-cancel')?.focus({preventScroll:true});
}
function moveScreenWidget(id,delta,before){
  if(!screenEditor||screenEditor.page!==page)return;
  const visible=screenEditor.order.filter(key=>!screenEditor.hidden.includes(key));
  if(!visible.includes(id)||before!==undefined&&before!==null&&!visible.includes(before))return;
  const moved=delta?shiftLayout(visible,id,delta):insertLayoutBefore(visible,id,before);
  screenEditor.order=[...moved,...screenEditor.order.filter(key=>screenEditor.hidden.includes(key))];
  render();
  const position=moved.indexOf(id),label=LAYOUT_WIDGETS[page].find(item=>item.id===id)?.label;
  const status=$('#layout-status');if(status&&label)status.textContent=`${label}, ${position+1}번째 위치로 이동했습니다.`;
}
function setScreenWidgetShown(id,shown){
  if(!screenEditor||screenEditor.page!==page||layoutDrag?.isDragging()||!screenEditor.order.includes(id))return;
  const wasHidden=screenEditor.hidden.includes(id);if(wasHidden!==shown)return;
  screenEditor.hidden=shown?screenEditor.hidden.filter(key=>key!==id):[...screenEditor.hidden,id];
  const visible=screenEditor.order.filter(key=>key!==id&&!screenEditor.hidden.includes(key));
  if(shown)visible.push(id);
  screenEditor.order=[...visible,...screenEditor.order.filter(key=>screenEditor.hidden.includes(key))];
  render();
  const label=LAYOUT_WIDGETS[page].find(item=>item.id===id).label,status=$('#layout-status');
  if(status)status.textContent=shown?`${label} 항목을 다시 표시했습니다.`:`${label} 항목을 숨겼습니다. 하단의 ＋로 다시 표시할 수 있습니다.`;
  $(`[data-action="layout-${shown?'hide':'show'}"][data-id="${id}"]`)?.focus({preventScroll:!shown});
}
function cancelScreenEdit(){
  if(!screenEditor)return;layoutDrag?.destroy();layoutDrag=null;screenEditor=null;
  render();toast('화면 편집을 취소했습니다.');
}
function saveScreenEdit(){
  if(!screenEditor||screenEditor.page!==page||layoutDrag?.isDragging())return;
  const before=state,layouts={...state.screenLayouts,[page]:[...screenEditor.order]};
  state={...state,screenLayouts:validateScreenLayouts(layouts),...(screenEditor.hidden.length||state.screenHidden?{screenHidden:validateScreenHidden({...state.screenHidden,[page]:[...screenEditor.hidden]})}:{})};
  if(!persist()){state=before;return;}
  screenEditor=null;undoAction=null;render();toast('화면 배치를 저장했습니다.');
}
function requestLayoutReset(view){
  if(screenEditor||!dialog.open||layoutPrompt?.kind!=='edit'||layoutPrompt.page!==view||view!==page||!Object.hasOwn(LAYOUT_WIDGETS,view)||demoMode||storageFailed)return;
  openDialog('기본 배치로 초기화할까요?',`${START_PAGES[view]} 화면의 순서를 되돌리고 모든 항목을 다시 표시합니다.`,`<div class="modal-message"><p>현재 화면의 배치가 즉시 초기화됩니다. 숨긴 항목도 다시 표시됩니다. 헌혈 기록·계획·제한 기간·계산 설정과 다른 화면의 배치는 유지됩니다.</p></div><div class="card-foot"><button type="button" class="secondary" data-action="layout-reset-cancel" data-layout-page="${view}">취소</button><button type="button" class="primary" data-action="layout-reset-confirm" data-layout-page="${view}">확인 · 초기화</button></div>`);
  layoutPrompt={kind:'reset',page:view};
}
function cancelLayoutReset(view){
  if(!dialog.open||layoutPrompt?.kind!=='reset'||layoutPrompt.page!==view||view!==page)return;
  requestScreenEdit();
}
function confirmLayoutReset(view){
  if(screenEditor||!dialog.open||layoutPrompt?.kind!=='reset'||layoutPrompt.page!==view||view!==page||!Object.hasOwn(LAYOUT_WIDGETS,view)||demoMode||storageFailed)return;
  const before=state;
  state={...state,screenLayouts:validateScreenLayouts({...state.screenLayouts,[view]:layoutOrder(view)}),...(state.screenHidden?{screenHidden:validateScreenHidden({...state.screenHidden,[view]:[]})}:{})};
  if(!persist()){state=before;return;}
  layoutPrompt=null;undoAction=null;dialog.close();render();
  window.scrollTo({top:0,behavior:'auto'});toast('화면 배치를 기본 순서로 초기화했습니다.');
}
function balanceBand(remaining,rules){
  const types=Object.keys(TYPES).filter(type=>remaining>=rules.volumes[type]);
  const tone=types.includes('whole')?'whole':types.some(type=>type==='platelet'||type==='mixed')?'component':types.includes('plasma')?'plasma':'low';
  return {tone,types,detail:types.length?`계산량 충족: ${types.map(type=>TYPES[type].label).join(' · ')}`:`최소 계산량 ${num(Math.min(...Object.values(rules.volumes)))}mL 미만`};
}
function dashboardSection(id,title,content,meta=''){
  return `<details id="dashboard-${id}" class="card dashboard-list${id==='next'?' next-card':id==='recent'?' section-gap':''}"${sectionExpanded('dashboard-'+id)?' open':''}><summary><span class="summary-title">${title}</span>${meta}</summary><div class="dashboard-section-body">${content}</div></details>`;
}
function nextDonationDates(date){
  // One in-memory result only. Fingerprint the values because edits can mutate
  // existing arrays/rules in place; plans do not affect completed-record dates.
  const key=JSON.stringify([date,state.records,state.rules,restrictions()]);
  if(nextDatesCache?.key!==key){
    const dates=earliestWithoutPlans(date,state.records,state.rules,1098,restrictions());
    nextDatesCache={key,dates};
  }
  return nextDatesCache.dates;
}
function countWholeDonations(records,limit=Infinity){
  let count=0;
  for(const record of records)if(record.type==='whole'&&++count>=limit)break;
  return count;
}
function milestoneEarned(badge,records,whole){
  const total=records.length;
  return total>=badge.total||(badge.whole!==undefined&&total>=badge.whole&&(whole??countWholeDonations(records,badge.whole))>=badge.whole);
}
function donationMilestones(records){
  const whole=countWholeDonations(records);
  return {total:records.length,whole,earned:DONATION_MILESTONES.filter(badge=>milestoneEarned(badge,records,whole))};
}
function displayedMilestone(data){
  if(data.milestoneBadge===MILESTONE_HIDDEN||data.records.length<DONATION_MILESTONES[0].total)return null;
  const preferred=milestoneById(data.milestoneBadge);
  if(preferred&&milestoneEarned(preferred,data.records))return preferred;
  for(let i=DONATION_MILESTONES.length-1;i>=0;i--){
    const badge=DONATION_MILESTONES[i];
    if(badge!==preferred&&milestoneEarned(badge,data.records))return badge;
  }
  return null;
}
function milestoneArt(badge){
  return `<img class="milestone-art" data-milestone-art="${badge.id}" src="./milestone-${badge.id}.webp" width="220" height="220" alt="" decoding="async" draggable="false">`;
}
function milestoneCondition(badge){return `전체 ${badge.total}회${badge.whole?` 또는 전혈 ${badge.whole}회`:''}`;}
function milestoneCardButton(badge){
  return badge?`<button id="dashboard-milestone" class="dashboard-milestone" type="button" data-action="view-milestones" aria-label="${badge.label} · 달성한 헌혈 배지 보기" aria-haspopup="dialog" title="달성한 헌혈 배지 보기" data-badge="${badge.id}">${milestoneArt(badge)}</button>`:'';
}
function milestoneSettingLabel(){
  const data=demoMode?realState:state;
  if(data.milestoneBadge===MILESTONE_HIDDEN)return '표시 안 함';
  const preferred=milestoneById(data.milestoneBadge);
  return preferred&&milestoneEarned(preferred,data.records)?preferred.label:'자동';
}
function milestoneSetting(){
  return `<button id="settings-milestone" type="button" class="display-toggle milestone-setting" data-action="view-milestones" aria-haspopup="dialog" ${demoMode?'disabled':''}><span class="display-toggle-copy"><strong>헌혈 달성 배지</strong><small>한눈에 보기에 표시할 배지를 선택합니다.</small></span><span class="display-toggle-control"><span id="settings-milestone-status">${milestoneSettingLabel()}</span><span aria-hidden="true">›</span></span></button>`;
}
function openMilestones(){
  if(screenEditor||dialog.open||!['dashboard','settings'].includes(page)||page==='settings'&&demoMode||page==='dashboard'&&(state.milestoneBadge===MILESTONE_HIDDEN||!widgetShown('dashboard','balance')))return;
  const {total,whole,earned}=donationMilestones(state.records);
  if(page==='dashboard'&&!earned.length)return;
  const hidden=state.milestoneBadge===MILESTONE_HIDDEN,manual=earned.some(badge=>badge.id===state.milestoneBadge);
  openDialog('<span id="milestone-title">헌혈 달성 배지</span>',`누적 헌혈 ${num(total)}회 · 전혈 ${num(whole)}회`,`<div id="milestone-choices" class="milestone-choices" role="group" aria-label="표시할 달성 배지">
    <div class="milestone-modes"><button type="button" data-action="pick-milestone" data-id="auto" aria-pressed="${!manual&&!hidden}">자동 · 가장 높은 달성 배지</button><button type="button" data-action="pick-milestone" data-id="${MILESTONE_HIDDEN}" aria-pressed="${hidden}">표시 안 함</button></div>
    ${earned.map(badge=>`<button type="button" class="milestone-choice" data-action="pick-milestone" data-id="${badge.id}" aria-pressed="${badge.id===state.milestoneBadge}">${milestoneArt(badge)}<strong>${badge.label}</strong><small>${milestoneCondition(badge)}</small></button>`).join('')}
    </div><p class="settings-note milestone-note">등록한 완료 기록으로 달성 여부를 계산합니다. 공식 수상 여부와는 별개입니다.</p><p id="milestone-feedback" class="form-feedback error" role="alert" hidden></p><div class="card-foot"><button type="button" class="secondary" data-action="close-dialog">닫기</button></div>`);
  milestoneDialogPage=page;
  dialog.setAttribute('aria-labelledby','milestone-title');
  dialog.querySelector?.('#milestone-choices [aria-pressed="true"]')?.focus({preventScroll:true});
}
function pickMilestone(id){
  if(milestoneDialogPage!==page||screenEditor||!dialog.open)return;
  const manual=milestoneById(id);
  if(id!=='auto'&&id!==MILESTONE_HIDDEN&&(!manual||!milestoneEarned(manual,state.records)))return;
  const previous=state,desired=id==='auto'?undefined:id;
  const changed=state.milestoneBadge!==desired;
  if(changed){
    state={...state};
    if(desired===undefined)delete state.milestoneBadge;else state.milestoneBadge=desired;
    if(!persist()){
      state=previous;const feedback=$('#milestone-feedback');
      if(feedback){feedback.textContent='배지 선택을 저장하지 못했습니다. 다시 시도해 주세요.';feedback.hidden=false;}
      return;
    }
    if(page==='dashboard'){
      const button=$('#dashboard-milestone'),badge=manual||displayedMilestone(state);
      if(button&&!badge){button.parentElement?.classList.remove('has-milestone');button.remove();}
      else if(button&&button.dataset.badge!==badge.id){
        button.innerHTML=milestoneArt(badge);
        button.dataset.badge=badge.id;
        button.setAttribute('aria-label',badge.label+' · 달성한 헌혈 배지 보기');
      }
    }else{
      const status=$('#settings-milestone-status');
      if(status)status.textContent=milestoneSettingLabel();
    }
  }
  dialog.close();
  if(changed)toast(id===MILESTONE_HIDDEN?'배지를 숨겼습니다. 설정의 화면 표시에서 다시 선택할 수 있습니다.':'표시할 헌혈 배지를 저장했습니다.');
}
function dashboard(){
  const date=anchorDate(),s=stats(state.records,date,state.rules),has=state.records.length>0;
  if(!has)nextDatesCache=null;
  const band=has&&displayEnabled('balanceHighlight')?balanceBand(s.remaining,state.rules):null;
  const balanceStatus=band?`<div class="balance-status"><p>${band.detail}</p></div>`:'';
  const milestone=widgetShown('dashboard','balance')?displayedMilestone(state):null;
  const earliestDates=has&&widgetShown('dashboard','next')?nextDonationDates(date):[];
  const releases=s.entries.map(e=>({e,date:releaseDate(e,state.rules)})).filter(x=>x.date>date).sort((a,b)=>a.date.localeCompare(b.date)).slice(0,4);
  const upcoming=state.plans.filter(plan=>plan.date>=date).sort((a,b)=>a.date.localeCompare(b.date)).slice(0,3);
  const history=[...state.records].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,4);
  return '<h1 class="sr-only">한눈에 보기</h1>'+incompleteNotice()+restrictionNotice(date)+screenWidgets('dashboard',{
    'balance':`<section class="card balance-card balance-${band?.tone||(has?'plain':'empty')}"${balanceThemeStyle(s.remaining,!!band)}><div class="balance-title"><span id="dashboard-balance-title" tabindex="-1">연간 잔여 계산량</span><span class="badge">${state.complete?'기록 입력 완료':'입력 기록 기준'}</span></div><div class="balance-reading${milestone?' has-milestone':''}"><div class="balance-number">${has?num(s.remaining):'—'}<span>mL</span></div>${milestoneCardButton(milestone)}</div>${has?'':'<p>헌혈 기록을 입력하면 자동으로 계산해요.</p>'}${balanceStatus}<div class="track" role="meter" aria-label="연간 계산량 사용 비율" aria-valuenow="${Math.min(100,Math.max(0,s.used/state.rules.cap*100)).toFixed(1)}" aria-valuemin="0" aria-valuemax="100"><span style="width:${Math.min(100,s.used/state.rules.cap*100)}%"></span></div><div class="track-labels"><span>누적 ${has?num(s.used):'—'}mL</span><span>설정 한도 ${num(state.rules.cap)}mL</span></div><div class="balance-note">${s.start} ~ ${s.end}<br>이 기간의 완료 기록만 합산 · 미래 계획은 별도 계산</div></section>`,
    'next':dashboardSection('next','다음 헌혈 예상일',`<p class="settings-note">오늘 이후 · 완료 기록 기준 · 계획 미포함</p>${has?earliestDates.map(x=>`<div class="next-row">${typeLabel(x.type)}<div class="next-value">${x.date?full(x.date):'3년 내 날짜 없음'}<small>${x.date===today()?'오늘부터 계산 조건 충족':x.date?'간격·계산량·횟수 조건 반영':''}</small></div></div>`).join(''):empty('마지막 기록부터 시작해요','날짜와 헌혈 종류만 입력하면 다음 일정을 계산할 수 있어요.')}`,`<span class="badge">${state.complete?'계산상':'예상'}</span>`),
    'whole-count':`<div class="metric"><small>직전 1년 전혈</small><strong>${has?s.whole:'—'}<span>/ ${state.rules.wholeLimit}회</span></strong></div>`,
    'component-count':`<div class="metric"><small>직전 1년 성분헌혈</small><strong>${has?s.components:'—'}<span>회</span></strong></div>`,
    'plan-count':`<div class="metric"><small>세워 둔 계획</small><strong>${state.plans.length}<span>건</span></strong></div>`,
    'upcoming':dashboardSection('upcoming','다가오는 계획',`<div class="card-head"><div><p>실제 기록에 영향을 주지 않는 가상 일정</p></div><button class="quiet" data-action="planner">일정 짜기 ↗</button></div>${upcoming.length?upcoming.map(e=>{const check=assess(e,[...state.records,...state.plans].filter(x=>x.id!==e.id),state.rules,restrictions());return `<div class="list-row"><div class="date">${full(e.date)}<p>${TYPES[e.type].label} · ${num(amount(e,state.rules))}mL</p></div><span class="badge" style="${check.ok?'':'background:#fff0e8;color:#a45c39'}">${check.ok?'계산 조건 충족':'조정 필요'}</span></div>`;}).join(''):empty('다음 헌혈을 미리 그려보세요','날짜와 종류를 바꾸며 앞으로의 잔여량을 비교할 수 있어요.','planner','일정 시뮬레이터 열기')}`),
    'releases':dashboardSection('releases','계산에서 빠지는 기록',`<p class="settings-note">기준일 이후, 1년 범위를 벗어나는 순서</p>${releases.length?releases.map(x=>`<div class="timeline-row"><div class="timeline-time">${fmt(x.date,true)}</div><div class="timeline-info">${TYPES[x.e.type].label}<strong>+ ${num(amount(x.e,state.rules))}mL</strong><small>${x.e.date} 기록이 합산에서 제외</small></div></div>`).join(''):empty('아직 표시할 기록이 없어요','헌혈 내역을 입력하면 여유가 생기는 날짜를 알려드려요.','','')}<p class="hint">그사이 헌혈을 추가하면 실제 잔여량도 함께 달라집니다.</p>`),
    'recent':dashboardSection('recent','최근 헌혈 기록',`<div class="dashboard-section-actions"><button class="quiet" data-action="records">전체 보기 ↗</button></div>${history.length?history.map(e=>`<div class="list-row"><div class="date">${full(e.date)}<p>${TYPES[e.type].label}</p></div><strong>${num(amount(e,state.rules))}<small> mL</small></strong></div>`).join(''):empty('내 기록을 한곳에','여러 날짜가 있다면 복사해서 한 번에 붙여넣을 수도 있어요.','import-text','여러 기록 붙여넣기')}`)
  });
}
function calendarHTML(view,range){
  const emphasize=displayEnabled('recordHighlight'),currentDate=today(),emptyChoices=Object.keys(TYPES).map(type=>({type,result:null}));
  const first=range.dates[0],last=range.dates.at(-1),blocks=restrictions();
  const visibleByDate=rows=>{const index=new Map();for(const row of rows)if(row.date>=first&&row.date<=last)index.set(row.date,row);return index;};
  const recordByDate=visibleByDate(state.records),planByDate=visibleByDate(state.plans);
  let html=view==='month'?'일월화수목금토'.split('').map((x,i)=>`<div class="weekday ${i===0?'weekday-sunday':i===6?'weekday-saturday':''}">${x}</div>`).join(''):'';
  for(let i=0;i<range.offset;i++)html+='<div aria-hidden="true"></div>';
  let simulations;
  for(const date of range.dates){
    const record=recordByDate.get(date),plan=planByDate.get(date),past=date<currentDate,due=plan&&!record&&date<=currentDate;
    const blocked=blocks.some(item=>item.start<=date&&date<=item.end);
    // These cells have fixed labels. Their detailed calculations run only if opened.
    if(!record&&!blocked&&!past&&state.plans.length)simulations??=createSimulationCache(state.records,state.plans);
    const choices=record||blocked||past?emptyChoices:simulateChoices(
      date,plan?.id||'__candidate__',state.records,state.plans,state.rules,blocks,simulations);
    const statuses=choices.map(({type,result})=>({type,label:record?(record.type===type?'완료':'—'):blocked?'제한':past?'과거':result.ok?'가능':'제한',style:record?(record.type===type&&emphasize?'record-status completed-record':'record-status'):blocked?'cannot-donate':past?'past-status':result.ok?'can-donate':'cannot-donate'}));
    const flag=record?'기록':blocked?'제한':due?'확인 필요':plan?'계획':date===currentDate?'오늘':'',holiday=holidays.day(date),names=dateNames(date,holiday);
    const summary=statuses.map(s=>`${TYPES[s.type].label} ${s.label}`).join(', ');
    html+=`<button type="button" data-calendar-date="${date}" data-action="day" data-date="${date}" data-day-summary="${summary}" class="day is-${holiday.kind} ${record?'recorded':plan?'planned':past?'past-day':''} ${blocked&&!record?'manually-restricted':''} ${record&&emphasize?'highlighted-record':''} ${selected===date?'selected':''} ${date===currentDate?'today':''}" aria-label="${full(date)}${names.length?', '+escape(names.join(' · ')):''}, ${summary} 날짜 상세 열기" aria-haspopup="dialog" aria-pressed="${selected===date}"><span class="day-heading"><span class="day-number">${Number(date.slice(8))}${record&&emphasize?'<span class="day-recorded-mark" aria-hidden="true">✓</span>':''}</span><span class="day-holiday" title="${escape(names.join(' · '))}" ${names.length?'':'hidden'}>${escape(names.join(' · '))}</span>${flag?`<span class="day-flag">${flag}</span>`:''}</span><span class="day-statuses">${statuses.map(s=>`<span class="day-status ${s.style}${plan?.type===s.type?' chosen-plan':''}" data-type="${s.type}"><span class="donation-name">${s.type==='mixed'?'혈소판<br>혈장':TYPES[s.type].label}</span><strong>${s.label}</strong></span>`).join('')}</span></button>`;
  }return html;
}
function updateHolidayUI(refreshCells=true){
  updateHeaderDate();
  syncDayPopupDateNames();
  if(page!=='planner')return;
  if(refreshCells)app.querySelectorAll('[data-calendar-date]').forEach(cell=>{
    const date=cell.dataset.calendarDate,day=holidays.day(date);
    for(const kind of ['weekday','saturday','sunday','holiday'])cell.classList.toggle('is-'+kind,day.kind===kind);
    const label=cell.querySelector('.day-holiday'),name=dateNames(date,day).join(' · ');
    label.textContent=name;label.title=name;label.hidden=!name;
    cell.setAttribute('aria-label',full(date)+(name?', '+name:'')+', '+cell.dataset.daySummary+' 날짜 상세 열기');
  });
  const status=$('#holiday-status'),button=$('[data-action="refresh-holidays"]');
  if(!status||!button)return;
  const info=holidays.info(),visibleYears=[...new Set([...app.querySelectorAll('[data-calendar-date]')].map(cell=>cell.dataset.calendarDate.slice(0,4)))],missing=visibleYears.filter(year=>!info.years.includes(year)),known=!missing.length;
  const timestamp=value=>new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value));
  status.textContent=holidayConsentId?'인터넷 사용 허용을 기다리고 있습니다.':info.loading?'공휴일 자료 확인 중…':!known?`${missing.join('·')}년 공휴일 자료가 아직 없습니다. 저장된 자료가 없어 주말 외 공휴일을 표시할 수 없습니다.`:info.error?'최신 공휴일을 확인하지 못했습니다. 저장된 자료로 표시합니다.':info.checkedAt?`공휴일 최근 확인: ${timestamp(info.checkedAt)}`:`공휴일 기본 자료: ${info.snapshotAt.slice(0,10)} 기준`;
  status.classList.toggle('holiday-sync-warning',!known||info.error);
  button.disabled=info.loading||!!holidayConsentId;
  button.setAttribute('aria-busy',String(info.loading));
  scheduleHolidayFit();
}
function requestHolidayRefresh(){
  if(holidayConsentId||holidays.info().loading)return;
  if(!window.BloodNoteAndroid?.requestHolidayConsent){toast('인터넷 사용 확인을 열지 못했습니다. 앱을 다시 시작해 주세요.');return;}
  holidayConsentId=uid();updateHolidayUI();
  try{window.BloodNoteAndroid.requestHolidayConsent(holidayConsentId);}
  catch{holidayConsentId=null;updateHolidayUI();toast('공휴일 갱신을 시작하지 못했습니다.');}
}
window.bloodNoteHolidayConsent=(requestId,allowed)=>{
  if(requestId!==holidayConsentId)return;
  holidayConsentId=null;
  if(allowed!==true){updateHolidayUI();return;}
  void holidays.refresh().finally(()=>window.BloodNoteAndroid?.finishHolidayRefresh?.(requestId));
};
function scheduleHolidayFit(){
  cancelAnimationFrame(holidayFitFrame);
  holidayFitFrame=requestAnimationFrame(fitHolidayLabels);
}
function fitHolidayLabels(){
  if(page!=='planner')return;
  app.querySelectorAll('.day-holiday:not([hidden])').forEach(label=>{
    const maximum=10;
    label.style.fontSize=maximum+'px';
    const available=label.clientWidth;
    if(!available||label.scrollWidth<=available)return;
    let size=Math.max(6,Math.floor(maximum*available/label.scrollWidth*4)/4);
    label.style.fontSize=size+'px';
    while(size>6&&label.scrollWidth>available){size=Math.max(6,size-.25);label.style.fontSize=size+'px';}
  });
}
function planSelectionToolbar(){
  return `<div class="plan-bulk-toolbar" aria-label="계획 선택과 삭제"><div class="plan-selection-summary"><label class="checkline"><input type="checkbox" id="select-all-plans">전체 선택</label><span id="plan-selection-count" aria-live="polite">0 / ${state.plans.length}건 선택</span></div><div class="actions"><button class="secondary small danger-text" data-action="delete-selected-plans" id="delete-selected-plans" disabled>선택 삭제 (0)</button><button class="secondary small danger-text" data-action="delete-all-plans">전체 삭제</button></div></div>`;
}
function requestDonationService(method=donationServiceOf(state)){
  if(demoMode)return;
  if(!window.BloodNoteAndroid?.requestDonationService){toast('예약·증명서 발급 연결은 Android 앱에서 이용할 수 있습니다.');return;}
  try{window.BloodNoteAndroid.requestDonationService(method);}
  catch{toast('접속 안내를 열지 못했습니다. 잠시 후 다시 시도해 주세요.');}
}
function planRow({event:e,...r}){
  const due=e.date<=today();
  return `<div class="plan-row${due?' needs-review':''}" data-plan-id="${escape(e.id)}"><div class="row"><div class="plan-summary"><label class="plan-checkbox"><input type="checkbox" data-plan-select="${escape(e.id)}" aria-label="${full(e.date)} ${TYPES[e.type].label} 계획 선택" ${selectedPlanIds.has(e.id)?'checked':''}></label><div><strong style="font-size:13px">${full(e.date)}</strong> <span class="chip">${TYPES[e.type].label}</span>${due?'<span class="badge plan-review-label">헌혈 여부 확인</span>':''}<p class="sub">실행 후 잔여 ${num(r.remaining)}mL · ${r.ok?'계산 조건 충족':'조정 필요'}</p></div></div><div class="actions">${due?completePlanButton(e):''}<button class="icon-button" data-action="edit-plan" data-id="${escape(e.id)}">수정</button><button class="icon-button danger-text" data-action="delete-plan" data-id="${escape(e.id)}">삭제</button></div></div>${r.issues.map(i=>`<p class="reason">${escape(i.text)}</p>`).join('')}</div>`;
}
function completePlanButton(plan,compact=false){
  return `<button type="button" class="primary plan-complete-button" data-action="complete-plan" data-id="${escape(plan.id)}" aria-label="${full(plan.date)} ${TYPES[plan.type].label} 헌혈 기록으로 남기기">${compact?'기록 남기기':'헌혈 기록으로 남기기'}</button>`;
}
function completePlan(id){
  const plan=state.plans.find(entry=>entry.id===id);
  if(!plan)return;
  if(plan.date>today()){toast('예정일이 되면 헌혈 기록으로 남길 수 있습니다.');return;}
  if(state.records.some(entry=>entry.id===plan.id||entry.date===plan.date)){toast('같은 날짜의 헌혈 기록이 이미 있습니다. 기존 기록을 확인해 주세요.');return;}
  return change(()=>{state.records.push({...plan});state.plans=state.plans.filter(entry=>entry.id!==id);},'헌혈 기록으로 남겼습니다. 계획 목록에서 완료 기록으로 옮겼습니다.');
}
function updatePlanSelectionUI(){
  const all=$('#select-all-plans');
  if(!all)return;
  const count=selectedPlanIds.size,total=state.plans.length;
  all.checked=total>0&&count===total;
  all.indeterminate=count>0&&count<total;
  $('#plan-selection-count').textContent=`${count} / ${total}건 선택`;
  const remove=$('#delete-selected-plans');
  remove.disabled=count===0;remove.textContent=`선택 삭제 (${count})`;
  app.querySelectorAll('[data-plan-select]').forEach(input=>input.checked=selectedPlanIds.has(input.dataset.planSelect));
  app.querySelectorAll('[data-plan-id]').forEach(row=>row.classList.toggle('is-selected',selectedPlanIds.has(row.dataset.planId)));
}
function openPlanDeletion(all=false,id=null,returnDay=null){
  const targets=state.plans.filter(e=>id?e.id===id:all||selectedPlanIds.has(e.id)).sort((a,b)=>a.date.localeCompare(b.date));
  if(!targets.length)return;
  openEventConfirmation({kind:'plan-delete',before:clone(targets),returnDay},id?'이 계획을 삭제할까요?':all?'전체 계획을 삭제할까요?':'선택한 계획을 삭제할까요?',`${targets.length}건의 헌혈 계획이 삭제됩니다.`,
    `<div class="table-preview">${targets.map(e=>`<div class="list-row"><strong style="font-size:12px">${full(e.date)}</strong>${typeLabel(e.type)}</div>`).join('')}</div><p class="settings-note">실제 헌혈 기록은 유지됩니다. 삭제 직후 화면 아래의 ‘되돌리기’를 누르면 복원할 수 있습니다.</p>`,`${targets.length}건 삭제`);
}
function clearCalendarPicker(){
  if(calendarPickerFrame!==null)cancelAnimationFrame(calendarPickerFrame);
  calendarPickerFrame=null;calendarPicker=null;dialog.classList.remove('calendar-picker-dialog');
}
function openCalendarPicker(){
  if(page!=='planner'||screenEditor)return;
  const year=Number(calendarAnchor.slice(0,4)),month=Number(calendarAnchor.slice(5,7));
  openDialog('<span id="calendar-picker-title" class="sr-only">달력 날짜 선택</span><span class="calendar-picker-parts" role="group" aria-label="연도 또는 월 선택"><button type="button" data-action="calendar-picker-part" data-part="month" aria-pressed="true" aria-controls="calendar-picker-panel">월</button><span aria-hidden="true">/</span><button type="button" data-action="calendar-picker-part" data-part="year" aria-pressed="false" aria-controls="calendar-picker-panel">연도</button><span class="calendar-picker-select-label" aria-hidden="true">선택</span></span>','',`<div class="calendar-picker-modes" role="group" aria-label="선택 방법">${[['scroll','스크롤'],['wheel','룰렛'],['number','숫자 입력']].map(([mode,text])=>`<button type="button" data-action="calendar-picker-mode" data-mode="${mode}" aria-pressed="false" aria-controls="calendar-picker-panel">${text}</button>`).join('')}</div><form id="calendar-picker-form" novalidate><div id="calendar-picker-panel"></div><p id="calendar-picker-preview" class="calendar-picker-preview" role="status" aria-live="polite" aria-atomic="true"></p><p id="calendar-picker-error" class="form-feedback error" role="alert" hidden></p><div class="card-foot"><button type="button" class="secondary" data-action="close-dialog">취소</button><button type="submit" id="calendar-picker-apply" class="primary">적용</button></div></form>`);
  // Every new dialog starts on month; year and month are one unsaved draft.
  calendarPicker={part:'month',value:month,year,month,anchor:calendarAnchor,mode:calendarPickerMode};
  dialog.classList.add('calendar-picker-dialog');dialog.setAttribute('aria-labelledby','calendar-picker-title');
  $('#calendar-picker-form').onsubmit=event=>{event.preventDefault();applyCalendarPicker();};
  renderCalendarPickerMode();
}
function updateCalendarPickerPreview(){
  if(!calendarPicker||!dialog.open)return;
  const {year,month}=calendarPicker,preview=$('#calendar-picker-preview');
  const text=`${year}년 ${month}월로 이동`;
  if(preview.textContent!==text)preview.textContent=text;
}
function setCalendarPickerValue(value,moveWheel=false){
  const picker=calendarPicker;if(!picker||!dialog.open)return;
  const parsed=calendarPartValue(picker.part,value);if(parsed===null)return;
  const previous=picker.value;picker.value=parsed;picker[picker.part]=parsed;
  const panel=$('#calendar-picker-panel');
  if(picker.mode==='scroll'){
    for(const [v,active] of [[previous,false],[parsed,true]]){
      const button=panel.querySelector(`[data-value="${v}"]`);
      button?.setAttribute('aria-pressed',String(active));button?.classList.toggle('is-selected',active);
    }
  }else if(picker.mode==='wheel'){
    const wheel=$('#calendar-picker-wheel'),{min,unit}=calendarPartRange(picker.part);
    wheel.setAttribute('aria-valuenow',String(parsed));wheel.setAttribute('aria-valuetext',parsed+unit);
    for(const [v,active] of [[previous,false],[parsed,true]])panel.querySelector(`[data-value="${v}"]`)?.classList.toggle('is-selected',active);
    if(moveWheel)wheel.scrollTop=(parsed-min)*48;
  }
  $('#calendar-picker-error').hidden=true;updateCalendarPickerPreview();
}
function syncCalendarPickerWheel(){
  if(calendarPicker?.mode!=='wheel'||!dialog.open)return;
  const wheel=$('#calendar-picker-wheel'),{min,max}=calendarPartRange(calendarPicker.part);
  if(wheel){const value=Math.max(min,Math.min(max,min+Math.round(wheel.scrollTop/48)));if(value!==calendarPicker.value)setCalendarPickerValue(value);}
}
function readCalendarPickerDraft(){
  const picker=calendarPicker;if(!picker||!dialog.open)return false;
  if(picker.mode==='number'){
    const input=$('#calendar-picker-number'),parsed=calendarPartValue(picker.part,input.value);
    if(parsed===null){
      const {min,max,unit}=calendarPartRange(picker.part),error=$('#calendar-picker-error');
      error.textContent=`${min}–${max}${unit} 사이의 정수를 입력해 주세요.`;error.hidden=false;input.setAttribute('aria-invalid','true');input.focus({preventScroll:true});return false;
    }
    picker.value=parsed;picker[picker.part]=parsed;
  }else syncCalendarPickerWheel();
  return true;
}
function setCalendarPickerPart(part){
  if(!calendarPicker||!dialog.open||!['year','month'].includes(part)||calendarPicker.part===part||!readCalendarPickerDraft())return;
  calendarPicker.part=part;calendarPicker.value=calendarPicker[part];renderCalendarPickerMode();
}
function renderCalendarPickerMode(){
  const picker=calendarPicker;if(!picker||!dialog.open)return;
  if(calendarPickerFrame!==null)cancelAnimationFrame(calendarPickerFrame);calendarPickerFrame=null;
  const {part,value,mode}=picker,{min,max,unit,label}=calendarPartRange(part),panel=$('#calendar-picker-panel');
  dialog.querySelectorAll('[data-action="calendar-picker-part"]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.part===part)));
  dialog.querySelectorAll('[data-action="calendar-picker-mode"]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.mode===mode)));
  $('#calendar-picker-error').hidden=true;
  if(mode==='scroll'){
    panel.innerHTML=`<p id="calendar-picker-help" class="calendar-picker-help">위아래로 스크롤한 뒤 ${label==='연도'?'연도를':'월을'} 눌러 주세요.</p><div class="calendar-picker-list" role="group" aria-label="${label} 목록" tabindex="0">${Array.from({length:max-min+1},(_,i)=>i+min).map(number=>`<button type="button" class="calendar-picker-option${number===value?' is-selected':''}" data-action="calendar-picker-value" data-value="${number}" aria-pressed="${number===value}">${number}${unit}</button>`).join('')}</div>`;
    const list=panel.querySelector('.calendar-picker-list'),chosen=list.querySelector('.is-selected');
    list.scrollTop=chosen.offsetTop-(list.clientHeight-chosen.offsetHeight)/2;
    chosen.focus({preventScroll:true});
  }else if(mode==='wheel'){
    panel.innerHTML=`<p id="calendar-picker-help" class="calendar-picker-help">위아래로 돌려 가운데에 맞춰 주세요.</p><div class="calendar-picker-wheel-frame"><div class="calendar-picker-wheel-marker" aria-hidden="true"></div><div id="calendar-picker-wheel" class="calendar-picker-wheel" role="spinbutton" tabindex="0" aria-label="${label} 룰렛" aria-describedby="calendar-picker-help" aria-valuemin="${min}" aria-valuemax="${max}" aria-valuenow="${value}" aria-valuetext="${value}${unit}">${Array.from({length:max-min+1},(_,i)=>i+min).map(number=>`<div class="calendar-picker-wheel-row${number===value?' is-selected':''}" data-action="calendar-picker-value" data-value="${number}" aria-hidden="true">${number}${unit}</div>`).join('')}</div></div>`;
    const wheel=$('#calendar-picker-wheel');wheel.scrollTop=(value-min)*48;
    wheel.addEventListener('scroll',()=>{
      if(calendarPicker!==picker||picker.part!==part||picker.mode!=='wheel'||calendarPickerFrame!==null)return;
      calendarPickerFrame=requestAnimationFrame(()=>{calendarPickerFrame=null;if(calendarPicker===picker&&picker.part===part&&picker.mode==='wheel')syncCalendarPickerWheel();});
    },{passive:true});
    wheel.addEventListener('keydown',event=>{
      const current=min+Math.round(wheel.scrollTop/48),step=part==='year'?10:3;
      const values={ArrowUp:current-1,ArrowDown:current+1,PageUp:current-step,PageDown:current+step,Home:min,End:max};
      if(!Object.hasOwn(values,event.key))return;
      event.preventDefault();setCalendarPickerValue(Math.max(min,Math.min(max,values[event.key])),true);
    });
    wheel.focus({preventScroll:true});
  }else{
    panel.innerHTML=`<label class="calendar-picker-number-label" for="calendar-picker-number">${label} 직접 입력<input id="calendar-picker-number" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="${part==='year'?4:2}" autocomplete="off" enterkeyhint="done" value="${value}" aria-describedby="calendar-picker-help calendar-picker-error"></label><p id="calendar-picker-help" class="calendar-picker-help">${min}–${max}${unit} 사이의 숫자를 입력해 주세요.</p>`;
    const input=$('#calendar-picker-number');
    input.addEventListener('input',()=>{
      const parsed=calendarPartValue(part,input.value);
      if(parsed===null){$('#calendar-picker-preview').textContent='입력한 숫자를 확인해 주세요.';return;}
      input.removeAttribute('aria-invalid');setCalendarPickerValue(parsed);
    });
    input.focus({preventScroll:true});input.select();
  }
  updateCalendarPickerPreview();
}
function setCalendarPickerMode(mode){
  if(!calendarPicker||!dialog.open||!['scroll','wheel','number'].includes(mode)||calendarPicker.mode===mode||!readCalendarPickerDraft())return;
  calendarPicker.mode=mode;calendarPickerMode=mode;renderCalendarPickerMode();
}
function applyCalendarPicker(){
  const picker=calendarPicker;if(!picker||!dialog.open||page!=='planner'||screenEditor)return;
  if(!readCalendarPickerDraft())return;
  const target=calendarWithParts(picker.anchor,picker.year,picker.month);
  dialog.close();
  // Draft changes do not run donation calculations or write personal data.
  // Confirming the same month is also a no-op; render once only on navigation.
  if(target.slice(0,7)!==calendarMonth){selected=target;moveCalendar(target);render();}
  app.querySelector?.('[data-action="calendar-date"]')?.focus({preventScroll:true});
}
function calendarNavigation(range){
  return `<div class="actions calendar-navigation" data-calendar-nav="top" role="group" aria-label="달력 위쪽 날짜 이동"><button type="button" class="icon-button" data-action="calendar-prev" aria-label="이전 달" ${range.previous?'':'disabled'}>‹</button><button type="button" class="quiet" data-action="month-today" aria-label="오늘이 포함된 달 보기">오늘</button><button type="button" class="icon-button" data-action="calendar-next" aria-label="다음 달" ${range.next?'':'disabled'}>›</button></div>`;
}
function navigateCalendar(button,date){
  selected=date;moveCalendar(date);render();
  const replacement=$(`[data-calendar-nav="top"] [data-action="${button.dataset.action}"]`);
  if(!replacement)return;
  const focusTarget=replacement.disabled?$('[data-calendar-nav="top"] [data-action="month-today"]'):replacement;
  focusTarget?.focus({preventScroll:true});
}
function installCalendarSwipe(){
  let swipe=null,suppressClickUntil=0;
  const ready=()=>page==='planner'&&!dialog.open&&!screenEditor;
  const stamp=event=>Number.isFinite(event.timeStamp)?event.timeStamp:Date.now();
  const track=event=>{
    if(!swipe||event.pointerId!==swipe.id)return;
    const dx=Math.abs(event.clientX-swipe.x),dy=Math.abs(event.clientY-swipe.y);
    if(Math.max(dx,dy)>=16)swipe.moved=true;
    if(dy>=16&&dy>dx)swipe.vertical=true;
  };
  app.addEventListener('pointerdown',event=>{
    // A second finger cancels month navigation, leaving pinch zoom to WebView.
    if(swipe&&event.pointerId!==swipe.id){swipe=null;return;}
    swipe=null;suppressClickUntil=0;
    if(!ready()||event.isPrimary===false||event.button!==0||!['touch','pen'].includes(event.pointerType))return;
    const region=event.target.closest?.('.calendar-scroll');
    if(!region||region!==$('.calendar-scroll'))return;
    const bounds=region.getBoundingClientRect();
    swipe={id:event.pointerId,x:event.clientX,y:event.clientY,time:stamp(event),region,anchor:calendarAnchor,
      threshold:Math.max(36,Math.min(72,(bounds.right-bounds.left)*.12)),moved:false,vertical:false};
  },{passive:true});
  app.addEventListener('pointermove',track,{passive:true});
  app.addEventListener('pointercancel',()=>{swipe=null;},{passive:true});
  app.addEventListener('pointerup',event=>{
    if(!swipe||event.pointerId!==swipe.id)return;
    track(event);const gesture=swipe;swipe=null;
    if(!ready()||gesture.region!==$('.calendar-scroll')||gesture.anchor!==calendarAnchor)return;
    // A drag must not turn into a date tap, including after the calendar rerenders.
    if(gesture.moved)suppressClickUntil=Date.now()+400;
    const dx=event.clientX-gesture.x,dy=event.clientY-gesture.y,elapsed=stamp(event)-gesture.time;
    if(gesture.vertical||Math.abs(dx)<gesture.threshold||Math.abs(dx)<Math.abs(dy)*1.5||elapsed<0||elapsed>900)return;
    event.preventDefault();
    const range=calendarWindow(calendarAnchor,calendarView()),target=dx<0?range.next:range.previous;
    if(target){selected=target;moveCalendar(target);render();}
  });
  app.addEventListener('click',event=>{
    // Keyboard and accessibility clicks remain available after a swipe.
    if(event.detail===0||Date.now()>suppressClickUntil||!event.target.closest?.('.calendar-scroll'))return;
    suppressClickUntil=0;event.preventDefault();event.stopPropagation();
  },true);
}
function planListSection(evaluations){return `<details id="long-term-plans" class="card section-gap plan-list"${sectionExpanded('long-term-plans')?' open':''}><summary><span class="summary-title">나의 장기 계획 <span class="badge">${evaluations.length}건</span></span>${sortControl('plans','장기 계획')}</summary><div class="card-head plan-list-head"><div><p>예정일이 오늘이거나 지난 계획은 ‘헌혈 기록으로 남기기’ 또는 ‘삭제’를 선택하세요.</p></div></div>${evaluations.length?planSelectionToolbar()+sortedRows(evaluations,'plans',item=>item.event.date).map(planRow).join(''):empty('아직 세워 둔 계획이 없어요','달력에서 날짜를 누르고 헌혈 종류를 선택해 계획을 추가하세요.','','')}</details>`;}
function planner(){
  const view=calendarView(),range=calendarWindow(calendarAnchor,view);
  const evaluations=inspectPlan(state.records,state.plans,state.rules,restrictions()),invalid=evaluations.filter(x=>!x.ok).length;
  let bars=[];
  if(widgetShown('planner','annual')){
    const [year,month]=today().split('-').map(Number),timeline=[...state.records,...state.plans];
    bars=Array.from({length:12},(_,i)=>{
      const end=new Date(Date.UTC(year,month+i,0)).toISOString().slice(0,10);
      return {month:Number(end.slice(5,7)),end,used:usedInWindow(timeline,end,state.rules)};
    });
  }
  return '<h1 class="sr-only">일정 시뮬레이터</h1>'+incompleteNotice()+(invalid?`<div class="notice error">계획 ${invalid}건이 계산 조건을 충족하지 않습니다. 아래 계획 목록에서 날짜·종류를 조정해 주세요. 뒤 일정도 모든 계획을 실행한다고 가정한 값입니다.</div>`:'')+screenWidgets('planner',{
    calendar:widgetShown('planner','calendar')?`<section class="card calendar-card" data-view="${view}"><div class="calendar-head"><div><h2 class="calendar-period" aria-live="polite"><button type="button" data-action="calendar-date" aria-label="달력 연도·월 선택, 현재 ${Number(calendarMonth.slice(0,4))}년 ${Number(calendarMonth.slice(5))}월" aria-haspopup="dialog">${Number(calendarMonth.slice(0,4))}년 ${Number(calendarMonth.slice(5))}월<span aria-hidden="true">⌄</span></button></h2></div>${calendarNavigation(range)}</div><div class="calendar-scroll" tabindex="0" role="region" aria-label="네 종류의 헌혈 가능 여부가 표시된 월간 달력"><div class="calendar calendar-${view}">${calendarHTML(view,range)}</div></div><div class="legend day-legend" aria-label="날짜 배경색 안내">${displayEnabled('recordHighlight')?'<span><i class="done" aria-hidden="true">✓</i>헌혈 완료</span>':''}<span><i class="offday"></i>토·일요일 / 공휴일(대체·임시 포함)</span><span><i class="manual-restriction"></i>등록한 헌혈 제한</span></div><div class="legend"><span><i class="yes"></i>가능</span><span><i class="limited"></i>제한</span><span><i class="no"></i>과거</span><span><i class="plan"></i>기존 계획</span></div><div class="holiday-sync"><p id="holiday-status" role="status" aria-live="polite"></p><button type="button" class="holiday-refresh" data-action="refresh-holidays" aria-label="공휴일 수동 갱신" aria-describedby="holiday-status" title="공휴일 수동 갱신"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 11 A7 7 0 0 1 18 7 M18 3 V7 H14 M19 13 A7 7 0 0 1 6 17 M6 21 V17 H10"></path></svg></button></div><p class="hint holiday-source">🔃 버튼을 누르고 이번 갱신의 인터넷 사용을 허용한 경우에만 최신 공휴일을 확인합니다. 그전까지 저장된 자료로 표시합니다. 임시공휴일은 자료 제공처에 등록된 뒤 갱신할 수 있습니다. <a href="https://github.com/hyunbinseo/holidays-kr" target="_blank" rel="noopener noreferrer">자료 출처 ↗</a></p></section>`:'',
    plans:widgetShown('planner','plans')?planListSection(evaluations):'',
    restrictions:widgetShown('planner','restrictions')?restrictionList():'',
    annual:`<section class="card section-gap"><div class="card-head"><div><h2>앞으로 12개월의 연간 계산량</h2><p>완료 기록과 모든 계획을 포함한 월말 예상값 · 한도 ${num(state.rules.cap)}mL</p></div></div><div class="annual-bars" role="img" aria-label="${bars.map(b=>`${b.month}월 ${b.used}mL`).join(', ')}">${bars.map(b=>`<div class="annual-bar ${b.used>state.rules.cap?'over':''}" title="${b.end}: ${num(b.used)}mL"><span style="height:${Math.max(3,Math.min(85,b.used/state.rules.cap*85))}px"></span><small>${b.month}월</small></div>`).join('')}</div></section>`
  });
}
function moveRecordPage(index){
  if(!Number.isInteger(index))return;
  recordPageIndex=index;render();
  $('#records-list')?.scrollIntoView({block:'start',behavior:'auto'});
  $('#record-page')?.focus({preventScroll:true});
}
function recordCounts(counts=donationHistorySummary(state.records,today()).total.counts,label='등록된 전체 완료 기록의 헌혈 종류별 횟수'){
  return `<table class="donation-counts" aria-label="${escape(label)}"><thead><tr>${Object.keys(TYPES).map(type=>`<th scope="col">${type==='mixed'?'혈소판<br>혈장':TYPES[type].label}</th>`).join('')}</tr></thead><tbody><tr>${Object.keys(TYPES).map(type=>`<td data-count-type="${type}"><strong>${num(counts[type])}</strong>회</td>`).join('')}</tr></tbody></table>`;
}
function volunteerHoursSection(summary=donationHistorySummary(state.records,today())){
  const year=today().slice(0,4);
  return `<section class="card section-gap volunteer-card" aria-labelledby="volunteer-title"><h2 id="volunteer-title">봉사시간</h2><dl class="volunteer-summary"><div><dt>총 인정 봉사시간</dt><dd data-volunteer-hours="total">${num(summary.total.hours)}<span>시간</span></dd></div><div><dt>${year}년 봉사시간</dt><dd data-volunteer-hours="year">${num(summary.byYear[year]?.hours||0)}<span>시간</span></dd></div></dl><p class="volunteer-basis">2010. 7. 1. 이후 완료 기록 기준 · 헌혈 1회당 4시간</p><div class="volunteer-footer"><a class="volunteer-link" href="${VMS_URL}" target="_blank" rel="noopener noreferrer" aria-label="헌혈실적연계하러가기 · VMS 인터넷 연결">헌혈실적연계하러가기 ↗</a><p class="volunteer-note">VMS 미연계 시<br>봉사실적 미인정</p></div></section>`;
}
function openRecordStatistics(){
  if(screenEditor)return;
  openDialog('연도별 기록','','');
  recordStatistics={mode:'year',year:today().slice(0,4)};
  renderRecordStatistics('#record-statistics-title');
}
function renderRecordStatistics(focus='',summary){
  if(!recordStatistics||!dialog.open)return;
  summary??=donationHistorySummary(state.records,today());const mode=recordStatistics.mode;
  if(!summary.years.includes(recordStatistics.year))recordStatistics.year=summary.years[0];
  const year=recordStatistics.year,annual=summary.byYear[year];
  const cells=period=>Object.keys(TYPES).map(type=>`<td data-stat-count="${type}">${num(period.counts[type])}</td>`).join('')+`<td class="statistics-total" data-stat-count="total">${num(period.count)}</td><td class="statistics-hours" data-stat-hours>${num(period.hours)}</td>`;
  const monthly=mode==='month'?`<div class="statistics-table-wrap"><table class="statistics-months"><caption class="sr-only">${year}년 월별 헌혈 종류별 횟수(회)와 봉사시간(시간)</caption><thead><tr><th scope="col">월</th>${Object.keys(TYPES).map(type=>`<th scope="col">${type==='mixed'?'혈소판<br>혈장':TYPES[type].label}</th>`).join('')}<th scope="col" class="statistics-total">합계</th><th scope="col" class="statistics-hours">봉사<br>시간</th></tr></thead><tbody>${annual.months.map((period,i)=>`<tr data-stat-month="${i+1}"${period.count?'':' class="statistics-empty-month"'}><th scope="row">${i+1}월</th>${cells(period)}</tr>`).join('')}</tbody><tfoot><tr><th scope="row">합계</th>${cells(annual)}</tr></tfoot></table></div>`:'';
  $('#dialog-content').innerHTML=`<header class="statistics-header"><h2 id="record-statistics-title" tabindex="-1">${mode==='year'?'연도별 기록':'월별 기록'}</h2><select id="record-statistics-year" class="statistics-year" aria-label="기록 연도">${summary.years.map(value=>`<option value="${value}"${value===year?' selected':''}>${value}년</option>`).join('')}</select><button type="button" class="close" data-action="close-dialog" aria-label="닫기">×</button><div class="statistics-subhead"><p class="statistics-basis">등록한 완료 기록 기준</p><div class="statistics-view-actions">${mode==='year'?`<button type="button" id="record-statistics-details" class="quiet" data-action="record-statistics-details" aria-controls="record-statistics-panel" aria-label="${year}년 월별 기록 상세보기">상세보기</button>`:`<button type="button" id="record-statistics-summary" class="quiet" data-action="record-statistics-summary" aria-controls="record-statistics-panel"><span aria-hidden="true">‹ </span>연도별 기록으로</button>`}</div></div></header><section id="record-statistics-panel" aria-labelledby="statistics-period-title"><h3 id="statistics-period-title" class="sr-only">${year}년 ${mode==='year'?'전체 기록':'월별 기록'}</h3><dl class="statistics-summary"><div class="statistics-total"><dt>총 헌혈</dt><dd data-stat-total="count">${num(annual.count)}<span>회</span></dd></div><div class="statistics-hours"><dt>봉사시간</dt><dd data-stat-total="hours">${num(annual.hours)}<span>시간</span></dd></div></dl>${mode==='year'?recordCounts(annual.counts,year+'년 헌혈 종류별 횟수'):monthly}${annual.count?'':`<p class="statistics-empty" role="status">${year}년에 등록된 헌혈 기록이 없습니다.</p>`}</section><p class="statistics-note">봉사시간은 2010. 7. 1. 이후 완료 기록 1회당 4시간으로 계산합니다. VMS의 실제 인정·연계 내역과 다를 수 있습니다.</p><div class="card-foot"><button type="button" class="primary statistics-close" data-action="close-dialog">닫기</button></div>`;
  dialog.classList.add('record-statistics-dialog');dialog.setAttribute('aria-labelledby','record-statistics-title');
  if(focus)$(focus)?.focus({preventScroll:true});
}
function setRecordStatisticsMode(mode){
  if(!recordStatistics||!dialog.open||!['year','month'].includes(mode)||recordStatistics.mode===mode)return;
  recordStatistics.mode=mode;renderRecordStatistics(mode==='month'?'#record-statistics-title':'#record-statistics-details');
  dialog.scrollTop=0;
}
function setRecordStatisticsYear(year){
  if(!recordStatistics||!dialog.open)return;
  const summary=donationHistorySummary(state.records,today());if(!summary.years.includes(year))return;
  recordStatistics.year=year;renderRecordStatistics('#record-statistics-year',summary);
}
function recordEntrySection(){return `<section class="card"><div class="record-entry-grid" role="group" aria-label="헌혈 기록 입력과 증명서"><button type="button" class="primary record-entry-button" data-action="add-record">+ 기록 추가</button><button type="button" class="secondary record-entry-button" data-action="issue-certificate" ${demoMode?'disabled':''}><span>헌혈증명서 발급받기</span></button><button type="button" class="secondary record-entry-button" data-action="import-text">여러 기록 추가하기</button><button type="button" class="secondary record-entry-button" data-action="import-certificate">증명서 PDF 등록하기</button></div></section>`;}
function recordHistorySection(){
  const list=state.records.filter(e=>recordFilter==='all'||e.type===recordFilter).sort((a,b)=>b.date.localeCompare(a.date));
  const pages=Math.max(1,Math.ceil(list.length/RECORDS_PER_PAGE));
  recordPageIndex=Math.max(0,Math.min(recordPageIndex,pages-1));
  const start=recordPageIndex*RECORDS_PER_PAGE,visible=list.slice(start,start+RECORDS_PER_PAGE);
  const pagination=list.length?`<nav class="record-pagination" aria-label="헌혈 기록 페이지"><button class="secondary small" data-action="records-prev" ${recordPageIndex===0?'disabled':''} aria-label="이전 기록 페이지">‹ 이전</button><label><span class="sr-only">기록 페이지 선택</span><select id="record-page">${Array.from({length:pages},(_,i)=>`<option value="${i}" ${i===recordPageIndex?'selected':''}>${i+1} / ${pages} 페이지</option>`).join('')}</select></label><button class="secondary small" data-action="records-next" ${recordPageIndex===pages-1?'disabled':''} aria-label="다음 기록 페이지">다음 ›</button><p role="status" aria-live="polite">${recordFilter==='all'?'전체':'선택한 종류'} ${list.length}건 중 ${start+1}–${start+visible.length}건</p></nav>`:'';
  return `<section class="card"><div id="records-list" class="card-head section-gap"><span class="muted" style="font-size:12px">총 ${state.records.length}건</span><select id="record-filter" style="width:150px"><option value="all" ${recordFilter==='all'?'selected':''}>모든 종류</option>${typeOptions(recordFilter)}</select></div>${list.length?`<div class="table-scroll"><table class="record-table" role="table" aria-label="완료한 헌혈 기록"><thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">헌혈일</th><th role="columnheader" scope="col">종류</th><th role="columnheader" scope="col">계산량</th><th role="columnheader" scope="col">관리</th></tr></thead><tbody role="rowgroup">${visible.map(e=>`<tr role="row"><td role="cell" class="record-date"><strong>${fmt(e.date,true)}</strong><br><small>${'일월화수목금토'[weekday(e.date)]}요일</small></td><td role="cell" class="record-type">${typeLabel(e.type)}</td><td role="cell" class="record-amount"><span class="record-amount-label">계산량 </span>${num(amount(e,state.rules))}mL</td><td role="cell" class="record-actions"><div class="actions"><button class="icon-button" data-action="edit-record" data-id="${escape(e.id)}">수정</button><button class="icon-button danger-text" data-action="delete-record" data-id="${escape(e.id)}">삭제</button></div></td></tr>`).join('')}</tbody></table></div>${pagination}`:empty('날짜와 종류, 두 가지만 입력하세요','공식 계정 자동 조회는 연결되어 있지 않습니다. 직접 입력하거나 날짜·종류가 있는 글을 붙여넣어 시작할 수 있어요.')}<p class="intro-note">표의 mL는 설정한 연간 한도 계산값입니다. 실제 성분 채혈액 전체 부피와 같은 의미는 아닙니다.</p></section>`;
}
function recordsPage(){
  const summary=widgetShown('records','counts')||widgetShown('records','volunteer')?donationHistorySummary(state.records,today()):null;
  return '<h1 class="sr-only">헌혈 기록</h1>'+screenWidgets('records',{
    'history-status':widgetShown('records','history-status')?`<div class="notice"><label class="checkline"><input id="history-complete" type="checkbox" ${state.complete?'checked':''}>최근 1년의 헌혈 기록을 빠짐없이 입력했습니다.</label><p class="hint">처음에는 최소 최근 1년 내역을 입력해 주세요. 누락된 기록은 잔여량과 예상일에 영향을 줍니다.</p></div>`:'',
    entry:widgetShown('records','entry')?recordEntrySection():'',
    counts:widgetShown('records','counts')?`<section class="card" aria-label="헌혈 종류별 횟수">${recordCounts(summary.total.counts)}<div class="record-statistics-link"><p class="record-total">총 헌혈 <strong data-record-total>${num(summary.total.count)}</strong>회</p><button type="button" class="quiet" data-action="record-statistics" aria-haspopup="dialog">연도별 기록</button></div></section>`:'',
    history:widgetShown('records','history')?recordHistorySection():'',
    volunteer:widgetShown('records','volunteer')?volunteerHoursSection(summary):''
  });
}

function settingsPage(){return heading('MAKE IT YOURS','계산 기준과 보관','내 기준을 확인하고 기록을 안전하게 옮기세요.')+themeSettings()+donationServiceSettings()+`
  <section class="card start-page-card"><div class="card-head"><div><h2>첫 화면 설정</h2><p>앱을 새로 열 때 표시할 화면을 선택하세요.</p></div></div><label for="start-page">앱 시작 화면</label><select id="start-page" aria-describedby="start-page-help" ${demoMode?'disabled':''}>${Object.entries(START_PAGES).map(([value,label])=>`<option value="${value}" ${startPageChoiceOf(demoMode?realState:state)===value?'selected':''}>${label}</option>`).join('')}</select><p id="start-page-help" class="settings-note">${demoMode?'예시 체험을 종료한 뒤 변경할 수 있습니다.':startPageChoiceOf(state)==='last'?'종료 전에 보던 화면(설정 포함)으로 다시 시작합니다. 팝업과 저장 전 입력은 다시 열지 않습니다. 선택은 자동 저장되며 백업에도 포함됩니다.':'선택하면 자동 저장됩니다. 앱을 다시 열어도 유지되며, 백업에도 포함됩니다.'}</p></section>
  <section class="card display-options-card"><div class="card-head"><div><h2>화면 표시</h2><p>표시 항목을 각각 켜거나 끌 수 있습니다.</p></div></div>${Object.entries(DISPLAY_OPTIONS).map(([key,option])=>{const enabled=displayEnabled(key,demoMode?realState:state);return `<label class="display-toggle" for="display-${key}"><span class="display-toggle-copy"><strong>${option.label}</strong><small id="display-${key}-help">${option.description}</small></span><span class="display-toggle-control"><span aria-hidden="true">${enabled?'켬':'끔'}</span><input type="checkbox" role="switch" id="display-${key}" data-display-option="${key}" aria-describedby="display-${key}-help" ${enabled?'checked':''} ${demoMode?'disabled':''}></span></label>`;}).join('')}${milestoneSetting()}<p class="settings-note">${demoMode?'예시 체험을 종료한 뒤 변경할 수 있습니다.':'선택은 자동 저장되고 백업에 포함됩니다. 표시를 꺼도 기록과 계산 결과는 유지됩니다.'}</p></section>
  <section class="card app-update-card"><div class="card-head"><div><h2>앱 업데이트</h2><p>현재 v4.5.3 · GitHub 정식 배포판</p></div></div><p class="settings-note">버튼을 누르고 데이터 사용 안내에 동의한 경우에만 새 버전을 확인합니다. 새 버전과 APK 용량을 확인한 뒤 기본 브라우저에서 배포 페이지를 열 수 있습니다. APK 다운로드와 설치는 브라우저·Android에서 직접 진행합니다.</p><div class="card-foot" style="justify-content:start"><button type="button" class="primary small" data-action="check-update" ${demoMode?'disabled':''}>업데이트 확인</button></div><p class="settings-note">보안 설정·앱 설치 제한에 따라 업데이트가 완료되지 않을 수 있습니다. 개인이 제작한 비공식 앱이며, 사용·설치·업데이트는 이용자 본인의 판단과 책임으로 진행해 주세요. 중요한 기록은 먼저 백업해 주세요.</p></section>
  <div class="settings-grid"><section class="card"><div class="card-head"><div><h2>연간 계산 기준</h2><p>사용자 지정 계산값을 사용합니다.</p></div></div><form id="rules-form" class="form-stack"><label>연간 한도 (mL)<input name="cap" type="number" min="1" max="100000" step="1" required value="${state.rules.cap}"></label><div class="rules-table"><span class="rule-label">헌혈 종류</span><small>계산량 (mL)</small><small>이후 간격 (일)</small>${Object.entries(TYPES).map(([key,t])=>`<span class="rule-label">${t.label}</span><input aria-label="${t.label} 계산량" name="volume-${key}" type="number" min="1" max="10000" required value="${state.rules.volumes[key]}"><input aria-label="${t.label} 이후 간격" name="wait-${key}" type="number" min="1" max="1000" required value="${state.rules.waits[key]}">`).join('')}</div><div class="two-fields"><label>직전 1년 전혈 한도 (회)<input name="wholeLimit" type="number" min="1" max="1000" value="${state.rules.wholeLimit}" required></label><label>혈소판·혈소판 혈장 성분횟수 조건<input name="componentLimit" type="number" min="1" max="1000" value="${state.rules.componentLimit}" required></label></div><label>정확히 1년 전 같은 날짜의 기록<select name="boundary"><option value="exclude" ${state.rules.boundary==='exclude'?'selected':''}>합산에서 제외</option><option value="include" ${state.rules.boundary==='include'?'selected':''}>합산에 포함</option></select></label><p class="settings-note">1년은 365일 고정이 아닌 달력의 전년 같은 날짜로 계산합니다. 2월 29일의 전년 기준일은 2월 28일입니다. 경계일 포함 여부는 기관 안내와 맞춰 주세요.</p><div class="card-foot"><button type="button" class="secondary small" data-action="reset-rules">처음 기준으로</button><button class="primary small" type="submit">계산 기준 저장</button></div></form></section>
  <div><section class="card"><div class="card-head"><h2>백업과 복원</h2><span class="badge">내 기기 보관</span></div><p class="settings-note">기록·계획·헌혈 제한 기간·계산 설정과 저장된 공휴일 자료는 기기 안에서 암호화해 보관합니다. 앱이나 앱 데이터를 삭제하면 기록도 삭제됩니다. 기기를 바꾸거나 앱을 삭제하기 전에 백업해 주세요. 새 백업에는 기록·계획·계산 기준·헌혈 제한 기간을 비밀번호로 암호화해 넣습니다. 비밀번호를 잊으면 백업을 복원할 수 없습니다. 이전 JSON 백업도 불러올 수 있습니다.</p><div class="card-foot" style="justify-content:start"><button class="primary small" data-action="export-backup">암호화 백업 저장</button><button class="secondary small" data-action="import-backup">백업 불러오기</button><button class="secondary small" data-action="import-certificate">증명서 PDF 불러오기</button></div><p class="settings-note">기기에 저장한 대한적십자사 헌혈확인증명서(개인) PDF에서 날짜·종류를 읽어 검토 후 등록합니다. 인터넷 없이 동작하며 Android 15 이상에서 사용할 수 있습니다. 사진·스캔본은 지원하지 않습니다. 원본 파일은 변경하지 않습니다.</p><input type="file" id="backup-file" accept="application/json,.json" hidden><hr class="divider"><h3>헌혈 계산기 · 안드로이드 4.5.3 · 작은 월간 달력</h3><p class="settings-note">화면과 계산 기능은 인터넷 없이 사용할 수 있습니다. 공휴일 🔃 갱신과 앱 업데이트 확인은 매번 인터넷 사용 안내에 동의해야 연결됩니다. 취소하면 저장된 자료를 유지합니다. 예약·증명서 발급·전자문진과 모든 외부 링크도 매번 데이터 사용 안내를 확인한 뒤 엽니다. 백업은 파일 선택창에서 기기 저장 공간을 선택하면 데이터가 필요하지 않습니다.</p><p class="settings-note">새로 설치하면 기록과 계획은 비어 있습니다. 이전 앱에서 저장한 기록·계획은 위의 ‘백업 불러오기’로 옮겨 주세요. 휴대폰과 태블릿 화면 폭에 맞춰 배치가 자동으로 바뀝니다.</p><div class="actions"><button class="quiet" data-action="install">앱 정보 · 기록 옮기기</button><button class="quiet" data-action="demo">${demoMode?'예시 체험 종료':'예시로 둘러보기'}</button></div></section>
  <section class="card section-gap"><h2>앱 정보와 출처</h2><p class="settings-note">헌혈 계산기는 개인이 제작한 비공식 기록·계획 도구입니다. 대한적십자사 등 헌혈기관의 승인·인증을 받은 앱이 아닙니다.</p><p class="settings-note app-contact">문의: ast9210@aster.cx</p><button type="button" class="secondary license-menu" data-action="open-licenses" aria-haspopup="dialog"><span>오픈소스 라이선스</span><span aria-hidden="true">›</span></button><p class="settings-note">공휴일 자료의 출처와 라이선스 전문을 인터넷 없이 확인할 수 있습니다.</p></section>
  <section class="card section-gap"><h2>계산에 포함되는 것</h2><div class="settings-note"><p>① 오늘 기준 직전 1년의 계산량<br>② 직전 헌혈 종류에 따른 대기 간격<br>③ 전혈 횟수와 혈소판·혈소판 혈장의 성분헌혈 횟수 조건<br>④ 앞선 가상 일정 및 뒤에 잡힌 계획에 미치는 영향<br>⑤ 직접 등록한 헌혈 제한 기간</p><p>기본값 2,160 / 430 / 90 / 45mL는 사용자가 제시한 기준입니다. 실제 성분 채혈액 전체 부피를 뜻하지 않습니다.</p><p>혈소판·혈소판 혈장 계획은 직전 1년의 모든 성분헌혈 횟수(혈장 포함)에 새 1회를 더해 24회 조건을 확인합니다. 혈장만 선택할 때는 이 횟수 제한을 적용하지 않습니다.</p><p><a href="${QUALIFICATION_URL}" target="_blank" rel="noopener noreferrer">대한적십자사 헌혈 자격조건 ↗</a>의 간격·횟수 안내를 참고했습니다. 계산이 맞아도 문진·검사 등에서 헌혈이 제한될 수 있습니다.</p><p>공식 헌혈 기록 자동 조회, 자동 예약, 검사 결과 연동은 제공하지 않습니다.</p></div></section></div></div>`;}

function openDialog(title,description,content){clearCalendarPicker();milestoneDialogPage=null;pendingRules=null;pendingEventChange=null;recordStatistics=null;dialog.classList.remove('record-statistics-dialog');backupTask++;restrictionArchiveOpen=false;dayPopup=null;restrictionEditor=null;layoutPrompt=null;dialog.classList.remove('calendar-date-dialog');dialog.removeAttribute?.('aria-labelledby');$('#dialog-content').innerHTML=`<div class="dialog-head"><div><h2>${title}</h2>${description?`<p>${description}</p>`:''}</div><button class="close" data-action="close-dialog" aria-label="닫기">×</button></div>${content}`;if(!dialog.open)dialog.showModal();}
function openEventConfirmation(pending,title,description,content,label){
  openDialog('<span id="event-change-title" tabindex="-1">'+title+'</span>',description,`${content}<p id="event-change-feedback" class="form-feedback error" role="alert" hidden></p><div class="card-foot"><button type="button" class="secondary" data-action="close-dialog">취소</button><button type="button" class="${pending.kind==='record-edit'?'primary':'primary danger-button'}" data-action="confirm-event-change" id="confirm-event-change">${label}</button></div>`);
  pendingEventChange=pending;dialog.setAttribute('aria-labelledby','event-change-title');$('#event-change-title')?.focus({preventScroll:true});
}
function openRecordDeletion(id){
  const record=state.records.find(row=>row.id===id);if(!record)return;
  openEventConfirmation({kind:'record-delete',before:[clone(record)]},'이 헌혈 기록을 삭제할까요?','확인을 누르면 아래 완료 기록 1건이 삭제됩니다.',`<div class="list-row"><strong>${full(record.date)}</strong>${typeLabel(record.type)}</div><p class="settings-note">총 헌혈 횟수·봉사시간·잔여량과 예상일이 다시 계산됩니다. 최근 1년 기록의 완전성을 다시 확인해 주세요. 삭제 직후 ‘되돌리기’로 복원할 수 있습니다.</p>`,'확인 · 삭제');
}
function requestRecordEdit(before,item){
  openEventConfirmation({kind:'record-edit',before:[clone(before)],item:clone(item)},'헌혈 기록을 수정할까요?','변경 전후 내용을 확인한 뒤 저장해 주세요.',`<dl class="rules-confirm-list"><div><dt>헌혈 날짜</dt><dd><span>${full(before.date)}</span><span aria-hidden="true">→</span><strong>${full(item.date)}</strong></dd></div><div><dt>헌혈 종류</dt><dd><span>${TYPES[before.type].label}</span><span aria-hidden="true">→</span><strong>${TYPES[item.type].label}</strong></dd></div></dl><p class="settings-note">수정하면 봉사시간·잔여량과 예상일을 다시 계산합니다. 헌혈 횟수는 유지됩니다. 취소하면 입력 화면으로 돌아갑니다.</p>`,'확인 · 수정 저장');
}
function confirmEventChange(){
  const pending=pendingEventChange;if(!dialog.open||!pending||pending.applied)return;
  const feedback=$('#event-change-feedback'),button=$('#confirm-event-change'),plans=pending.kind==='plan-delete',rows=plans?state.plans:state.records;
  const error=message=>{feedback.textContent=message;feedback.hidden=false;};
  if(pending.before.some(before=>!rows.some(row=>row.id===before.id&&row.date===before.date&&row.type===before.type))){error('해당 기록이나 계획이 바뀌었습니다. 취소한 뒤 최신 내용을 다시 확인해 주세요.');return;}
  if(pending.kind==='record-edit'){
    const item=pending.item;
    if(!validDate(item.date)||item.date<'1900-01-01'||item.date>today()||!Object.hasOwn(TYPES,item.type)){error('저장할 날짜와 종류를 다시 확인해 주세요.');return;}
    if([...state.records,...state.plans].some(row=>row.id!==item.id&&row.date===item.date)){error('같은 날짜의 기록 또는 계획이 이미 있습니다. 취소한 뒤 날짜를 바꿔 주세요.');return;}
  }
  button.disabled=true;
  const ids=new Set(pending.before.map(row=>row.id));
  const saved=change(()=>{
    if(pending.kind==='record-edit')state.records=state.records.map(row=>row.id===pending.item.id?{...pending.item}:row);
    else if(plans)state.plans=state.plans.filter(row=>!ids.has(row.id));
    else{state.records=state.records.filter(row=>!ids.has(row.id));state.complete=false;}
  },pending.kind==='record-edit'?'헌혈 기록을 수정했습니다.':plans?`계획 ${ids.size}건을 삭제했습니다.`:'기록을 삭제했습니다. 최근 1년 기록의 완전성을 다시 확인해 주세요.');
  if(saved){pending.applied=true;dialog.close();return;}
  error('저장하지 못했습니다. 기존 기록과 계획은 유지됩니다. 저장 공간을 확인한 뒤 다시 시도해 주세요.');button.disabled=false;
}
function showFirstRunNotice(){
  if(storageFailed)return;
  try{
    if(appStorage.getItem(ONBOARDING_KEY)==='1')return;
    // Mark before display so process death, updates and backup restores cannot replay it.
    appStorage.setItem(ONBOARDING_KEY,'1');
  }catch{toast('최초 안내 표시 여부를 저장하지 못했습니다. 저장 공간을 확인해 주세요.');return;}
  // Earlier releases already wrote a saved-state entry, even with zero records.
  if(hadSavedState)return;
  openDialog('처음 이용하시는 분께','헌혈 계산기 이용 안내',`<div class="first-run-notice"><section><h3>비전공자가 만든 비공식 앱입니다</h3><p>헌혈기관의 승인·인증을 받은 앱이 아닙니다. 앱 사용과 데이터 관리의 권한·책임은 사용자에게 있습니다. 실제 헌혈 가능 여부는 헌혈기관의 문진과 검사로 결정됩니다.</p></section><section><h3>기록은 이 기기에 보관합니다</h3><p>제작자는 개인정보를 수집하지 않으며, 별도로 운영하는 데이터 저장 서버가 없습니다. 헌혈 기록과 설정은 이 기기에 암호화해 보관하며, PDF와 암호를 외부로 전송하지 않습니다.</p><p>외부 사이트·앱, 공휴일 갱신과 업데이트는 데이터 사용 안내를 확인한 뒤 연결됩니다. 외부 서비스의 개인정보 처리는 해당 서비스의 정책을 따릅니다.</p></section><section><h3>처음 시작하는 방법</h3><p><strong>헌혈이 처음이라면</strong> ‘일정 시뮬레이터’의 달력에서 날짜와 헌혈 종류를 선택해 계획을 등록하세요. 실제 헌혈을 마친 뒤 ‘나의 장기 계획’에서 ‘헌혈 기록으로 남기기’를 누르면 됩니다.</p><p><strong>헌혈 경험이 있다면</strong> ‘헌혈 기록’ → ‘헌혈증명서 발급받기’에서 증명서 PDF를 발급받아 기기에 저장한 뒤, ‘증명서 PDF 등록하기’로 불러오세요. 내용을 검토하고 등록하면 기존 기록을 한 번에 입력할 수 있습니다.</p></section></div><div class="card-foot"><button type="button" class="primary" data-action="close-dialog">확인하고 시작하기</button></div>`);
}
function openLicenses(){
  openDialog('오픈소스 라이선스','앱에 포함된 고지이며, 인터넷 연결 없이 읽을 수 있습니다.',
    `<section class="license-notice" aria-labelledby="holiday-license-title"><h3 id="holiday-license-title">holidays-kr · 공휴일 데이터</h3><p class="settings-note">저작권자: Hyunbin Seo<br>라이선스: MIT<br>기본 공휴일 자료: 2026. 10. 17. 기준 (2018–2027년)</p><p class="settings-note"><a href="https://github.com/hyunbinseo/holidays-kr" target="_blank" rel="noopener noreferrer">원본 프로젝트 ↗</a> · <a href="https://github.com/hyunbinseo/holidays-kr/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">원본 라이선스 ↗</a><br>외부 링크를 누르면 브라우저가 열리며 인터넷을 사용합니다.</p><pre class="license-text" aria-label="공휴일 데이터 출처 및 MIT 라이선스 전문">${escape(HOLIDAY_DATA_LICENSE)}</pre></section><section class="license-notice"><h3>기타 구성 요소</h3><p class="settings-note">별도의 JavaScript 라이브러리나 CSS 프레임워크는 포함하지 않습니다. 화면 표시, PDF 읽기, 암호화와 기본 글꼴은 기기에 설치된 Android·WebView 기능을 사용합니다.</p><p class="settings-note">공휴일 자료는 사용자가 수동 갱신을 허용했을 때만 내려받습니다. 이 메뉴를 여는 것만으로는 갱신하지 않습니다.</p></section><div class="card-foot"><button type="button" class="primary" data-action="close-dialog">닫기</button></div>`);
}
function planSnapshot(){return JSON.stringify({records:state.records,plans:state.plans,rules:state.rules,restrictions:restrictions()});}
const restrictionRange=item=>`${fmt(item.start,true)} ~ ${fmt(item.end,true)}`;
function restrictionNotice(date){
  const active=activeRestrictions(date,restrictions());
  return active.length?`<div class="notice error restriction-notice"><div><strong>등록한 헌혈 제한이 적용 중입니다.</strong>${active.map(item=>`<p>${escape(restrictionRange(item))}${item.reason?' · '+escape(item.reason):''}</p>`).join('')}</div><button class="quiet" data-action="day" data-date="${date}">확인·수정</button></div>`:'';
}
function restrictionRow(item){return `<div class="restriction-row"><div><strong>${escape(item.reason||'사유 미입력')}</strong><p>${escape(restrictionRange(item))}</p></div><div class="actions"><button type="button" class="secondary small" data-action="restriction-edit" data-id="${escape(item.id)}">수정</button><button type="button" class="quiet danger-text" data-action="restriction-delete" data-id="${escape(item.id)}">삭제</button></div></div>`;}
function restrictionDayDetails(date){
  const active=activeRestrictions(date,restrictions());
  return active.length?`<section class="restriction-day"><h3>등록한 헌혈 제한</h3>${active.map(restrictionRow).join('')}</section>`:'';
}
function restrictionList(){
  const {current}=restrictionGroups();
  return `<section class="card section-gap restriction-card"><details id="restriction-periods" class="restriction-list"${sectionExpanded('restriction-periods')?' open':''}><summary><span class="summary-title">헌혈 제한 기간 <span class="badge">${current.length}건</span></span>${sortControl('restrictions','헌혈 제한 기간')}</summary>${current.length?sortedRows(current,'restrictions').map(restrictionRow).join(''):'<p class="settings-note">현재 1년 범위 안에 등록된 헌혈 제한 기간이 없습니다.</p>'}<div class="restriction-archive-link"><button type="button" class="quiet" data-action="restriction-archive" aria-haspopup="dialog">과거 전체보기 ↗</button></div></details></section>`;
}
function restrictionGroups(){
  const start=stats([],today(),state.rules).start,current=[],archived=[];
  for(const item of restrictions())(item.end<start?archived:current).push(item);
  return {current,archived};
}
function openRestrictionArchive(){
  const rows=sortedRows(restrictionGroups().archived,'archivedRestrictions');
  openDialog('과거 헌혈 제한 내역','종료일이 오늘 기준 1년 범위보다 오래된 내역입니다. 삭제하지 않고 기기에 보관합니다.',`<div class="archive-toolbar"><span class="badge">${rows.length}건</span>${sortControl('archivedRestrictions','과거 헌혈 제한')}</div><div class="archive-restrictions">${rows.length?rows.map(restrictionRow).join(''):'<p class="settings-note">과거 헌혈 제한 내역이 없습니다.</p>'}</div><div class="card-foot"><button type="button" class="primary" data-action="close-dialog">닫기</button></div>`);
  restrictionArchiveOpen=true;
}
function openRestrictionEditor(date,id=null){
  const item=id?restrictions().find(row=>row.id===id):null;
  if(id&&!item){toast('이 제한 기간은 이미 삭제되었습니다.');return;}
  const start=item?.start||date;if(!validAnchorDate(start))return;
  const returnArchive=restrictionArchiveOpen,returnDay=dayPopupDraft(),days=item?daysBetween(item.start,item.end)+1:1;
  openDialog('헌혈 제한 설정','',`<button type="button" class="quiet restriction-back" data-action="restriction-back">‹ ${returnDay?'날짜 선택으로':'돌아가기'}</button><form id="restriction-form" class="form-stack" autocomplete="off" novalidate>
    <label>시작일<input name="start" type="date" value="${start}" min="1900-01-01" max="2199-12-31" required></label>
    <label>헌혈금지사유 <span class="muted">(선택)</span><input name="reason" type="text" value="${escape(item?.reason||'')}" maxlength="80" placeholder="사유를 입력하세요" autocomplete="off" spellcheck="false"></label>
    <label for="restriction-days">헌혈금지기간</label><div class="restriction-stepper"><button type="button" class="secondary" data-action="restriction-less" aria-label="하루 줄이기">−</button><div><input id="restriction-days" name="days" type="number" min="1" max="${RESTRICTION_MAX_DAYS}" step="1" value="${days}" inputmode="numeric" required><span>일</span></div><button type="button" class="secondary" data-action="restriction-more" aria-label="하루 늘리기">＋</button></div>
    <div class="restriction-period"><span>제한 적용 기간</span><strong id="restriction-range"></strong></div>
    <p id="restriction-feedback" class="form-feedback error" role="alert" hidden></p>
    <div class="date-popup-footer"><button type="button" class="secondary" data-action="restriction-back">취소</button><button type="submit" class="primary">제한 저장</button></div></form>`);
  restrictionEditor={id,returnDay,returnArchive,snapshot:JSON.stringify(restrictions())};
  const form=$('#restriction-form');
  form.addEventListener('input',()=>updateRestrictionForm(false));
  form.onsubmit=event=>{event.preventDefault();saveRestriction();};
  updateRestrictionForm(false);
}
function restrictionFormValues(){
  const form=$('#restriction-form');if(!restrictionEditor||!dialog.open||!form)throw Error('헌혈 제한 설정을 다시 열어 주세요.');
  const start=form.elements.start.value,days=Number(form.elements.days.value);
  if(!validAnchorDate(start))throw Error('시작일을 확인해 주세요.');
  if(!/^\d+$/.test(form.elements.days.value)||!Number.isInteger(days)||days<1||days>RESTRICTION_MAX_DAYS)throw Error(`기간은 1~${num(RESTRICTION_MAX_DAYS)}일 사이의 정수로 입력해 주세요.`);
  const end=addDays(start,days-1);if(!validAnchorDate(end))throw Error('종료일은 2199년 12월 31일 이내여야 합니다.');
  return {start,end,reason:normalizeRestrictionReason(form.elements.reason.value)};
}
function updateRestrictionForm(showError){
  const feedback=$('#restriction-feedback'),range=$('#restriction-range');
  try{const values=restrictionFormValues();range.textContent=restrictionRange(values);feedback.hidden=true;feedback.textContent='';return values;}
  catch(error){range.textContent='입력한 내용을 확인해 주세요.';if(showError){feedback.textContent=error.message;feedback.hidden=false;}return null;}
}
function stepRestrictionDays(delta){
  if(!restrictionEditor||!dialog.open)return;
  const input=$('#restriction-form').elements.days,current=Number(input.value);
  input.value=String(Math.min(RESTRICTION_MAX_DAYS,Math.max(1,(Number.isInteger(current)?current:1)+delta)));updateRestrictionForm(false);
}
function returnFromRestrictionEditor(){
  if(!restrictionEditor)return;
  const previous=restrictionEditor.returnDay,archive=restrictionEditor.returnArchive;restrictionEditor=null;
  if(archive){openRestrictionArchive();}
  else if(previous){dayPopup=previous;renderDayPopup();}
  else dialog.close();
}
function saveRestriction(){
  if(!restrictionEditor||!dialog.open)return;
  const values=updateRestrictionForm(true);if(!values)return;
  const editor=restrictionEditor,feedback=$('#restriction-feedback');
  if(editor.snapshot!==JSON.stringify(restrictions())){feedback.textContent='저장된 제한 기간이 바뀌었습니다. 닫은 뒤 다시 확인해 주세요.';feedback.hidden=false;return;}
  try{
    const item={id:editor.id||uid(),...values},next=validateRestrictions(editor.id?restrictions().map(row=>row.id===editor.id?item:row):[...restrictions(),item]);
    if(change(()=>{state.restrictions=next;},'헌혈 제한 기간을 저장했습니다.')){
      if(editor.returnDay||editor.returnArchive){restrictionEditor=editor;returnFromRestrictionEditor();}else{restrictionEditor=null;openDayPopup(values.start);}
    }else{feedback.textContent='저장하지 못했습니다. 저장 공간을 확인한 뒤 다시 시도해 주세요.';feedback.hidden=false;}
  }catch(error){feedback.textContent=error.message;feedback.hidden=false;}
}
function dayPopupDraft(){
  if(!dayPopup)return null;
  const {date,type,includePriorPlans,message}=dayPopup;
  return {date,type,includePriorPlans,message};
}
function deleteRestriction(id){
  if(!restrictions().some(row=>row.id===id))return;
  const previous=dayPopupDraft();
  if(change(()=>{state.restrictions=restrictions().filter(row=>row.id!==id);},'헌혈 제한 기간을 삭제했습니다.')&&previous){dayPopup=previous;renderDayPopup();}
}
function openDayPopup(date){
  restrictionArchiveOpen=false;
  if(!validAnchorDate(date))return;
  const cell=page==='planner'&&!screenEditor&&calendarMonth===date.slice(0,7)
    ?app.querySelector?.(`[data-calendar-date="${date}"]`):null;
  selected=date;moveCalendar(date);
  if(cell){
    const previous=app.querySelector('.day.selected');
    if(previous!==cell){
      previous?.classList.remove('selected');previous?.setAttribute('aria-pressed','false');
      cell.classList.add('selected');cell.setAttribute('aria-pressed','true');
    }
  }else render();
  dayPopup={date,type:state.plans.find(plan=>plan.date===date)?.type||null,includePriorPlans:true};
  renderDayPopup();
}
function renderDayPopup(){
  if(!dayPopup)return;
  const {date}=dayPopup,includePriorPlans=dayPopup.includePriorPlans!==false,snapshot=planSnapshot();
  if(!dayPopup.preview||dayPopup.snapshot!==snapshot||dayPopup.preview.includePriorPlans!==includePriorPlans){
    const before=state.plans.filter(plan=>plan.date<date);
    const previewPlans=includePriorPlans?state.plans:state.plans.filter(plan=>plan.date>=date);
    // A same-day saved plan is represented by the selected candidate, once only.
    const baseline=stats(includePriorPlans&&before.length?[...state.records,...before]:state.records,date,state.rules);
    dayPopup.preview={includePriorPlans,priorCount:before.length,baseline,...availabilityForDate(date,state.records,previewPlans,state.rules,restrictions())};
    dayPopup.snapshot=snapshot;
  }
  const {record,plan,choices,baseline,priorCount}=dayPopup.preview;
  const past=date<today(),due=plan&&!record&&date<=today(),readOnly=!!record||past,blocked=activeRestrictions(date,restrictions()).length>0;
  const chosen=record?.type||dayPopup.type,choice=choices.find(item=>item.type===chosen),result=choice?.result;
  const hasSelection=!record&&!!result,used=hasSelection?result.projected:baseline.used,remaining=hasSelection?result.remaining:baseline.remaining;
  const summary=`<section class="date-popup-summary" aria-label="선택일 기준 연간 계산량"><p class="date-popup-range">${fmt(baseline.start,true)} ~ ${fmt(baseline.end,true)} · 한도 ${num(state.rules.cap)}mL</p><div class="date-popup-totals" aria-live="polite" aria-atomic="true"><span>${hasSelection?'선택 후':'선택일'} 연간 계산량<strong>${num(used)} <small>mL</small></strong></span><span>${hasSelection?'선택 후':'선택일'} 잔여량<strong class="${remaining<0?'negative':'positive'}">${num(remaining)} <small>mL</small></strong></span></div>${hasSelection?`<p class="date-popup-note">${TYPES[chosen].label} ${num(state.rules.volumes[chosen])}mL 반영 · 선택 전 잔여 ${num(baseline.remaining)}mL</p>`:''}${priorCount?`<label class="date-popup-plan-toggle"><input id="day-prior-plans" type="checkbox" data-action="day-prior-plans" ${includePriorPlans?'checked':''}><span>앞선 헌혈 계획 ${priorCount}건 포함</span></label><p class="date-popup-preview-note">이 팝업의 미리보기에만 적용되며 저장된 계획은 유지됩니다.</p>`:''}</section>`;
  const [year,month,day]=date.split('-').map(Number);
  let detail='';
  if(record)detail=`<p class="date-popup-note">${TYPES[record.type].label} 헌혈 기록이 저장되어 있습니다.</p>`;
  else if(past&&!plan)detail='<p class="date-popup-note">지난 날짜입니다. 실제로 헌혈하셨다면 기록을 추가해 주세요.</p>';
  else if(!past&&result){
    const warnings=[...result.issues.map(issue=>issue.text),...result.conflicts.map(conflict=>`${full(conflict.event.date)} ${TYPES[conflict.event.type].label} 계획에 영향: ${conflict.issues.map(issue=>issue.text).join(' / ')}`)];
    detail=warnings.length?`<div class="date-popup-warning" role="note"><strong>계산상 제한이 있는 가정입니다.</strong><ul>${warnings.map(warning=>`<li>${escape(warning)}</li>`).join('')}</ul></div>`:'<p class="date-popup-note">입력된 기록과 선택한 계획 포함 여부를 기준으로 계산한 결과입니다.</p>';
  }else if(!past)detail='<p class="date-popup-note">종류를 선택하면 잔여량에 반영됩니다. 다시 누르면 선택이 취소됩니다.</p>';
  if(plan&&!record)detail+=`<div class="date-popup-plan"><div><strong>${due?'헌혈하셨나요?':'저장된 계획'}</strong><span>${TYPES[plan.type].label}${due?' 예정이었던 날입니다.':' 계획을 변경하거나 취소할 수 있어요.'}</span></div><div class="date-popup-plan-actions">${due&&!past?'<button type="button" class="secondary" data-action="day-complete">기록으로 남기기</button>':''}<button type="button" class="quiet danger-text" data-action="day-delete">계획 취소</button></div></div>`;
  detail+=restrictionDayDetails(date)+`<button type="button" class="secondary restriction-entry" data-action="restriction-new">헌혈 제한 사유·기간 입력 <span aria-hidden="true">›</span></button>`;
  if(dayPopup.message)detail+=`<p class="date-popup-warning" role="status">${escape(dayPopup.message)}</p>`;
  const confirmAction=record?'day-edit-record':past?(plan?'day-complete':'day-add-record'):'day-confirm';
  const confirmLabel=record?'기록 수정':past?(plan?'헌혈 기록으로 남기기':'이 날짜 기록 추가'):result&&!result.ok?'제한 있는 가정으로 저장':'선택 완료';
  $('#dialog-content').innerHTML=`<header class="date-popup-head"><span class="date-popup-year">${year}년</span><h2 id="date-popup-title" tabindex="-1">${month}월 ${day}일 <span>${'일월화수목금토'[weekday(date)]}요일</span></h2><div id="date-popup-occasion" aria-live="polite" aria-atomic="true">${popupDateNames(date)}</div><button type="button" class="date-popup-close" data-action="close-dialog" aria-label="날짜 상세 닫기">×</button></header>${summary}<div class="date-popup-choices" role="group" aria-label="헌혈 종류 선택">${choices.map(({type,result})=>{
    const active=chosen===type,status=record?(record.type===type?'완료':'—'):blocked?'제한':past?'과거':result.ok?'가능':'제한';
    const tone=record?'neutral':blocked?'restricted':readOnly?'neutral':result.ok?'available':'restricted';
    return `<button type="button" class="date-popup-choice ${tone}${active?' is-selected':''}" data-action="day-type" data-type="${type}" aria-pressed="${active}" ${readOnly?'disabled':''}><span class="date-popup-check" aria-hidden="true">${active?'✓':''}</span><strong>${TYPES[type].label}</strong><span class="date-popup-status">${status}</span></button>`;
  }).join('')}</div><div class="date-popup-detail">${detail}</div><div class="date-popup-footer"><button type="button" class="secondary" data-action="close-dialog">취소</button><button type="button" class="primary${!readOnly&&result&&!result.ok?' danger-button':''}" data-action="${confirmAction}" ${!readOnly&&!chosen?'disabled':''}>${confirmLabel}</button></div>`;
  dialog.classList.add('calendar-date-dialog');dialog.setAttribute('aria-labelledby','date-popup-title');
  if(!dialog.open){dialog.showModal();$('#date-popup-title')?.focus({preventScroll:true});}
}
function selectDayType(type){
  if(!dayPopup||!dialog.open||!Object.hasOwn(TYPES,type)||dayPopup.date<today()||state.records.some(row=>row.date===dayPopup.date))return;
  dayPopup.type=dayPopup.type===type?null:type;dayPopup.message='';renderDayPopup();
  dialog.querySelector?.(`[data-action="day-type"][data-type="${type}"]`)?.focus({preventScroll:true});
}
function toggleDayPriorPlans(){
  if(!dayPopup||!dialog.open)return;
  dayPopup.includePriorPlans=dayPopup.includePriorPlans===false;dayPopup.message='';renderDayPopup();
  dialog.querySelector?.('#day-prior-plans')?.focus({preventScroll:true});
}
function currentDayPopup(){
  if(!dayPopup||!dialog.open)return false;
  if(dayPopup.snapshot!==planSnapshot()){
    dayPopup.message='기록이나 계획이 바뀌었습니다. 다시 계산한 내용을 확인해 주세요.';renderDayPopup();return false;
  }
  return true;
}
function confirmDayPlan(){
  if(!currentDayPopup())return;
  const {date,type}=dayPopup;
  if(!Object.hasOwn(TYPES,type)||state.records.some(row=>row.date===date))return;
  if(date<today()){dayPopup.message='날짜가 지났습니다. 헌혈 기록으로 남기거나 계획을 취소해 주세요.';renderDayPopup();return;}
  const plan=state.plans.find(row=>row.date===date);
  if(plan?.type===type){dialog.close();return;}
  const item={id:plan?.id||uid(),date,type};
  if(change(()=>{if(plan)state.plans=state.plans.map(row=>row.id===plan.id?item:row);else state.plans.push(item);},`${fmt(date)} ${TYPES[type].label} 계획을 ${plan?'변경':'추가'}했습니다.`))dialog.close();
  else dayPopupSaveError();
}
function dayPopupSaveError(){if(dayPopup){dayPopup.message='저장하지 못했습니다. 기존 기록은 유지됩니다. 저장 공간을 확인하고 다시 시도해 주세요.';renderDayPopup();}}
function completeDayPlan(){
  if(!currentDayPopup())return;
  const plan=state.plans.find(row=>row.date===dayPopup.date);
  if(plan&&plan.date<=today()){if(completePlan(plan.id))dialog.close();else dayPopupSaveError();}
}
function deleteDayPlan(){
  if(!currentDayPopup())return;
  const plan=state.plans.find(row=>row.date===dayPopup.date);
  if(plan)openPlanDeletion(false,plan.id,dayPopup.date);
}
function editDayRecord(){
  if(!currentDayPopup())return;
  const {date}=dayPopup,record=state.records.find(row=>row.date===date);
  if(date<=today()&&!state.plans.some(row=>row.date===date))openEditor('record',record?.id||null,date);
}
function openEditor(kind,id=null,date=null,type=null){
  const list=kind==='record'?state.records:state.plans,found=id?list.find(x=>x.id===id):null,e=found?clone(found):null;if(id&&!e)return;
  openDialog(`${e?'수정하기':kind==='record'?'헌혈 기록 추가':'가상 일정 추가'}`,kind==='record'?'실제로 헌혈한 날짜와 종류를 입력하세요.':'완료 기록과 분리해 계획만 저장합니다.',`<form id="event-form" class="form-stack" data-kind="${kind}" data-id="${e?escape(e.id):''}"><label>헌혈 날짜<input name="date" type="date" required value="${date||e?.date||today()}" min="${kind==='record'?'1900-01-01':e?.date<today()?e.date:today()}" max="${kind==='record'?today():'2199-12-31'}"></label><label>헌혈 종류<select name="type">${typeOptions(type||e?.type||'whole')}</select></label><div id="event-feedback" class="form-feedback"></div><div class="card-foot"><button type="button" class="secondary" data-action="close-dialog">취소</button><button class="primary" type="submit">${e?'수정 저장':kind==='record'?'기록 저장':'가정 저장'}</button></div></form>`);
  const form=$('#event-form');const update=()=>{const d=form.elements.date.value,t=form.elements.type.value;if(!validDate(d)){$('#event-feedback').textContent='날짜를 선택해 주세요.';return;}const records=state.records.filter(x=>x.id!==e?.id),plans=state.plans.filter(x=>x.id!==e?.id);const r=simulate({id:e?.id||'__candidate__',date:d,type:t},records,plans,state.rules,restrictions());$('#event-feedback').classList.toggle('error',!r.ok);$('#event-feedback').innerHTML=`연간 한도 계산값: <strong>${num(state.rules.volumes[t])}mL</strong><br>이후 최소 간격: <strong>${state.rules.waits[t]}일</strong><br>해당 날짜 실행 후 잔여: <strong>${num(r.remaining)}mL</strong>${r.issues.map(i=>`<br>${escape(i.text)}`).join('')}${r.conflicts.map(c=>`<br>${c.event.date} 계획에 영향: ${escape(c.issues.map(i=>i.text).join(' / '))}`).join('')}${kind==='record'&&!r.ok?'<br>실제 완료 기록은 입력한 사실대로 저장하고 계산 조건과 다른 부분을 확인해 주세요.':''}`;};form.addEventListener('input',update);update();
  form.addEventListener('submit',event=>{event.preventDefault();const d=form.elements.date.value,t=form.elements.type.value;if(!validDate(d)||d<'1900-01-01'||d>'2199-12-31'||kind==='record'&&d>today()||kind==='plan'&&!e&&d<today()||!Object.hasOwn(TYPES,t)){toast('저장할 날짜와 종류를 확인해 주세요.');return;}if([...state.records,...state.plans].some(x=>x.id!==e?.id&&x.date===d)){toast('같은 날짜의 기록 또는 계획이 이미 있습니다.');return;}const item={id:e?.id||uid(),date:d,type:t};if(kind==='record'&&e){requestRecordEdit(e,item);return;}if(change(()=>{const target=kind==='record'?state.records:state.plans;const ix=target.findIndex(x=>x.id===item.id);if(ix>=0)target[ix]=item;else target.push(item);},'저장했습니다.'))dialog.close();});
}
function openTextImport(){
  openDialog('여러 기록 붙여넣기','한 줄에 날짜와 헌혈 종류를 적어 주세요.',`<label>헌혈 기록<textarea id="import-text" placeholder="2026-01-05 전혈\n2026-03-06 혈소판혈장\n2026-03-20 혈장"></textarea></label><p class="hint">YYYY-MM-DD, YYYY.MM.DD, YYYY/MM/DD 형식을 읽습니다. 이미지 자동 인식 기능은 아직 없습니다.</p><div id="import-preview"></div><div class="card-foot"><button class="secondary" id="parse-import">내용 확인</button><button class="primary" id="save-import" disabled>기록 가져오기</button></div>`);
  let pending=[];$('#import-text').addEventListener('input',()=>{$('#save-import').disabled=true;pending=[];$('#import-preview').innerHTML='';});
  $('#parse-import').onclick=()=>{const result=parseLines($('#import-text').value),errors=[...result.errors],seen=new Set([...state.records,...state.plans].map(e=>e.date)),accepted=[],duplicates=[];
    for(const row of result.rows){if(row.date>today()||row.date<'1900-01-01'){errors.push(`${row.line}번째 줄: 완료 기록의 날짜를 확인해 주세요.`);continue;}if(seen.has(row.date)){duplicates.push(row.date);continue;}seen.add(row.date);accepted.push({id:uid(),date:row.date,type:row.type});}
    pending=accepted;$('#import-preview').innerHTML=`${errors.length?`<div class="notice error">${errors.map(escape).join('<br>')}<br>오류를 고친 뒤 다시 확인해 주세요.</div>`:''}${duplicates.length?`<div class="notice">중복 날짜 ${duplicates.length}건은 건너뜁니다. 같은 날짜의 종류가 다르면 기존 기록을 직접 수정해 주세요.</div>`:''}<div class="table-preview">${accepted.map(e=>`<div class="list-row"><strong>${e.date}</strong>${typeLabel(e.type)}<span>${state.rules.volumes[e.type]}mL</span></div>`).join('')}</div><p class="count-row">가져올 기록 ${accepted.length}건</p>`;$('#save-import').disabled=errors.length>0||accepted.length===0;};
  $('#save-import').onclick=()=>{if(!pending.length)return;const rows=pending;if(change(()=>state.records.push(...rows),`${rows.length}건의 기록을 가져왔습니다.`))dialog.close();};
}
function download(name,data,type){if(!window.BloodNoteAndroid){toast('파일 저장 기능을 열지 못했습니다. 앱을 다시 시작해 주세요.');return;}window.BloodNoteAndroid.saveText(name,type,String(data));toast('파일을 저장할 위치를 선택해 주세요.');}
function requestBackupPassword(title,confirm,perform){
  openDialog(title,confirm?'비밀번호는 이 기기에 저장하지 않습니다. 잊으면 백업을 복원할 수 없습니다.':'백업을 저장할 때 정한 비밀번호를 입력해 주세요.',`<form id="backup-password-form" class="form-stack"><label>백업 비밀번호<input name="password" type="password" minlength="10" maxlength="1024" required autocomplete="off"></label>${confirm?'<label>비밀번호 확인<input name="confirm" type="password" minlength="10" maxlength="1024" required autocomplete="off"></label>':''}<p id="backup-password-status" class="settings-note" role="status">10자 이상으로 입력해 주세요. 인터넷은 사용하지 않습니다.</p><div class="card-foot"><button type="button" class="secondary" data-action="close-dialog">취소</button><button class="primary" type="submit">${confirm?'암호화하여 저장':'백업 열기'}</button></div></form>`);
  const ticket=backupTask;
  const form=$('#backup-password-form'),status=$('#backup-password-status'),button=form.querySelector('[type="submit"]');
  let busy=false;
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(busy)return;
    const password=form.elements.password.value;
    if(password.length<10||password.length>1024){status.textContent='비밀번호를 10~1,024자로 입력해 주세요.';return;}
    if(confirm&&password!==form.elements.confirm.value){status.textContent='입력한 두 비밀번호가 다릅니다.';return;}
    busy=true;button.disabled=true;form.reset();status.textContent=confirm?'백업을 암호화하고 있습니다…':'백업을 열고 있습니다…';
    const active=()=>ticket===backupTask&&dialog.open;
    try{await perform(password,active);}catch(error){if(active())status.textContent=error.message;}
    finally{busy=false;button.disabled=false;}
  });
}
function exportBackup(){
  requestBackupPassword('암호화 백업 저장',true,async(password,active)=>{
    const encrypted=await encryptBackup(JSON.stringify(state),password);
    if(!active())return;
    dialog.close();download(`blood-note-backup-${today()}${demoMode?'-example':''}.json`,encrypted,'application/json');
  });
}
function installHelp(){openDialog('헌혈 계산기 4.5.3','작은 월간 달력',`<div class="modal-message"><p>화면, 기록 저장, 계산, 일정 계획은 인터넷 없이 사용할 수 있습니다. 공휴일 자료는 달력의 🔃 버튼을 누르고 이번 갱신의 인터넷 사용을 허용해야 갱신합니다. 앱 업데이트는 설정에서 직접 확인하고 데이터 사용에 동의했을 때만 연결합니다.</p><p class="settings-note">이전 앱에서 저장한 백업이 있다면 ⚙ 설정의 ‘백업 불러오기’를 통해 기록과 계획을 옮길 수 있습니다.</p><p class="settings-note">기록은 이 기기의 앱 저장 공간에 보관됩니다. 앱 삭제나 앱 데이터 삭제 전에 백업 파일을 저장해 주세요.</p></div>`);}
function toggleDemo(){
  selectedPlanIds.clear();
  if(demoMode){state=realState;realState=null;demoMode=false;toast('내 기록으로 돌아왔습니다.');}
  else{realState=state;state=fresh();state.complete=true;state.records=[[-330,'whole'],[-250,'whole'],[-170,'whole'],[-90,'whole'],[-30,'mixed'],[-16,'mixed']].map(([offset,type])=>({id:uid(),date:addDays(today(),offset),type}));demoMode=true;toast('예시 데이터입니다. 실제 기록에는 저장되지 않습니다.');}
  setPage('dashboard');
}
app.addEventListener('toggle',e=>saveSection(e.target),true);
app.addEventListener('change',e=>{
  if(e.target.dataset?.listSort){saveListSort(e.target.dataset.listSort,e.target.value);return;}
  if(e.target.matches?.('[data-theme-option]')&&e.target.checked){saveTheme(e.target.value);return;}
  if(e.target.matches?.('[data-donation-service]')&&e.target.checked){saveDonationService(e.target.value);return;}
  if(e.target.id==='start-page'){saveStartPage(e.target.value);return;}
  if(e.target.dataset.displayOption){saveDisplayOption(e.target.dataset.displayOption,e.target.checked);return;}
  if(e.target.id==='select-all-plans'){selectedPlanIds.clear();if(e.target.checked)state.plans.forEach(plan=>selectedPlanIds.add(plan.id));updatePlanSelectionUI();}
  if(e.target.dataset.planSelect){const id=e.target.dataset.planSelect;if(e.target.checked)selectedPlanIds.add(id);else selectedPlanIds.delete(id);updatePlanSelectionUI();}
  if(e.target.id==='record-filter'){recordFilter=e.target.value;recordPageIndex=0;render();}
  if(e.target.id==='record-page')moveRecordPage(Number(e.target.value));
  if(e.target.id==='history-complete')change(()=>state.complete=e.target.checked,e.target.checked?'기록 입력 완료로 표시했습니다.':'입력 기록 기준 예상값으로 표시합니다.');
  if(e.target.id==='backup-file'){
    const file=e.target.files?.[0];
    // Clear only the chooser so cancelling or retrying the same file fires change again.
    e.target.value='';
    void restoreBackup(file);
  }
});
let certificateStage=null;
function openCertificateImport(){
  if(demoMode){toast('예시 체험을 종료한 뒤 내 증명서를 불러와 주세요.');return;}
  if(storageFailed){toast('기록 저장 공간을 확인한 뒤 다시 시도해 주세요. 먼저 백업을 보관해 주세요.');return;}
  if(!window.BloodNoteAndroid?.importCertificate){toast('증명서 PDF 가져오기는 Android 15 이상의 헌혈 계산기 앱에서 사용할 수 있습니다.');return;}
  if(certificateStage&&dialog.open)return;
  openDialog('증명서 PDF 등록 안내','파일 선택 전에 확인해 주세요.',`<div class="modal-message"><p>다음 단계에서 스마트폰의 파일 선택창이 열립니다. 기기에 저장한 헌혈증명서 PDF를 직접 선택해 주세요.</p><p class="settings-note">선택한 파일 하나만 임시 읽기 권한으로 확인하며, 전체 저장소 접근 권한은 요청하지 않습니다. PDF 분석은 기기 안에서 진행하고 원본은 변경하지 않습니다.</p><p class="settings-note">암호가 있는 PDF는 기기 안에서 입력해 열 수 있습니다. 검토 후 등록해야 헌혈 기록에 반영됩니다.</p>${CERTIFICATE_PRIVACY_NOTICE}</div><div class="card-foot"><button type="button" class="secondary" data-action="close-dialog">취소</button><button type="button" class="primary" data-action="certificate-choose-file">PDF 선택하기</button></div>`);
  certificateStage={phase:'permission'};
}
function chooseCertificateFile(){
  if(demoMode||storageFailed||!dialog.open||certificateStage?.phase!=='permission')return;
  certificateStage={phase:'reading',page:0,selected:new Set()};
  openDialog('증명서 PDF 불러오기','기기에 저장한 헌혈확인증명서(개인)를 선택해 주세요.',`<div class="certificate-progress" aria-live="polite"><strong id="certificate-progress-label">파일 선택을 기다리고 있습니다.</strong><progress id="certificate-progress" max="100" value="0"></progress><p class="settings-note">파일은 기기 안에서만 읽습니다. 잠긴 PDF는 암호를 입력해 열 수 있으며, 암호는 저장·전송하지 않습니다. 검토 후 등록 버튼을 눌러야 기록에 반영됩니다.</p></div><div class="card-foot"><button class="secondary" data-action="close-dialog">취소</button></div>`);
  try{window.BloodNoteAndroid.importCertificate();}
  catch{certificateStage=null;openDialog('파일 선택 중단','파일 선택창을 열지 못했습니다. 다시 시도해 주세요.','<div class="card-foot"><button class="primary" data-action="close-dialog">닫기</button></div>');}
}
function updateCertificateSelection(){
  if(!certificateStage||certificateStage.phase!=='review')return;
  const count=certificateStage.selected.size,button=$('[data-action="certificate-commit"]');
  if(button){button.disabled=count===0;button.textContent=`선택한 ${count}건 등록`;}
  const summary=$('#certificate-selection');if(summary)summary.textContent=`${count}건 선택`;
}
function renderCertificateReview(){
  const stage=certificateStage;if(!stage?.review)return;
  const rows=stage.review,perPage=20,pages=Math.ceil(rows.length/perPage);
  stage.page=Math.max(0,Math.min(pages-1,stage.page));
  const visible=rows.slice(stage.page*perPage,(stage.page+1)*perPage);
  const fresh=rows.filter(row=>['new','plan'].includes(row.status)).length;
  const duplicate=rows.filter(row=>!row.selectable).length;
  const conflicts=rows.filter(row=>['conflict','plan-conflict'].includes(row.status)).length;
  const status=row=>row.status==='new'?'새 기록':row.status==='duplicate'?'이미 등록됨':row.status==='file-duplicate'?'파일 안의 중복':row.status==='plan'?'계획 → 기록':`${row.status==='conflict'?'기존 기록':'계획'} ${TYPES[row.existingType].label} → ${TYPES[row.type].label}`;
  openDialog('헌혈 기록 검토',`PDF ${stage.payload.pages}쪽에서 ${rows.length}건을 읽었습니다.`,`
    <div class="certificate-summary"><span>새 기록 <strong>${fresh}</strong></span><span>중복 <strong>${duplicate}</strong></span><span>종류 확인 <strong>${conflicts}</strong></span></div>
    <p class="settings-note">중복은 다시 등록하지 않습니다. 종류가 다른 항목은 선택한 경우에만 PDF 내용으로 수정합니다. 같은 날짜의 계획은 기록으로 옮깁니다.</p>
    <div class="certificate-toolbar"><span id="certificate-selection" aria-live="polite"></span><div class="actions"><button class="quiet" data-action="certificate-select-new">새 기록 선택</button><button class="quiet" data-action="certificate-select-none">선택 해제</button></div></div>
    <div class="certificate-list">${visible.map(row=>`<label class="certificate-row ${row.selectable?'':'is-duplicate'}"><input type="checkbox" data-certificate-index="${row.index}" ${stage.selected.has(row.index)?'checked':''} ${row.selectable?'':'disabled'} aria-label="${escape(row.date)} ${TYPES[row.type].label} ${escape(status(row))}"><span><strong>${escape(row.date)}</strong><span class="certificate-type">${TYPES[row.type].label}</span><small>${row.page}쪽 · ${escape(status(row))}</small></span></label>`).join('')}</div>
    <div class="certificate-pagination"><button class="secondary small" data-action="certificate-prev" ${stage.page===0?'disabled':''} aria-label="이전 기록">‹ 이전</button><span>${stage.page+1} / ${pages}</span><button class="secondary small" data-action="certificate-next" ${stage.page===pages-1?'disabled':''} aria-label="다음 기록">다음 ›</button></div>
    ${CERTIFICATE_PRIVACY_NOTICE}
    <div class="card-foot certificate-confirm"><button class="secondary" data-action="close-dialog">취소</button><button class="primary" data-action="certificate-commit"></button></div>`);
  updateCertificateSelection();
  dialog.scrollTop=0;
}
function commitCertificateImport(){
  const stage=certificateStage;if(stage?.phase!=='review')return;
  try{
    const current=reviewCertificate(stage.payload,state.records,state.plans,today());
    if(current.some((row,i)=>row.status!==stage.review[i].status||row.existingType!==stage.review[i].existingType)){
      stage.review=current;stage.selected=new Set(current.filter(row=>row.selected).map(row=>row.index));renderCertificateReview();
      toast('기존 기록이 변경되어 검토 목록을 새로 확인해 주세요.');return;
    }
    const merged=mergeCertificate(state,stage.payload,[...stage.selected],today(),uid),next=validateState(merged.state),before=clone(state);
    // Write once before touching the visible state. Quota errors cannot leave a partial import.
    appStorage.setItem(KEY,JSON.stringify(next));
    state=next;recordPageIndex=0;recordFilter='all';certificateStage=null;dialog.close();render();
      toast(`${merged.added}건 추가${merged.updated?` · ${merged.updated}건 수정`:''}${merged.converted?` · 계획 ${merged.converted}건 완료`:''}`,()=>{
      const restored=startPageChoiceOf(before)==='last'?{...before,lastPage:page}:before;
      try{appStorage.setItem(KEY,JSON.stringify(restored));state=restored;render();}catch{toast('되돌리기를 저장하지 못했습니다. 저장 공간을 확인해 주세요.');}
    });
  }catch(error){toast('등록하지 못했습니다. '+(error.name==='QuotaExceededError'?'저장 공간을 확인해 주세요.':error.message));}
}
window.bloodNoteCertificateEvent=(phase,payload)=>{
  if(!certificateStage||certificateStage.phase!=='reading')return;
  if(phase==='cancelled'){certificateStage=null;dialog.close();return;}
  if(phase==='password'){const label=$('#certificate-progress-label');if(label)label.textContent='PDF 암호 입력을 기다리고 있습니다.';return;}
  if(phase==='error'){
    certificateStage=null;
    const title=payload?.code==='future-date'||payload?.code==='current-date'?'날짜 설정을 확인해 주세요.':payload?.code==='invalid-row'?'증명서 내용을 확인해 주세요.':'증명서를 읽지 못했습니다.';
    openDialog(title,'기존 기록은 변경되지 않았습니다.',`<p class="modal-message">${escape(payload?.message||'파일을 다시 확인해 주세요.')}</p><div class="card-foot"><button class="secondary" data-action="close-dialog">닫기</button></div>`);return;
  }
  if(phase==='reading'||phase==='progress'){
    const label=$('#certificate-progress-label'),progress=$('#certificate-progress');
    if(label)label.textContent=phase==='reading'?'PDF를 읽을 준비를 하고 있습니다.':`${payload.done} / ${payload.total}쪽 확인 중`;
    if(progress&&phase==='progress'){progress.max=payload.total;progress.value=payload.done;}return;
  }
  if(phase==='ready'){
    try{
      const review=reviewCertificate(payload,state.records,state.plans,today());
      certificateStage={phase:'review',payload,review,page:0,selected:new Set(review.filter(row=>row.selected).map(row=>row.index))};
      renderCertificateReview();
    }catch(error){window.bloodNoteCertificateEvent('error',{code:error.code,message:error.message});}
  }
};
dialog.addEventListener('change',e=>{
  if(e.target.id==='record-statistics-year'){setRecordStatisticsYear(e.target.value);return;}
  if(e.target.dataset?.listSort){saveListSort(e.target.dataset.listSort,e.target.value);return;}
  if(e.target.dataset?.certificateIndex!==undefined&&certificateStage?.phase==='review'){const i=Number(e.target.dataset.certificateIndex);if(certificateStage.review[i]?.selectable){if(e.target.checked)certificateStage.selected.add(i);else certificateStage.selected.delete(i);updateCertificateSelection();}}
});
// Require a tap that both starts and ends outside the panel. Padding and drags
// from inside the panel must not discard an editor or a pending date selection.
let backdropTap=false;
function outsideDialog(event){
  if(event.target!==dialog)return false;
  const bounds=dialog.getBoundingClientRect();
  return event.clientX<bounds.left||event.clientX>bounds.right||event.clientY<bounds.top||event.clientY>bounds.bottom;
}
dialog.addEventListener('pointerdown',event=>{backdropTap=event.isPrimary!==false&&event.button===0&&outsideDialog(event);});
dialog.addEventListener('pointercancel',()=>{backdropTap=false;});
dialog.addEventListener('click',event=>{
  const dismiss=backdropTap&&outsideDialog(event);backdropTap=false;
  if(dismiss&&dialog.open){event.preventDefault();event.stopPropagation();dialog.close();}
});
dialog.addEventListener('close',()=>{
  if(dialog.open)return;
  const milestoneSource=milestoneDialogPage;milestoneDialogPage=null;
  // Discard closed forms, plan previews and any handlers retaining their data.
  $('#dialog-content').innerHTML='';
  if(milestoneSource==='settings')$('#settings-milestone')?.focus({preventScroll:true});
  if(milestoneSource==='dashboard')($('#dashboard-milestone')||$('#dashboard-balance-title'))?.focus({preventScroll:true});
  const wasCalendarPicker=!!calendarPicker;clearCalendarPicker();
  if(wasCalendarPicker)app.querySelector?.('[data-action="calendar-date"]')?.focus({preventScroll:true});
  const wasRules=!!pendingRules;pendingRules=null;
  const eventChange=pendingEventChange;pendingEventChange=null;
  const wasStatistics=!!recordStatistics;recordStatistics=null;dialog.classList.remove('record-statistics-dialog');
  backdropTap=false;layoutPrompt=null;restrictionArchiveOpen=false;
  const date=dayPopup?.date||restrictionEditor?.returnDay?.date;dayPopup=null;restrictionEditor=null;dialog.classList.remove('calendar-date-dialog');dialog.removeAttribute?.('aria-labelledby');
  if(date)app.querySelector?.(`[data-calendar-date="${date}"]`)?.focus({preventScroll:true});
  if(wasStatistics)app.querySelector?.('[data-action="record-statistics"]')?.focus({preventScroll:true});
  if(wasRules)app.querySelector?.('#rules-form button[type="submit"]')?.focus({preventScroll:true});
  backupTask++;
  if(certificateStage){window.BloodNoteAndroid?.cancelCertificateImport?.();certificateStage=null;}
  if(eventChange?.kind==='record-edit'&&!eventChange.applied){
    openEditor('record',eventChange.item.id,eventChange.item.date,eventChange.item.type);
    $('#event-form')?.elements.date.focus?.({preventScroll:true});
  }else if(eventChange?.returnDay){
    if(!eventChange.applied)openDayPopup(eventChange.returnDay);
    else app.querySelector?.(`[data-calendar-date="${eventChange.returnDay}"]`)?.focus({preventScroll:true});
  }else if(eventChange){
    const action=eventChange.kind==='record-edit'?'edit-record':eventChange.kind==='record-delete'?'delete-record':'delete-plan';
    const target=[...app.querySelectorAll(`[data-action="${action}"]`)].find(button=>button.dataset.id===eventChange.before[0].id);
    (target||app.querySelector?.(eventChange.kind==='plan-delete'?'#select-all-plans':'#record-filter'))?.focus({preventScroll:true});
  }
});

function confirmBackupRestore(backup){
  openDialog('백업을 복원할까요?','복원하면 현재 기록과 계획이 백업 내용으로 바뀝니다.',`<div class="modal-message">완료 기록 <strong>${backup.records.length}건</strong>, 계획 <strong>${backup.plans.length}건</strong>, 헌혈 제한 기간 <strong>${backup.restrictions?.length||0}건</strong><p class="settings-note">현재 내용을 먼저 보관하려면 백업을 저장한 뒤 복원하세요.</p></div><div class="card-foot"><button class="secondary" id="backup-current">현재 내용 백업</button><button class="primary" id="confirm-restore">이 백업으로 복원</button></div>`);
  $('#backup-current').onclick=exportBackup;
  $('#confirm-restore').onclick=()=>{
    backup.appliedImports=[...new Set([...backup.appliedImports,...state.appliedImports])];
    if(!backup.calculationAnchor&&state.calculationAnchor)backup.calculationAnchor=clone(state.calculationAnchor);
    for(const field of ['screenLayouts','screenHidden'])if(state[field])backup[field]=clone({...state[field],...backup[field]});
    if(!backup.theme&&state.theme)backup.theme=state.theme;
    if(!backup.donationService&&state.donationService)backup.donationService=state.donationService;
    if(!backup.listSort&&state.listSort)backup.listSort=clone(state.listSort);
    if(!backup.dashboardSections&&state.dashboardSections)backup.dashboardSections=clone(state.dashboardSections);
    if(!backup.plannerSections&&state.plannerSections)backup.plannerSections=clone(state.plannerSections);
    if(backup.displayOptions?.donorDay===undefined&&typeof state.displayOptions?.donorDay==='boolean')backup.displayOptions={...backup.displayOptions,donorDay:state.displayOptions.donorDay};
    storageFailed=false;
    if(change(()=>{state=backup;recordPageIndex=0;recordFilter='all';},'백업을 복원했습니다.'))dialog.close();
  };
}
async function restoreBackup(file){
  if(!file)return;const ticket=++backupTask;
  if(file.size>5000000){toast('5MB 이하의 백업 파일을 선택해 주세요.');return;}
  try{
    const text=await file.text();if(ticket!==backupTask)return;
    const raw=JSON.parse(text);
    if(isEncryptedBackup(raw))requestBackupPassword('암호화 백업 열기',false,async(password,active)=>{
      const text=await decryptBackup(raw,password);if(!active())return;
      const backup=validateState(JSON.parse(text));backupTask++;confirmBackupRestore(backup);
    });
    else confirmBackupRestore(validateState(raw));
  }catch(error){if(ticket===backupTask)toast('복원하지 못했습니다. '+error.message);}
}
function requestRulesSave(form){
  const rules={cap:Number(form.elements.cap.value),wholeLimit:Number(form.elements.wholeLimit.value),componentLimit:Number(form.elements.componentLimit.value),boundary:form.elements.boundary.value,volumes:{},waits:{}};
  for(const type of Object.keys(TYPES)){rules.volumes[type]=Number(form.elements['volume-'+type].value);rules.waits[type]=Number(form.elements['wait-'+type].value);}
  try{validateState({...state,rules});}catch(error){toast(error.message);return;}
  const before=clone(state.rules),changes=[];
  const add=(label,oldValue,newValue,unit='')=>{if(oldValue!==newValue)changes.push(`<div><dt>${label}</dt><dd><span>${typeof oldValue==='number'?num(oldValue):oldValue}${unit}</span><span aria-label="에서">→</span><strong>${typeof newValue==='number'?num(newValue):newValue}${unit}</strong></dd></div>`);};
  add('연간 한도',before.cap,rules.cap,'mL');
  for(const [type,option] of Object.entries(TYPES)){
    add(`${option.label} 계산량`,before.volumes[type],rules.volumes[type],'mL');
    add(`${option.label} 이후 간격`,before.waits[type],rules.waits[type],'일');
  }
  add('직전 1년 전혈 한도',before.wholeLimit,rules.wholeLimit,'회');
  add('혈소판·혈소판 혈장 성분횟수 조건',before.componentLimit,rules.componentLimit,'회');
  add('정확히 1년 전 기록',before.boundary==='include'?'합산에 포함':'합산에서 제외',rules.boundary==='include'?'합산에 포함':'합산에서 제외');
  openDialog('<span id="rules-save-title">계산 기준을 저장할까요?</span>','확인을 누르면 입력한 기준이 적용됩니다.',`${changes.length?`<dl class="rules-confirm-list">${changes.join('')}</dl>`:'<p class="settings-note">변경된 항목이 없습니다. 현재와 같은 기준으로 저장합니다.</p>'}<p class="settings-note">저장하면 잔여량·헌혈 예상일·시뮬레이터를 이 기준으로 다시 계산합니다. 등록한 기록과 계획은 유지됩니다.</p><p id="rules-save-feedback" class="form-feedback error" role="alert" hidden></p><div class="card-foot"><button type="button" class="secondary" data-action="close-dialog">취소</button><button type="button" class="primary" data-action="confirm-rules" id="confirm-save-rules">확인 · 저장</button></div>`);
  pendingRules={rules,before:JSON.stringify(before)};
  dialog.setAttribute('aria-labelledby','rules-save-title');
}
function confirmRulesSave(){
  if(!dialog.open||!pendingRules)return;
  const {rules,before}=pendingRules,feedback=$('#rules-save-feedback'),button=$('#confirm-save-rules');
  if(JSON.stringify(state.rules)!==before){feedback.textContent='저장된 기준이 바뀌었습니다. 창을 닫고 다시 확인해 주세요.';feedback.hidden=false;return;}
  button.disabled=true;
  if(change(()=>state.rules=clone(rules),'계산 기준을 저장하고 전체 일정을 다시 계산했습니다.')){dialog.close();return;}
  // Keep both the saved rules and the draft intact when the device rejects a write.
  const form=$('#rules-form');
  if(form){for(const key of ['cap','wholeLimit','componentLimit','boundary'])form.elements[key].value=String(rules[key]);for(const type of Object.keys(TYPES)){form.elements['volume-'+type].value=String(rules.volumes[type]);form.elements['wait-'+type].value=String(rules.waits[type]);}}
  feedback.textContent='저장하지 못했습니다. 기존 기준은 유지됩니다. 저장 공간을 확인한 뒤 다시 시도해 주세요.';feedback.hidden=false;button.disabled=false;
}
app.addEventListener('submit',e=>{if(e.target.id!=='rules-form')return;e.preventDefault();requestRulesSave(e.target);});
document.addEventListener('click',e=>{
  const nav=e.target.closest('[data-page]');if(nav){e.preventDefault();setPage(nav.dataset.page);return;}
  const button=e.target.closest('[data-action]');if(!button||button.disabled)return;const {action,id,date,type}=button.dataset;
  if(['dashboard','planner','records','settings'].includes(action)){setPage(action);return;}
  if(action==='layout-request')requestScreenEdit();
  else if(action==='layout-begin')beginScreenEdit(button.dataset.layoutPage);
  else if(action==='layout-reset-request')requestLayoutReset(button.dataset.layoutPage);
  else if(action==='layout-reset-cancel')cancelLayoutReset(button.dataset.layoutPage);
  else if(action==='layout-reset-confirm')confirmLayoutReset(button.dataset.layoutPage);
  else if(action==='layout-up'||action==='layout-down')moveScreenWidget(id,action==='layout-up'?-1:1);
  else if(action==='layout-hide'||action==='layout-show')setScreenWidgetShown(id,action==='layout-show');
  else if(action==='layout-save')saveScreenEdit();
  else if(action==='layout-cancel')cancelScreenEdit();
  else if(action==='close-dialog')dialog.close();
  else if(action==='confirm-rules')confirmRulesSave();
  else if(action==='confirm-event-change')confirmEventChange();
  else if(action==='record-statistics')openRecordStatistics();
  else if(action==='record-statistics-details')setRecordStatisticsMode('month');
  else if(action==='record-statistics-summary')setRecordStatisticsMode('year');
  else if(action==='add-record')openEditor('record');
  else if(action==='edit-record')openEditor('record',id);
  else if(action==='add-plan')openEditor('plan',null,date,type);
  else if(action==='edit-plan')openEditor('plan',id,null,type);
  else if(action==='day-type')selectDayType(type);
  else if(action==='day-prior-plans')toggleDayPriorPlans();
  else if(action==='day-confirm')confirmDayPlan();
  else if(action==='restriction-archive')openRestrictionArchive();
  else if(action==='restriction-new'){if(currentDayPopup())openRestrictionEditor(dayPopup.date);}
  else if(action==='restriction-edit')openRestrictionEditor(null,id);
  else if(action==='restriction-delete')deleteRestriction(id);
  else if(action==='restriction-back')returnFromRestrictionEditor();
  else if(action==='restriction-less'||action==='restriction-more')stepRestrictionDays(action==='restriction-more'?1:-1);
  else if(action==='day-complete')completeDayPlan();
  else if(action==='day-delete')deleteDayPlan();
  else if(action==='day-add-record'||action==='day-edit-record')editDayRecord();
  else if(action==='delete-record')openRecordDeletion(id);
  else if(action==='delete-plan')openPlanDeletion(false,id);
  else if(action==='delete-selected-plans')openPlanDeletion(false);
  else if(action==='delete-all-plans')openPlanDeletion(true);
  else if(action==='complete-plan')completePlan(id);
  else if(action==='refresh-holidays')requestHolidayRefresh();
  else if(action==='open-licenses')openLicenses();
  else if(action==='check-update'){if(demoMode)return;if(!window.BloodNoteAndroid?.requestAppUpdate){toast('업데이트 기능을 열지 못했습니다. 앱을 다시 시작해 주세요.');return;}window.BloodNoteAndroid.requestAppUpdate();}
  else if(action==='records-prev'||action==='records-next')moveRecordPage(recordPageIndex+(action==='records-next'?1:-1));
  else if(action==='day')openDayPopup(date);
  else if(action==='calendar-date')openCalendarPicker();
  else if(action==='calendar-picker-part')setCalendarPickerPart(button.dataset.part);
  else if(action==='calendar-picker-mode')setCalendarPickerMode(button.dataset.mode);
  else if(action==='calendar-picker-value')setCalendarPickerValue(button.dataset.value,true);
  else if(action==='month-today')navigateCalendar(button,today());
  else if(action==='calendar-prev'||action==='calendar-next'){const range=calendarWindow(calendarAnchor,calendarView()),target=action==='calendar-prev'?range.previous:range.next;if(target)navigateCalendar(button,target);}
  else if(action==='import-text')openTextImport();
  else if(action==='import-certificate')openCertificateImport();
  else if(action==='certificate-choose-file')chooseCertificateFile();
  else if(action==='issue-certificate')requestDonationService();
  else if(action==='header-reservation'&&!screenEditor&&!dialog.open)requestDonationService('redconnect');
  else if(action==='view-milestones')openMilestones();
  else if(action==='pick-milestone')pickMilestone(id);
  else if(action==='certificate-prev'||action==='certificate-next'){if(certificateStage?.phase==='review'){certificateStage.page+=action==='certificate-next'?1:-1;renderCertificateReview();}}
  else if(action==='certificate-select-new'){if(certificateStage?.review){certificateStage.selected=new Set(certificateStage.review.filter(row=>row.selected).map(row=>row.index));renderCertificateReview();}}
  else if(action==='certificate-select-none'){if(certificateStage){certificateStage.selected.clear();renderCertificateReview();}}
  else if(action==='certificate-commit')commitCertificateImport();
  else if(action==='export-backup')exportBackup();
  else if(action==='import-backup')$('#backup-file').click();
  else if(action==='reset-rules')change(()=>state.rules=clone(DEFAULT_RULES),'처음 계산 기준으로 되돌렸습니다.');
  else if(action==='install')installHelp();
  else if(action==='demo')toggleDemo();
});
$('#exit-demo').onclick=toggleDemo;$('#install').onclick=installHelp;

window.addEventListener('hashchange',()=>{const next=location.hash.slice(1);if(screenEditor&&next!==page){location.hash=page;return;}if(APP_PAGES.includes(next)&&page!==next){backupTask++;page=next;rememberPage();render();}});
installCalendarSwipe();
if(!storageFailed)persist();
render();
showFirstRunNotice();
if('ResizeObserver'in window){
  let lastWidth=0;
  new ResizeObserver(entries=>{const width=entries[0]?.contentRect.width;if(width!==lastWidth){lastWidth=width;scheduleHolidayFit();}}).observe(app);
}else window.addEventListener('resize',scheduleHolidayFit);
document.fonts?.ready.then(scheduleHolidayFit);

// Local date checks only: no network request or automatic record creation.
window.bloodNoteRefreshDay=refreshLocalDay;
window.addEventListener('focus',refreshLocalDay);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')refreshLocalDay();});
refreshLocalDay();


// Route only genuinely external HTTPS links to Android. Hash links stay inside the app.
document.addEventListener('click',event=>{
  // An actual click cancels exit; pointer-down also occurs during Android's back swipe.
  window.BloodNoteAndroid?.cancelExitHint?.();
  if(screenEditor&&event.target.closest('[data-widget-preview]')){event.preventDefault();event.stopPropagation();return;}
  const link=event.target.closest('a[href]');if(!link)return;
  const target=new URL(link.href,location.href);
  if(target.protocol!=='https:'||target.origin===location.origin)return;
  event.preventDefault();
  if(window.BloodNoteAndroid?.openLink){
    try{window.BloodNoteAndroid.openLink(target.href);}
    catch{toast('인터넷 접속 안내를 열지 못했습니다.');}
  }else if(window.confirm?.('외부 사이트에 접속하면 인터넷과 데이터 요금이 발생할 수 있습니다.\n\n'+target.href+(target.href===VMS_URL?'\n\n'+VMS_LINK_NOTICE:'')+'\n\n브라우저로 접속할까요?'))window.open(target.href,'_blank','noopener,noreferrer');
},true);
