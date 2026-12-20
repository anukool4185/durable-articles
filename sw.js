// ทำให้ติดตั้งเป็นแอปได้ และเปิดหน้าเว็บได้เร็ว ข้อมูลครุภัณฑ์ไม่ถูกเก็บไว้ในนี้
const CACHE = 'krupan-v4';
const SHELL = ['./', 'index.html', 'app.css', 'app.js', 'config.js', 'manifest.webmanifest', 'logo.png', 'icon-64.png', 'icon-192.png',
  'lib/qrcode.js', 'lib/JsBarcode.code128.min.js', 'lib/zxing-reader.js', 'lib/zxing_reader.wasm',
  'lib/ibm-plex-sans-thai-looped-thai-400-normal.woff2', 'lib/ibm-plex-sans-thai-looped-thai-600-normal.woff2',
  'lib/ibm-plex-sans-thai-looped-latin-400-normal.woff2', 'lib/ibm-plex-sans-thai-looped-latin-600-normal.woff2', 'lib/ibm-plex-mono-latin-500-normal.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('krupan-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url), root = new URL(self.registration.scope);
  // คำขอไปฐานข้อมูล Google และ script.gs ต้องใช้ของจริงเสมอ
  if (e.request.method !== 'GET' || u.origin !== root.origin || !u.pathname.startsWith(root.pathname) || u.pathname.endsWith('script.gs')) return;
  const save = r => { if (r.ok) { const c = r.clone(); e.waitUntil(caches.open(CACHE).then(x => x.put(e.request, c))); } return r; };
  if (u.pathname.includes('/lib/')) {
    e.respondWith(caches.match(e.request).then(h => h || fetch(e.request).then(save)));
  } else {
    // ไฟล์ระบบ: เอาของใหม่จากเน็ตก่อน ถ้าไม่มีเน็ตจึงใช้ของที่เก็บไว้
    e.respondWith(fetch(e.request, e.request.mode === 'navigate' ? {} : { cache: 'no-cache' }).then(save).catch(() => caches.match(e.request, { ignoreSearch: true }).then(h => h || (e.request.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
  }
});
