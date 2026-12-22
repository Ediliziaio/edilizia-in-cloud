"""Eseguire dalla radice. Le associazioni per modulo sono candidate, non prove E2E."""
import csv, json, re, subprocess, hashlib
from pathlib import Path
out=Path('docs/mcp-v2')
def table(name,header,rows):
    with (out/(name+'.csv')).open('w',newline='') as f:
        writer=csv.writer(f,lineterminator='\n')
        writer.writerow(header.split('|'))
        writer.writerows(rows)

def digest(s):
    return hashlib.sha256(s.encode()).hexdigest()[:16]

catalog=json.loads(subprocess.check_output(['deno','run','--no-lock','--node-modules-dir=none',
    '--allow-env=APP_URL,SUPABASE_URL','--import-map=supabase/functions/platform-mcp/import_map.json','scripts/mcp-inventario.ts']))
tools={t['nome']:t for t in catalog['strumenti']}
register=list(csv.DictReader((out/'registro.csv').open()))
assert {r['ID'] for r in register}=={f'{k}{i:02}' for k,n in [('A',53),('S',22)] for i in range(1,n+1)}
assert len(register)==75 and all(r['Prova richiesta'].strip() for r in register)
table('strumenti','Nome|Scope|Permessi|Modulo|Sessione operativa|Conferma|SHA256 definizione',
      ([name,t['scope'],json.dumps(t['regola'],ensure_ascii=False),t.get('modulo'),t['personale'],t['conferma'],t['schema']] for name,t in tools.items()))
pages=[]
for route in ['adminRoutes','companyRoutes']:
    source=Path('src/routes/'+route+'.tsx').read_text()
    source=re.sub(r'/\*\*.*?\*/|\{/\*.*?\*/\}','',source,flags=re.S)
    for m in re.finditer(r'\bpath\s*=\s*(?:"([^"]+)"|\{([^}]+)\})',source):
        fragment=source[m.end():].split('<Route',1)[0].split('</Route>',1)[0]
        components=re.findall(r'<([A-Z]\w*)\b',fragment)
        pages.append([route,m[1] if m[1] is not None else m[2],','.join(dict.fromkeys(components[:5]))])
table('percorsi','Router|Percorso dichiarato|Componenti candidati',pages)
actions=[]
operations=[]
for root in ('pages','components'):
    for path in sorted(Path('src',root).rglob('*.tsx')):
        s=path.read_text()
        matches=list(re.finditer(r'\b(onClick|onSubmit|onSelect|onConfirm|onSave|onDelete)\s*=\s*\{',s))
        if not matches: continue
        ids=' '.join(r['ID'] for r in register if path.name in r['UI'])
        for m in matches:
            operations.append([str(path),s.count('\n',0,m.start())+1,m[1],digest(s[m.start():m.start()+90]),ids or 'da classificare'])
        actions.append([str(path),len(matches),digest('\n'.join(s[m.start():m.start()+90] for m in matches)),ids or 'da classificare'])
table('azioni-ui','File|Eventi candidati|Impronta|ID per nome pagina',actions)
table('eventi-ui','File|Riga|Evento candidato|Impronta|ID per nome pagina',operations)
services={
    'simula_margine_preventivo':'imponibile da dettaglioComputoMcp o ricavo manuale + costi confermati',
    'disponibilita_squadra':'programmazione_leggi + programmazione_verifica_giorni',
    'anteprima_piano_squadra':'programmazione_leggi + programmazione_verifica_giorni',
    'salva_piano_squadra':'programmazione_salva_giorni',
    'conto_economico_commessa':'economia_commesse',
    'fabbisogno_acquisti_commessa':'acquisti_materiali_da_ordinare + planMaterial',
    'cerca_preventivi_computo':'computo_preventivo_drafts',
    'leggi_preventivo_computo':'computo_preventivo_drafts + dettaglioComputoMcp',
    'anteprima_revisione_preventivo_computo':'revisioneComputoMcp + fotografaRevisione',
    'salva_revisione_preventivo_computo':'mcp_revisione_computo + computo_preventivo_salva_progressivo',
    'pdf_preventivo_computo':'computo-whatsapp pdf_mcp + mcp-pdf-chat',
    'anteprima_commessa_preventivo_computo':'leggiFirma + scaricaOriginale + prefillDaPreventivo',
    'converti_preventivo_computo':'crea_commessa_preventivo_atomic + orders_visibili',
    'crea_preventivo':'computo_preventivo_salva_progressivo + computo_preventivo_drafts',
    'statistiche_azienda':'fattura_registro_vendite_snapshot + fatturatoPeriodo',
    'fatture_emesse':'documenti_fiscali', 'aziende_piattaforma':'admin_home_aziende',
    'anteprima_commessa_diretta':'prossimo_numero_commessa + rateDaModello',
    'salva_commessa_completa':'mcp_commessa_completa + create_order_atomic + aggiungi_fasi_commessa',
    'simula_superficie_computo':'editorNativo.calcolaVoce + arrotondaDecimale',
    'crea_variante_computo':'computo_crea_variante',
    'salva_voce_computo':'mcp_voce_computo',
    'trasforma_preventivo_in_commessa':'converti-preventivo-cantiere + crea_commessa_preventivo_atomic + orders_visibili',
    'crea_commessa':'prossimo_numero_commessa + create_order_atomic',
    'le_mie_proposte':'mcp_proposte_personali','stato_proposta':'mcp_stato_proposta',
    'voci_computo_importato':'computo_uploads + computo_voci_estratte',
    'importa_computo':'computo-ai-extract','cerca_commesse':'mcp_commesse_visibili (staff) / orders (admin)','lista_listino':'article_families',
    'lista_attivita':'tasks','lista_opportunita':'marketing_opportunities','guida_piattaforma':'visibile',
}
def capacities():
    for r in register:
        names=[name for name in re.findall(r'\b[a-z][a-z0-9_]+\b',r['Strumenti']) if name in tools]
        for name in dict.fromkeys(names or ['da verificare']):
            t=tools.get(name,{})
            for p in catalog['profili']:
                if (r['ID'][0]=='S')!=(p['ambito']=='piattaforma'): continue
                for client in (['API'] if p['livello']=='chiave' else ['ChatGPT','Claude']):
                    visible=name in p['nomi'] if t else None
                    write=t.get('scope') and not t['scope'].endswith(':read')
                    effect='da verificare' if not t else 'lettura dichiarata' if not write else 'proposta' if p['livello']=='proponi' else 'azione da verificare'
                    yield [r['ID'],r['Priorità'],r['Modulo'],r['UI'],r['Prova richiesta'],name,client,p['ambito'],p['profilo'],p['ruolo'],p['livello'],p['invii'],
                       'spenti' if p['profilo']=='Moduli spenti' else 'simulato',t.get('modulo'),t.get('scope'),t.get('conferma'),
                       visible,services.get(name,'da tracciare'),json.dumps(t.get('regola'),ensure_ascii=False),
                       effect if visible else '', 'non verificata','non verificato',r['Locale'],r['Implementazione']]
table('capacita','ID|Priorità|Modulo|Pagina|Esempio da verificare|Azione MCP candidata|Client|Ambito|Profilo|Ruolo|Livello|Invii|Piano|Prerequisito|Scope|Conferma|Visibilità simulata|Servizio o sorgente|Permessi|Effetto previsto|Eseguibilità|Esito persistito E2E|Prova locale|Correzione',capacities())
table('profili','Profilo|Livello|Invii|Nomi|Byte JSON',([p['profilo'],p['livello'],p['invii'],len(p['nomi']),p['bytes']] for p in catalog['profili']))
print(len(tools),'strumenti,',len(pages),'percorsi,',sum(a[1] for a in actions),'eventi candidati')
