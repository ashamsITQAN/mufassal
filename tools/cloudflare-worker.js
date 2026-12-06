/* عدّاد واجهة المطورين في «المفصل» — يعمل في Cloudflare أمام الموقع (GitHub Pages).
 * هذه نسخة ما هو منشور في Cloudflare (العامل mufassal-api-counter)؛ إن عُدّل هناك فليُعدّل هنا.
 *
 * المسارات: almufassal.com/api/*   ← يمرّر الطلب إلى الموقع كما هو، ثم يعدّه
 *           almufassal.com/_stats  ← صفحة الإحصاء، لا تفتح إلا بالمفتاح: /_stats?key=...
 *
 * يُعدّ كل طلب في قاعدة D1 (الربط باسم DB، القاعدة mufassal-api-stats): اليوم، والتطبيق، والبلد، ونوع الملف.
 * التطبيق يُعرف من ?app=اسم في الرابط، أو من ترويسة X-App، أو من الموقع الذي طلب (Origin/Referer)،
 * وإلا سُجّل «غير معروف». لا يُحفظ عنوان IP ولا أي بيان شخصي، وسجلات العامل مطفأة.
 * المفتاح في متغير سري STATS_KEY داخل Cloudflare، لا في المستودع.
 */
const SCHEMA = 'CREATE TABLE IF NOT EXISTS hits(day TEXT, app TEXT, country TEXT, file TEXT, n INTEGER, PRIMARY KEY(day, app, country, file))';
export default {
async fetch(req, env, ctx) {
const url = new URL(req.url);
if (url.pathname === '/_stats') return stats(url, env);
const res = await fetch(req);
if (url.pathname.startsWith('/api/') && req.method === 'GET' && res.status < 400) ctx.waitUntil(count(req, url, env).catch(() => {}));
return res;
},
};
function appOf(req, url) {
const clean = s => s.trim().slice(0, 60);
const a = url.searchParams.get('app') || req.headers.get('x-app');
if (a && a.trim()) return clean(a);
for (const h of ['origin', 'referer']) {
const v = req.headers.get(h);
if (v) try { const host = new URL(v).hostname; if (host !== 'almufassal.com' && host !== 'www.almufassal.com') return clean(host); } catch (e) {}
}
return 'غير معروف';
}
function fileOf(path) {
const m = path.match(/^\/api\/v1\/(version|meta|all|surah|ayah)\b/);
return m ? m[1] : 'other';
}
async function count(req, url, env) {
const day = new Date().toISOString().slice(0, 10);
const country = (req.cf && req.cf.country) || '??';
const q = 'INSERT INTO hits(day, app, country, file, n) VALUES (?1, ?2, ?3, ?4, 1) ON CONFLICT(day, app, country, file) DO UPDATE SET n = n + 1';
try { await env.DB.prepare(q).bind(day, appOf(req, url), country, fileOf(url.pathname)).run(); }
catch (e) { await env.DB.prepare(SCHEMA).run(); await env.DB.prepare(q).bind(day, appOf(req, url), country, fileOf(url.pathname)).run(); }
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ar = n => String(n).replace(/[0-9]/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
async function stats(url, env) {
if (!env.STATS_KEY || url.searchParams.get('key') !== env.STATS_KEY) return new Response('غير مسموح', { status: 403, headers: { 'content-type': 'text/plain; charset=utf-8' } });
await env.DB.prepare(SCHEMA).run();
const days = Math.min(365, Math.max(1, parseInt(url.searchParams.get('days') || '30', 10) || 30));
const since = new Date(Date.now() - (days - 1) * 864e5).toISOString().slice(0, 10);
const all = (q) => env.DB.prepare(q).bind(since).all().then(r => r.results);
const [apps, countries, files, daily] = await Promise.all([
all('SELECT app, SUM(n) n, COUNT(DISTINCT country) c, MIN(day) first, MAX(day) last FROM hits WHERE day >= ?1 GROUP BY app ORDER BY n DESC'),
all('SELECT country, SUM(n) n FROM hits WHERE day >= ?1 GROUP BY country ORDER BY n DESC'),
all('SELECT file, SUM(n) n FROM hits WHERE day >= ?1 GROUP BY file ORDER BY n DESC'),
all('SELECT day, SUM(n) n, COUNT(DISTINCT app) a FROM hits WHERE day >= ?1 GROUP BY day ORDER BY day DESC'),
]);
const total = apps.reduce((s, r) => s + r.n, 0);
const regionName = new Intl.DisplayNames(['ar'], { type: 'region' });
const cn = c => { try { return c === '??' ? 'غير معروف' : regionName.of(c); } catch (e) { return c; } };
const FILES = { version: 'فحص التحديث (version)', meta: 'بيانات عامة (meta)', all: 'المفصل كله (all)', surah: 'سورة (surah)', ayah: 'آية (ayah)', other: 'أخرى' };
const table = (head, rows) => '<table><thead><tr>' + head.map(h => '<th>' + h + '</th>').join('') + '</tr></thead><tbody>' + (rows.join('') || '<tr><td colspan="' + head.length + '">لا شيء بعد</td></tr>') + '</tbody></table>';
const tr = cells => '<tr>' + cells.map(c => '<td>' + c + '</td>').join('') + '</tr>';
const k = encodeURIComponent(url.searchParams.get('key'));
const links = [7, 30, 90, 365].map(d => '<a href="?key=' + k + '&days=' + d + '">' + ar(d) + ' يومًا</a>').join(' · ');
const css = 'body{font-family:system-ui,Segoe UI,Tahoma,sans-serif;margin:0;padding:20px;background:#faf8f3;color:#222;line-height:1.6}main{max-width:820px;margin:auto}h1{font-size:1.4rem;margin:0 0 4px}h2{font-size:1.1rem;margin:28px 0 8px}p.s{color:#555;margin:0 0 12px}table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #ddd}th,td{padding:8px 10px;border-bottom:1px solid #eee;text-align:right}th{background:#f1ede3}.big{font-size:2rem;font-weight:700}';
const html = '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>إحصاء واجهة المطورين - المفصل</title><style>' + css + '</style></head><body><main>'
+ '<h1>إحصاء واجهة المطورين (API)</h1><p class="s">آخر ' + ar(days) + ' يومًا · ' + links + '</p>'
+ '<p><span class="big">' + ar(total) + '</span> طلبًا من <b>' + ar(apps.length) + '</b> تطبيقًا أو موقعًا</p>'
+ '<h2>التطبيقات والمواقع</h2>' + table(['الاسم', 'الطلبات', 'عدد البلاد', 'أول ظهور', 'آخر ظهور'], apps.map(r => tr([esc(r.app), ar(r.n), ar(r.c), ar(r.first), ar(r.last)])))
+ '<p class="s">«غير معروف»: تطبيق لم يذكر اسمه. المواقع تُعرف تلقائيًا من عنوانها، والتطبيقات تُعرف إذا أضافت ?app=اسمها كما تطلب صفحة الـAPI.</p>'
+ '<h2>البلاد</h2>' + table(['البلد', 'الطلبات'], countries.map(r => tr([esc(cn(r.country)), ar(r.n)])))
+ '<h2>الملفات المطلوبة</h2>' + table(['الملف', 'الطلبات'], files.map(r => tr([esc(FILES[r.file] || r.file), ar(r.n)])))
+ '<h2>كل يوم</h2>' + table(['اليوم', 'الطلبات', 'التطبيقات'], daily.map(r => tr([ar(r.day), ar(r.n), ar(r.a)])))
+ '</main></body></html>';
return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}
