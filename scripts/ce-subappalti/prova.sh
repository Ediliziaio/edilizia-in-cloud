#!/bin/bash
set -euo pipefail
export PATH=/opt/homebrew/opt/postgresql@17/bin:$PATH
unset PGHOSTADDR PGSERVICE PGDATABASE PGUSER PGPASSWORD
d=$(mktemp -d /tmp/eic-ce-test.XXXXXX)
export PGHOST=$d PGPORT=55890
initdb -D "$d/data" -E UTF8 --locale=C -A trust >/dev/null
pg_ctl -D "$d/data" -o "-h '' -k $d -p $PGPORT" -l "$d/log" start
trap 'pg_ctl -D "$d/data" stop -m fast' EXIT
psql -X -v ON_ERROR_STOP=1 postgres <<'SQL'
create role authenticated;
create role anon;
create schema auth;
create function auth.uid() returns uuid language sql as $$select md5(current_setting('app.actor'))::uuid$$;
create function public.utente_bloccato() returns boolean language sql as $$select current_setting('app.actor')='blocked'$$;
create function public.puo_vedere_costi(uuid) returns boolean language sql as $$select $1=md5(current_setting('app.company'))::uuid$$;
create function public.has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$
 select case when $2='can_edit_orders' then current_setting('app.actor')!='reader' else current_setting('app.actor')!='noadmin' end
$$;
create table companies(id uuid primary key);
create table orders(id uuid primary key, company_id uuid);
create table contratti_subappalto(id uuid primary key, order_id uuid,company_id uuid);
grant select on orders,contratti_subappalto to authenticated;
insert into companies select md5(k)::uuid from unnest(array['A','B']) k;
insert into orders select md5(k||'1')::uuid, md5(k)::uuid from unnest(array['A','B']) k;
insert into contratti_subappalto select md5(k||'2')::uuid, md5(k||'1')::uuid, md5(k)::uuid from unnest(array['A','B']) k;
\i supabase/migrations/20291224200000_subappalto_confronti.sql
create function prova(v int,k text) returns void language sql as $$
 insert into subappalto_confronti(company_id,order_id,contratto_id,versione,budget,offerta,motivo)
 values(md5('A')::uuid,md5('A1')::uuid,md5(k||'2')::uuid,v,17000,18000,'Offerta di prova')
$$;
set role authenticated;
set app.company='A';
set app.actor='editor';
select prova(1,'A');
do $$begin
 if (select count(*) from subappalto_confronti)<>1 then raise exception 'lettura';end if;
 begin perform prova(1,'A');raise exception 'duplicato';exception when unique_violation then null;end;
 begin perform prova(2,'B');raise exception 'contratto estraneo';exception when insufficient_privilege then null;end;
 begin update subappalto_confronti set budget=0;raise exception 'storico';exception when insufficient_privilege then null;end;
end$$;
reset role;
insert into contratti_subappalto select md5('lotto'||k)::uuid,md5('A1')::uuid,md5('A')::uuid from generate_series(1,6) k;
set role authenticated;
insert into subappalto_confronti(company_id,order_id,contratto_id,versione,budget,offerta,motivo)
select md5('A')::uuid,md5('A1')::uuid,md5('lotto'||k)::uuid,1,b,o,descr
from (values (1,4000,4100,'Demolizioni'),(2,8300,8250,'Elettrico'),(3,9000,9300,'Idraulico'),
(4,3200,3100,'Cartongesso'),(5,6800,6900,'Finiture'),(6,16500,17200,'Posa')) v(k,b,o,descr);
insert into subappalto_confronti(company_id,order_id,contratto_id,versione,budget,offerta,motivo)
select company_id,order_id,contratto_id,2,budget,offerta+100,'Revisione' from subappalto_confronti where motivo='Posa';
do $$begin
 if (select sum(budget) from subappalto_confronti where versione=1 and contratto_id<>md5('A2')::uuid)<>47800
 or (select sum(offerta) from subappalto_confronti where versione=1 and contratto_id<>md5('A2')::uuid)<>48850
 or (select count(*) from subappalto_confronti where contratto_id=md5('lotto6')::uuid)<>2
 or (select count(*) from subappalto_confronti where versione=2)<>1 then raise exception 'storia contratti'; end if;
end$$;
set app.actor='reader';
do $$begin
 begin perform prova(2,'A');raise exception 'lettore';exception when insufficient_privilege then null;end;
end$$;
set app.actor='blocked';
do $$begin if exists(select from subappalto_confronti) then raise exception 'bloccato';end if;end$$;
set app.actor='noadmin';
do $$begin if exists(select from subappalto_confronti) then raise exception 'permessi';end if;end$$;
set app.actor='editor';
set app.company='B';
do $$begin if exists(select from subappalto_confronti) then raise exception 'tenant';end if;end$$;
SQL
