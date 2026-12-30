"""Cluster locale usa e getta, senza TCP. Profili PostgreSQL SCRAM, schema di test isolato."""
import json, os, secrets, shutil, subprocess, sys, tempfile
from pathlib import Path
from uuid import uuid4

root = Path(__file__).resolve().parents[2]
pg = Path(os.environ.get("PG_BINDIR", "/opt/homebrew/opt/postgresql@17/bin"))
if not (pg/"initdb").exists():
    pg = Path(shutil.which("initdb")).parent
rows = json.load(sys.stdin) if "--stdin" in sys.argv else [[1000.01,True,"2026-09-10",1000.01,"TD01",22]]
import math, re
from datetime import date
for amount, paid, day, net, kind, vat in rows:
    if not all(type(v) in (float,int) and math.isfinite(v) for v in (amount,net,0 if vat is None else vat)):
        raise ValueError("Importo non valido")
    if type(paid) is not bool or not re.fullmatch(r"TD[0-9]{2}",kind) or (day is not None and date.fromisoformat(day).isoformat()!=day):
        raise ValueError("Documento non valido")
uid = lambda: str(uuid4())
a,b,g,h = [uid() for _ in range(4)]
units = [uid() for _ in range(26)]
roles = dict(direzione=a, tecnico=a, lettura=a, esterno=b)
passwords = {k:secrets.token_urlsafe(27) for k in ["postgres",*roles]}
with tempfile.TemporaryDirectory(prefix="svil-",dir="/tmp") as tmp:
    path=Path(tmp)
    pw=path/"pw"
    pw.write_text(passwords["postgres"]+"\n")
    cluster=str(path/"data")
    def run(*cmd):
        subprocess.run(cmd,check=True,stdout=subprocess.DEVNULL)
    run(pg/"initdb","-D",cluster,"-U","postgres","--no-locale","-E","UTF8","--auth=scram-sha-256","--pwfile="+str(pw))
    run(pg/"pg_ctl","-D",cluster,"-l",str(path/"log"),"-o",f"-h '' -k {tmp} -p 55317","-w","start")
    def sql(body,user="postgres",reject=None):
        p=subprocess.run([pg/"psql","-X","-qAt","-w","-v","ON_ERROR_STOP=1","-h",tmp,"-p","55317","-U",user,"-d","postgres"],
            input="\\set VERBOSITY verbose\n"+body,text=True,capture_output=True,env={**os.environ,"PGPASSWORD":passwords[user]})
        if reject:
            assert p.returncode and reject in p.stderr, (user,reject,p.stderr[:350])
        elif p.returncode:
            raise RuntimeError(p.stderr[:650])
        return p.stdout.strip()
    try:
        # Schema della prova e funzioni della commessa.
        tables=(root/"scripts/urban-generale-fixture.sql").read_text().split("create function private.rate")[1].split("\\i ")[0]
        rpc=(root/"supabase/migrations/20281201100000_super_admin_dentro_registra_i_costi.sql").read_text()
        rpc=rpc[rpc.index("create or replace function public.fattura_collega_commesse("):]
        setup="""
        begin; create schema auth; create schema private;
        create role anon; create role authenticated;
        create table public.profili(login name primary key,azienda uuid,utente uuid,scrive boolean,costi boolean);
        create function auth.uid() returns uuid language sql stable security definer as $$select utente from public.profili where login=session_user$$;
        create function public.azienda() returns uuid language sql stable security definer as $$select azienda from public.profili where login=session_user$$;
        create function public.has_permission_for_company(uuid,text,uuid) returns boolean language sql stable security definer as $$
          select $3=azienda and $1=utente and case when $2='can_edit_orders' then scrive when $2='can_view_margins' then costi else true end from public.profili where login=session_user$$;
        create function public.puo_vedere_costi(uuid,uuid) returns boolean language sql stable security definer as $$
          select $2=azienda and $1=utente and costi from public.profili where login=session_user$$;
        create function public.puo_registrare_costi(uuid) returns boolean language sql stable security definer as $$
          select $1=azienda and scrive and costi from public.profili where login=session_user$$;
        create function private.rate"""+tables+"""
        alter table commesse_generali add column modello text default 'sviluppo';
        alter table unita_immobiliari add column divisa_il date;
        alter table fatture_ricevute add column id uuid,add column stato text,add column purchase_order_id uuid,add column numero_fattura text,add column totale_documento numeric,add column order_id_suggerito uuid,add column updated_at timestamptz,add column aggancio_oda_manuale boolean;
        alter table company_costs add column updated_at timestamptz default '2026-12-01 12:00:00+00',add column quota_magazzino numeric,add column quota_magazzino_righe jsonb,add column annullato_il timestamptz;
        create table fattura_ricevuta_ordini(fattura_id uuid);
        create table tasks(id uuid primary key,order_id uuid,company_id uuid,status text,completed_at timestamptz);
        """+rpc+(root/"supabase/migrations/20291224170000_generale_accessi.sql").read_text()+(root/"supabase/migrations/20300205173000_sviluppo_riparto_e_verifiche.sql").read_text()+"""
        grant usage on schema auth,private to authenticated;
        grant select,update on tasks,company_costs,fatture_ricevute to authenticated;
        grant select on orders,commesse_generali,unita_immobiliari to authenticated;
        grant execute on function private.generale_piano_pagamenti(uuid,boolean,boolean) to authenticated;
        """
        for table in ["orders","commesse_generali","unita_immobiliari","tasks","company_costs","fatture_ricevute"]:
            pred="company_id=public.azienda()"
            if table in ("company_costs","fatture_ricevute"):
                pred+=" and public.puo_vedere_costi(auth.uid(),company_id)"
            setup+=f"""alter table {table} enable row level security;
                create policy lettura on {table} for select to authenticated using ({pred});
                create policy modifica on {table} for update to authenticated using ({pred} and public.puo_registrare_costi(company_id));"""
        for role,company in roles.items():
            setup+=f"""create role {role} login password '{passwords[role]}' in role authenticated;
              insert into profili values ('{role}','{company}','{uid()}',{role in ('direzione','tecnico','esterno')},{role!='tecnico'});"""
        setup+=f"""insert into orders(id,company_id) values ('{g}','{a}'),('{h}','{b}');
          insert into commesse_generali(order_id,company_id) values ('{g}','{a}'),('{h}','{b}');"""
        for u in units:
            setup+=f"insert into orders values ('{u}','{a}','{g}',null);insert into unita_immobiliari values ('{uid()}','{a}','{u}',null);"
        docs=[]
        for amount,paid,day,net,kind,vat in rows:
            cost,f=uid(),uid()
            docs.append((cost,f,amount))
            setup+=f"""insert into company_costs(id,company_id,order_id,amount,vat_rate,is_paid,paid_date) values
              ('{cost}','{a}','{g}',{amount},{vat or 0},{paid},{("date '"+day+"'") if day else "null"});
              insert into fatture_ricevute(id,company_id,company_cost_id,imponibile_totale,tipo_documento,stato)
              values ('{f}','{a}','{cost}',{net},'{kind}','contabilizzata');"""
        setup+=f"""insert into tasks select gen_random_uuid(),'{g}','{a}','da_fare',null,k from (values('v:iva'),(null),('v:zeri')) t(k); commit;"""
        sql(setup)
        for role in roles:
            assert sql("select current_user",role)==role
            print("Login SCRAM",role,"OK")
        for role in ("tecnico","esterno"):
            assert sql("select count(*) from company_costs",role)=="0"
            assert sql(f"select count(*) from private.generale_piano_pagamenti('{g}',true,true)",role)=="0"
        assert int(sql("select count(*) from company_costs","lettura"))==len(rows)
        def riparto(doc,quote,version="2026-12-01 12:00:00+00"):
            c,f,_=doc
            return f"select sviluppo_ripartisci_fattura('{g}','{f}','{c}','{version}','{json.dumps(quote)}');"
        def quote(amount):
            cents=round(amount*100)
            return [dict(order_id=u,importo=(cents//26+int(i<cents%26))/100) for i,u in enumerate(units)]
        demo=docs[0]
        valid=quote(demo[2])
        for role in ("tecnico","esterno","lettura"):
            sql(riparto(demo,valid),role,"42501")
        for other in (h,units[1]):
            sql(riparto(demo,[dict(valid[0],order_id=other),*valid[1:]]),"direzione","22023")
        sql(riparto(demo,valid[:-1]),"direzione","22023")
        sql(riparto(demo,valid,"2020-01-01"),"direzione","P0001")
        pagato=f"select sum(importo) from private.generale_piano_pagamenti('{g}',true,false)"
        prima=sql(pagato,"direzione")
        for doc in docs:
            sql(riparto(doc,quote(doc[2])),"direzione")
        assert sql(pagato,"direzione")==prima
        sql(riparto(demo,valid),"direzione","P0001")
        assert sql("select bool_and(order_id is null and jsonb_array_length(allocations)=26 and amount=(select sum((q->>'importo')::numeric) from jsonb_array_elements(allocations) q)) from company_costs","lettura")=="t"
        print(len(rows),"fatture su 26 unità, pagato invariato",prima)
        chiudi=f"update tasks set status='completata',completed_at=now() where company_id='{a}' and order_id='{g}' and verifica_sviluppo='v:iva' and status='da_fare' returning id"
        for role in ("lettura","tecnico","esterno"):
            assert not sql(chiudi,role)
        assert sql(chiudi,"direzione") and not sql(chiudi,"direzione")
        assert sql("select count(*) from tasks where status='da_fare'","lettura")=="2"
        print("Isolamento, concorrenza, persistenza e chiusura selettiva OK")
    finally:
        run(pg/"pg_ctl","-D",cluster,"stop","-m","fast","-w")
