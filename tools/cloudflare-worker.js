/* عدّاد واجهة المطورين في «المفصل» — يعمل في Cloudflare أمام الموقع (GitHub Pages).
 * هذه نسخة ما هو منشور في Cloudflare (العامل mufassal-api-counter)؛ إن عُدّل هناك فليُعدّل هنا.
 *
 * المسارات: almufassal.com/api/*   ← يمرّر الطلب إلى الموقع كما هو، ثم يعدّه
 *           almufassal.com/_stats  ← صفحة الإحصاء، لا تفتح إلا بالمفتاح: /_stats?key=...
 *           almufassal.com/_report ← يحفظ البلاغات والاقتراحات المرسلة من نماذج الموقع (POST)
 *           almufassal.com/_inbox  ← صفحتا المعدّ الخاصتان، بالمفتاح نفسه:
 *                                    /_inbox?key=...&type=report      البلاغات عن الأخطاء
 *                                    /_inbox?key=...&type=suggestion  اقتراحات المشايخ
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
if (url.pathname === '/_report') return report(req, env);
if (url.pathname === '/_inbox') return inbox(req, url, env);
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
/* ===== البلاغات والاقتراحات: تُحفظ من نماذج الموقع، وتُعرض للمعدّ وحده ===== */
const RSCHEMA = "CREATE TABLE IF NOT EXISTS reports(id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT, type TEXT, surah INTEGER, ayah INTEGER, ref TEXT, kind TEXT, detail TEXT, name TEXT, degree TEXT, contact TEXT, ua TEXT, status TEXT DEFAULT 'new', note TEXT, updated TEXT)";
const KINDS = {
report: { title: 'البلاغات عن الأخطاء', one: 'بلاغ', status: { new: '● جديد', reviewing: '◐ قيد المراجعة', fixed: '✓ أُصلح', rejected: '✕ ليس خطأ' } },
suggestion: { title: 'اقتراحات المشايخ', one: 'اقتراح', status: { new: '● جديد', reviewing: '◐ قيد المراجعة', accepted: '✓ أُخذ به', rejected: '✕ لم يُؤخذ به' } },
};
const json = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
async function report(req, env) {
if (req.method !== 'POST') return json({ ok: false }, 405);
const origin = req.headers.get('origin') || '';
if (origin && !/^https:\/\/(www\.)?almufassal\.com$/.test(origin)) return json({ ok: false }, 403);
let b; try { b = await req.json(); } catch (e) { return json({ ok: false }, 400); }
const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const type = b.type === 'suggestion' ? 'suggestion' : 'report';
const s = parseInt(b.surah, 10), a = parseInt(b.ayah, 10), detail = str(b.detail, 5000);
if (!(s >= 1 && s <= 114 && a >= 1 && a <= 286) || !detail || str(b.website, 10)) return json({ ok: false }, 400);
await env.DB.prepare(RSCHEMA).run();
await env.DB.prepare("INSERT INTO reports(at, type, surah, ayah, ref, kind, detail, name, degree, contact, ua, status) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 'new')")
.bind(new Date().toISOString(), type, s, a, str(b.ref, 80), str(b.kind, 80), detail, str(b.name, 120), str(b.degree, 200), str(b.contact, 200), str(req.headers.get('user-agent'), 300)).run();
return json({ ok: true });
}
async function inbox(req, url, env) {
const key = url.searchParams.get('key');
if (!env.STATS_KEY || key !== env.STATS_KEY) return new Response('غير مسموح', { status: 403, headers: { 'content-type': 'text/plain; charset=utf-8' } });
await env.DB.prepare(RSCHEMA).run();
const type = url.searchParams.get('type') === 'suggestion' ? 'suggestion' : 'report';
const K = KINDS[type], ST = K.status;
const show = url.searchParams.get('show') || 'open';
const back = new URLSearchParams({ key, type, show });
if (req.method === 'POST') {
const f = await req.formData();
const id = parseInt(f.get('id'), 10), st = String(f.get('status') || '');
if (id && ST[st]) await env.DB.prepare('UPDATE reports SET status = ?1, note = ?2, updated = ?3 WHERE id = ?4 AND type = ?5').bind(st, String(f.get('note') || '').slice(0, 2000), new Date().toISOString(), id, type).run();
return Response.redirect(url.origin + '/_inbox?' + back.toString() + '#r' + id, 303);
}
let where = 'type = ?1', args = [type];
if (show === 'open') where += " AND status IN ('new','reviewing')";
else if (ST[show]) { where += ' AND status = ?2'; args.push(show); }
const rows = (await env.DB.prepare('SELECT * FROM reports WHERE ' + where + ' ORDER BY id DESC LIMIT 500').bind(...args).all()).results;
const counts = (await env.DB.prepare('SELECT status, COUNT(*) n FROM reports WHERE type = ?1 GROUP BY status').bind(type).all()).results;
const cnt = Object.fromEntries(counts.map(r => [r.status, r.n]));
const total = counts.reduce((x, r) => x + r.n, 0), open = (cnt.new || 0) + (cnt.reviewing || 0);
const other = type === 'report' ? 'suggestion' : 'report';
const link = (sh, label) => '<a class="f' + (sh === show ? ' on' : '') + '" href="?' + new URLSearchParams({ key, type, show: sh }).toString() + '"' + (sh === show ? ' aria-current="true"' : '') + '>' + label + '</a>';
const filters = [link('open', 'المفتوحة (' + ar(open) + ')')].concat(Object.keys(ST).map(k => link(k, ST[k] + ' (' + ar(cnt[k] || 0) + ')'))).concat([link('all', 'الكل (' + ar(total) + ')')]).join(' ');
const day = iso => ar(new Date(iso).toLocaleString('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' }));
const card = r => '<article id="r' + r.id + '" class="c st-' + esc(r.status) + '"><div class="h"><b>' + esc(ST[r.status] || r.status) + '</b> · <a href="https://almufassal.com/#s' + r.surah + '-a' + r.ayah + '" target="_blank" rel="noopener">' + esc(r.ref || (r.surah + ':' + r.ayah)) + '</a> · <span class="m">' + day(r.at) + ' · رقم ' + ar(r.id) + '</span></div>'
+ (r.kind ? '<p class="k">نوع الخطأ: ' + esc(r.kind) + '</p>' : '')
+ '<p class="d">' + esc(r.detail).replace(/\n/g, '<br>') + '</p>'
+ '<p class="m">' + (r.name ? 'من: ' + esc(r.name) : 'بلا اسم') + (r.degree ? ' · ' + esc(r.degree) : '') + (r.contact ? ' · للتواصل: ' + esc(r.contact) : '') + '</p>'
+ '<form method="post" action="?' + back.toString() + '"><input type="hidden" name="id" value="' + r.id + '"><label>الحالة <select name="status">' + Object.keys(ST).map(k => '<option value="' + k + '"' + (k === r.status ? ' selected' : '') + '>' + ST[k] + '</option>').join('') + '</select></label>'
+ '<label class="n">ملاحظتك <input name="note" maxlength="2000" value="' + esc(r.note || '') + '"></label><button>حفظ</button></form></article>';
const css = 'body{font-family:system-ui,Segoe UI,Tahoma,sans-serif;margin:0;padding:16px;background:#faf8f3;color:#222;line-height:1.7}main{max-width:900px;margin:auto}h1{font-size:1.4rem;margin:0 0 4px}.sw{margin:0 0 10px;font-size:.9rem}nav{margin:6px 0;display:flex;flex-wrap:wrap;gap:6px}a.f{padding:3px 10px;border:1px solid #ccc;border-radius:16px;text-decoration:none;color:#333;background:#fff;font-size:.9rem}a.f.on{border-color:#1f6f5c;background:#1f6f5c;color:#fff}.c{background:#fff;border:1px solid #ddd;border-inline-start:5px solid #999;border-radius:8px;padding:10px 14px;margin:12px 0}.st-new{border-inline-start-color:#c0392b}.st-reviewing{border-inline-start-color:#d68910}.st-fixed,.st-accepted{border-inline-start-color:#1e8449}.st-rejected{border-inline-start-color:#7f8c8d}.h{font-size:.95rem}.m{color:#666;font-size:.85rem;margin:4px 0}.k{margin:6px 0 0;font-weight:600}.d{margin:6px 0}form{display:flex;flex-wrap:wrap;gap:8px;align-items:end;border-top:1px dashed #ddd;padding-top:8px;margin-top:6px}label{display:flex;flex-direction:column;font-size:.85rem;color:#555}label.n{flex:1 1 220px}input,select,button{font:inherit;padding:5px 8px;border:1px solid #bbb;border-radius:6px}button{background:#1f6f5c;color:#fff;border-color:#1f6f5c;cursor:pointer}.e{color:#666;padding:30px 0}';
const html = '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>' + K.title + ' - المفصل</title><style>' + css + '</style></head><body><main>'
+ '<h1>' + K.title + '</h1><p class="sw"><a href="?' + new URLSearchParams({ key, type: other }).toString() + '">← ' + KINDS[other].title + '</a></p>'
+ '<nav aria-label="الحالة">' + filters + '</nav>'
+ (rows.map(card).join('') || '<p class="e">لا شيء هنا.</p>') + '</main></body></html>';
return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}
