"""Anteprime locali e controllo tipografico sui PDF prodotti da qa-full-serramenti."""
from pathlib import Path
import subprocess as sp
import sys
import xml.etree.ElementTree as ET
import json

root = Path(sys.argv[1]).resolve()
preview = root / 'anteprime'
preview.mkdir(exist_ok=True)
modelli = {'finestre':'Finestre e portefinestre','persiane':'Persiane','avvolgibili':'Avvolgibili','zanzariere':'Zanzariere','porte-ingresso':'Porte d’ingresso','porte-interne':'Porte interne','grate':'Grate','portoni-garage':'Portoni da garage','combinato':'Intervento combinato'}
elenco = sorted(p for p in root.rglob('*.pdf') if 'Verifiche' not in p.parts)
pagine, anomalie = {}, []
for pdf in elenco:
    testo = sp.check_output(['pdftotext','-bbox',str(pdf),'-'])
    fogli = ET.fromstring(testo).findall('.//{*}page')
    nome = str(pdf.relative_to(root))
    pagine[nome] = len(fogli)
    for i, f in enumerate(fogli,1):
        w,h = float(f.get('width')),float(f.get('height'))
        parole = f.findall('{*}word')
        if len(parole)<8:
            anomalie.append([nome,i,'poco testo'])
        for t in parole:
            if min(float(t.get('xMin')),float(t.get('yMin')),w-float(t.get('xMax')),h-float(t.get('yMax')))<-1:
                anomalie.append([nome,i,t.text])
(root/'controllo.json').write_text(json.dumps(dict(pagine=pagine,anomalie=anomalie),ensure_ascii=False,indent=2))
print(len(pagine),sum(pagine.values()),len(anomalie),anomalie[:4],flush=True)

def scheda(nome,pdf,n=1,molti=None):
    anteprima = 'anteprime/'+Path(pdf).stem+'.jpg'
    sp.run(['pdftoppm','-scale-to','540','-singlefile','-f',str(n),'-l',str(n),'-jpeg',str(root/pdf),str(root/anteprima)[:-4]],check=True)
    altro = f'<a class="extra" href="{molti}">25 vani · {pagine[molti]} pagine ↗</a>' if molti else ''
    return f'<article><a href="{pdf}#page={n}"><img src="{anteprima}" alt="{nome}"><b>{nome}</b><small>PDF · {pagine[pdf]} pagine ↗</small></a>{altro}</article>'

html='''<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><base target="_blank"><title>Studio serramenti · Edilizia in Cloud</title>
<style>body{margin:auto;padding:5vw;max-width:1180px;background:#f6f5f0;color:#163b3e;font:16px/1.5 system-ui}h1,h2{font:normal clamp(30px,5vw,62px) Georgia;margin:14px 0}h2{font-size:30px;margin-top:45px}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,225px),1fr));gap:20px}article{padding:10px;background:white;border-radius:6px;box-shadow:0 3px 14px #143d3910}a{display:block;color:inherit;text-decoration:none}a:hover,a:focus{color:#995433;text-decoration:underline}b,small,.extra{display:block;padding:4px 8px}small,.extra{font-size:13px;font-weight:500}.extra{margin-top:5px;border-top:1px solid #dfe5df}img{width:100%;outline:1px solid #eee}p{max-width:740px}header{font-weight:bold;letter-spacing:2px;font-size:12px}</style>
<header>EDILIZIA IN CLOUD  /  DEMO AZIENDA 2</header><h1>Studio serramenti</h1><p>Apri una pagina per sfogliare il preventivo. Le immagini sono illustrative e i dati sono simulati.</p><h2>Modello generale</h2><section>'''
html+=scheda('Percorso fotografico','generale-fotografico.pdf',8)+scheda('Percorso essenziale','generale-essenziale.pdf',8)+scheda('Investimento e rate','generale-fotografico.pdf',6)+scheda('Garanzie e assistenza','generale-fotografico.pdf',13)
html+='</section><h2>Modelli per intervento</h2><section>'
for slug,nome in modelli.items():
    prefisso='' if slug=='finestre' else slug+'/'
    html+=scheda(nome,prefisso+'serramenti-'+slug+'.pdf',1,prefisso+slug+'-molti-prodotti.pdf')
html+='</section><h2>25 finestre con i disegni del configuratore</h2><section>'
for formato,titolo in [('-rapida','Rapida'),('-commerciale','Commerciale'),('-tecnica','Tecnica'),('','Completa')]:
    html+=scheda(titolo,'finestre-molti-prodotti'+formato+'.pdf',{'-rapida':3,'-commerciale':4,'-tecnica':2,'':4}[formato])
(root/'Indice.html').write_text(html+'</section></html>')
