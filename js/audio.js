// =========================================================================
// Tone.js 療癒音訊系統 (延遲載入：首次使用者互動才下載 Tone.js，縮短首屏時間)
// =========================================================================
import { appState } from './state.js';

const TONE_URL = 'https://cdnjs.cloudflare.com/ajax/libs/tone/14.8.49/Tone.js';
let toneLoading = null;

function loadTone() {
  if (window.Tone) return Promise.resolve(window.Tone);
  if (toneLoading) return toneLoading;
  toneLoading = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = TONE_URL;
    s.async = true;
    s.onload = () => resolve(window.Tone);
    s.onerror = () => {
      toneLoading = null;
      reject(new Error('Tone.js 載入失敗 (可能離線)'));
    };
    document.head.appendChild(s);
  });
  return toneLoading;
}

export const audioSys = {
  marimba: null,
  bowlSynth: null,
  chimeSynth: null,
  breathSynth: null,
  bgmSynth: null,
  bgmLoop: null,
  waterNoise: null,
  waterFilter: null,
  _initPromise: null,

  /** 冪等初始化；多次呼叫共用同一個 Promise */
  init() {
    if (appState.audioInitialized) return Promise.resolve();
    if (this._initPromise) return this._initPromise;
    this._initPromise = this._doInit().finally(() => {
      if (!appState.audioInitialized) this._initPromise = null;
    });
    return this._initPromise;
  },

  async _doInit() {
    try {
      const Tone = await loadTone();
      await Tone.start();

      const reverb = new Tone.Reverb({ decay: 5.5, wet: 0.6 }).toDestination();

      // 柔和木琴 (量表點擊)
      this.marimba = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'sine' },
        envelope: { attack: 0.01, decay: 0.35, sustain: 0.05, release: 0.8 }
      }).toDestination();
      this.marimba.volume.value = -10;

      // 頌缽共鳴
      this.bowlSynth = new Tone.PolySynth(Tone.FMSynth, {
        harmonicity: 2.756,
        modulationIndex: 3.5,
        oscillator: { type: 'sine' },
        envelope: { attack: 0.08, decay: 3.8, sustain: 0.2, release: 4.5 },
        modulation: { type: 'sine' }
      }).connect(reverb);
      this.bowlSynth.volume.value = -8;

      // 人物提示音
      this.chimeSynth = new Tone.Synth({
        oscillator: { type: 'triangle' },
        envelope: { attack: 0.02, decay: 0.25, sustain: 0.1, release: 0.6 }
      }).connect(reverb);
      this.chimeSynth.volume.value = -12;

      // 呼吸和弦
      this.breathSynth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'sine' },
        envelope: { attack: 1.8, decay: 1.0, sustain: 0.6, release: 2.5 }
      }).connect(reverb);
      this.breathSynth.volume.value = -14;

      // 五聲音階背景音樂
      this.bgmSynth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'sine' },
        envelope: { attack: 0.6, decay: 1.2, sustain: 0.2, release: 2.2 }
      }).connect(reverb);
      this.bgmSynth.volume.value = -20;

      const pentatonic = ['C4', 'D4', 'E4', 'G4', 'A4', 'C5', 'D5', 'E5'];
      this.bgmLoop = new Tone.Loop((time) => {
        if (!appState.bgmEnabled) return;
        const note = pentatonic[(Math.random() * pentatonic.length) | 0];
        this.bgmSynth.triggerAttackRelease(note, '2n', time);
      }, 2.4);

      // 水車溪流聲
      this.waterFilter = new Tone.Filter(480, 'lowpass').toDestination();
      this.waterNoise = new Tone.Noise('pink').connect(this.waterFilter);
      this.waterNoise.volume.value = -26;

      Tone.Transport.start();
      appState.audioInitialized = true;

      // 若使用者在載入期間已開啟 BGM 或水車
      if (appState.bgmEnabled) this.toggleBGM(true);
      if (appState.waterwheelFast) this.toggleWaterSound(true);
    } catch (err) {
      console.warn('音訊初始化略過：', err);
    }
  },

  playScaleClick(val) {
    if (!appState.sfxEnabled || !this.marimba) return;
    const notes = ['C5', 'D5', 'E5', 'G5', 'A5'];
    this.marimba.triggerAttackRelease(notes[val] || 'C5', '8n');
  },

  playSingingBowl() {
    if (!appState.sfxEnabled || !this.bowlSynth) return;
    this.bowlSynth.triggerAttackRelease(['C3', 'G3', 'E4'], '2n');
  },

  playCharacterChime(isCounselor = true) {
    if (!appState.sfxEnabled || !this.chimeSynth) return;
    const now = window.Tone.now();
    const [a, b] = isCounselor ? ['E5', 'G5'] : ['D5', 'A5'];
    this.chimeSynth.triggerAttackRelease(a, '16n', now);
    this.chimeSynth.triggerAttackRelease(b, '8n', now + 0.12);
  },

  playBreathChord(phase) {
    if (!appState.sfxEnabled || !this.breathSynth) return;
    if (phase === 'inhale') this.breathSynth.triggerAttackRelease(['C4', 'E4', 'G4'], '2n');
    else if (phase === 'exhale') this.breathSynth.triggerAttackRelease(['F3', 'A3', 'C4'], '1n');
  },

  toggleBGM(enable) {
    if (!this.bgmLoop) return;
    if (enable) this.bgmLoop.start(0);
    else this.bgmLoop.stop();
  },

  toggleWaterSound(on) {
    if (!this.waterNoise) return;
    if (on && appState.sfxEnabled) {
      this.waterFilter.frequency.rampTo(900, 0.5);
      if (this.waterNoise.state !== 'started') this.waterNoise.start();
    } else if (this.waterNoise.state === 'started') {
      this.waterNoise.stop();
    }
  },

  /** 分頁隱藏時暫停音訊，節省電量 */
  suspend() {
    if (window.Tone && appState.audioInitialized) window.Tone.getContext().rawContext.suspend?.();
  },
  resume() {
    if (window.Tone && appState.audioInitialized) window.Tone.getContext().rawContext.resume?.();
  }
};

// 首次使用者互動才載入並啟動音訊 (瀏覽器自動播放政策)
const unlockAudio = () => {
  audioSys.init();
  window.removeEventListener('pointerdown', unlockAudio);
  window.removeEventListener('keydown', unlockAudio);
};
window.addEventListener('pointerdown', unlockAudio, { passive: true });
window.addEventListener('keydown', unlockAudio);
