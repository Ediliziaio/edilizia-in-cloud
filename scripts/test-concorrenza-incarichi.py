"""Verifica due sessioni su PostgreSQL temporaneo con socket privato e dati sintetici."""
from pathlib import Path
import tempfile,subprocess,re,json,time,os,secrets,sys,shutil
if not __debug__: raise RuntimeError('Eseguire senza -O per verificare gli assert')
os.chdir(Path(__file__).resolve().parents[1])
bin=Path(subprocess.check_output(['pg_config','--bindir'],text=True).strip())
if not (bin/'initdb').exists() and Path('/opt/homebrew/opt/postgresql@17/bin/initdb').exists():
 bin=Path('/opt/homebrew/opt/postgresql@17/bin')
env={'PATH':'/usr/bin:/bin','LC_ALL':'C'}
def run(cmd,*a,sql=None):
 return subprocess.run([bin/cmd,*a],input=sql,text=True,env=env,check=True,stdout=subprocess.PIPE,timeout=40).stdout
uid=lambda n:'10000000-0000-4000-a000-%012d'%n
t=Path('src/test/logic/incarichiCantiereDatabase.test.ts').read_text()
ddl=re.sub(r'\$\{id\((\d+)\)\}',lambda x:uid(int(x[1])),t.split('await db.exec(`')[1].split('`);')[0])
src=next(Path('supabase/migrations').glob('20290314000001*')).read_text()
ddl+=src[src.index('CREATE OR REPLACE FUNCTION public.commessa_assegna_persona'):src.index('REVOKE ALL ON FUNCTION public.commessa_assegna_persona')]+next(Path('supabase/migrations').glob('20291216120000_*')).read_text()
ddl+=f"""
create role service_role;
create table external_teams(id uuid primary key, company_id uuid);
insert into employees values ('{uid(13)}','{uid(12)}',null,true);
create or replace function auth.uid() returns uuid language sql as $$select current_setting('test.operatore')::uuid$$;
create or replace function has_permission_for_company(uuid,text,uuid) returns boolean language sql as
 $$select $1 in ('{uid(9)}','{uid(10)}') and $3='{uid(2)}'$$;
create function get_order_company_id(uuid) returns uuid language sql as $$select company_id from public.orders where id=$1$$;
create function _order_visible_under_rls(uuid,boolean) returns boolean language sql as $$select $1='{uid(1)}'$$;
grant usage on schema auth to authenticated;
grant select on orders,order_work_phases,order_work_subphases,order_work_subphase_chi to authenticated;
grant update(start_date,end_date,updated_at) on order_work_phases to authenticated;
grant insert(order_id,subphase_id,employee_id,external_team_id),delete on order_work_subphase_chi to authenticated;
alter table order_work_subphase_chi enable row level security;
"""
policy=next(Path('supabase/migrations').glob('20281213160000*')).read_text()
ddl+=policy[policy.index('create or replace function public.sottofase_chi_coerente'):policy.index(';',policy.index('create policy sottofase_chi_togli'))+1]
def role(n):
 return f"set role authenticated;set test.operatore='{uid(n)}';set application_name='operatore{n}';"
with tempfile.TemporaryDirectory(dir='/tmp',prefix='incarichi-') as tmp:
 data=tmp+'/db'
 run('initdb','-D',data,'-A','trust','--no-locale','-E','UTF8')
 if '--browser' in sys.argv:
  hba=Path(data)/'pg_hba.conf'
  hba.write_text('local all lab9,lab10,lab11,lab12 scram-sha-256\n'+hba.read_text())
 run('pg_ctl','-D',data,'-l',tmp+'/postgres.log','-o',"-h '' -k "+tmp+" -p 55897",'-w','start')
 try:
  args=['-X','-qAt','-h',tmp,'-p','55897','-d','postgres','-v','ON_ERROR_STOP=1']
  q=lambda sql:run('psql',*args,sql=sql).strip()
  q(ddl)
  def cmd(day,old=None,employee=3,member=None):
   d=dict(fase=uid(4),dal='2026-12-'+str(day),al='2026-12-24',prima_dal=old,prima_al='2026-12-24' if old else None)
   p=dict(date=[d],diretti=[dict(persona=uid(employee),fase=uid(4),ore=3.5)],voci=[dict(persona=uid(member or employee),voce=uid(5))],squadre=[],fasi=[],generali=[])
   return "select commessa_pianifica_incarichi('%s','%s');"%(uid(1),json.dumps(p))
  def race(a,b,conflict,rollback=False):
   pipe=dict(env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
   with subprocess.Popen([bin/'psql',*args],stdin=subprocess.PIPE,**pipe) as first:
    first.stdin.write(role(9)+"begin;"+a+"\n")
    first.stdin.flush()
    for _ in range(100):
     if q("select count(*) from pg_stat_activity where application_name='operatore9' and state='idle in transaction'")=='1':break
     if first.poll() is not None:raise AssertionError(first.stderr.read())
     time.sleep(.02)
    else: raise AssertionError('Prima transazione non pronta')
    with subprocess.Popen([bin/'psql',*args,'-c',role(10)+b],**pipe) as second:
     try:
      for _ in range(100):
       if q("""select count(*) from pg_stat_activity a join pg_stat_activity b
               on a.pid=any(pg_blocking_pids(b.pid))
               where a.application_name='operatore9' and b.application_name='operatore10'""")=='1':break
       if second.poll() is not None:raise AssertionError(second.communicate())
       time.sleep(.02)
      else: raise AssertionError('Nessuna sovrapposizione osservata')
     finally:
      _,err=first.communicate("rollback;\n" if rollback else "commit;\n",timeout=10)
     _,err2=second.communicate(timeout=10)
     assert first.returncode==0,err
     assert (second.returncode!=0 and 'Date cambiate' in err2) if conflict else second.returncode==0,err2
  def denied(sql,reason):
   r=subprocess.run([bin/'psql',*args,'-c',sql],env=env,text=True,capture_output=True,timeout=10)
   assert r.returncode!=0 and reason in r.stderr,r.stderr
  denied(role(11)+cmd(16),'Assegnazione non consentita')
  denied(role(9)+cmd(16,employee=13),'Dipendente non disponibile')
  denied(role(9)+cmd(16,member=13),'row-level security')
  assert q('select count(*) from order_employees')=='0'
  assert q('select start_date is null from order_work_phases')=='t'
  print('Permessi, altra azienda e rollback verificati')
  race(cmd(16),cmd(16),False)
  esito=q("select count(*),sum(cost_preventivo),(select count(*) from order_work_subphase_chi) from order_employees")
  assert esito=='1|88.73|1',esito
  print('Due conferme simultanee: incarichi, costo, sottofasi',esito)
  race(cmd(17,'2026-12-16'),cmd(18,'2026-12-16'),True)
  assert q('select start_date from order_work_phases')=='2026-12-17'
  print('Conflitto tra due date: seconda modifica respinta, prima data conservata')
  q(role(10)+"delete from order_work_subphase_chi where subphase_id='"+uid(5)+"'")
  assert q("select count(*) from order_work_subphase_chi")=='0'
  assert q("select sum(cost_preventivo) from order_employees")=='88.73'
  q(role(9)+cmd(17,'2026-12-17'))
  assert q("select count(*) from order_work_subphase_chi")=='1'
  assert q("select sum(cost_preventivo) from order_employees")=='88.73'
  print('Revoca e nuova assegnazione della sottofase senza raddoppiare il costo')
  q(f"insert into employees values ('{uid(14)}','{uid(2)}',null,true),('{uid(15)}','{uid(2)}',null,true)")
  race(cmd(18,'2026-12-17',14),cmd(19,'2026-12-17',15),False,rollback=True)
  assert q("select start_date from order_work_phases")=='2026-12-19'
  assert q(f"select count(*) from order_employees where employee_id='{uid(14)}'")=='0'
  assert q(f"select count(*) from order_work_subphase_chi where employee_id='{uid(14)}'")=='0'
  assert q("select count(*),sum(cost_preventivo),sum(total_cost) from order_employees")=='2|177.46|0'
  race(cmd(19,'2026-12-19',14),cmd(19,'2026-12-19',15),False)
  assert q("select count(distinct employee_id),sum(cost_preventivo),sum(total_cost) from order_employees")=='3|266.19|0'
  assert q("select count(*) from order_work_subphase_chi")=='3'
  print('Rollback del primo operatore e ripresa del secondo, 3 persone, 266.19 previsti e 0 consuntivati')
  if '--browser' in sys.argv:
   users={f'lab{n}':secrets.token_hex(24) for n in range(9,13)}
   q("set password_encryption='scram-sha-256';"+''.join(
     f"create role {name} login password '{password}' in role authenticated;"
     for name,password in users.items()))
   q(f"""
    truncate order_employees,order_work_subphase_chi;
    update order_work_phases set start_date=null,end_date=null;
    insert into orders values ('{uid(21)}','{uid(12)}');
    insert into order_work_phases values ('{uid(24)}','{uid(21)}');
    create or replace function auth.uid() returns uuid language sql as $$
     select case session_user {''.join("when 'lab%d' then '%s'::uuid "%(n,uid(n)) for n in range(9,13))} end $$;
    create or replace function utente_sola_lettura(uuid) returns boolean language sql as $$select session_user='lab11'$$;
    create or replace function user_can_access_company(uuid) returns boolean language sql as $$
     select $1=case when session_user='lab12' then '{uid(12)}'::uuid else '{uid(2)}'::uuid end $$;
    alter table orders enable row level security;
    create policy lab_orders on orders for select to authenticated using (user_can_access_company(company_id));
    alter table order_work_phases enable row level security;
    create policy lab_read on order_work_phases for select to authenticated using (exists(select from orders where id=order_id));
    create policy lab_edit on order_work_phases for update to authenticated using (exists(select from orders where id=order_id and has_permission_for_company(auth.uid(),'can_edit_orders',company_id)));
    alter table order_work_subphases enable row level security;
    create policy lab_sub_read on order_work_subphases for select to authenticated using (exists(select from order_work_phases where id=phase_id));
    create or replace function has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$
     select $3='{uid(2)}' and ($1 in ('{uid(9)}','{uid(10)}') or ($1='{uid(11)}' and $2='can_view_orders')) $$;
    """)
   subprocess.run([shutil.which("node"),"scripts/qa-incarichi-browser.mjs"],input=json.dumps(
    dict(users=users,pg=str(bin/'psql'),socket=tmp)),text=True,check=True,timeout=125,
    env=dict(env,HOME=os.environ['HOME'],TMPDIR=tmp))
   assert q("select count(*),sum(cost_preventivo),sum(total_cost) from order_employees")=='1|88.73|0'
   print("Verificato costo persistito dai browser, 88,73 euro, speso zero")
 finally:
  run('pg_ctl','-D',data,'-m','fast','-w','stop')
