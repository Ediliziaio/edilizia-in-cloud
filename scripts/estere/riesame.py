"""Verifica offline degli esclusi del lotto 249, senza registrazioni."""
import csv, json, hashlib, re, sys
from pathlib import Path
from decimal import Decimal as D, ROUND_HALF_UP
from collections import Counter

root=Path(sys.argv[1])
rates=json.loads(Path("src/lib/fatturazione/bce.json").read_text())
index={str(x['i']):x for x in json.loads((root/'index.json').read_text())}
out=[]
with (root/'Verifica.csv').open(encoding='utf-8-sig') as source:
 for row in list(csv.reader(source,delimiter=';'))[1:]:
    i,group,state=row[0],row[4],row[9]
    if state=='Coppia verificata':
        continue
    rec=index[i]
    file=root/(i+'.'+rec['ext'])
    if hashlib.sha256(file.read_bytes()).hexdigest()!=rec['sha']:
        raise ValueError(i)
    txt=root/(i+'.txt')
    t=' '.join(txt.read_text().split()) if txt.exists() else ''
    result=state
    details=''
    if group=='Documento CHF':
        def amount(key):
            return D(re.search(key+r' ([0-9.,]+) CHF',t)[1].replace('.','').replace(',','.'))
        date='-'.join(re.search(r'\bData: (\d\d/\d\d/\d{4})',t)[1].split('/')[::-1])
        total,paid,due=map(amount,['Totale','Pagato','Totale da pagare'])
        rate=D(rates[date]['CHF'])
        result='Saldo CHF verificato' if total-paid==due else 'Saldo incoerente'
        details=f'{date} · CHF {total} meno {paid} = {due} · BCE {rate} · saldo EUR {(due/rate).quantize(D(".01"),ROUND_HALF_UP)}'
    elif group=='Termoplast':
        m=re.search(r'Totale da pagare ([\d.]+) LEI / ([\d.]+) EURO',t)
        if m:
            result='Doppia valuta da confermare'
            details=f'RON {m[1]} / EUR {m[2]} · conteggiare una volta'
            if re.search(r'avans|acconto',t,re.I):details+=' · riferimento ad anticipo'
    elif group=='Factura RO' and state!='Copia identica':
        m=re.search(r'Totale da ([\d.,]+) EUR',t)
        if m:
            result='Totale EUR da confermare'
            details='EUR '+m[1]
    elif group=='Meta' and state=='Servizi da verificare':
        result='Verificare intestazione e servizio' if all(row[5:9]) else 'Estremi incompleti'
    flags=re.findall(r'\b(?:storno|rettifica|nota di credito|credit note|avans|acconto)\b',t,re.I)
    out.append([i,group,state,result,details,','.join(sorted(set(x.lower() for x in flags))),row[10],row[11]])
if len(out)!=211 or len(set(r[0] for r in out))!=211:raise ValueError('Lotto inatteso')
with (root/'Riesame211.csv').open('w',encoding='utf-8-sig',newline='') as f:
 w=csv.writer(f,delimiter=';')
 w.writerow(['ID','Gruppo','Stato iniziale','Esito tecnico','Riscontro','Parole da controllare','ID collegati','Verifica operatore'])
 w.writerows(out)
print(Counter(r[3] for r in out),Counter(r[5] for r in out))
