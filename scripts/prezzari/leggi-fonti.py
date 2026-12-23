"""Legge i prezzari ufficiali in PDF (testo di `pdftotext -layout`) e scrive un JSON per fonte.

Uso: python3 -I leggi-fonti.py <cartella coi .txt> <cartella di uscita>
Ogni lettore conta le righe prezzo del testo grezzo: se una non diventa una voce, lo dice.
"""
import collections, glob, json, multiprocessing, os, re, sys, zipfile
import xml.etree.ElementTree as E

SRC, OUT = sys.argv[1], sys.argv[2]
num = lambda s: float(s.replace('.', '').replace(',', '.'))
pulisci = lambda s: re.sub(r'\s+', ' ', s).strip()
leggi = lambda p: open(os.path.join(SRC, p), errors='replace').read()


N='{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
def fogli(p):
    z=zipfile.ZipFile(p); ss=[]
    if 'xl/sharedStrings.xml' in z.namelist():
        ss=[''.join(t.text or '' for t in si.iter(N+'t')) for si in E.fromstring(z.read('xl/sharedStrings.xml'))]
    nomi=[s.get('name') for s in E.fromstring(z.read('xl/workbook.xml')).iter(N+'sheet')]
    fs=sorted([n for n in z.namelist() if re.match(r'xl/worksheets/sheet\d+\.xml',n)],key=lambda n:int(re.search(r'\d+',n)[0]))
    for nome,f in zip(nomi,fs):
        righe=[]
        for r in E.fromstring(z.read(f)).iter(N+'row'):
            d={}
            for c in r.iter(N+'c'):
                col=re.match(r'[A-Z]+',c.get('r'))[0]; v=c.find(N+'v'); t=c.get('t')
                if t=='s' and v is not None: d[col]=ss[int(v.text)]
                elif t=='inlineStr': d[col]=''.join(x.text or '' for x in c.iter(N+'t'))
                elif v is not None: d[col]=v.text
            righe.append(d)
        yield nome,righe


def unisci(parti):
    """Titoli dei padri + testo proprio, senza ripetere quello che c'è già."""
    out = []
    for p in map(pulisci, parti):
        p = re.sub(r'^- ', '', p)
        if p and p.lower() != 'vedi voce' and p not in out:
            out.append(p)
    return ' · '.join(out)


def sisma():
    t = leggi('sisma/lav.txt') + '\f' + leggi('sisma/ris.txt')
    voci, padri, grezze, cur = {}, {}, 0, None
    gruppi = {'AT': 'Attrezzature e noli', 'PR': 'Prodotti da costruzione', 'RU': 'Risorse umane'}
    capitoli, doppi = {}, 0
    for riga in re.split(r'[\n\f]', t):
        s = riga.strip()
        if '.....' in s: continue
        m = re.match(r'\s*([A-Z]\d{2}) - ([A-Z].*?)(?:\s{3,}|$)', riga) or re.search(r'\s{3,}([A-Z]\d{2}) - ([A-Z].*)$', riga)
        if m: capitoli.setdefault(m[1], pulisci(m[2]))
        prezzo = re.search(r'€\s*(-?[\d.]+,\d{2})', s)
        m = re.match(r'((?:[A-Z]\d{2}|(?:AT|PR|RU)\.[A-Za-z]*\d+[a-z]?)(?:\.\w+){1,3})\s+(.*)$', s)
        grezze += bool(prezzo and re.match(r'(?:[A-Z]\d{2}|AT|PR|RU)\.', s))
        if not m:
            if cur is not None and re.match(r'\s{10,}\S', riga) and not re.search(r'Prezzario PUC26|Presidenza del|%AT|PREZZO', s) and not re.search(r' - .*\s{5,}', s): cur.append(s)
            elif s: cur = None
            continue
        cod, corpo = m[1], m[2]
        padre = cod.rsplit('.', 1)[0]
        r = re.match(r'(.*?)\s{2,}(\S+(?: \S+){0,3})\s+€\s*(-?[\d.]+,\d{2})(.*)$', corpo)
        if not prezzo:
            cur = padri[cod] = [corpo]; continue
        if not r: print('  sisma: riga non letta', s[:140]); continue
        ru = None if cod[:2] in gruppi and cod[2] == '.' else (re.findall(r'\d+\.\d+', r[4]) or [None])[-1]
        if cod in voci: doppi += 1; continue
        cur = [r[1]]
        voci[cod] = dict(codice=cod, _parti=[padri.get(padre, []), cur], um=r[2].replace('€/', ''), prezzo=num(r[3]),
                         man=float(ru) / 100 if ru else None, cap=gruppi.get(cod.split('.')[0]) or cod[:3])
    for v in voci.values():
        v['descrizione'] = unisci(' '.join(p) for p in v.pop('_parti'))
        if v['cap'] in capitoli: v['cap'] = f"{v['cap']} - {capitoli[v['cap']]}"
    # Lavorazioni: testi e prezzi dall'Excel ufficiale (Allegato C del decreto 584/2026); dal PDF resta la manodopera.
    righe = [r for r in next(fogli(os.path.join(SRC, 'sisma/trascodifica.xlsx')))[1][1:] if r.get('A') and r.get('H')]
    diversi = [r['A'] for r in righe if r['A'] not in voci or abs(voci[r['A']]['prezzo'] - float(r['H'])) > .006]
    solo_pdf = {c for c in voci if not re.match(r'(AT|PR|RU)\.', c)} - {r['A'] for r in righe}
    print('  sisma: Excel', len(righe), 'voci; diverse dal PDF:', len(diversi), diversi[:8], '; solo nel PDF:', len(solo_pdf), sorted(solo_pdf)[:8])
    for r in righe:
        v = voci.setdefault(r['A'], dict(codice=r['A'], man=None))
        v.update(descrizione=unisci([r.get('E', ''), r.get('F', '')]), um=r.get('G', '').strip(), prezzo=round(float(r['H']), 2),
                 cap=f"{r['A'][:3]} - {pulisci(r.get('C', ''))}")
    return list(voci.values()), grezze - doppi


def anas():
    voci, grezze = [], 0
    for f in ['NC-MP', 'MR', 'IT', 'PM-IG-MA', 'SIC']:
        padri, cur, cod, cap, visti = {}, None, None, f, {}
        for riga in re.split(r'[\n\f]', leggi(f'anas/{f}.txt')):
            s = riga.strip()
            if not s or re.search(r'LISTINO PREZZI 2026|^- \d+ -$|^Direzione Tecnica$|CODICE\s+DESCRIZIONE|\.{6}', s): continue
            m = re.match(r'^ {0,3}([A-Z]{1,3}\d{0,2}) - ([A-Z].+)$', riga)
            if m and not re.search(r'\d,\d{2}', s): cap = f'{m[1]} - {pulisci(m[2])}'; continue
            if re.match(r'^\s{4,}[A-Z]{1,3}\.\w+(\.\d+)? - ', riga): cur = None; continue
            pr = re.search(r'\s{2,}(\S+(?: \S+)?)\s+(-?[\d.]+,\d{2,4})(?:\s+(-?[\d.,]+) ?%)?\s*\*?$', riga)
            if pr and pr.start(2) < 60: pr = None  # «H=METRI 1,85» dentro un titolo non è un prezzo
            if voci and voci[-1]['um'].endswith(' x') and re.match(r'^\s{90,}\w+$', riga): voci[-1]['um'] += ' ' + s; continue
            grezze += bool(pr)
            corpo = riga[:pr.start()] if pr else riga
            m = re.match(r'^ {0,3}([A-Z]{1,3}\.(?:SG\.)?\d[\w.]*[\w.])(?:\s+(.*))?$', corpo)
            coda = re.match(r'^ {0,3}(\w{1,3})$', corpo)
            if coda and cod and cod.endswith('.'):  # «IG.07.3.015.020.14.» + «a» sulla riga dopo
                padri[cod + coda[1]] = padri.pop(cod); cod += coda[1]; cur = padri[cod]; continue
            if m and m[1].count('.') == 1: continue  # titoli di capitolo e indice: il capitolo c'è già
            if m:
                cod = m[1]; cur = padri[cod] = [m[2] or '']
            elif corpo.strip() and cur is not None: cur.append(corpo.strip())
            if pr:
                if not cod: print('  anas: prezzo senza codice', s[:100]); continue
                catena, p = [], cod
                while p:
                    if p in padri: catena.insert(0, ' '.join(padri[p]))
                    p = p.rsplit('.', 1)[0] if '.' in p else ''
                v = dict(codice=cod, descrizione=unisci(catena), um=pr[1], prezzo=num(pr[2]), man=num(pr[3]) / 100 if pr[3] else None, cap=cap)
                if cod in visti: print('  anas: codice doppio', f, cod, visti[cod]['prezzo'], v['prezzo'])
                visti[cod] = v; voci.append(v)
    return voci, grezze


def _materiali(intervallo):
    import pdfplumber
    out = []
    with pdfplumber.open(os.path.join(SRC, 'rfi/2026_MaCeP.pdf')) as pdf:
        for i in range(*intervallo):
            if i >= len(pdf.pages): break
            for tab in pdf.pages[i].extract_tables():
                out += [r for r in tab if len(r) == 4 and re.match(r'^\d{3}/\d+', r[0] or '')]
            pdf.pages[i].close()
    return out


def rfi():
    voci, grezze, perc, ambigui = {}, 0, 0, set()
    for p in sorted(glob.glob(os.path.join(SRC, 'rfi/*.txt'))):
        t = open(p, errors='replace').read(); tar = os.path.basename(p)[5:-4]
        padre, cur, cod, ultimo = [], None, None, None
        for riga in re.split(r'[\n\f]', t):
            s = riga.strip()
            if re.match(r'^VOCE\s', riga): padre = cur = []; cod = None; continue
            m = re.match(r'^\s{0,8}([A-Z]{2}\.[A-Z0-9]{2}\.[A-Z0-9]+\.[\d ]+\d\.\w+)\s*$', riga)
            if m: cod = m[1]; cur = []; continue
            u = re.match(r"^UNITA' DI MISURA:\s*(\S+).*?(IMPORTO EURO|PERCENTUALE):\s*(-?[\d.]+,\d+)", s)
            if u:
                if u[2] == 'PERCENTUALE': perc += 1; cur = cod = None; continue
                grezze += 1
                if not cod: print('  rfi: prezzo senza codice', tar, s[:80]); continue
                if cod in voci:
                    if voci[cod]['prezzo'] != num(u[3]): ambigui.add(cod)
                    cod = None; continue
                testo = ' '.join(cur or [])
                voci[cod] = dict(codice=cod, descrizione=unisci([' '.join(padre), testo]), um=u[1], prezzo=num(u[3]), man=None, cap=tar); ultimo, cur, cod = cod, None, None; continue
            m = re.match(r'^% Manodopera:\s*([\d.,]+)', s)
            if m and ultimo in voci: voci[ultimo]['man'] = num(m[1]) / 100; continue
            if re.match(r'^\s+TARIFFA ', riga) or s.startswith('GRUPPO') or re.match(r'^\s{20,}', riga): continue
            if s and cur is not None: cur.append(s)
    grezze += len(re.findall(r'(?m)^\s*\d{3}/\d{4}\s.*\s-?[\d.]+,\d{2}\s*$', leggi('rfi/2026_MaCeP.txt')))
    with multiprocessing.get_context('fork').Pool(6) as pool:
        for blocco in pool.map(_materiali, [(i, i + 18) for i in range(0, 540, 18)]):
            for cod, testo, um, prezzo in blocco:
                testo = re.sub(r'[,\s]*,(?:[,\s]*,)+', ' ', testo or '')  # riempitivi «,,,,,,» del file originale
                voci[cod] = dict(codice=cod, descrizione=pulisci(testo), um=um, prezzo=num(prezzo), man=None, cap='Materiali')
    for c in ambigui: del voci[c]  # stesso codice, due prezzi nel documento: non si sceglie a caso
    print('  rfi: codici ambigui lasciati fuori:', sorted(ambigui))
    print('  rfi: maggiorazioni in percentuale, non sono prezzi:', perc)
    return list(voci.values()), grezze


def manodopera():
    out = []
    for pag in leggi('lavoro/operai.txt').split('\f'):
        a = re.search(r'^\s*(\S.*?)\s{2,}OPERAI\s+MAGGIO 2025', pag, re.M); b = re.search(r'COSTO MEDIO ORARIO\(4\)\s+([\d, ]+)', pag)
        if not b: continue
        v = [num(x) for x in b[1].split()]
        assert a and len(v) == 4 and v == sorted(v), pag[:900]
        nome = 'BARI E BAT' if 'BARLETTA-ANDRIA-TRANI' in pag else pulisci(a[1])  # una tabella sola, titolo su tre righe
        out.append(dict(provincia=nome, costi=v))
    return out, 102


os.makedirs(OUT, exist_ok=True)
for nome, f in dict(sisma=sisma, anas=anas, rfi=rfi, manodopera=manodopera).items():
    righe, grezze = f()
    if nome != 'manodopera':
        fuori = [r for r in righe if r['um'].startswith('%') or r['prezzo'] <= 0 or len(r['descrizione']) < 5]
        righe = [r for r in righe if not (r['um'].startswith('%') or r['prezzo'] <= 0 or len(r['descrizione']) < 5)]
        print(f'{nome}: {len(fuori)} maggiorazioni in percentuale, detrazioni o righe vuote lasciate fuori')
    json.dump(righe, open(os.path.join(OUT, nome + '.json'), 'w'), ensure_ascii=False)
    print(f'{nome}: {len(righe)} righe tenute; righe prezzo nel testo: {grezze}')
    if nome != 'manodopera':
        print('  senza descrizione:', sum(len(r['descrizione']) < 5 for r in righe), ' unità:', collections.Counter(r['um'] for r in righe).most_common(14))
        print('  capitoli:', len({r['cap'] for r in righe}))
