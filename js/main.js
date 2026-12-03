// =========================================================================
// 主程式：UI 互動、BSRS-5 量表、正念呼吸、RWD 版面同步，並啟動 3D 場景
// =========================================================================
import { appState } from './state.js';
import { BSRS_QUESTIONS, SCORE_OPTIONS, LEVELS, PRESCRIPTIONS, scoreToLevel } from './data.js';
import { audioSys } from './audio.js';

const $ = (id) => document.getElementById(id);
const root = document.documentElement;

// -------------------------------------------------------------------------
// 1. RWD：同步頂部工具列 / 底部導覽列高度到 CSS 變數
// -------------------------------------------------------------------------
const headerEl = $('app-header');
const navEl = $('cam-nav');
const layoutObserver = new ResizeObserver(() => {
  root.style.setProperty('--header-h', `${headerEl.offsetHeight}px`);
  root.style.setProperty('--nav-h', `${navEl.offsetHeight}px`);
});
layoutObserver.observe(headerEl);
layoutObserver.observe(navEl);

// -------------------------------------------------------------------------
// 2. 通知 Toast
// -------------------------------------------------------------------------
const toastEl = $('onboarding-toast');
const toastBody = $('toast-body');
let toastTimer = null;

function hideToast() {
  toastEl.classList.add('is-hidden');
}
export function showToast(text, ms = 3600) {
  clearTimeout(toastTimer);
  toastBody.textContent = text; // textContent：避免 HTML 注入
  toastEl.classList.remove('is-hidden');
  if (ms > 0) toastTimer = setTimeout(hideToast, ms);
}
window.showToast = showToast; // 供 pwa.js 使用
toastTimer = setTimeout(hideToast, 9000);
$('btn-close-toast').addEventListener('click', hideToast);

// -------------------------------------------------------------------------
// 3. 抽屜 (BSRS-5 量表)
// -------------------------------------------------------------------------
const drawerEl = $('bsrs-drawer');
const backdropEl = $('drawer-backdrop');
const toggleDrawerBtn = $('btn-toggle-drawer');

function setDrawerOpen(open) {
  appState.drawerOpen = open;
  drawerEl.classList.toggle('is-open', open);
  backdropEl.classList.toggle('is-open', open);
  drawerEl.setAttribute('aria-hidden', String(!open));
  toggleDrawerBtn.setAttribute('aria-expanded', String(open));
  if (open) {
    hideToast();
    // 讓焦點進入抽屜，方便鍵盤 / 螢幕閱讀器使用者
    setTimeout(() => $('btn-close-drawer').focus({ preventScroll: true }), 50);
  }
}
toggleDrawerBtn.addEventListener('click', () => setDrawerOpen(!appState.drawerOpen));
$('btn-close-drawer').addEventListener('click', () => setDrawerOpen(false));
backdropEl.addEventListener('click', () => setDrawerOpen(false));

// 手機：抽屜把手區向下滑動關閉
(() => {
  let startY = null;
  drawerEl.addEventListener('touchstart', (e) => {
    if (e.target.closest('.custom-scroll')) return; // 內容區保留原生捲動
    startY = e.touches[0].clientY;
  }, { passive: true });
  drawerEl.addEventListener('touchend', (e) => {
    if (startY == null) return;
    const dy = e.changedTouches[0].clientY - startY;
    startY = null;
    if (dy > 70 && window.innerWidth < 640) setDrawerOpen(false);
  }, { passive: true });
})();

// -------------------------------------------------------------------------
// 4. 量表渲染 (只建立一次 DOM，之後僅切換樣式)
// -------------------------------------------------------------------------
const qContainer = $('questions-container');
const optionButtons = []; // [questionId][val] => button

const BTN_BASE = 'score-btn rounded-xl py-2 px-1 text-center border text-[11px] leading-tight flex flex-col items-center justify-center min-h-[52px]';
const BTN_IDLE = 'bg-white/90 hover:bg-emerald-50 text-stone-700 border-stone-200';

function buildQuestions() {
  const frag = document.createDocumentFragment();
  BSRS_QUESTIONS.forEach((q) => {
    const card = document.createElement('fieldset');
    card.className = q.isBonus
      ? 'rounded-2xl p-3.5 bg-rose-50/75 border border-rose-200/80'
      : 'rounded-2xl p-3.5 bg-white/80 border border-emerald-900/10';

    const title = document.createElement('legend');
    title.className = q.isBonus
      ? 'float-left w-full text-xs sm:text-sm font-bold text-rose-900 mb-2.5'
      : 'float-left w-full text-xs sm:text-sm font-semibold text-emerald-950 mb-2.5';
    title.textContent = q.label;
    card.appendChild(title);

    const grid = document.createElement('div');
    grid.className = 'clear-both grid grid-cols-5 gap-1.5';
    grid.setAttribute('role', 'radiogroup');
    grid.setAttribute('aria-label', q.label);

    optionButtons[q.id] = [];
    SCORE_OPTIONS.forEach((opt) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-label', `${opt.val} 分：${opt.text}`);
      btn.dataset.q = q.id;
      btn.dataset.val = opt.val;
      btn.innerHTML = `<span class="text-sm font-bold">${opt.val}</span><span class="mt-0.5 opacity-90">${opt.text}</span>`;
      grid.appendChild(btn);
      optionButtons[q.id][opt.val] = btn;
    });

    card.appendChild(grid);
    frag.appendChild(card);
  });
  qContainer.appendChild(frag);
  refreshQuestionStyles();
}

function refreshQuestionStyles() {
  BSRS_QUESTIONS.forEach((q) => {
    optionButtons[q.id].forEach((btn, val) => {
      const selected = appState.scores[q.id] === val;
      const activeCls = q.isBonus ? 'active bg-rose-600 text-white border-rose-600' : 'active bg-emerald-600 text-white border-emerald-600';
      btn.className = `${BTN_BASE} ${selected ? activeCls : BTN_IDLE}`;
      btn.setAttribute('aria-checked', String(selected));
      btn.tabIndex = selected ? 0 : -1;
    });
  });
}

// 事件委派：一個監聽器處理全部 30 個按鈕
qContainer.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-q]');
  if (!btn) return;
  setScore(+btn.dataset.q, +btn.dataset.val);
});
// 方向鍵切換選項 (radiogroup 無障礙慣例)
qContainer.addEventListener('keydown', (e) => {
  const btn = e.target.closest('button[data-q]');
  if (!btn) return;
  const delta = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!delta) return;
  e.preventDefault();
  const q = +btn.dataset.q;
  const val = Math.min(4, Math.max(0, +btn.dataset.val + delta));
  setScore(q, val);
  optionButtons[q][val].focus();
});

function setScore(q, val) {
  if (appState.scores[q] === val) return;
  appState.scores[q] = val;
  audioSys.playScaleClick(val);
  refreshQuestionStyles();
  recalculateBSRS();
}

$('btn-reset-scale').addEventListener('click', () => {
  appState.scores = [0, 0, 0, 0, 0, 0];
  audioSys.playScaleClick(0);
  refreshQuestionStyles();
  recalculateBSRS();
});

function recalculateBSRS() {
  const sum = appState.scores.slice(0, 5).reduce((a, b) => a + b, 0);
  const level = scoreToLevel(sum);
  const lv = LEVELS[level];
  appState.totalScore = sum;
  appState.level = level;
  appState.version++;

  $('header-score-dot').className = `w-2 h-2 rounded-full ${lv.dot}`;
  $('header-score-text').textContent = `總分 ${sum} 分・${lv.name}`;
  $('result-total-score').textContent = sum;
  const badgeEl = $('result-level-badge');
  badgeEl.textContent = lv.name;
  badgeEl.className = `text-xs font-bold px-2.5 py-1 rounded-full ${lv.badge}`;
  $('result-advice').textContent = lv.advice;
  $('result-card').className = `rounded-2xl p-4 border transition-colors duration-300 ${lv.card}`;
  $('suicide-alert-box').classList.toggle('hidden', appState.scores[5] < 2);

  // 依前 5 題最高分項目給予個人化處方
  let maxIdx = -1;
  let maxVal = 0;
  for (let i = 0; i < 5; i++) {
    if (appState.scores[i] > maxVal) {
      maxVal = appState.scores[i];
      maxIdx = i;
    }
  }
  const pres = maxVal >= 1 ? PRESCRIPTIONS[maxIdx] : PRESCRIPTIONS.normal;
  $('prescription-title').textContent = pres.title;
  $('prescription-text').textContent = pres.text;
}

buildQuestions();
recalculateBSRS();

// -------------------------------------------------------------------------
// 5. 正念呼吸 4-4-6
// -------------------------------------------------------------------------
const breathingOverlay = $('breathing-overlay');
const breathingCircle = $('breathing-circle');
const breathingPhaseEl = $('breathing-phase');
const breathingBtn = $('btn-breathing');
let lastBreathPhase = '';
let lastRemain = -1;

function toggleBreathingMode(force) {
  appState.breathingActive = typeof force === 'boolean' ? force : !appState.breathingActive;
  const on = appState.breathingActive;
  if (on) {
    appState.breathingStartTime = performance.now() / 1000;
    lastBreathPhase = '';
    lastRemain = -1;
  }
  breathingOverlay.classList.toggle('hidden', !on);
  breathingBtn.classList.toggle('ring-2', on);
  breathingBtn.classList.toggle('ring-teal-500', on);
  breathingBtn.setAttribute('aria-pressed', String(on));
}

const PHASE_TEXT = {
  inhale: '緩慢吸氣… 感受空氣充滿胸膛',
  hold: '輕輕屏息… 感受此刻的靜謐',
  exhale: '溫柔吐氣… 釋放肩頸的緊繃'
};

/** 每幀呼叫：更新呼吸面板 (只在數值變動時寫入 DOM)，回傳脈動值 0~1 */
function updateBreathing() {
  if (!appState.breathingActive) return 0;
  const cycle = (performance.now() / 1000 - appState.breathingStartTime) % 14;
  let phase, remain, pulse;
  if (cycle < 4) {
    phase = 'inhale'; remain = Math.ceil(4 - cycle); pulse = cycle / 4;
  } else if (cycle < 8) {
    phase = 'hold'; remain = Math.ceil(8 - cycle); pulse = 1;
  } else {
    phase = 'exhale'; remain = Math.ceil(14 - cycle); pulse = 1 - (cycle - 8) / 6;
  }
  breathingCircle.style.transform = `scale(${1 + pulse * 0.35})`;
  if (remain !== lastRemain) {
    lastRemain = remain;
    breathingCircle.textContent = remain;
  }
  if (phase !== lastBreathPhase) {
    lastBreathPhase = phase;
    breathingPhaseEl.textContent = PHASE_TEXT[phase];
    audioSys.playBreathChord(phase);
  }
  return pulse;
}

breathingBtn.addEventListener('click', () => toggleBreathingMode());
$('btn-stop-breathing').addEventListener('click', () => toggleBreathingMode(false));
$('btn-drawer-breathe').addEventListener('click', () => {
  setDrawerOpen(false);
  toggleBreathingMode(true);
});

// -------------------------------------------------------------------------
// 6. 音效 / 背景音樂
// -------------------------------------------------------------------------
$('btn-sfx').addEventListener('click', (e) => {
  appState.sfxEnabled = !appState.sfxEnabled;
  $('icon-sfx-on').classList.toggle('hidden', !appState.sfxEnabled);
  $('icon-sfx-off').classList.toggle('hidden', appState.sfxEnabled);
  e.currentTarget.setAttribute('aria-pressed', String(appState.sfxEnabled));
  audioSys.toggleWaterSound(appState.sfxEnabled && appState.waterwheelFast);
});

$('btn-bgm').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  appState.bgmEnabled = !appState.bgmEnabled;
  btn.setAttribute('aria-pressed', String(appState.bgmEnabled));
  $('bgm-label').textContent = appState.bgmEnabled ? '療癒音樂：開' : '療癒音樂：關';
  await audioSys.init();
  audioSys.toggleBGM(appState.bgmEnabled);
});

document.addEventListener('visibilitychange', () => (document.hidden ? audioSys.suspend() : audioSys.resume()));

// -------------------------------------------------------------------------
// 7. 人物對話框
// -------------------------------------------------------------------------
const charModal = $('character-modal');
const charMessage = $('char-message');
const charActions = $('char-actions');
const closeCharModal = () => charModal.classList.add('hidden');
$('btn-close-char').addEventListener('click', closeCharModal);

function makeActionButton(label, cls, fn) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `${cls} text-xs font-semibold py-2.5 px-3 rounded-xl transition active:scale-95`;
  b.textContent = label;
  b.addEventListener('click', fn);
  return b;
}

function openDialog({ avatar, name, role, message, actions }) {
  $('char-avatar').textContent = avatar;
  $('char-name').textContent = name;
  $('char-role').textContent = role;
  charMessage.textContent = message;
  charActions.replaceChildren(...actions);
  hideToast();
  charModal.classList.remove('hidden');
}

function openCounselorDialog() {
  const { scores, level, totalScore } = appState;
  let msg;
  if (scores[5] >= 2) {
    msg = '我注意到您最近承受了非常沉重的壓力。請記得您不需要獨自面對，我強烈建議您尋求精神醫療專業諮詢，或撥打 1925 安心專線，讓溫暖的專業人員陪伴您。';
  } else if (level === 0) {
    msg = `您好！目前您的心情溫度計總分是 ${totalScore} 分，處於平穩舒適的正常範圍。很高興看到您照顧得很好，想再檢視一次量表或體驗正念呼吸嗎？`;
  } else if (level === 1) {
    msg = `目前總分為 ${totalScore} 分（輕度情緒困擾）。最近是不是有些事情讓您感到緊繃呢？建議找信任的親友談談，抒發情緒，也可以先在這裡做個深呼吸。`;
  } else {
    msg = `目前總分為 ${totalScore} 分，顯示您近期有較明顯的情緒困擾。辛苦您了，建議尋求心理衛生或精神醫療專業諮詢，讓專業支持成為您的後盾。`;
  }
  openDialog({
    avatar: '👩‍⚕️',
    name: '心理諮商師 小晴',
    role: '心靈氣象觀測站駐站諮商師',
    message: msg,
    actions: [
      makeActionButton('📋 開啟心情溫度計量表', 'flex-1 bg-emerald-600 hover:bg-emerald-700 text-white', () => { closeCharModal(); setDrawerOpen(true); }),
      makeActionButton('🧘 一起做正念呼吸', 'flex-1 bg-teal-100 hover:bg-teal-200 text-teal-900', () => { closeCharModal(); toggleBreathingMode(true); })
    ]
  });
}

function openVisitorDialog() {
  openDialog({
    avatar: '☕',
    name: '訪客 小宇',
    role: '在茶座區歇息的旅人',
    message: appState.level >= 2
      ? '「最近工作和生活節奏好快，心裡有點沉重…還好有這個安靜的觀測站可以喘口氣。」'
      : '「這裡的木頭香氣和頌缽聲音讓人好放鬆！您今天的心情溫度還好嗎？」',
    actions: [
      makeActionButton('💬 關心聊天', 'bg-emerald-600 hover:bg-emerald-700 text-white', () => {
        world.waveCharacter('visitor', 2.0);
        audioSys.playCharacterChime(false);
        charMessage.textContent = '「謝謝您的關心！有人願意傾聽的感覺真溫暖，希望我們都能溫柔對待自己的每一種情緒。」';
      }),
      makeActionButton('🍵 遞上一杯熱茶', 'bg-amber-500 hover:bg-amber-600 text-white', () => {
        world.waveCharacter('visitor', 2.6);
        appState.teaBoostTimer = 6.0;
        audioSys.playScaleClick(4);
        charMessage.textContent = '「哇，好香的溫熱花草茶！雙手捧著暖呼呼的茶杯，肩膀不知不覺都放鬆下來了，謝謝您！」';
      }),
      makeActionButton('🧘 一起做深呼吸', 'bg-teal-100 hover:bg-teal-200 text-teal-900', () => {
        closeCharModal();
        toggleBreathingMode(true);
      })
    ]
  });
}

// -------------------------------------------------------------------------
// 8. 3D 物件點擊處理
// -------------------------------------------------------------------------
function handleObjectClick(id) {
  switch (id) {
    case 'thermometer':
      audioSys.playScaleClick(2);
      setDrawerOpen(true);
      break;
    case 'bowl':
      audioSys.playSingingBowl();
      world.spawnBowlRipple();
      showToast('🔔 頌缽共鳴迴盪在觀測站中，讓思緒慢慢沉澱下來…');
      break;
    case 'waterwheel':
      appState.waterwheelFast = !appState.waterwheelFast;
      audioSys.toggleWaterSound(appState.waterwheelFast);
      showToast(appState.waterwheelFast ? '💧 禪風水車加速運轉，伴隨清澈溪流聲。' : '💧 水車恢復緩慢靜謐的節奏。');
      break;
    case 'orrery':
      appState.orreryCalm = !appState.orreryCalm;
      audioSys.playScaleClick(appState.orreryCalm ? 0 : 3);
      showToast(appState.orreryCalm ? '✨ 星象儀進入舒緩平衡模式。' : '✨ 星象儀恢復即時情緒連動轉速。');
      break;
    case 'bot':
      audioSys.playCharacterChime(false);
      toggleBreathingMode(true);
      break;
    case 'counselor':
      world.waveCharacter('counselor', 2.2);
      audioSys.playCharacterChime(true);
      openCounselorDialog();
      break;
    case 'visitor':
      world.waveCharacter('visitor', 1.8);
      audioSys.playCharacterChime(false);
      openVisitorDialog();
      break;
  }
}

// -------------------------------------------------------------------------
// 9. 鏡頭按鈕
// -------------------------------------------------------------------------
const camButtons = document.querySelectorAll('.cam-btn');
function setActiveCam(key) {
  camButtons.forEach((btn) => {
    const active = btn.dataset.cam === key;
    btn.classList.toggle('bg-emerald-600', active);
    btn.classList.toggle('text-white', active);
    btn.classList.toggle('text-emerald-900', !active);
    btn.classList.toggle('hover:bg-emerald-100/80', !active);
    btn.setAttribute('aria-current', active ? 'true' : 'false');
  });
}
camButtons.forEach((btn) =>
  btn.addEventListener('click', () => {
    world.flyTo(btn.dataset.cam);
    setActiveCam(btn.dataset.cam);
    btn.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  })
);
setActiveCam('overview');

// -------------------------------------------------------------------------
// 10. 鍵盤快捷鍵
// -------------------------------------------------------------------------
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!charModal.classList.contains('hidden')) closeCharModal();
    else if (appState.drawerOpen) setDrawerOpen(false);
    else if (appState.breathingActive) toggleBreathingMode(false);
  }
});

// -------------------------------------------------------------------------
// 11. 啟動 3D 場景 (動態載入；不支援 WebGL 時仍可使用量表)
// -------------------------------------------------------------------------
const tooltipEl = $('hover-tooltip');
const loaderEl = $('loader');
const hideLoader = () => {
  loaderEl.classList.add('is-done');
  setTimeout(() => loaderEl.remove(), 800); // 淡出後移除，避免遮擋點擊
};

/** 3D 未就緒或失敗時的替身 */
let world = {
  flyTo() {}, spawnBowlRipple() {}, waveCharacter() {}, redrawStaticScreens() {}
};

function startFallbackLoop() {
  // 無 3D 時仍需更新呼吸面板
  const loop = () => {
    updateBreathing();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

async function boot() {
  try {
    const { createWorld, isWebGLAvailable } = await import('./scene.js');
    if (!isWebGLAvailable()) throw new Error('此裝置或瀏覽器不支援 WebGL');

    world = createWorld({
      container: $('canvas-container'),
      onObjectClick: handleObjectClick,
      onHover(meta) {
        if (meta) tooltipEl.textContent = meta.name;
        tooltipEl.style.opacity = meta ? '1' : '0';
      },
      onFrame: () => updateBreathing()
    });
    world.warmup();
    world.start();
    hideLoader();

    // 網頁字型載入完成後重繪 3D 螢幕上的文字 (避免使用後備字型)
    if (document.fonts?.load) {
      Promise.all([
        document.fonts.load('bold 30px "Noto Sans TC"', '心情溫度計觀測站'),
        document.fonts.load('22px "Noto Sans TC"', '心情溫度計觀測站'),
        document.fonts.load('bold 74px "Inter"', '0123456789')
      ]).then(() => world.redrawStaticScreens()).catch(() => {});
    }
  } catch (err) {
    console.error(err);
    hideLoader();
    startFallbackLoop();
    $('canvas-container').innerHTML =
      '<div class="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-emerald-900" style="background:linear-gradient(#cfe8f7,#f6ecd8)">' +
      '<div class="glass-panel rounded-2xl p-5 max-w-sm">⚠️ 3D 場景無法載入（可能是裝置不支援 WebGL 或目前離線且尚未快取）。<br/>您仍可點擊右上角「量表」使用心情溫度計。</div></div>';
    setDrawerOpen(true);
  }
}

boot();

// PWA 捷徑 (manifest shortcuts)：?open=scale | breathe
const openParam = new URLSearchParams(location.search).get('open');
if (openParam === 'scale') setDrawerOpen(true);
else if (openParam === 'breathe') toggleBreathingMode(true);
