"""PostgreSQL temporaneo su socket privato. Non usa connessioni o dati dell'app."""
from pathlib import Path
from subprocess import run, Popen, PIPE
from tempfile import TemporaryDirectory
import os, time
root = Path(__file__).resolve().parents[2]
pg = Path(os.environ.get("PG_BIN","/opt/homebrew/opt/postgresql@17/bin"))
assert (pg/"initdb").exists()
def check():
    env={k:v for k,v in os.environ.items() if not k.startswith('PG')}
    cmd=[str(pg/"psql"),'-X','-v','ON_ERROR_STOP=1','-Atq','-h',tmp,'-d','postgres']
    def sql(query, user='owner', fail=False):
        result=run(cmd+['-U',user],input=query,text=True,env=env,capture_output=True)
        assert bool(result.returncode)==fail, (result.stderr,query[:100])
        return result.stdout.strip() if not fail else result.stderr
    fixture=(root/'scripts/attivita/collaborazione.mjs').read_text().split('await db.exec(`')[1].split('`);')[0]
    sql(fixture)
    sql("""
      create role admin login in role authenticated;
      create role staff login in role authenticated;
      create role reader login in role authenticated;
      create role other login in role authenticated;
      create or replace function auth.uid() returns uuid language sql as $$select md5(session_user::text)::uuid$$;
      create or replace function get_effective_company_id() returns uuid language sql as $$select md5(case when session_user='other' then 'B' else 'A' end)::uuid$$;
      create or replace function e_amministratore_di(uuid) returns boolean language sql as $$select session_user in ('admin','other')$$;
      create or replace function utente_sola_lettura(uuid) returns boolean language sql as $$select session_user='reader'$$;
      alter table tasks add column ufficio_id uuid,add column source_id uuid,add column source_kind text;
      alter table task_comments enable row level security;
      create policy comments on task_comments using(exists(select from tasks where tasks.id=task_id)) with check(user_id=auth.uid() and exists(select from tasks where tasks.id=task_id));
      create table company_uffici(id uuid,company_id uuid,attivo boolean);
      create table ufficio_membri(company_id uuid,ufficio_id uuid,profile_id uuid);
      insert into company_uffici values(md5('office')::uuid,get_effective_company_id(),true);
      insert into ufficio_membri select company_id,md5('office')::uuid,id from profiles;
      create table invoices(company_id uuid,id uuid,total numeric,paid_amount numeric,status text,due_date date);
      create table purchase_orders(id uuid primary key,company_id uuid,status text,expected_delivery_date date);
      create table purchase_order_items(id uuid,company_id uuid,purchase_order_id uuid,quantity numeric,quantity_received numeric);
      create table bolle(company_id uuid,ddt_id uuid,righe int,righe_aperte int,stato text);
      create function ddt_stato_conferma(uuid) returns table(ddt_id uuid,righe int,righe_aperte int,stato text) language sql as $$select ddt_id,righe,righe_aperte,stato from public.bolle where company_id=$1$$;
      grant select on invoices,purchase_orders,purchase_order_items,bolle to authenticated;
      update tasks set ufficio_id=md5('office')::uuid,source_id=md5('doc')::uuid,source_kind='invoices';
      insert into invoices values(get_effective_company_id(),md5('doc')::uuid,100,20,'sent','2026-12-20');
      insert into purchase_orders values(md5('doc')::uuid,get_effective_company_id(),'parziale','2026-12-20');
      insert into purchase_order_items values(gen_random_uuid(),get_effective_company_id(),md5('doc')::uuid,5,3);
      insert into bolle values(get_effective_company_id(),md5('doc')::uuid,5,3,'da_confermare');
      create publication supabase_realtime;
    """)
    for prefix in ['20291224120000','20291224130000']:
        sql('begin;'+next((root/'supabase/migrations').glob(prefix+'*')).read_text()+'commit;')
        if prefix.endswith('120000'):
            sql('create trigger task_replies_guard before insert or update on task_comments for each row execute function task_replies_guard();')
    send="""insert into task_comments(id,task_id,user_id,content,notify_office_id,notify_ids)
    values(gen_random_uuid(),md5('parent')::uuid,auth.uid(),'Nota',md5('office')::uuid,array[md5('staff')::uuid]);"""
    sql("select pg_create_logical_replication_slot('eic_local','pgoutput')")
    sql(send,'admin')
    assert sql("""select count(*) from pg_logical_slot_get_binary_changes(
        'eic_local',null,null,'proto_version','1','publication_names','supabase_realtime')
        where get_byte(data,0)=73""")=='1'
    sql("select pg_drop_replication_slot('eic_local')")
    print("OK replica logica del commento nella pubblicazione realtime")
    assert sql("select count(*) from notifications where user_id=md5('staff')::uuid")=='1'
    assert sql("select jsonb_array_length(attivita_posta(get_effective_company_id(),'mentions'))",'staff')=='1'
    assert sql("select count(*) from task_comments",'other')=='0'
    sql(send,'other',True)
    sql(send.replace("md5('office')","md5('other')"),'admin',True)
    sql("update company_uffici set attivo=false")
    sql(send,'admin',True)
    print("OK notifiche, rimozione duplicati, ufficio inattivo, isolamento aziendale")
    gate="select attivita_riscontro(get_effective_company_id(),md5('parent')::uuid,true)"
    close="update tasks set status='completata' where id=md5('parent')::uuid returning status"
    for role in ['reader','staff','other']:sql(gate,role,True)
    for kind,finish in [
       ('invoices',"update invoices set paid_amount=100"),
       ('purchase_orders',"update purchase_order_items set quantity_received=5"),
       ('ddt_ricezione',"update bolle set righe_aperte=0,stato='confermata'")]:
        sql("update tasks set status='da_fare',source_kind='"+kind+"'")
        assert '"ok": false' in sql(gate,'admin')
        assert 'PT409' in sql('\\set VERBOSITY verbose\n'+close,'staff',True)
        sql("update tasks set source_id=null",'admin',True)
        sql(finish)
        assert sql(close,'staff')=='completata'
        sql(gate.replace('true','false'),'admin')
        print('OK',kind)
    sql("update tasks set status='da_fare'")
    delegate="""insert into task_actions(id,task_id,kind,recipient,subject,deadline,blocking)
      values(md5('job')::uuid,md5('parent')::uuid,'delegate',md5('staff')::uuid,'Test',current_date,true);"""
    with Popen(cmd+['-U','admin'],stdin=PIPE,stdout=PIPE,stderr=PIPE,text=True,env=env) as a:
        a.stdin.write("begin;"+delegate+"select 'ready';\n");a.stdin.flush()
        assert a.stdout.readline().strip()=='ready'
        with Popen(cmd+['-U','staff','-c',close],stdout=PIPE,stderr=PIPE,text=True,env=env) as b:
            time.sleep(.25)
            assert b.poll() is None
            a.stdin.write('commit;\n');a.stdin.close()
            assert a.wait(timeout=8)==0
            _,err=b.communicate(timeout=8)
            assert b.returncode and 'incarichi bloccanti' in err,err
    sql(delegate,'admin',True)
    assert sql("select count(*) from tasks")=='2'
    print('OK concorrenza delega e chiusura su due connessioni')
    rollback=(root/'scripts/attivita/ripristino_riscontri.sql').read_text()
    sql(gate,'admin')
    sql(rollback,'owner',True)
    sql(gate.replace('true','false'),'admin')
    sql(rollback)
    assert sql('select count(*) from task_comments')=='2'
    print('OK ripristino')
with TemporaryDirectory(prefix="att-",dir="/tmp") as tmp:
    data=tmp+'/db'
    run([pg/'initdb','-D',data,'-U','owner','--no-locale','--encoding=UTF8','-A','trust'],check=True,stdout=PIPE)
    run([pg/'pg_ctl','-D',data,'-l',tmp+'/log','-o',f"-h '' -k {tmp} -c wal_level=logical",'-w','start'],check=True)
    try:check()
    finally:run([pg/'pg_ctl','-D',data,'-m','fast','-w','stop'],check=True)
