"""Indice locale del collaudo con riscontro degli importi nel testo stampato."""
import json, pathlib, re, subprocess, sys
from html import escape
from decimal import Decimal

root = pathlib.Path(sys.argv[1])
casi = json.loads((root / 'esiti.json').read_text())
margini = json.loads((root / 'margini.json').read_text())
settori = sorted(set(c['settore'] for c in casi))
varianti = {'base':'Ordinario','molte-voci':'Molte voci','prezzo-manuale':'Prezzo manuale','sconto-100':'Sconto 100%'}
righe = []
anomalie = []
n = 0
for c in casi:
    settore, intervento = c['settore'], c['intervento']
    log = (root / settore / intervento / 'esito.log').read_text()
    prezzi = dict(re.findall(r'([a-z0-9-]+) totale ([0-9.]+)',log,re.M))
    tit = intervento.replace('-',' ').capitalize().replace('Accessibilita','Accessibilità').replace('Vmc','VMC')
    riga = f'<article data-settore="{settore}"><div><small>{settore}</small><h2>{tit}</h2></div>'
    for d in c['risultati']:
        n += 1
        path = d['pdf']
        variante = next(k for k in varianti if path.endswith('-'+k+'.pdf'))
        testo = subprocess.check_output(['pdftotext','-layout',str(root/path),'-'],text=True)
        prezzo = format(Decimal(prezzi[variante]),',.2f').translate(str.maketrans(',.','.,'))
        if not re.search(r'(?<![\d.])'+re.escape(prezzo)+r'\s*€',testo):
            anomalie.append((path,prezzo))
        riga += f'<a href="{escape(path)}" target="_blank" rel="noopener">{varianti[variante]} ↗<br><span>{prezzo} € · {d["pagine"]} pag.</span></a>'
    righe.append(riga+'</article>')
print(n, len(anomalie),anomalie[:4])
(root/'importi.json').write_text(json.dumps(anomalie,indent=2))
pagina = '''<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Studio preventivi · Collaudo</title>
<style>*{box-sizing:border-box}body{background:#f3f5f2;color:#123937;margin:auto;padding:5vw;max-width:1300px;font:16px/1.5 system-ui}small{color:#006958;text-transform:uppercase;letter-spacing:.1em;font-size:11px;font-weight:700}h1{font:normal clamp(34px,5vw,62px) Georgia;margin:12px 0}h2{font-size:17px;margin:2px 0}article{display:grid;grid-template-columns:1.2fr repeat(4,1fr);gap:8px;align-items:center;padding:14px 0;border-top:1px solid #cbd9d5}article[hidden]{display:none}a,select{background:white;border:1px solid #dae2dc;border-radius:10px;padding:12px;color:#164641;text-decoration:none;font-size:14px;font-weight:650}a:hover,a:focus{background:#164641;color:white}span{font-size:12px;font-weight:400}select{margin:12px 0 24px}p{max-width:800px} @media(max-width:900px){article{grid-template-columns:1fr 1fr}article div{grid-column:span 2}a{padding:9px}}</style>
<small>Edilizia in Cloud · Prove locali · Dati simulati</small>'''
pagina += f'''<h1>Confronta i preventivi</h1><b>{n} PDF · {margini['pagine']:,} pagine · {len(settori)} settori</b>
<p>Apri una variante per vedere il documento. Ogni scheda riporta il totale atteso e il numero di pagine. Lo sconto del 100% è una prova di calcolo.</p>
<details><summary>Controlli automatici</summary><p>Documenti in cui manca l’importo atteso in euro – {len(anomalie)}. Parole oltre il bordo con tolleranza di un punto – {len(margini['fuoriPagina'])}. Pagine con meno di otto parole – {len(margini['pagineConPocoTesto'])}. Il riscontro del testo non verifica la posizione del totale, le sovrapposizioni o la qualità delle fotografie.</p></details>
<select aria-label="Settore" onchange="document.querySelectorAll('article').forEach(r=>r.hidden=!!this.value&&r.dataset.settore!==this.value)"><option value="">Tutti i settori</option>'''
pagina += ''.join(f'<option value="{s}">{s.capitalize()}</option>' for s in settori)
(root/'Indice.html').write_text(pagina+'</select>'+''.join(righe)+'</html>')
