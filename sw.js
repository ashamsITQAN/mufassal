/* عامل الخدمة: لا يحفظ المحتوى، فكل صفحة تُطلب من الشبكة دائمًا ليصل آخر تحديث.
   عمله الوحيد: إذا انقطع الإنترنت عند فتح صفحة، يعرض صفحة «لا يوجد اتصال» بدل خطأ المتصفح.
   وهذا ما يحتاجه تطبيق أندرويد (TWA) أيضًا. */
const CACHE = 'mufassal-offline-v1';
const KEEP = ['/offline.html', '/icons/icon-192.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(KEEP)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  if (r.mode === 'navigate') {
    e.respondWith(fetch(r).catch(() => caches.match('/offline.html')));
  } else if (KEEP.includes(new URL(r.url).pathname)) {
    e.respondWith(fetch(r).catch(() => caches.match(r)));
  }
});
