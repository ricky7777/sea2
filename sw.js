// Service Worker：把辨識模型、模擬器、函式庫存在這台電腦，開得快、沒網路也能玩。
// - 有版本號的東西（models/、固定版本的 CDN 檔）：先用存好的，沒有才下載（cache-first）
// - 這個網站自己的 html/js/css/data：先上網拿最新的，沒網路才用存好的（network-first）
// - 其他（萌典等）：不經過這裡
// 換了模型檔（同樣檔名）時，把 MODELS 的版本號加一，舊的就會被清掉。
const APP = 'sea2-app-v1';
const MODELS = 'sea2-models-v1';
const KEEP = [APP, MODELS];

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('sea2-') && !KEEP.includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

const scope = new URL(self.registration.scope);
const isPinned = u =>
  (u.origin === scope.origin && u.pathname.startsWith(scope.pathname + 'models/')) ||
  (u.hostname === 'cdn.emulatorjs.org' && /^\/\d+\.\d+\.\d+\//.test(u.pathname)) ||
  (u.hostname === 'cdn.jsdelivr.net' && /^\/npm\/[^/]+@\d+\.\d+\.\d+\//.test(u.pathname));

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const u = new URL(req.url);
  if (isPinned(u)) e.respondWith(cacheFirst(req));
  else if (u.origin === scope.origin && u.pathname.startsWith(scope.pathname)) e.respondWith(networkFirst(req));
});

// <script> 載入的跨網域檔是「看不到內容」的 opaque 回應，不能拿去回應需要 CORS 的請求
const usable = (res, req) => res && !(res.type === 'opaque' && req.mode === 'cors');
const storable = res => res && (res.ok || res.type === 'opaque');

async function cacheFirst(req) {
  const cache = await caches.open(MODELS);
  const hit = await cache.match(req);
  if (usable(hit, req)) return hit;
  const res = await fetch(req);
  if (storable(res)) cache.put(req, res.clone()).catch(() => {});
  return res;
}

async function networkFirst(req) {
  const cache = await caches.open(APP);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone()).catch(() => {});
    return res;
  } catch (err) {
    // 沒網路：用存好的（網址的 ?v= 不同也算，例如 app.js?v=12 → 之前存的 app.js?v=11）
    const hit = await cache.match(req) || await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    throw err;
  }
}
