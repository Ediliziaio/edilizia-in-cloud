import base64,hashlib
"""Esegue le RPC pilota in un cluster temporaneo senza TCP, con schema minimo sintetico."""
from pathlib import Path
import subprocess as sp,time,json
from contextlib import contextmanager
root=Path(__file__).resolve().parent
docker=['docker','--context','colima-eiclarge1612']
@contextmanager
def cluster():
 image=sp.check_output(docker+['inspect','--format','{{.Image}}','eic-history-0d3daa8784'],text=True).strip()
 cid=sp.check_output(docker+['run','--rm','--pull=never','--network=none','--user=postgres','--entrypoint=sleep','-d',image,'240'],text=True).strip()
 try:yield docker+['exec','-i',cid]
 finally:sp.run(docker+['stop','-t','1',cid],check=True)

c='d3000000-0000-4000-a000-000000000001'
fixture="""
create role authenticated;
create role anon;
create schema auth;
create function auth.uid() returns uuid language sql as $$select current_setting('audit.uid')::uuid$$;
create function get_my_company_id() returns uuid language sql as $$select 'd3000000-0000-4000-a000-000000000001'::uuid$$;
create function puo_gestire_documento_fiscale(uuid,text) returns boolean language sql as $$select true$$;
create table companies(id uuid,name text,billing_mode text,billing_mode_set_at timestamptz);
insert into companies values(get_my_company_id(),'Demo','native',now());
create table fatture_ricevute(id uuid default gen_random_uuid() primary key,company_id uuid,cedente_ragione_sociale text,cedente_piva text,cedente_paese text,numero_fattura text,data_fattura date,imponibile_totale numeric,iva_totale numeric,totale_documento numeric,tipo_documento text,xml_sha256 text,note_interne text,updated_at timestamptz default now(),detraibilita_percentuale numeric,riepilogo_iva jsonb,cedente_indirizzo text,cedente_comune text,cedente_cap text);
create table documenti_fiscali(id uuid default gen_random_uuid(),company_id uuid,fattura_ricevuta_id uuid,deleted_at timestamptz,created_at timestamptz default now(),tipo text,stato text,totale_da_pagare numeric,iva_totale numeric,data_emissione date,riepilogo_iva jsonb);
create function documento_crea(uuid,jsonb) returns jsonb language sql as $$
 insert into documenti_fiscali(company_id,fattura_ricevuta_id,tipo,stato,totale_da_pagare,iva_totale,data_emissione,riepilogo_iva)
 values($1,($2->>'fattura_ricevuta_id')::uuid,$2->>'tipo','bozza',($2->>'totale_da_pagare')::numeric,($2->>'iva_totale')::numeric,($2->>'data_emissione')::date,$2->'riepilogo_iva') returning jsonb_build_object('id',id)$$;
grant usage on schema auth to authenticated;
grant select,insert,update on all tables in schema public to authenticated;
"""
with cluster() as prefix:
 tmp='/tmp'
 def pg(cmd,*args):
  sp.run(prefix+[cmd,*args],check=True,stdout=sp.DEVNULL)
 pg('initdb','-D',tmp+'/data','--locale=C','-E','UTF8')
 pg('pg_ctl','-D',tmp+'/data','-l',tmp+'/log','-o',f"-h '' -k {tmp}",'start')
 try:
  cli=prefix+['psql','-XqAt','-h',tmp,'-d','postgres','-v','ON_ERROR_STOP=1']
  def sql(s):
   return sp.check_output(cli,input=s,text=True,timeout=30).strip()
  sql(fixture+(root/'pilota.sql').read_text()+(root/'coppie.sql').read_text()+(root/'allegati.sql').read_text()+"""
  insert into estere_pilota select get_my_company_id(),('d3000000-0000-4000-a000-00000000001'||i)::uuid from generate_series(0,1)i;""")
  def role(i):
   return f"set role authenticated;set audit.uid='d3000000-0000-4000-a000-00000000001{i}';"
  def race(q):
   a=sp.Popen(cli,stdin=sp.PIPE,stdout=sp.PIPE,text=True)
   a.stdin.write(role(0)+'begin;'+q+'\n');a.stdin.flush()
   first=json.loads(a.stdout.readline())
   b=sp.Popen(cli,stdin=sp.PIPE,stdout=sp.PIPE,text=True)
   b.stdin.write(role(1)+q+'\n');b.stdin.close()
   try:
    for _ in range(10):
     if sql("select count(*) from pg_stat_activity where wait_event_type='Lock'")=='1':break
     time.sleep(.04)
    else: raise RuntimeError('nessuna attesa osservata')
   finally:
    a.stdin.write('commit;\n');a.stdin.close()
   assert a.wait(10)==b.wait(10)==0
   second=json.loads(b.stdout.readline())
   assert first['id']==second['id']
   assert json.loads(sql(role(1)+q))['id']==first['id']
   print('Blocco osservato, stesso ID al secondo operatore e al retry',flush=True)
  def pair(n):
   x=dict(gruppo='Drutex',numero=n,data='2025-01-15',importo='1000',netto='1000',iva='0',valuta='EUR',tipo='xml',hash='a'*64)
   p=dict(x,tipo='pdf',hash='b'*64)
   for row,raw in [(x,b'<invoice/>'),(p,b'%PDF-1.7 demo')]:
    row.update(hash=hashlib.sha256(raw).hexdigest(),base64=base64.b64encode(raw).decode())
   return f"select estere_con_allegati('{c}','{json.dumps(p)}','{json.dumps(x)}','1234567890',true);"
  bad=pair('FW12345678').replace(base64.b64encode(b'<invoice/>').decode(),'YWJj')
  assert sp.run(cli,input=role(0)+bad,capture_output=True,text=True).returncode
  assert sql('select count(*) from fatture_ricevute')=='0'
  race(pair('FW12345678'))
  for i in [0,1,2]:
   assert sql(role(i)+"select count(*) from estere_allegati")==('2' if i<2 else '0')
  print("Allegati condivisi, rollback e isolamento OK")
  q="""select estere_prepara(company_id,id,updated_at,'{"operazione":"spediti","aliquota":"22","ordinaria":true,"ricezione":"2025-01-16","data":"2025-01-16"}') from fatture_ricevute;"""
  race(q)
  for alt in [q.replace('"22"','"10"'),q.replace("id,updated_at","id,updated_at-interval '1 second'")]:
   assert sp.run(cli,input=role(1)+alt,capture_output=True,text=True).returncode
  assert sql("select count(*) from fatture_ricevute")=='1'
  assert sql("select count(*) from documenti_fiscali where totale_da_pagare=0 and iva_totale=220")=='1'
  assert json.loads(sql(role(1)+pair('FW12345679')))['stato']=='Conflitto da verificare'
  denied=sp.run(cli,input=role(2)+pair('FW12345678'),capture_output=True,text=True)
  assert denied.returncode and 'Pilota non abilitato' in denied.stderr
  print('1 originale, 1 bozza, hash ripetuto e operatore escluso bloccati')
 finally:pg('pg_ctl','-D',tmp+'/data','stop','-m','fast')
