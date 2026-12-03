// =========================================================================
// 全域應用程式狀態 (單一來源，各模組共用)
// =========================================================================
export const appState = {
  scores: [0, 0, 0, 0, 0, 0], // 前 5 題 + 第 6 題附加題
  totalScore: 0,
  level: 0, // 0:正常, 1:輕度, 2:中度, 3:重度
  sfxEnabled: true,
  bgmEnabled: false,
  audioInitialized: false,
  breathingActive: false,
  breathingStartTime: 0,
  waterwheelFast: false,
  orreryCalm: false,
  drawerOpen: false,
  teaBoostTimer: 0,
  /** 狀態版本號：每次分數改變 +1，讓 3D 端只在需要時重繪 */
  version: 0
};
