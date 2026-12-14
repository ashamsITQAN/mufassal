/* عامل الخدمة: يحفظ نسخة من الموقع ليعمل بلا إنترنت، ولا يمنع وصول التحديثات.
   القاعدة (كقاعدة التحديث في صفحة المطورين، api.html): المصدر هو الموقع دائمًا، والنسخة المحفوظة احتياط.
   - كل صفحة وكل ملف من ملفات الموقع يُطلب من الشبكة أولًا، فإن وصل حُفظت نسخته الجديدة مكان القديمة.
     (المتصفح يسأل الخادم هل تغيّر الملف، فلا يُنزَّل ملف البيانات الكبير من جديد إلا إذا تغيّر فعلًا.)
   - إن لم يكن إنترنت، أو تأخر الرد أكثر من ٤ ثوانٍ ومعنا نسخة محفوظة، تُعرض النسخة المحفوظة،
     ويكمل التحديث في الخلفية فيظهر في الفتحة التالية.
   - صفحة لم تُحفظ من قبل ولا إنترنت: تظهر صفحة «لا يوجد اتصال».
   يعمل هذا في الموقع وفي تطبيق أندرويد معًا، لأن التطبيق يعرض الموقع نفسه. */
const CACHE = 'mufassal-site-v2';
const WAIT_MS = 4000;
// ما يُحفظ من أول زيارة: صفحات الموقع كلها وبيانات الأحكام والخطوط والأيقونات،
// فمن فتح الموقع مرة واحدة يعمل عنده كله بلا إنترنت بعدها.
const CORE = [
  '/', '/work.html', '/api.html', '/privacy.html', '/offline.html', '/data/data.js', '/manifest.webmanifest',
  '/fonts/UthmanicHafs.ttf', '/fonts/noto-naskh-400.woff2', '/fonts/noto-naskh-700.woff2',
  '/fonts/reem-kufi-500.woff2', '/fonts/reem-kufi-700.woff2',
  '/icons/icon-192.png', '/icons/favicon-32.png', '/icons/favicon-48.png', '/icons/apple-touch-icon.png'
];
// ما لا يُحفظ أبدًا: الواجهة (api) والعدّادات والنماذج، فهي تُطلب من الشبكة كما هي.
const SKIP = /^\/(api\/|_)/;

self.addEventListener('install', e => {
  // كل ملف وحده، فلا يفشل الحفظ كله إن تعذّر ملف واحد.
  e.waitUntil(caches.open(CACHE)
    .then(c => Promise.all(CORE.map(u => c.add(new Request(u, {cache: 'no-cache'})).catch(() => {}))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// مفتاح الحفظ: المسار وحده، بلا ?… ولا #… (روابط الآيات مثل /#s2-a5 كلها الصفحة نفسها).
const keyOf = url => { const u = new URL(url); return u.origin + (u.pathname === '/index.html' ? '/' : u.pathname); };

async function fresh(req, key) {
  const res = await fetch(req, {cache: 'no-cache'});
  if (res.ok && res.type === 'basic') {
    const c = await caches.open(CACHE);
    await c.put(key, res.clone());
  }
  return res;
}

async function handle(e, req) {
  const key = keyOf(req.url);
  const saved = await caches.match(key);
  const net = fresh(req, key);
  e.waitUntil(net.catch(() => {}));            // يكمل التحديث ولو عُرضت النسخة المحفوظة
  if (!saved) {
    try { return await net; }
    catch (err) {
      if (req.mode === 'navigate') return (await caches.match(keyOf(self.location.origin + '/offline.html'))) || Response.error();
      return Response.error();
    }
  }
  const late = new Promise(r => setTimeout(() => r(saved), WAIT_MS));
  return Promise.race([net.then(res => res.ok ? res : saved, () => saved), late]);
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin !== self.location.origin || SKIP.test(u.pathname)) return;
  e.respondWith(handle(e, req));
});
