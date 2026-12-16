-- Solo sul clone di collaudo isolato, nessun accesso alle altre aziende.
do $$begin
 if not exists(select from companies where id='d2000000-0000-4000-a000-000000000002' and name='Demo Azienda 2 S.r.l. · simulazione locale') then raise exception 'Clone non riconosciuto'; end if;
 if not exists(select from pg_roles where rolname='diagnosi_demo_reader') then create role diagnosi_demo_reader nologin; end if;
end$$;
create or replace view private.diagnosi_demo as
select giorno,periodo,valori from private.diagnosi_giornaliera
where azienda='d2000000-0000-4000-a000-000000000002';
revoke all on private.diagnosi_demo from public,anon,authenticated;
grant usage on schema private to diagnosi_demo_reader;
grant select on private.diagnosi_demo to diagnosi_demo_reader;

create table if not exists private.diagnosi_simulazioni_demo(scenario text primary key, finestre jsonb not null);
grant select on private.diagnosi_simulazioni_demo to diagnosi_demo_reader;
