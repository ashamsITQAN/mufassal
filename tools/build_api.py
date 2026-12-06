"""يبني واجهة «المفصل» للمطورين (ملفات JSON ثابتة) من بيانات الموقع نفسها.

التشغيل من جذر المستودع، بعد كل تعديل في البيانات أو في طريقة العرض:
    python -I -X utf8 tools/build_api.py

يكتب:
    api/v1/version.json      رقم الإصدار وبصمة كل سورة (تسأله التطبيقات لتعرف ما تغيّر)
    api/v1/meta.json         السور، والتصنيفات، وأول آية في كل صفحة من صفحات المصحف
    api/v1/surah/<n>.json    سورة كاملة
    api/v1/ayah/<s>/<a>.json آية واحدة
    api/v1/all.json          المفصل كله في ملف واحد

ما يُعرض هنا هو ما يعرضه الموقع: الأحكام مركبة بـ«و» و«ثم» كما في الصفحة، والهامش مرقم
ومربوط بسطره، وما يخفيه الموقع (مراتب التفخيم في الهامش) يُخفى هنا أيضًا.
المنطق منقول من index.html (segs، lineBody، hmItems)، فأي تغيير هناك يُنقل هنا.
"""
import json, re, os, hashlib, shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = 'https://almufassal.com/'
OUT = os.path.join(ROOT, 'api', 'v1')

html = open(os.path.join(ROOT, 'index.html'), encoding='utf8').read()
raw = open(os.path.join(ROOT, 'data', 'data.js'), encoding='utf8').read()
D = json.loads(raw[raw.index('=') + 1:].rstrip().rstrip(';'))
R, C = D['rules'], D['cats']

def js_value(name):
    i = html.index(f'const {name}=') + len(f'const {name}=')
    return html[i:html.index(';', i)]
NOTES = json.loads(js_value('NOTES'))
CATS = {k: v for k, v in re.findall(r"(\w+):'([^']*)'", js_value('CATS'))}
PG = [tuple(map(int, x.split(':'))) for x in re.search(r'const PG="([^"]+)"', html).group(1).split(',')]
AR = str.maketrans('٠١٢٣٤٥٦٧٨٩', '0123456789')
m = re.search(r'الإصدار ([٠-٩0-9]+) · ([^<]+)<', html)
VERSION, VDATE_AR = int(m.group(1).translate(AR)), m.group(2).strip()
MONTHS = {'يناير': 1, 'فبراير': 2, 'مارس': 3, 'أبريل': 4, 'مايو': 5, 'يونيو': 6, 'يوليو': 7, 'أغسطس': 8, 'سبتمبر': 9, 'أكتوبر': 10, 'نوفمبر': 11, 'ديسمبر': 12}
dd, mm, yy = VDATE_AR.translate(AR).split()
VDATE = f'{int(yy):04d}-{MONTHS[mm]:02d}-{int(dd):02d}'

VERB = re.compile('^(?:الراء م|يَحْذر|[يت]ُ|يجوز|تسقط|تثبت|يجب|عند الوقف|إذا وقف|الوقف عليها|ينبغي|يحذر القارئ|يلاحظ|يتنبه)')
def line(P):
    """segs + lineBody من index.html، نصًا بلا HTML"""
    parts, k0, items = [], None, []
    for pre, idx in P:
        if not idx: continue
        if k0 is None: k0 = C[idx[0]]
        s = pre
        for i, r in enumerate(idx):
            t = R[r]
            if i: s += (' و' if VERB.match(t) else '، ثم ')
            s += t
            it = {'category': C[r], 'text': t}
            if i == 0 and pre: it['lead'] = pre
            items.append(it)
        parts.append(s)
    body = ''.join((('، ' if x.startswith('ثم') else ' ') if i else '') + x for i, x in enumerate(parts)) + '.'
    return body, k0, items

def strip(s):
    s = re.sub('[ً-ٰٟۖ-ۭـ]', '', s)
    return re.sub('[ٱأإآ]', 'ا', s).replace('ى', 'ي').replace('ة', 'ه')
NOTE_TERM = {'N2': 'الاستعلاء', 'N3': 'الاستفال', 'N6': 'همس', 'N7': 'مثلين', 'N8': 'متجانسين', 'N9': 'متقاربين', 'N4': 'مد لازم كلمي مثقل', 'N5': 'مد لازم كلمي مخفف'}
HIDE_NOTES = {'N1'}
fill = lambda h: re.sub(r'\[\[(N\d)\]\]', lambda x: NOTES[x.group(1)], h)
def hm_items(A):
    """hmItems من index.html"""
    if not A[2]: return []
    L = [(strip(w), ' '.join(p + ' ' + ' '.join(R[r] for r in idx) for p, idx in P)) for w, P in A[1]]
    out, inT = [], False
    for x in A[2].split('\n'):
        if not x.strip(): continue
        if x == 'مراتب التفخيم في الآية:': inT = True; continue
        if inT and re.match(r'^\{[^}]*\}: .*المرتبة', x): continue
        inT = False
        n = re.match(r'^\[\[(N\d+)\]\]$', x)
        if n and n.group(1) in HIDE_NOTES: continue
        at = -1
        if n:
            term = NOTE_TERM.get(n.group(1))
            if term: at = next((i for i, l in enumerate(L) if term in l[1]), -1)
        elif not x.startswith('تنبيه: '):
            if x.startswith('يُحذر من ضم الشفتين'): ws = re.findall(r'\{([^}]*)\}', x)
            else: ws = [g.group(1)] if (g := re.match(r'^\{([^}]*)\}: ', x)) else []
            ws = [strip(w) for w in ws if w]
            if ws: at = next((i for i, l in enumerate(L) if any(w in l[0] for w in ws)), -1)
        out.append({'t': fill(x), 'at': at, 'i': len(out)})
    out.sort(key=lambda o: (o['at'], o['i']))
    for k, o in enumerate(out): o['n'] = k + 1
    return out

def page_of(s, a):
    lo, hi = 0, len(PG) - 1
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if PG[mid] <= (s, a): lo = mid
        else: hi = mid - 1
    return lo + 1

def ayah(s, a):
    A = D['ay'][s - 1][a - 1]
    H = hm_items(A)
    rules = []
    for j, (w, P) in enumerate(A[1]):
        body, k, items = line(P)
        rules.append({'word': w, 'category': k, 'category_name': CATS.get(k, ''), 'text': body,
                      'footnotes': [o['n'] for o in H if o['at'] == j], 'parts': items})
    return {'surah': s, 'ayah': a, 'surah_name': D['suras'][s - 1][0], 'page': page_of(s, a), 'text': A[0],
            'heading_footnotes': [o['n'] for o in H if o['at'] == -1],
            'rules': rules, 'margin': [{'n': o['n'], 'text': o['t']} for o in H],
            'link': f'{SITE}#s{s}-a{a}'}

TERMS = ('حقوق النشر محفوظة لكل مسلم، بشرط أن يأخذ التطبيق أو الموقع هذا المحتوى من هذه الواجهة ويحدّثه منها '
         f'كما في طريقة التحديث، لا نسخة ثابتة؛ لتصل الإصلاحات والتحديثات إلى مستخدميه: {SITE}api.html')
def head():
    return {'project': 'المفصل في تجويد كلام الله المنزل', 'riwayah': 'حفص عن عاصم',
            'author': 'أحمد محمود شمس، معلّم قرآن برواية حفص عن عاصم', 'version': VERSION, 'version_date': VDATE,
            'terms': TERMS, 'docs': SITE + 'api.html'}

def dump(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf8', newline='\n') as f:
        json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))

def fp(obj):
    return hashlib.sha256(json.dumps(obj, ensure_ascii=False, sort_keys=True).encode('utf8')).hexdigest()[:16]

if os.path.isdir(OUT): shutil.rmtree(OUT)
surahs, prints, allv = [], {}, []
for s in range(1, 115):
    ay = [ayah(s, a) for a in range(1, D['suras'][s - 1][1] + 1)]
    prints[str(s)] = fp(ay)
    for x in ay: dump(os.path.join(OUT, 'ayah', str(s), f'{x["ayah"]}.json'), {**head(), 'fingerprint': prints[str(s)], **x})
    dump(os.path.join(OUT, 'surah', f'{s}.json'), {**head(), 'surah': s, 'surah_name': D['suras'][s - 1][0], 'fingerprint': prints[str(s)], 'ayat': ay})
    allv.append({'surah': s, 'surah_name': D['suras'][s - 1][0], 'fingerprint': prints[str(s)], 'ayat': ay})
    surahs.append({'surah': s, 'name': D['suras'][s - 1][0], 'ayat': D['suras'][s - 1][1]})
all_fp = fp(prints)
dump(os.path.join(OUT, 'all.json'), {**head(), 'fingerprint': all_fp, 'surahs': allv})
dump(os.path.join(OUT, 'meta.json'), {**head(), 'surahs': surahs, 'categories': CATS,
                                      'page_starts': [{'page': i + 1, 'surah': s, 'ayah': a} for i, (s, a) in enumerate(PG)]})
dump(os.path.join(OUT, 'version.json'), {**head(), 'fingerprint': all_fp, 'surahs': prints})
print('version', VERSION, VDATE, 'fingerprint', all_fp)
print('all.json', os.path.getsize(os.path.join(OUT, 'all.json')) // 1024, 'KB')
