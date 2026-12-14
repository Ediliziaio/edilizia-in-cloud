"""Login GoTrue e PostgREST su ripristino effimero. Nessuna porta pubblicata."""
import json
import secrets
import subprocess
import time
from verifica_demo2 import PG, sql, NAME, IMAGE, cartella, ADMIN
from load_history import DENIED, VIEWER

def run(*args, **kwargs):
    return subprocess.run(list(args),check=True,stdout=subprocess.PIPE,**kwargs)

def prerequisiti():
    from laboratorio_ciclo import estratto
    from demo2_snapshot import AZ
    v=20290801123100
    return '\n'.join([
        estratto(20260527154240,53,55),
        estratto(20271215000004,19,63),
        # Nel clone mancano le funzioni delle deleghe d'ufficio. Solo il proprio acquisto.
        '''alter table public.campo_acquisti enable row level security;
        create policy demo_proprio_acquisto on public.campo_acquisti for select to authenticated
          using (user_id=auth.uid() and company_id=public.get_user_company_id(auth.uid())
            and not public.utente_bloccato());''',
        estratto(20281022213000,207,284),
        estratto(20290615100100,17,40),
        # La proiezione non importa messaggi né estratti dalla posta.
        estratto(20270531100000,9,11),estratto(20270531100000,14,30),
        'alter table public.email_ddt_carico enable row level security;',
        estratto(20281019260000,172,174),estratto(20281019260000,207,227),
        estratto(20280929100000,21,48),estratto(20280929110000,8,10),'grant select on public.prelievi_campo to authenticated;',
        'drop trigger if exists fattura_ddt_quantita_guardia on public.ddt_valorizzazioni;',
        estratto(20290312120000,63,75),
        estratto(20290312120000,5,12),'alter table public.fattura_equivalenze_fornitore enable row level security;',
        estratto(20290715100000,33,48),estratto(20290821240000,105,120),
        estratto(20260224070707,1,6),'alter table public.platform_settings enable row level security;',
        estratto(20280904005000,107,117),estratto(20281201100000,61,73),
        estratto(20271215000001,42,55),estratto(20281105400000,49,52),
        estratto(20290816130000),estratto(20290820310000),
        estratto(20290821240000,191,325),
        estratto(v,22,25),estratto(v,55,62),
        "alter table public.commercial_access_revisions enable row level security;",
        "grant select on public.commercial_access_revisions to authenticated;",
        estratto(v,433,433),
        f"update public.companies set onboarding_vertical_completed=true,vertical='generico' where id='{AZ}';",
        "notify pgrst, 'reload schema';"
    ])

def start(oda=False, dettaglio=False):
    run('docker','run','-d','--rm','--pull=never','--network','none','--user','postgres',
        '--name',NAME,'--tmpfs','/tmp:rw,mode=1777','--entrypoint','sh',IMAGE,
        '-c','initdb -D /tmp/pg -A trust --no-locale -E UTF8 && exec postgres -D /tmp/pg -k /tmp -h 127.0.0.1 -p 55439')
    for _ in range(60):
        if not subprocess.run(PG+['pg_isready','-q']).returncode: break
        time.sleep(.25)
    else: raise RuntimeError('PostgreSQL non disponibile')
    sql('postgres','''create role anon; create role authenticated; create role service_role;
        create role api_lotto login noinherit; grant authenticated,anon to api_lotto;
        create database eic_lotto_erp template template0;create database login;''')
    with (cartella()/'dopo.dump').open('rb') as f:
        run(*PG,'pg_restore','--exit-on-error','-d','eic_lotto_erp',stdin=f)
    sql('eic_lotto_erp','begin;\n'+prerequisiti()+'\ncommit;')
    from laboratorio_ciclo import estratto
    if dettaglio:
        # Proiezione minima di laboratorio. Nessuna delega o costo del personale.
        sql('eic_lotto_erp', """create view public.employees_visibili
          with (security_invoker=true, security_barrier=true) as
          select id,first_name,last_name from public.employees
          where company_id=public.get_user_company_id(auth.uid())
            and not public.utente_bloccato();
          grant select on public.employees_visibili to authenticated;""")
    mig=estratto(20291213155000)
    sql('eic_lotto_erp','begin;\n'+mig+'\nrollback;')
    for _ in range(2):
        sql('eic_lotto_erp','begin;\n'+mig+'\ncommit;')
    print('PASS 155000 rollback e applicazione ripetuta')
    if oda:
        import prove_oda
        sql('eic_lotto_erp',prove_oda.prerequisiti())
    sql('login','create schema auth;create extension pgcrypto;alter database login set search_path=auth,public;')
    secret=secrets.token_hex(32)
    def service(label,image,env):
        run('docker','run','-d','--pull=never','--network','container:'+NAME,'--name',NAME+label,
            *[x for k,v in env.items() for x in ('-e',k+'='+v)],image)
    service('-api','postgrest/postgrest:v14.5',dict(PGRST_SERVER_HOST='127.0.0.1',
        PGRST_DB_URI='postgres://api_lotto@127.0.0.1:55439/eic_lotto_erp',PGRST_DB_ANON_ROLE='anon',PGRST_JWT_SECRET=secret))
    service('-auth','public.ecr.aws/supabase/gotrue:v2.197.0',dict(GOTRUE_API_HOST='127.0.0.1',
        GOTRUE_API_PORT='9999',API_EXTERNAL_URL='https://demo2.invalid/auth/v1',
        GOTRUE_DB_DRIVER='postgres',GOTRUE_DB_DATABASE_URL='postgres://postgres@127.0.0.1:55439/login?sslmode=disable',
        GOTRUE_SITE_URL='https://demo2.invalid',GOTRUE_JWT_SECRET=secret,GOTRUE_JWT_AUD='authenticated',
        GOTRUE_EXTERNAL_EMAIL_ENABLED='true',GOTRUE_DISABLE_SIGNUP='true'))
    for _ in range(30):
        if not subprocess.run(PG+['curl','-sf','http://127.0.0.1:9999/health'],stdout=subprocess.DEVNULL).returncode: break
        time.sleep(.4)
    else:
        print(run('docker','logs','--tail','3',NAME+'-auth',stderr=subprocess.STDOUT).stdout.decode().replace(secret,'***')[:650])
        raise RuntimeError('GoTrue non pronto')
    password=secrets.token_hex(18)
    for actor in (ADMIN,VIEWER,DENIED):
        sql('login',f"""insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,
            raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change,email_change_token_new)
            values ('00000000-0000-0000-0000-000000000000','{actor}','authenticated','authenticated','{actor}@local.invalid',
            crypt('{password}',gen_salt('bf')),now(),'{{"provider":"email","providers":["email"]}}','{{}}',now(),now(),'','','','');""")
    print('GoTrue pronto')
    return dict(name=NAME,password=password,actors=[ADMIN,VIEWER,DENIED])

def ciclo_autenticato(config,oda=False,fatture=False,consuntivi=False):
    import prova_concorrenza_clone as qa
    import prova_http_lotto
    from laboratorio_ciclo import estratto
    qa.ARGS=PG+['psql','-XqAt','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','eic_lotto_erp']
    assert qa.must("select current_database()||'|'||current_setting('data_directory')")=='eic_lotto_erp|/tmp/pg'
    qa.must("""create schema if not exists eic_test_sequenza;
        create table if not exists eic_test_sequenza.scenari(po_id uuid primary key,nome text);""")
    idx='CREATE UNIQUE INDEX IF NOT EXISTS ux_fatture_ricevute_natural'
    qa.must(idx+estratto(20270616160000).split(idx)[-1])
    tokens={}
    for actor in config['actors']:
        session=json.loads(run(*PG,'curl','-sf','-H','Content-Type: application/json','--data-binary','@-',
            'http://127.0.0.1:9999/token?grant_type=password',input=json.dumps(
            dict(email=actor+'@local.invalid',password=config['password'])).encode()).stdout)
        assert session['user']['id']==actor
        tokens[actor]=session['access_token']
    print('PASS login GoTrue amministratore, lettore e dipendente esterno')
    def rpc(name,payload,actor=qa.ADMIN,attesi=(200,)):
        # Il token transita sullo standard input del processo locale.
        body=json.dumps(payload).replace(chr(92),chr(92)*2).replace('"',chr(92)+'"')
        cfg=f'header = "Authorization: Bearer {tokens[actor]}"\ndata = "{body}"\n'
        path='ddt_ricezione' if name=='ddt_ricezione' else 'rpc/'+name
        raw=run(*PG,'curl','-sS','--max-time','20','-w','\n%{http_code}',
            '-H','Content-Type: application/json','-H','X-Azienda-Scheda: '+qa.AZ,
            '-K','-','http://127.0.0.1:3000/'+path,input=cfg.encode()).stdout
        result,status=raw.rsplit(b'\n',1)
        assert int(status) in attesi,(name,status,result[:120])
        return json.loads(result or b'null')
    if consuntivi:
        import prova_consuntivi
        return prova_consuntivi.verifica(rpc)
    if fatture:
        import prove_bolla_diretta
        return prove_bolla_diretta.da_fattura(rpc)
    if oda:
        import prove_oda
        return prove_oda.verifica(rpc)
    from demo2_snapshot import AZ
    order=qa.must(f"""select o.id from orders o where o.company_id='{AZ}' and o.deleted_at is null
        and exists(select from private.saldi_materiali_cantiere(o.company_id,o.id)) order by o.id limit 1""")
    assert order
    assert rpc('saldi_materiali_cantiere',dict(p_order_id=order))
    for actor in (DENIED,VIEWER):
        denial=rpc('saldi_materiali_cantiere',dict(p_order_id=order),actor,(403,))
        assert denial['code']=='42501' and denial['message']=='Accesso ai saldi non consentito'
    print('PASS 99 saldi storici con tre sessioni, amministratore ammesso, lettore ed esterno respinti')
    for phase in ('prima','dopo'):
        totals=rpc('magazzino_riepilogo',dict(p_company_id=AZ))['articoli']
        expected=qa.must(f"""select count(*),sum(quantity*unit_cost) filter(where quantity>0)
            from warehouse_stock where company_id='{AZ}'""")
        from decimal import Decimal
        n,value=expected.split('|')
        assert totals['n']==int(n) and Decimal(str(totals['valore']))==Decimal(value)
        print('PASS riepilogo',phase,'articoli',n,'valore verificato')
        if phase=='prima': prova_http_lotto.ciclo(rpc)
    for method,payload in [('magazzino_righe_da_abbinare',{}),('ddt_arrivate_non_fatturate',dict(p_company=AZ)),
                           ('ddt_discordanze',dict(p_company=AZ)),('get_low_stock_alerts',dict(p_company_id=AZ))]:
        assert isinstance(rpc(method,payload),list)
        print('PASS lettura autenticata',method)
    qa.must(f"""insert into public.campo_acquisti(company_id,user_id,modalita,fornitore,totale)
        values('{AZ}','{ADMIN}','pagato_da_me','Fornitore sintetico',12.30)""")
    import prove_bolla_diretta
    prove_bolla_diretta.verifica(rpc)
    config['stock']=json.loads(qa.must(f"""select json_agg(name) from warehouse_stock where company_id='{AZ}' and name like 'QA-%'"""))

if __name__=='__main__':
    if not __debug__: raise SystemExit('Eseguire senza -O')
    try:
        import sys
        oda=sys.argv[1:]==["--oda"]
        dettaglio=sys.argv[1:]==["--dettaglio"]
        config=start(oda,dettaglio)
        config["dettaglio"]=dettaglio
        if sys.argv[1:]==["--scorte"]:
            from demo2_snapshot import AZ
            db="eic_lotto_erp"
            config["azienda"]=AZ
            config["centrale"]=sql(db,f"""
                insert into warehouses(company_id,name,type,linked_order_id)
                select '{AZ}','QA-Esterno','site',id from orders where company_id='{AZ}'
                  and deleted_at is null order by id limit 1;
                insert into warehouses(company_id,name,type) values ('{AZ}','QA-Centrale','secondary');
                insert into warehouse_stock(company_id,warehouse_id,name,quantity,min_stock_level,unita_misura,tracking_mode,unit_cost)
                select '{AZ}',id,'QA-Viti',case when name='QA-Centrale' then 50 else 40 end,10,'pz','fungible',1
                from warehouses where company_id='{AZ}' and name in ('QA-Centrale','QA-Esterno');
                select id from warehouse_stock where name='QA-Viti' and quantity=50;
            """)
            verifica="""select count(*),sum(quantity)=90,sum(quantity_available)=90,
              (select count(*) from warehouse_movements) from warehouse_stock where name='QA-Viti'"""
            prima=sql(db,verifica)
            assert prima.startswith("2|t|t|"),prima
            subprocess.run(['node','scripts/magazzino-integrato/prova_scorte_browser.mjs','--clone'],
                           input=json.dumps(config),text=True,check=True)
            assert sql(db,verifica)==prima
            print("PASS quantità e numero di movimenti invariati dopo tre simulazioni")
            raise SystemExit(0)
        if sys.argv[1:]==["--scarichi"]:
            import os
            env=dict(os.environ,EIC_CLONE_MAGAZZINO=NAME,EIC_TEST_EMAIL=ADMIN+"@local.invalid",
                     EIC_TEST_PASSWORD=config["password"],EIC_ALLOW_REMOTE_WAREHOUSE_TESTS="0")
            subprocess.run(["node_modules/.bin/vitest","run","src/test/security/magazzinoTransazionale.test.ts"],
                           env=env,check=True)
            registro=sql("eic_lotto_erp","""select count(*),count(distinct stock_item_id),
                count(*) filter(where movement_type='scarico'),count(*) filter(where movement_type='carico'),
                sum(case when movement_type='scarico' then -quantity else quantity end)=0
                from warehouse_movements where notes='prova automatica concorrenza'""")
            assert registro=="2|1|1|1|t", registro
            print("PASS registro, un solo scarico e un carico di ripristino sul medesimo articolo")
            raise SystemExit(0)
        fatture=sys.argv[1:]==["--fatture"]
        consuntivi=sys.argv[1:]==["--consuntivi"]
        ciclo_autenticato(config,oda,fatture,consuntivi)
        if oda or fatture or consuntivi: raise SystemExit(0)
        run_browser=['node','scripts/magazzino-integrato/portale_demo2.mjs']
        subprocess.run(run_browser,input=json.dumps(config),text=True,check=True)
    finally:
        for label in ('-auth','-api',''):
            subprocess.run(['docker','rm','-f',NAME+label],capture_output=True)
