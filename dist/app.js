import { RiftEngine, WORLDS, formatNumber, formatTime, grade, clamp } from './engine.js?v=5.0.0';
import { ArenaRenderer } from './arena3d.js?v=5.0.0';
import { gateLabel } from './operations.js?v=5.0.0';
import { crowdPlan } from './crowd-motion.js?v=5.0.0';

const $ = id => document.getElementById(id);
const STORE_KEY = 'maths-base-rift-guardians-v3';
let saveData = { language: 'zh', mode: 'standard', sound: false, clears: {} };
try {
  const legacy = JSON.parse(localStorage.getItem('maths-base-rift-guardians-v1') || '{}');
  if (legacy && typeof legacy === 'object') { saveData.sound = Boolean(legacy.sound); saveData.mode = legacy.mode || 'standard'; }
  const data = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
  if (data && typeof data === 'object') saveData = { ...saveData, ...data, clears: data.clears && typeof data.clears === 'object' ? data.clears : {} };
} catch {}
// The school edition is consistently written in formal Hong Kong Traditional Chinese.
const locale = 'zh';
saveData.language = 'zh';
let mode = saveData.mode === 'cadet' ? 'cadet' : 'standard';
let sound = Boolean(saveData.sound);
const t = (en,zh) => locale === 'zh' ? zh : en;
const title = world => t(world.title, world.zh);
const topic = world => t(world.topic, world.topicZh);
const path = name => `assets/${name}`;
function persist() { try { localStorage.setItem(STORE_KEY, JSON.stringify(saveData)); } catch {} }
function word(id, value) { const node=$(id); if(node && node.textContent!==String(value))node.textContent=value; }
const iconPlay='<svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="m6 3 11 7-11 7V3Z"/></svg>';

const home = $('homeScreen'), screen = $('gameScreen'), modal = $('modal'), card = $('modalCard'), canvas = $('arenaCanvas');
const renderer = new ArenaRenderer(canvas);
let activeIndex=0, engine=null, runesUsed=0, currentRune=null, runeAnswered=false;
let overlay=null, lastFocus=null, guideResume=false, leaveResume=false, toastTimer=0;
let dirty=true, lastTime=performance.now(), uiTime=0, dragging=null, resultShown=false;

function renderHome() {
  const cleared = WORLDS.filter(w=>saveData.clears[w.id]?.stars>0).length;
  const totalStars=WORLDS.reduce((sum,w)=>sum+Math.min(3,Math.max(0,Number(saveData.clears[w.id]?.stars)||0)),0);
  word('heroCleared',cleared);word('sealCount',`${totalStars} / ${WORLDS.length*3}`);
  $('heroProgress').style.transform=`scaleX(${cleared/WORLDS.length})`;
  word('startLabel',cleared===0?'開始任務':cleared===WORLDS.length?'重新挑戰':'繼續任務');
  $('worldGrid').innerHTML=WORLDS.map((w,i)=>{
    const completed=saveData.clears[w.id],stars=Number(completed?.stars)||0;
    const starMarkup=Array.from({length:3},(_,s)=>`<span class="${s<stars?'earned':''}">${s<stars?'★':'☆'}</span>`).join('');
    return `<button class="world-card" data-world="${i}" style="--world-accent:${w.colors.accent}" aria-label="第 ${i+1} 關：${title(w)}，已取得 ${stars} / 3 枚印記">
      <div class="world-art"><img src="${path(w.art)}" alt="${w.zh}場景插圖" ${i>3?'loading="lazy"':''}><span class="world-number">第 ${String(i+1).padStart(2,'0')} 關</span><span class="world-stars" aria-hidden="true">${starMarkup}</span></div>
      <div class="world-card-info"><h3>${title(w)}</h3><span class="world-sub">${w.taglineZh}</span><div class="world-card-bottom"><span class="topic-chip">${topic(w)} · ${w.period} 秒</span><span class="card-enter">${stars?'再次挑戰':'開始任務'} ${iconPlay}</span></div></div>
    </button>`;
  }).join('');
  updateModeButtons();
}

function updateModeButtons() {
  document.querySelectorAll('.mode-button').forEach(b=>{const on=b.dataset.mode===mode;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});
}
function updateSound() {
  $('soundWaves').setAttribute('d',sound?'M15 9c1.8 1.7 1.8 4.3 0 6m3-9c3.3 3.1 3.3 8.9 0 12':'m16 9 5 6m0-6-5 6');
  $('soundBtn').title=t(sound?'Sound on':'Sound off',sound?'音效開啟':'音效關閉');
  $('soundBtn').setAttribute('aria-label',t(sound?'Mute sound':'Enable sound',sound?'關閉音效':'開啟音效'));
  $('soundBtn').setAttribute('aria-pressed',String(sound));
}
function applyLanguage() {
  document.documentElement.lang='zh-Hant-HK';renderer.language=locale;
  document.querySelectorAll('[data-en][data-zh]').forEach(el=>{el.textContent=locale==='zh'?el.dataset.zh:el.dataset.en;});
  $('arenaPause').title=t('Pause','暫停');$('arenaPause').setAttribute('aria-label',t('Pause game','暫停遊戲'));
  canvas.setAttribute('aria-label',t('Use arrows, keys 1, 2, 3 or drag to select a lane.','使用方向鍵、1、2、3 鍵或拖曳來選擇路線。'));
  renderHome();updateSound();if(engine){renderStage();updateHUD();dirty=true;}
}

let audio=null;
function ensureAudio(){if(!sound)return;try{audio ||= new (window.AudioContext||window.webkitAudioContext)();if(audio.state==='suspended')audio.resume().catch(()=>{});}catch{}}
function tone(pitch, duration=.13, volume=.065, when=0, type='sine'){
  if(!sound||!audio||audio.state!=='running')return;
  const start=audio.currentTime+when,osc=audio.createOscillator(),gain=audio.createGain();osc.type=type;osc.frequency.setValueAtTime(pitch,start);gain.gain.setValueAtTime(.001,start);gain.gain.exponentialRampToValueAtTime(volume,start+.012);gain.gain.exponentialRampToValueAtTime(.001,start+duration);osc.connect(gain);gain.connect(audio.destination);osc.start(start);osc.stop(start+duration+.015);
}
function cue(type){
  if(type==='unlock'){[440,660,880].forEach((f,i)=>tone(f,.18,.055,i*.06,'triangle'));}
  else if(type==='rune'){[520,780,1040].forEach((f,i)=>tone(f,.15,.045,i*.055));}
  else if(type==='wrong'){tone(185,.16,.035);tone(130,.17,.03,.10);}
  else if(type==='breach'){tone(160,.3,.055,0,'triangle');tone(90,.27,.035,.06);}
  else if(type==='win'){[523,659,784,1047].forEach((f,i)=>tone(f,.28,.06,i*.09,'triangle'));}
  else if(type==='lose'){[350,260,165].forEach((f,i)=>tone(f,.28,.045,i*.12,'triangle'));}
  else if(type==='select'){tone(400,.055,.018);}
  else if(type==='arrival'){tone(800,.12,.025);}
  else if(type==='rotation'){tone(540,.13,.035,0,'triangle');tone(810,.17,.037,.075,'triangle');}
}

function renderStage(){
  if(!engine)return;const w=engine.world,idx=activeIndex+1;
  $('gameBackdrop').style.backgroundImage=`url('${path(w.art)}')`;
  $('fieldArt').style.backgroundImage=`url('${path(w.art)}')`;
  $('missionImage').src=path(w.art);$('missionImage').alt=title(w);
  word('missionIndex',`第 ${String(idx).padStart(2,'0')} 關／共 ${String(WORLDS.length).padStart(2,'0')} 關`);
  word('missionTitle',title(w));word('missionTopic',`${topic(w)} · 每 ${w.period} 秒變換 · ${engine.mode==='cadet'?'初階模式':'標準模式'}`);
  word('arenaWorld',`第 ${String(idx).padStart(2,'0')} 關 · ${w.topicZh}`);
  screen.style.setProperty('--world-accent',w.colors.accent);dirty=true;
}

function updateHUD(){
  if(!engine)return;const e=engine,lane=e.lanes[e.selected],count=e.world.questions.length-runesUsed;
  const plan=crowdPlan(e),percent=part=>part>0&&part<.001?'<0.1%':(part*100).toFixed(1)+'%';
  const countText=n=>formatNumber(n,n>=1_000_000);
  word('blueStat',countText(plan.blue));word('redStat',countText(plan.red));word('coreStat',`${Math.ceil(e.core)}%`);word('timeStat',formatTime(e.elapsed));
  $('blueStat').classList.toggle('count-wide',countText(plan.blue).length>6);$('redStat').classList.toggle('count-wide',countText(plan.red).length>6);
  word('blueShare',`藍 ${percent(plan.bluePart)}`);word('redShare',`紅 ${percent(plan.redPart)}`);
  $('blueRatioFill').style.width=`${plan.bluePart*100}%`;$('redRatioFill').style.width=`${plan.redPart*100}%`;
  $('crowdRatioTrack').setAttribute('aria-label',`藍色火花 ${formatNumber(plan.blue,false)} 枚，異常能量 ${formatNumber(plan.red,false)} 枚`);
  word('crowdVisible',`場內 ${formatNumber(plan.visible,false)} 個`);
  const scaleText=plan.perMarker===1?'1 個 = 1 枚':`1 個 ≈ ${plan.perMarker<10?plan.perMarker.toFixed(2):plan.perMarker<100?plan.perMarker.toFixed(1):formatNumber(plan.perMarker,false)} 枚`;
  word('crowdScale',scaleText);
  $('crowdScale').title=`藍方 ${formatNumber(plan.blueCount,false)} 個、紅方 ${formatNumber(plan.redCount,false)} 個；兩方使用同一顯示倍率。不包括尚未進入場內的火花。`;
  word('shiftStat',`${Math.ceil(e.secondsToShift)} 秒`);
  $('shiftMeter').style.transform=`scaleX(${clamp(e.secondsToShift/e.world.period,0,1)})`;
  $('shiftCell').classList.toggle('soon',e.secondsToShift<=2&&e.status==='running');
  $('redMeter').style.transform=`scaleX(${clamp(e.red/e.redInitial,0,1)})`;$('coreMeter').style.transform=`scaleX(${e.core/100})`;
  $('blueStat').title=formatNumber(e.blue,false);$('redStat').title=formatNumber(e.red,false);
  document.querySelectorAll('.lane-button').forEach(b=>{
    const i=Number(b.dataset.lane),g=e.lanes[i];const chosen=i===e.selected;
    b.classList.toggle('chosen',chosen);b.classList.toggle('open',g.intact&&!g.locked);b.classList.toggle('broken',!g.intact);b.setAttribute('aria-pressed',String(chosen));
    const mult=b.querySelector('.lane-mult'),status=b.querySelector('.lane-status');
    const label=gateLabel(g.operation,g.intact);
    if(mult.textContent!==label)mult.textContent=label;
    status.textContent=!g.intact?'已損毀':g.locked?`尚需 ${g.remaining} 枚`:'已開啟';
    b.classList.toggle('long-op',label.length>=7);
    b.setAttribute('aria-label',`${['左方路線','中央路線','右方路線'][i]} ${label}，${status.textContent}`);
  });
  word('routeTag',['左方路線','中央路線','右方路線'][e.selected]);
  const group=e.world.group,input=lane.locked?lane.waiting+Math.ceil(lane.remaining/group)*group:group;
  const result=e.preview(e.selected,input),first=gateLabel(lane.operation,lane.intact),shared=gateLabel(e.shared.operation,e.shared.intact);
  const number=n=>formatNumber(n,false);
  word('traceKind',lane.locked?'解鎖預計組':'每組 '+group+' 枚');
  for(const prefix of ['route','strip']){
    word(prefix+'Input',number(input));word(prefix+'First',first);word(prefix+'Mid',number(result.first));word(prefix+'Shared',shared);word(prefix+'Output',number(result.output));
  }
  $('stripTrace').title=`${number(input)} 先經 ${first}，得 ${number(result.first)}，再經 ${shared}，得 ${number(result.output)}`;
  $('stripTrace').classList.toggle('capped',result.capped);
  word('routeCaption',`${lane.locked?'解鎖時釋放累積組；':'一般火花組；'}按目前運算估算，通過時才結算。${result.capped?' 本組達到產出上限。':result.rounded?' 已向下取整。':''}`);
  const upcoming=e.nextPattern;
  ['nextLeft','nextCentre','nextRight'].forEach((id,i)=>word(id,gateLabel(upcoming.lanes[i],e.lanes[i].intact)));
  word('nextShared',gateLabel(upcoming.shared,e.shared.intact));
  $('unlockProgress').style.transform=`scaleX(${lane.initial?1-lane.remaining/lane.initial:1})`;
  word('routeProgressLabel',!lane.intact?'傳送門已損毀，運算功能失效':lane.locked?`已累積 ${lane.waiting} / ${lane.initial} 枚火花 · 尚需 ${lane.remaining} 枚`:'傳送門已開啟，運算變換不影響解鎖狀態');
  word('runeCount',count);word('mobileRuneCount',count);$('runeBtn').disabled=count<=0||e.status!=='running';$('mobileRune').disabled=count<=0||e.status!=='running';
  let text='',klass='';
  if(e.status==='ready'){text=t('Choose a lane, then begin your mission.','選擇路線，然後開始任務。');}
  else if(e.status==='won'){text='所有異常能量已清除，世界修復完成！';klass='success';}
  else if(e.status==='lost'){text='核心能量已耗盡，請重新規劃路線。';klass='alert';}
  else if(e.core<100){text=t('Core charge is falling!','核心能量正在下降！');klass='alert';}
  else if(!e.shared.intact){text='共振之門已損毀，第二層運算已失效。';klass='alert';}
  else if(e.front>.405){text=t('The nexus is under pressure. Send sparks through an open gate!','共振之門告急！請使用已開啟的路線補充火花。');klass='alert';}
  else if(e.secondsToShift<=2){text='傳送門即將變換，請參閱下一輪預告，重新比較各條路線。';klass='shift-warning';}
  else if(e.lanes[1].unlocked){text='中央傳送門已開啟。最佳路線會隨運算改變，請繼續比較。';klass='success';}
  else if(!e.lanes[0].unlocked){text='可先解鎖左方傳送門，以建立能量儲備；右方路線則可即時補充火花。';}
  else if(lane.locked){text='轉換路線時，已累積的解鎖進度仍會保留。';}
  else{text='按目前運算選擇產出較高的路線；累積足夠能量後再為中央傳送門充能。';}
  word('statusTip',text);$('statusTip').className=`status-tip ${klass}`;
}

function enterWorld(i, immediate=false){
  activeIndex=clamp(Number(i)||0,0,WORLDS.length-1);engine=new RiftEngine(WORLDS[activeIndex],mode);resultShown=false;runesUsed=0;runeAnswered=false;currentRune=null;dragging=null;
  home.hidden=true;screen.hidden=false;document.body.classList.add('game-view');window.scrollTo(0,0);clearTimeout(toastTimer);$('gameToast').classList.remove('show');$('gameToast').textContent='';
  closeModal(false);renderer.reset(engine);renderStage();updateHUD();dirty=true;ensureAudio();
  if(immediate)beginMission();else briefing();
}
function showHome(scroll=false){
  if(engine&&engine.status==='running')engine.pause();engine=null;resultShown=false;dragging=null;closeModal(false);screen.hidden=true;home.hidden=false;document.body.classList.remove('game-view','focus-mode');syncFullscreenButton();$('gameToast').classList.remove('show');renderHome();
  if(scroll)requestAnimationFrame(()=>$('worlds').scrollIntoView({behavior:'smooth',block:'start'}));else window.scrollTo(0,0);
}
function requestWorlds(scroll=true){
  if(!engine||screen.hidden){if(scroll)$('worlds').scrollIntoView({behavior:'smooth',block:'start'});else window.scrollTo({top:0,behavior:'smooth'});return;}
  if(engine.status==='won'||engine.status==='lost'||engine.status==='ready'){showHome(scroll);return;}
  leaveResume=engine.status==='running';engine.pause();
  showModal('leave',`<div class="modal-body"><div class="paused-icon">◈</div><span class="modal-tag">離開任務</span><h2 id="modalTitle">返回世界地圖？</h2><p>本次任務將結束。已取得的守衛者印記將予保留。</p><div class="modal-actions"><button class="button secondary" data-action="leave-cancel">繼續任務</button><button class="button primary" data-action="home">返回世界地圖</button></div></div>`);
}
function beginMission(){
  if(!engine)return;closeModal(false);engine.start();ensureAudio();updateHUD();dirty=true;canvas.focus({preventScroll:true});
}

function showModal(name,markup,wide=false){
  if(modal.hidden)lastFocus=document.activeElement;
  overlay=name;card.className=`modal-card${wide?' wide':''}`;card.innerHTML=markup;modal.hidden=false;modal.setAttribute('aria-hidden','false');document.body.classList.add('modal-open');
  requestAnimationFrame(()=>{const focus=card.querySelector('[data-default]')||card.querySelector('button:not(:disabled)');focus?.focus({preventScroll:true});});
}
function closeModal(restore=true){
  if(modal.hidden)return;modal.hidden=true;modal.setAttribute('aria-hidden','true');document.body.classList.remove('modal-open');overlay=null;card.innerHTML='';
  if(restore&&lastFocus&&document.contains(lastFocus)&&lastFocus.getClientRects().length)lastFocus.focus({preventScroll:true});lastFocus=null;
}
function artHeader(filename,label){return `<div class="modal-art"><img src="${path(filename)}" alt=""><div class="modal-art-label">${label}</div></div>`;}
function briefing(){
  const e=engine,w=e.world;
  showModal('brief',`${artHeader(w.art,`第 ${String(activeIndex+1).padStart(2,'0')} 關 · ${topic(w)}`)}
    <button class="modal-close" data-action="home" aria-label="返回世界地圖">×</button><div class="modal-body"><div class="modal-tag"><span class="live-dot"></span>任務簡報 · ${e.mode==='cadet'?'初階模式':'標準模式'}</div><h2 id="modalTitle">${title(w)}</h2><p>${w.taglineZh} 讓每組火花經過兩層運算傳送門，清除紅色異常能量。</p>
    <div class="briefing-pills"><span>每 <b>${w.period}</b> 秒變換運算</span><span>一般火花組：<b>${w.group}</b> 枚</span></div>
    <div class="mini-routes">${e.lanes.map((g,i)=>`<div class="mini-route ${i===1?'middle':''} ${gateLabel(g.operation).length>=7?'long-op':''}"><strong>${gateLabel(g.operation)}</strong><small>${['左方','中央','右方'][i]}<br>${g.initial?`需 ${g.initial} 枚解鎖`:'已開啟'}</small></div>`).join('')}</div>
    <div class="shared-callout">初始共振之門：${gateLabel(e.shared.operation)} · 所有路線均須經過</div><div class="briefing-note">左右拖曳召喚核心，或按數字鍵 1、2、3 選擇路線。請留意變換倒數；轉換路線或運算均不會重設解鎖進度。<br>n 代表整組火花數目；非整數向下取整。每道門的每組產出上限為 200 萬枚。</div>
    <div class="modal-actions"><button class="button secondary" data-action="home">世界地圖</button><button class="button primary" data-default data-action="begin">${iconPlay}開始任務</button></div></div>`);
}

function showGuide(){
  guideResume=Boolean(engine&&!screen.hidden&&engine.status==='running');if(guideResume)engine.pause();
  const steps=[
    ['↔','分配火花','左右拖曳召喚核心、點選路線按鈕，或按數字鍵 1、2、3。火花會自動產生。'],
    ['▥','場內顯示比例','兩方精靈以相同倍率顯示。場內總數不超過 16,000 枚時逐個顯示；數量更大時，顯示共同換算倍率及實際紅藍百分比。尚在傳送門途中的火花另計。'],
    ['▣','平板橫向模式','橫向使用 iPad 或其他平板電腦時，場地及控制區會自動調整。可直接以手指拖曳場地或點按三條路線。全螢幕功能不可用時，仍可切換至專注模式。'],
    ['×','兩層運算','火花按組產生；先通過路線傳送門，再經共振之門。例：3 枚先經 ×5，再經 n²，即 15² = 225 枚。n 是通過當道門的整組數目。'],
    ['↻','定時變換運算','每隔 5、8 或 10 秒，所有運算門均會變換。倒數及下一輪預告可協助你預先改變路線；實際數量按火花通過時的運算決定。'],
    ['∞','累積與釋放','繩索會阻擋火花。尚需數量降至零即永久解鎖，並將全部累積火花合成一組釋放。轉換路線及運算不會重設進度。'],
    ['n!','進階運算','乘方、開方、對數及階乘會直接作用於整組火花。×3! 表示乘以 6，n! 則是整組的階乘。非整數向下取整，數量降至零即消失，每道門每組最多 200 萬枚。'],
    ['◈',t('Protect the nexus','守護共振之門'),t('Keep enough blue energy in the arena to stop the red wave from destroying the gates. Clear every glitch before the core runs out.','保持場內足夠藍色能量，避免紅色浪潮損毀傳送門；在核心耗盡前清除全部異常能量。')],
    ['✦',t('Solve maths runes','解開數學符文'),t('Answer an optional maths question to send eight bonus sparks into your currently selected route. The round pauses while you solve.','選答數學問題，將額外八枚火花送入所選路線。答題期間遊戲會暫停。')]
  ];
  showModal('guide',`${artHeader('v3-hero.webp','數學守衛者已準備就緒')}<button class="modal-close" data-action="guide-close" aria-label="關閉指南">×</button><div class="modal-body"><span class="modal-tag">Maths Base · 任務指南</span><h2 id="modalTitle">遊戲玩法</h2><p>在不斷變換的運算中規劃路線。累積能量、解鎖傳送門，修復八個數學世界。</p><div class="guide-steps">${steps.map(([icon,name,desc])=>`<div class="guide-step"><span class="guide-icon" aria-hidden="true">${icon}</span><div><strong>${name}</strong><p>${desc}</p></div></div>`).join('')}</div><div class="briefing-note">提示：初階模式提高火花產生速度，並減慢異常能量的推進速度。熟悉玩法後，可挑戰標準模式。修復世界、保住共振之門及解鎖中央傳送門，各可取得一枚印記。</div><div class="modal-actions"><button class="button primary" data-action="guide-close" data-default>準備就緒</button></div></div>`,true);
}
function closeGuide(){closeModal();if(guideResume&&engine){engine.start();canvas.focus({preventScroll:true});}guideResume=false;updateHUD();dirty=true;}
function pauseGame(){
  if(!engine||engine.status!=='running'||overlay)return;engine.pause();updateHUD();dirty=true;
  showModal('pause',`<div class="modal-body"><div class="paused-icon">Ⅱ</div><span class="modal-tag">任務已暫停</span><h2 id="modalTitle">暫停遊戲</h2><p>目前的遊戲時間、解鎖進度及所有能量均已保留。準備就緒後，可繼續任務。</p><div class="pause-stats"><div><small>已用時間</small><strong>${formatTime(engine.elapsed)}</strong></div><div><small>核心能量</small><strong>${Math.ceil(engine.core)}%</strong></div><div><small>異常能量</small><strong>${formatNumber(engine.red)}</strong></div></div><div class="modal-actions"><button class="button secondary" data-action="home">世界地圖</button><button class="button secondary" data-action="restart">重新挑戰</button><button class="button primary" data-default data-action="resume">${iconPlay}繼續任務</button></div></div>`);
}
function resumeGame(){if(!engine)return;closeModal(false);engine.start();updateHUD();dirty=true;canvas.focus({preventScroll:true});}

function openRune(){
  if(!engine||engine.status!=='running'||runesUsed>=engine.world.questions.length||overlay)return;
  engine.pause();currentRune=engine.world.questions[runesUsed];runeAnswered=false;updateHUD();dirty=true;
  const name=t(['left','centre','right'][engine.selected],['左方','中央','右方'][engine.selected]);
  const problem=currentRune.prompt;
  showModal('rune',`<button class="modal-close" data-action="rune-close" aria-label="關閉數學符文">×</button><div class="modal-body"><span class="modal-tag" style="color:#ffda91">✦ 數學符文 ${runesUsed+1} / ${engine.world.questions.length}</span><h2 id="modalTitle">為傳送門充能</h2><p>答對即可將額外 8 枚火花分組送入${name}路線。答題期間，遊戲及運算變換倒數均已暫停。</p><p class="question-instruction">${currentRune.instruction}</p><div class="rune-question">${problem}</div><div class="rune-options">${currentRune.options.map((o,i)=>`<button class="rune-option" data-answer="${i}"><span class="option-letter">${String.fromCharCode(65+i)}</span><span>${o}</span></button>`).join('')}</div><div id="runeFeedback" hidden class="rune-feedback" role="status"></div><div class="modal-actions"><button class="button secondary" id="runeContinue" data-action="rune-close">稍後作答</button></div></div>`);
}
function answerRune(index){
  if(overlay!=='rune'||!currentRune||runeAnswered||!engine)return;
  runeAnswered=true;runesUsed++;
  const correct=index===currentRune.correct,feedback=$('runeFeedback');
  card.querySelectorAll('[data-answer]').forEach(b=>{const i=Number(b.dataset.answer);b.disabled=true;if(i===currentRune.correct)b.classList.add('correct');if(i===index&&!correct)b.classList.add('incorrect');});
  feedback.hidden=false;feedback.classList.toggle('bad',!correct);feedback.innerHTML=`<b>${correct?'答案正確！獲得額外 8 枚火花。':'答案不正確，請參閱解題提示。'}</b>${currentRune.zh}`;
  const cont=$('runeContinue');cont.className='button primary';cont.textContent=t('Continue mission','繼續任務');cont.focus({preventScroll:true});
  if(correct){engine.grantRune(8);cue('rune');dirty=true;}else cue('wrong');updateHUD();
}
function closeRune(){if(overlay!=='rune')return;currentRune=null;resumeGame();}

function showResult(){
  if(!engine||resultShown)return;resultShown=true;const e=engine,w=e.world,won=e.status==='won',stars=grade(e);let all=false,record=false;
  if(won){
    const past=saveData.clears[w.id]||{stars:0,time:Infinity};record=stars>past.stars||e.elapsed<(past.time??Infinity);
    saveData.clears[w.id]={stars:Math.max(Number(past.stars)||0,stars),time:Math.min(Number.isFinite(past.time)?past.time:Infinity,e.elapsed),mode:e.mode};persist();
    all=WORLDS.every(v=>saveData.clears[v.id]?.stars>0);renderHome();
  }
  cue(won?'win':'lose');
  const badges=Array.from({length:3},(_,i)=>`<span class="${i>=stars?'dim':''}">${i<stars?'★':'☆'}</span>`).join('');
  const stat=(name,val)=>`<div class="result-metric"><span>${name}</span><strong>${val}</strong></div>`;
  const resultCaption=won?(all?'八個世界已全部修復':'世界修復完成'):'核心能量耗盡';
  showModal('result',`${artHeader(all?'v3-stage-08.webp':w.art,resultCaption)}<div class="modal-body result-centered"><span class="modal-tag" style="justify-content:center">${record&&won?'個人最佳紀錄':topic(w)}</span><h2 id="modalTitle" class="${won?'result-good':'result-bad'}">${won?(all?'Maths Base 修復完成！':'任務完成！'):'任務未完成'}</h2><div class="result-banner" aria-label="已取得 ${stars} / 3 枚印記">${badges}</div><p>${won?'恭喜！你已清除所有異常能量，使數學世界恢復平衡。':'召喚核心能量已耗盡。可先解鎖門檻較低的傳送門，建立能量儲備，再為中央傳送門充能。'}</p><div class="result-metrics">${stat('完成時間',formatTime(e.elapsed))}${stat('已傳送火花',formatNumber(e.stats.delivered,false))}${stat('已清除異常能量',formatNumber(e.stats.purified,false))}${stat('數學符文答對數目',`${e.stats.answered} / ${e.world.questions.length}`)}${stat('運算變換次數',e.stats.shifts)}${stat('轉換路線次數',e.stats.routeChanges)}</div><div class="result-summary">獲取印記的條件：修復世界、保住共振之門及解鎖中央傳送門。</div><div class="modal-actions"><button class="button secondary" data-action="home">世界地圖</button>${won?`<button class="button secondary" data-action="restart">重新挑戰</button>`:''}${won&&activeIndex<WORLDS.length-1?`<button class="button primary" data-default data-action="next">下一關</button>`:won?`<button class="button primary" data-default data-action="home">返回基地</button>`:`<button class="button primary" data-default data-action="restart">重新挑戰</button>`}</div></div>`);
}

function selectLane(i,withSound=true,origin=undefined){
  if(!engine||!['running','ready'].includes(engine.status))return;const before=engine.selected,oldX=engine.emitterX;engine.select(i,origin);
  if(oldX!==engine.emitterX)dirty=true;
  if(before!==engine.selected){dirty=true;updateHUD();if(withSound)cue('select');}
}
function toast(message,kind=''){
  const el=$('gameToast');el.textContent=message;el.className=`game-toast ${kind} show`;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),2450);
}
function handleEvents(events){
  for(const e of events){
    renderer.event(e,engine);
    if(e.type==='unlock'){cue('unlock');toast(`${['左方','中央','右方'][e.lane]}傳送門已解鎖！`,'gold');}
    if(e.type==='rotation'){cue('rotation');toast(`第 ${e.turn} 輪運算已變換`,'rotation');}
    if(e.type==='breach'){cue('breach');toast(e.lane===-1?t('Nexus gate breached!','共振之門損毀！'):t('A route gate has been destroyed.','路線傳送門已損毀。'),'error');}
    if(e.type==='arrival'&&e.count>engine.mediumFlow*8){cue('arrival');toast(`+${formatNumber(e.count,false)} ${t('sparks!','火花！')}`,'gold');}
  }
  if(events.length)dirty=true;
}

// All game buttons work with keyboard, mouse or touch; lane changes never reset a queue.
$('startCampaign').addEventListener('click',()=>{const i=WORLDS.findIndex(w=>!saveData.clears[w.id]?.stars);enterWorld(i<0?0:i);});
$('worldGrid').addEventListener('click',ev=>{const b=ev.target.closest('[data-world]');if(b)enterWorld(Number(b.dataset.world));});
$('worldNav').addEventListener('click',()=>requestWorlds(true));$('homeBrand').addEventListener('click',()=>requestWorlds(false));
for(const id of ['heroGuide','guideNav','crewGuide'])$(id).addEventListener('click',showGuide);
document.querySelectorAll('.mode-button').forEach(b=>b.addEventListener('click',()=>{mode=b.dataset.mode;saveData.mode=mode;persist();updateModeButtons();}));
$('soundBtn').addEventListener('click',()=>{sound=!sound;saveData.sound=sound;persist();updateSound();ensureAudio();if(sound)tone(530,.12,.055);});
const fullscreenButton=$('fullscreenBtn');
function nativeFullscreen(){return document.fullscreenElement||document.webkitFullscreenElement;}
function syncFullscreenButton(){const active=Boolean(nativeFullscreen()||document.body.classList.contains('focus-mode'));fullscreenButton.title=active?'離開全螢幕／專注模式':'全螢幕／專注模式';fullscreenButton.setAttribute('aria-label',fullscreenButton.title);fullscreenButton.setAttribute('aria-pressed',String(active));}
syncFullscreenButton();
fullscreenButton.addEventListener('click',async()=>{
  if(nativeFullscreen()){try{await (document.exitFullscreen?document.exitFullscreen():document.webkitExitFullscreen());}catch{}}
  else if(document.body.classList.contains('focus-mode'))document.body.classList.remove('focus-mode');
  else{
    try{
      if(matchMedia('(any-pointer: coarse)').matches)document.body.classList.add('focus-mode');
      else if(document.documentElement.requestFullscreen&&document.fullscreenEnabled!==false)await document.documentElement.requestFullscreen();
      else if(document.documentElement.webkitRequestFullscreen&&document.webkitFullscreenEnabled!==false)await document.documentElement.webkitRequestFullscreen();
      else document.body.classList.add('focus-mode');
    }catch{document.body.classList.add('focus-mode');}
  }
  syncFullscreenButton();dirty=true;
});
for(const ev of ['fullscreenchange','webkitfullscreenchange'])document.addEventListener(ev,()=>{syncFullscreenButton();dirty=true;});
for(const id of ['pauseBtn','arenaPause'])$(id).addEventListener('click',pauseGame);
for(const id of ['runeBtn','mobileRune'])$(id).addEventListener('click',openRune);
for(const id of ['restartBtn','mobileRestart'])$(id).addEventListener('click',()=>enterWorld(activeIndex,true));
for(const id of ['returnBtn','mobileWorlds'])$(id).addEventListener('click',()=>requestWorlds(true));
$('laneSwitches').addEventListener('click',ev=>{const b=ev.target.closest('[data-lane]');if(b){selectLane(Number(b.dataset.lane));if(!matchMedia('(any-pointer: coarse)').matches)canvas.focus({preventScroll:true});}});

canvas.addEventListener('pointerdown',ev=>{
  if(!engine||engine.status!=='running'||modal.hidden===false||!ev.isPrimary||ev.pointerType==='mouse'&&ev.button!==0)return;
  dragging=ev.pointerId;try{canvas.setPointerCapture(ev.pointerId);}catch{};const route=renderer.pointerLane(ev.clientX);selectLane(route.lane,true,route.x);ev.preventDefault();if(ev.pointerType==='mouse')canvas.focus({preventScroll:true});
});
canvas.addEventListener('pointermove',ev=>{if(ev.pointerId===dragging){const route=renderer.pointerLane(ev.clientX);selectLane(route.lane,true,route.x);ev.preventDefault();}},{passive:false});
for(const ev of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(ev,e=>{if(e.pointerId===dragging)dragging=null;});
// Older tablet browsers can still drag without relying on Pointer Events.
if(!window.PointerEvent){
  canvas.addEventListener('touchstart',ev=>{if(!engine||engine.status!=='running'||!modal.hidden)return;const touch=ev.changedTouches[0];if(!touch)return;dragging=touch.identifier;const route=renderer.pointerLane(touch.clientX);selectLane(route.lane,true,route.x);ev.preventDefault();},{passive:false});
  canvas.addEventListener('touchmove',ev=>{const touch=Array.from(ev.changedTouches).find(t=>t.identifier===dragging);if(!touch)return;const route=renderer.pointerLane(touch.clientX);selectLane(route.lane,true,route.x);ev.preventDefault();},{passive:false});
  for(const ev of ['touchend','touchcancel'])canvas.addEventListener(ev,()=>dragging=null);
}

card.addEventListener('click',ev=>{
  const a=ev.target.closest('[data-answer]');if(a){answerRune(Number(a.dataset.answer));return;}
  const b=ev.target.closest('[data-action]');if(!b)return;
  const action=b.dataset.action;
  switch(action){
    case 'begin':beginMission();break;case 'resume':resumeGame();break;case 'restart':enterWorld(activeIndex,true);break;
    case 'next':enterWorld(Math.min(WORLDS.length-1,activeIndex+1));break;case 'home':showHome(true);break;
    case 'guide-close':closeGuide();break;case 'rune-close':closeRune();break;
    case 'leave-cancel':closeModal(false);if(engine&&leaveResume)resumeGame();else if(engine)resumeGame();break;
  }
});

function escape(){
  switch(overlay){case 'guide':closeGuide();break;case 'pause':resumeGame();break;case 'rune':closeRune();break;case 'leave':resumeGame();break;case 'brief':showHome(true);break;case 'result':break;default:pauseGame();}
}
document.addEventListener('keydown',ev=>{
  if(ev.key==='Escape'){if(overlay||engine&&!screen.hidden){ev.preventDefault();escape();}return;}
  if(overlay){
    if(ev.key==='Tab'){const items=Array.from(card.querySelectorAll('button:not(:disabled), [tabindex="0"]'));if(items.length){const first=items[0],last=items.at(-1);if(ev.shiftKey&&document.activeElement===first){ev.preventDefault();last.focus();}else if(!ev.shiftKey&&document.activeElement===last){ev.preventDefault();first.focus();}}}
    if((ev.key===' '||ev.key.toLowerCase()==='p')&&overlay==='pause'&&ev.target===document.body){ev.preventDefault();resumeGame();}
    return;
  }
  if(!engine||screen.hidden||engine.status!=='running'||ev.ctrlKey||ev.metaKey||ev.altKey)return;
  if(['1','2','3'].includes(ev.key)){ev.preventDefault();selectLane(Number(ev.key)-1);}
  else if(ev.key==='ArrowLeft'||ev.key==='ArrowRight'){ev.preventDefault();selectLane(engine.selected+(ev.key==='ArrowLeft'?-1:1));}
  else if(ev.key.toLowerCase()==='p'||ev.key===' '&&(ev.target===canvas||ev.target===document.body||ev.target.closest?.('.lane-button'))){ev.preventDefault();pauseGame();}
  else if(ev.key.toLowerCase()==='m'){ev.preventDefault();openRune();}
});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&engine?.status==='running'&&!overlay)pauseGame();lastTime=performance.now();});
if(window.ResizeObserver)new ResizeObserver(()=>{dirty=true;}).observe($('playfield'));
window.addEventListener('resize',()=>{dirty=true;dragging=null;});
window.addEventListener('orientationchange',()=>{dirty=true;dragging=null;});
window.visualViewport?.addEventListener('resize',()=>{dirty=true;});

function frame(now){
  // Advance the game in small deterministic steps, even on slower mobile devices.
  const dt=clamp((now-lastTime)/1000,0,.5);lastTime=now;
  if(engine&&!screen.hidden){
    const running=engine.status==='running';if(running){let left=dt;while(left>1e-6&&engine.status==='running'){const step=Math.min(left,.05);engine.step(step);left-=step;}}
    const events=engine.drainEvents();if(events.length)handleEvents(events);
    if(running||dirty){renderer.draw(engine,running?Math.min(dt,.20):0);dirty=false;}
    uiTime+=dt;if(uiTime>.14||events.length&&events.some(e=>['rotation','unlock','breach','win','lose'].includes(e.type))){updateHUD();uiTime=0;}
    if((engine.status==='won'||engine.status==='lost')&&!resultShown)showResult();
  }
  requestAnimationFrame(frame);
}
applyLanguage();requestAnimationFrame(frame);
