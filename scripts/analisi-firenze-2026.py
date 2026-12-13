"""Rigenera il catalogo con python3 scripts/analisi-firenze-2026.py /percorso/2026-firenze-xml.zip"""
import collections
import hashlib
import json
import sys
import zipfile
import xml.etree.ElementTree as ET
from decimal import Decimal as D
from pathlib import Path

# Regione Toscana, Prezzario lavori 2026, provincia di Firenze. CC BY 3.0.
URL = 'https://dati.toscana.it/dataset/7d0fd279-fbae-44a8-8f71-6986514acf0c/resource/c288707c-d569-4a68-85f7-887d1fa2f6a0/download/2026-firenze-xml.zip'
SHA = 'a3ac54a602d11d9fb87e7997ba47060265a704f9873cabd5c631e530127aedf7'
source = Path(sys.argv[1])
if hashlib.sha256(source.read_bytes()).hexdigest() != SHA:
    sys.exit('Edizione non riconosciuta')
ns = '{https://prezzariollpp.regione.toscana.it/prezzario.xsd}'
groups = collections.defaultdict(list)
types = {'AT':'nolo','RU':'manodopera','PR':'materiale','PRCAM':'materiale'}
def clean(text):
    return ' '.join((text or '').split())

def parse(item):
    analysis = item.find(ns+'Analisi')
    if analysis is None or analysis.find(ns+'totaleparziale') is None:
        return
    code = item.get('codice')
    if not code[6:8].isdigit():
        return
    unit = clean(item.findtext(ns+'um'))
    rows = []
    total = D(0)
    for r in analysis.findall(ns+'vocedettaglio'):
        kind = types.get(r.get('tipo'))
        if not kind or not r.get('codice') or not r.get('udm'):
            return
        q, p = D(r.get('quantita')), D(r.get('prezzo'))
        if min(q,p)<=0 or abs(q*p-D(r.get('importo')))>D('0.0001'):
            return
        total += q*p
        rows.append([kind,r.get('codice'),clean(r.findtext(ns+'descrizione'))[:480],r.get('udm'),str(q),str(p)])
    direct = D(analysis.find(ns+'totaleparziale').get('valore'))
    if not unit or not 1<=len(rows)<=60 or abs(total-direct)>D('0.001') or direct<D('0.1'):
        return
    levels = [clean(item.find(ns+'livello'+str(i)).get('descrizionebreve')) for i in range(1,5)]
    name = ' · '.join(x for x in levels[2:] if x)
    if not name or len(name)>1400 or not any(r[0]=='manodopera' for r in rows):
        return
    groups[code.split('.')[0]].append(dict(codice=code, titolo=name, categoria=levels[0], um=unit, diretto=str(direct),risorse=rows))

with zipfile.ZipFile(source) as archive:
    for event,item in ET.iterparse(archive.open('Firenze-2026.xml')):
        if item.tag == ns+'Articolo':
            parse(item)
            item.clear()
# Campione riproducibile, copre le famiglie senza scegliere 2000 codici consecutivi.
result = []
seen = set()
for group in groups.values():
    group.sort(key=lambda r:hashlib.sha256(r['codice'].encode()).digest())
while len(result)<2000:
    if not any(groups.values()):
        sys.exit('Analisi insufficienti: '+str(len(result)))
    for k in sorted(groups):
        if not groups[k] or len(result)==2000:
            continue
        row = groups[k].pop()
        key = row['titolo'].casefold()
        if key not in seen:
            seen.add(key)
            result.append(row)
result.sort(key=lambda x:x['codice'])
assert len(set(x['codice'] for x in result))==2000
out = Path('src/lib/preventivi/firenze2026.json')
out.write_text(json.dumps(dict(fonte='Regione Toscana, Prezzario 2026 – Firenze, selezione ed elaborazione dei costi diretti',licenza='CC BY 3.0',url=URL,analisi=result),ensure_ascii=False,separators=(',',':')),encoding='utf-8')
print(len(result),len(groups),sum(len(r['risorse']) for r in result),out.stat().st_size)
