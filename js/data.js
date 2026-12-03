// =========================================================================
// 心情溫度計 (BSRS-5) 題目、選項、處方與分級資料
// =========================================================================

export const BSRS_QUESTIONS = [
  { id: 0, label: '1. 睡眠困難，譬如難以入睡、易醒或早醒', short: '睡眠困難', isBonus: false },
  { id: 1, label: '2. 感覺緊張不安', short: '緊張不安', isBonus: false },
  { id: 2, label: '3. 覺得容易苦惱或動怒', short: '苦惱動怒', isBonus: false },
  { id: 3, label: '4. 感覺憂鬱、心情低落', short: '憂鬱低落', isBonus: false },
  { id: 4, label: '5. 覺得比不上別人', short: '自我價值', isBonus: false },
  { id: 5, label: '★ 有自殺的想法', short: '自殺想法', isBonus: true }
];

export const SCORE_OPTIONS = [
  { val: 0, text: '完全沒有' },
  { val: 1, text: '輕微' },
  { val: 2, text: '中等程度' },
  { val: 3, text: '厲害' },
  { val: 4, text: '非常厲害' }
];

export const LEVELS = [
  {
    min: 0,
    name: '一般正常範圍',
    advice: '您目前的情緒狀態平穩良好！請繼續保持規律作息、適度運動與親友交流，每天留給自己一點喘息與微笑的時間。',
    badge: 'bg-emerald-600 text-white',
    dot: 'bg-emerald-500',
    card: 'bg-emerald-50/90 border-emerald-200',
    hex: 0x2ecc71,
    css: '#34d399'
  },
  {
    min: 6,
    name: '輕度情緒困擾',
    advice: '輕度情緒困擾：建議找親友談談，抒發情緒，並適度安排休息與正念呼吸，釋放累積的疲憊。',
    badge: 'bg-amber-500 text-white',
    dot: 'bg-amber-500',
    card: 'bg-amber-50/90 border-amber-200',
    hex: 0xfbbf24,
    css: '#fbbf24'
  },
  {
    min: 10,
    name: '中度情緒困擾',
    advice: '中度情緒困擾：建議尋求心理衛生或精神醫療專業諮詢，透過專業對話整理壓力來源，找回內心的平衡。',
    badge: 'bg-orange-500 text-white',
    dot: 'bg-orange-500',
    card: 'bg-orange-50/90 border-orange-200',
    hex: 0xf97316,
    css: '#fb923c'
  },
  {
    min: 15,
    name: '重度情緒困擾',
    advice: '重度情緒困擾：建議尋求精神醫療專業諮詢。請給自己一份溫柔的勇氣，讓專業醫師與心理師陪伴您度過這段低潮。',
    badge: 'bg-rose-600 text-white',
    dot: 'bg-rose-500',
    card: 'bg-rose-50/90 border-rose-200',
    hex: 0xef4444,
    css: '#f87171'
  }
];

/** 依前 5 題總分回傳等級索引 0~3 */
export function scoreToLevel(sum) {
  for (let i = LEVELS.length - 1; i >= 0; i--) {
    if (sum >= LEVELS[i].min) return i;
  }
  return 0;
}

export const PRESCRIPTIONS = {
  normal: {
    title: '日常身心滋養・維持好能量',
    text: '您目前的心情溫度相當舒適！建議每天保留 10 分鐘給自己，散步、喝杯溫熱的茶，或敲一下觀測站的頌缽，感受當下的平靜。'
  },
  0: {
    title: '針對「睡眠困難」的小處方',
    text: '睡前 1 小時遠離藍光螢幕，試著將煩惱寫在紙上「暫存到明天」。搭配 4-4-6 正念呼吸與溫水泡腳，幫助副交感神經啟動，溫柔迎接好夢。'
  },
  1: {
    title: '針對「緊張不安」的小處方',
    text: '當焦慮升起時，試試「5-4-3-2-1 感官著陸法」：找出周圍 5 個看得到的物品、4 個摸得到的觸感、3 種聲音，把注意力溫柔帶回安全的當下。'
  },
  2: {
    title: '針對「苦惱或動怒」的小處方',
    text: '情緒像一陣風，允許自己先暫停 60 秒、喝口水、放鬆緊繃的肩膀。試著用「我覺得…」取代指責，或透過快走、伸展釋放體內累積的壓力。'
  },
  3: {
    title: '針對「憂鬱、心情低落」的小處方',
    text: '心情低落時不必強迫自己立刻振作。先從極小的行動開始：拉開窗簾曬 5 分鐘太陽、洗個熱水澡，並找一位信任的親友聊聊，讓溫暖流進來。'
  },
  4: {
    title: '針對「覺得比不上別人」的小處方',
    text: '每個人都有自己的花期。請試著像安慰最好的朋友一樣對自己說話，寫下今天完成的一件小事，肯定自己已經很努力地走到這裡了。'
  }
};

export const HOTLINES = [
  { name: '衛福部安心專線（24 小時免費）', tel: '1925' },
  { name: '生命線協談專線', tel: '1995' },
  { name: '張老師輔導專線', tel: '1980' }
];
