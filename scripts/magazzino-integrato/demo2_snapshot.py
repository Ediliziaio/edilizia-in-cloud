"""Lettura filtrata dei soli dati operativi della demo. Nessuna tabella di autenticazione."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time

AZ='d2000000-0000-4000-a000-000000000002'
ADMIN='80000000-0000-4000-a000-000000000001'
ROOT=Path.home()/'Library/Caches/EdiliziaInCloud/erp-demo2-1312-43989ecd9'
COLS={
 'warehouses':'id company_id is_active is_default',
 'suppliers':'id company_id',
 'orders':'id company_id deleted_at',
 'warehouse_stock':'id company_id quantity unit_cost supplier_id unita_misura warehouse_id tracking_mode min_stock_level quantity_reserved requires_warranty default_warranty_months',
 'order_items':'id order_id quantity unita_misura stock_item_id measure_status quantity_received quantity_reserved fulfillment_status destination_warehouse_id status vat_rate unit_price auto_deducted purchase_price last_goods_receipt_date',
 'purchase_orders':'id status order_id company_id created_at issue_date updated_at supplier_id actual_delivery_date delivery_warehouse_id expected_delivery_date total subtotal vat_total',
 'purchase_order_items':'id quantity company_id created_at unit_price updated_at warehouse_id order_item_id received_date stock_item_id unit_of_measure discount_percent purchase_order_id quantity_received',
 'ddt_ricezione':'id stato order_id company_id supplier_id warehouse_id data_ricezione purchase_order_id destinazione',
 'goods_receipts':'id company_id supplier_id receipt_date warehouse_id order_item_id ddt_ricezione_id quantity_received quality_check_status',
 'arrivi_posizione':'id esito stato quantita creato_il company_id order_item_id ddt_ricezione_id purchase_order_id purchase_order_item_id',
 'company_costs':'id amount is_paid due_date order_id vat_rate cost_type company_id recurrence supplier_id purchase_order_id',
 'warehouse_movements':'id stock_item_id order_item_id movement_type quantity created_at order_id unit_cost company_id warehouse_id rientro_commessa',
 'ddt_righe':'id company_id ddt_ricezione_id posizione unita_misura quantita prezzo_unitario iva_percentuale order_item_id origine stock_item_id movimento_id purchase_order_item_id',
 'ddt_operazioni_consegna':'id company_id ddt_id created_at',
 'ddt_consegne':'id company_id operazione_id ddt_id riga_id tipo consegna_origine_id quantita unita_misura destinazione order_id warehouse_id order_item_id stock_item_id purchase_order_item_id movimento_id created_at',
 'fatture_ricevute':'id company_id data_fattura fornitore_id',
 'fattura_ddt':'id company_id fattura_ricevuta_id data_ddt ddt_ricezione_id origine',
 'article_families':'id company_id vertical prezzo_base_acquisto supplier_id',
 'campo_rapportini':'id company_id order_id data_lavoro role_type stato annullato_at',
 'rendiconti_giornalieri':'id company_id order_id data numero stato rapportino_id annullato_at',
 'appalto_rendiconto_righe':'id company_id order_id data unita_misura prezzo_unitario quantita maggiorazione_pct costo_interno origine rapportino_id extra_contratto stato rendiconto_giornaliero_id categoria prezzo_fonte prezzo_a_mano ordine da_rapportino_id',
}
def fonte(t):
    if t=='order_items':
        return f"public.order_items t join public.orders o on o.id=t.order_id where o.company_id='{AZ}'"
    return f"public.{t} t where t.company_id='{AZ}'"

def query(sql):
    for delay in (0,2,6):
        time.sleep(delay)
        res=subprocess.run(['supabase','db','query','--remote=rsbrguhkodgnqfomrevo','--read-only',
                            '--output-format','json',sql],text=True,capture_output=True,timeout=90)
        if not res.returncode:
            return json.loads(res.stdout)['rows']
    raise RuntimeError(res.stderr[-350:])

def counts():
    return {r['t']:r['n'] for r in query(' union all '.join(
        f"select '{t}' as t,count(*) n from {fonte(t)}" for t in COLS))}

def dati(t):
    cols=[f"md5('demo-erp-1312:'||t.{k}::text)::uuid as {k}" if (k=='id' or k.endswith('_id')) and k!='company_id' else 't.'+k for k in COLS[t].split()]
    if t=='campo_rapportini':
        cols.append("""(select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'order_item_id',md5('demo-erp-1312:'||nullif(m->>'order_item_id',''))::uuid,
        'stock_item_id',md5('demo-erp-1312:'||nullif(m->>'stock_item_id',''))::uuid,
        'quantita',m->'quantita','unita',m->>'unita','unita_misura',m->>'unita_misura',
        'nome','Materiale '||left(md5(m->>'nome'),10))) order by n),'[]'::jsonb)
        from jsonb_array_elements(case when jsonb_typeof(t.materiali_usati)='array'
        then t.materiali_usati else '[]'::jsonb end) with ordinality as a(m,n)) materiali_usati""")
    return ','.join(cols)

def export():
    os.umask(0o077)
    ROOT.mkdir(parents=True,exist_ok=True)
    path=Path(tempfile.mkdtemp(dir=ROOT,prefix='lettura-'))
    print('Cartella',path.name)
    before=counts()
    print('Controlli iniziali',before)
    for t,n in before.items():
        rows=[]
        while len(rows)<n:
            size=150 if t=='campo_rapportini' else 750
            batch=query(f"select {dati(t)} from {fonte(t)} order by t.id limit {size} offset {len(rows)}")
            if not batch: raise RuntimeError('Pagina incompleta '+t)
            rows.extend(batch)
        if len(rows)!=n or len({r['id'] for r in rows})!=n or any(r.get('company_id',AZ)!=AZ for r in rows):
            raise RuntimeError('Perimetro o conteggi incoerenti '+t)
        (path/(t+'.json')).write_text(json.dumps(rows,ensure_ascii=False))
        print(t,len(rows))
    if counts()!=before: raise RuntimeError('Conteggi variati durante la lettura')
    manifest={t:dict(n=n,sha256=hashlib.sha256((path/(t+'.json')).read_bytes()).hexdigest()) for t,n in before.items()}
    (path/'verifica.json').write_text(json.dumps(manifest))
    (ROOT/'corrente').write_text(path.name)
    print('Verificati',sum(before.values()),'record in',len(before),'tabelle')
if __name__=='__main__':
    export()

def carica(qa):
    assert qa.must("select current_database()||'|'||current_setting('data_directory')")=='eic_lotto_erp|/tmp/pg'
    meta=json.loads(qa.must("""select json_agg(json_build_array(c.relname,a.attname,a.attnotnull and not a.atthasdef,a.attgenerated <> '',format_type(a.atttypid,a.atttypmod)))
      from pg_attribute a join pg_class c on c.oid=a.attrelid where c.relnamespace='public'::regnamespace
      and a.attnum>0 and not a.attisdropped"""))
    for t,cols in COLS.items():
        fields={k:typ for table,k,req,gen,typ in meta if t==table and req and not gen and k not in cols.split()}
        missing=set(cols.split())-{k for table,k,*_ in meta if table==t}
        if fields or missing: print(t,fields,sorted(missing))
    importa(qa,meta)

def cartella():
    path=(ROOT/(ROOT/'corrente').read_text()).resolve()
    if path.parent!=ROOT.resolve() or not path.name.startswith('lettura-'):
        raise ValueError('Percorso del laboratorio non valido')
    return path

def importa(qa,meta):
    import base64
    path=cartella()
    manifest=json.loads((path/'verifica.json').read_text())
    assert set(manifest)==set(COLS)
    sql=['BEGIN; SET LOCAL session_replication_role=replica;']
    for t,cols in COLS.items():
        raw=(path/(t+'.json')).read_bytes()
        assert hashlib.sha256(raw).hexdigest()==manifest[t]['sha256']
        rows=json.loads(raw)
        assert len(rows)==manifest[t]['n']==len({r['id'] for r in rows})
        keys=set(cols.split())
        if t=='campo_rapportini': keys.add('materiali_usati')
        if t=='orders': orders={r['id'] for r in rows}
        for r in rows:
            assert set(r)==keys and (r['order_id'] in orders if t=='order_items' else r['company_id']==AZ)
            label='QA-'+r['id'][:13]
            completa(t,r,label)
        names=sorted(set(rows[0])-{k for table,k,req,gen,typ in meta if t==table and gen})
        fields=','.join('"'+k+'"' for k in names)
        for i in range(0,len(rows),500):
            data=base64.b64encode(json.dumps(rows[i:i+500]).encode()).decode()
            sql.append(f"""insert into public.{t} ({fields}) select {fields} from
            jsonb_populate_recordset(null::public.{t},convert_from(decode('{data}','base64'),'UTF8')::jsonb);""")
        sql.append(f"select '{t}',count(*) from public.{t};")
    actual=qa.must('\n'.join(sql+['COMMIT;']))
    assert actual.splitlines()==[f"{t}|{manifest[t]['n']}" for t in COLS]
    print('Importati e ricontati',sum(m['n'] for m in manifest.values()),'record Demo')

def salva(pg,nome,qa):
    path=cartella()
    saldi=qa.must(f"""with s as materialized (
        select o.id,b.* from public.orders o cross join lateral
        private.saldi_materiali_cantiere(o.company_id,o.id) b
        where o.company_id='{AZ}' and o.deleted_at is null)
        select count(*),count(distinct id),count(*) filter(where disponibili is null),
        count(*) filter(where disponibili<0),
        count(*) filter(where disponibili<>consegnati-usati-rientrati),
        count(*)-count(distinct riga) from s""")
    print("Saldi, commesse con saldi, sospesi, negativi, incongruenti, duplicati",saldi)
    assert saldi.split('|')[-2:]==['0','0']
    for label,cmd in [('prima',['cat','/tmp/pre.dump']),('dopo',['pg_dump','-Fc',nome])]:
        target=path/(label+'.dump')
        with tempfile.NamedTemporaryFile(dir=path,delete=False) as f:
            subprocess.run(pg+cmd,stdout=f,check=True)
        Path(f.name).replace(target)
        print(label,target.stat().st_size,hashlib.sha256(target.read_bytes()).hexdigest())

def completa(t,r,label):
    for k,tables in {
        'name':('warehouses','suppliers','warehouse_stock','order_items','company_costs'),
        'description':('orders','purchase_order_items'),
        'descrizione':('ddt_righe','appalto_rendiconto_righe'),
        'nome':('article_families',),'oda_number':('purchase_orders',),
        'numero_ddt':('ddt_ricezione','fattura_ddt'),'numero_fattura':('fatture_ricevute',)
    }.items():
        if t in tables: r[k]=label
    if t=='fattura_ddt' and r['ddt_ricezione_id']: r['numero_ddt']='QA-'+r['ddt_ricezione_id'][:13]
    if t=='fatture_ricevute': r['cedente_ragione_sociale']='Fornitore locale'
    if t=='warehouse_movements': r['performed_by']=ADMIN
    if t=='goods_receipts': r['received_by']=ADMIN
    if t in ('ddt_consegne','ddt_operazioni_consegna'): r['created_by']=ADMIN
    if t=='ddt_operazioni_consegna': r['payload']=[]
