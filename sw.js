// 認識の部品（vendor）は一度取ったら使い回し、アプリ本体は毎回新しいものを確かめる（no-cache。新旧の部品が混ざらないように）
const CACHE = 'okuzuke-9';
const SHELL = ['./', 'index.html', 'style.css', 'manifest.webmanifest', 'icon-192.png',
  ...['app', 'reader', 'live', 'parse', 'sort', 'lines', 'image', 'catalog', 'zotero', 'ris', 'store', 'prep.worker'].map((n) => `js/${n}.js`),
  'vendor/spark-md5.min.js', 'vendor/zxing/zxing-reader.js', 'vendor/zxing/zxing_reader.wasm',
  'vendor/tesseract/tesseract.min.js', 'vendor/tesseract/worker.min.js',
  'vendor/tessdata/jpn.traineddata.gz', 'vendor/tessdata/jpn_vert.traineddata.gz', 'vendor/tessdata/fra.traineddata.gz'];

addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'no-cache' })))).then(() => skipWaiting())));
addEventListener('activate', (e) => e.waitUntil(caches.keys()
  .then((ks) => Promise.all(ks.filter((k) => k.startsWith('okuzuke-') && k !== CACHE).map((k) => caches.delete(k))))
  .then(() => clients.claim())));

addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || !u.href.startsWith(registration.scope)) return;
  const save = (r) => { if (r.ok) { const c = r.clone(); e.waitUntil(caches.open(CACHE).then((k) => k.put(e.request, c))); } return r; };
  e.respondWith(u.pathname.includes('/vendor/')
    ? caches.match(e.request).then((h) => h || fetch(e.request).then(save))
    : fetch(e.request, { cache: 'no-cache' }).then(save).catch(() => caches.match(e.request).then((h) => h || caches.match('./'))));
});
