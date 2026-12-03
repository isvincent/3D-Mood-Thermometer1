// =========================================================================
// PWA：註冊 Service Worker、更新提示、自訂「安裝 App」按鈕
// =========================================================================
const toast = (msg, ms) => (window.showToast ? window.showToast(msg, ms) : console.info(msg));

// ---------- Service Worker ----------
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });

      // 偵測到新版本：通知使用者並自動切換
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) {
            toast('🔄 已下載新版本，將於下次開啟時套用（或立即重新整理）。', 6000);
            nw.postMessage({ type: 'SKIP_WAITING' });
          }
        });
      });

      // 每小時檢查一次更新 (長時間開啟的 PWA)
      setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
    } catch (err) {
      console.warn('Service Worker 註冊失敗：', err);
    }
  });
}

// ---------- 線上 / 離線狀態 ----------
window.addEventListener('offline', () => toast('📴 目前離線：已快取的內容仍可正常使用。', 4000));
window.addEventListener('online', () => toast('🌐 已恢復網路連線。', 2500));

// ---------- 安裝按鈕 (Chrome / Edge / Android) ----------
const installBtn = document.getElementById('btn-install');
let deferredPrompt = null;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  installBtn.classList.remove('hidden');
  installBtn.classList.add('flex');
});

installBtn.addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  const { outcome } = await deferredPrompt.userChoice;
  deferredPrompt = null;
  installBtn.classList.add('hidden');
  installBtn.classList.remove('flex');
  if (outcome === 'accepted') toast('🎉 已安裝到主畫面，可離線開啟！', 3500);
});

window.addEventListener('appinstalled', () => {
  installBtn.classList.add('hidden');
  installBtn.classList.remove('flex');
});

// ---------- iOS Safari 安裝提示 (iOS 不支援 beforeinstallprompt) ----------
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
if (isIOS && !isStandalone) {
  let shown = false;
  try { shown = localStorage.getItem('iosInstallHintShown') === '1'; } catch { /* 隱私模式 */ }
  if (!shown) {
    setTimeout(() => {
      toast('📲 iPhone / iPad：點 Safari 下方「分享」→「加入主畫面」即可安裝本 App。', 8000);
      try { localStorage.setItem('iosInstallHintShown', '1'); } catch { /* 忽略 */ }
    }, 12000);
  }
}
