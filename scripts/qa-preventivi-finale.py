"""Rigenera le varianti con i motori di stampa del gestionale, senza dati o servizi esterni."""
import concurrent.futures, json, pathlib, re, subprocess, sys
settori = {
    'bagni': 'completo doccia vasca-doccia accessibilita',
    'climatizzazione': 'monosplit multisplit vmc canalizzato',
    'elettrico': 'completo automazioni domotica illuminazione',
    'pavimenti': 'esterni parquet resina levigatura',
    'piscine': 'nuova manutenzione accessori rivestimento',
    'ristrutturazioni': 'completa commerciale condominio cucina',
    'termoidraulico': 'caldaia ibrido idrico acqua-calda',
    'tetti': 'amianto isolamento impermeabilizzazione lattoneria',
}
dest=pathlib.Path(sys.argv[1]).resolve()
def prova(caso):
    settore,intervento=caso
    cartella=dest/settore/intervento
    cartella.mkdir(parents=True,exist_ok=True)
    proc=subprocess.run(['bun',f'scripts/qa-full-{settore}.tsx',str(cartella),intervento],capture_output=True,text=True)
    (cartella/'esito.log').write_text(proc.stdout+proc.stderr)
    problemi=[] if proc.returncode==0 else ['generazione']
    risultati=[]
    for pdf in sorted(cartella.glob('*.pdf')):
        testo=subprocess.check_output(['pdftotext','-layout',str(pdf),'-'],text=True)
        pagine=testo.rstrip('\f').split('\f')
        if re.search(r'\b(NaN|Infinity|undefined)\b|\[object Object\]|\{\{[^}]+\}\}',testo): problemi.append(pdf.name+' valori non risolti')
        if any(len(p.strip())<15 for p in pagine): problemi.append(pdf.name+' pagina scarna')
        risultati.append({'pdf':str(pdf.relative_to(dest)),'pagine':len(pagine)})
    if len(risultati)!=4: problemi.append('numero varianti')
    print(settore,intervento,len(risultati),problemi,flush=True)
    return dict(settore=settore,intervento=intervento,risultati=risultati,problemi=problemi)
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
    esiti=list(pool.map(prova,[(s,i) for s,v in settori.items() for i in v.split()]))
(dest/'esiti.json').write_text(json.dumps(esiti,ensure_ascii=False,indent=2))
if any(e['problemi'] for e in esiti):sys.exit(1)
