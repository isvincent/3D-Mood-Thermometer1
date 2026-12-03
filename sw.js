/* =========================================================================
   Service Worker — 心情溫度計・3D 心靈氣象觀測站
   策略：
     • App Shell (本站檔案)：安裝時預先快取；導覽請求「網路優先、失敗用快取」
     • 本站靜態資源：Stale-While-Revalidate (先給快取、背景更新)
     • CDN (Three.js / Tone.js / Tailwind / Google Fonts)：Cache First + 背景補快取
   更新版本時請修改 VERSION，舊快取會在 activate 時自動清除。
   ========================================================================= */
const VERSION = 'v1.0.0';
const APP_CACHE = `mood-app-${VERSION}`;
const CDN_CACHE = `mood-cdn-${VERSION}`;

const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/style.css',
  './js/main.js',
  './js/scene.js',
  './js/audio.js',
  './js/data.js',
  './js/state.js',
  './js/pwa.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png'
];

// 第三方函式庫 (盡力預先快取，失敗不影響安裝)
const CDN_ASSETS = [
  'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js',
  'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/controls/OrbitControls.js',
  'https://cdnjs.cloudflare.com/ajax/libs/tone/14.8.49/Tone.js',
  'https://cdn.tailwindcss.com/3.4.16'
];

const CDN_HOSTS = [
  'cdn.jsdelivr.net',
  'cdnjs.cloudflare.com',
  'cdn.tailwindcss.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const appCache = await caches.open(APP_CACHE);
    await appCache.addAll(APP_SHELL);

    const cdnCache = await caches.open(CDN_CACHE);
    await Promise.allSettled(
      CDN_ASSETS.map(async (url) => {
        const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
        if (res.ok) await cdnCache.put(url, res);
      })
    );
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys.filter((k) => k.startsWith('mood-') && k !== APP_CACHE && k !== CDN_CACHE).map((k) => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // 1) 頁面導覽：網路優先，離線時回退到快取的 index.html
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        // cache: 'no-cache' → 一律向伺服器驗證，確保部署新版後立即取得最新 HTML
        const res = await fetch(request, { cache: 'no-cache' });
        const cache = await caches.open(APP_CACHE);
        cache.put('./index.html', res.clone());
        return res;
      } catch {
        const cache = await caches.open(APP_CACHE);
        return (await cache.match('./index.html')) || (await cache.match('./')) || Response.error();
      }
    })());
    return;
  }

  // 2) 第三方 CDN：快取優先
  if (CDN_HOSTS.includes(url.hostname)) {
    event.respondWith(cacheFirst(request, CDN_CACHE));
    return;
  }

  // 3) 本站資源：Stale-While-Revalidate
  if (url.origin === self.location.origin) {
    event.respondWith(staleWhileRevalidate(request, APP_CACHE, event));
  }
});

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request, { ignoreVary: true });
  if (cached) return cached;
  try {
    const res = await fetch(request);
    // 可快取：正常回應或 opaque (no-cors script/link)
    if (res.ok || res.type === 'opaque') cache.put(request, res.clone());
    return res;
  } catch (err) {
    return Response.error();
  }
}

async function staleWhileRevalidate(request, cacheName, event) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request, { ignoreSearch: true });
  const network = fetch(request, { cache: 'no-cache' })
    .then((res) => {
      if (res.ok) cache.put(request, res.clone());
      return res;
    })
    .catch(() => null);
  if (cached) {
    event.waitUntil(network);
    return cached;
  }
  return (await network) || Response.error();
}
