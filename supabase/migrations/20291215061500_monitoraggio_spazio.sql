-- Rilevazione giornaliera. Nessun contenuto di file, indirizzo o testo SQL nello storico.
begin;
set local lock_timeout='3s';
set local statement_timeout='60s';
create table private.spazio_giornaliero (
  giorno date primary key,
  rilevato timestamptz not null,
  database_byte bigint not null,
  file_byte bigint not null,
  dati jsonb not null
);
alter table private.spazio_giornaliero enable row level security;
revoke all on private.spazio_giornaliero from public,anon,authenticated,service_role;

create function private.misura_spazio() returns void
language plpgsql security definer set search_path='' set statement_timeout='60s' set jit=off as $$
declare
  lente jsonb;
  giorno_it date := (now() at time zone 'Europe/Rome')::date;
begin
  if not pg_try_advisory_xact_lock(hashtext('eic.spazio_giornaliero')) then return; end if;
  -- Solo impronte e tempi cumulativi, anche quando manca l'estensione in locale.
  if to_regclass('extensions.pg_stat_statements') is not null then
    begin
      select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) into lente from (
        select queryid::text as impronta, sum(calls) chiamate,
          round(sum(total_exec_time)::numeric/nullif(sum(calls),0)) media_ms,
          round(sum(total_exec_time)::numeric/1000) secondi
        from extensions.pg_stat_statements
        where dbid=(select oid from pg_database where datname=current_database()) and queryid is not null
        group by queryid having sum(calls)>=3 and sum(total_exec_time)>=500*sum(calls)
        order by sum(total_exec_time) desc limit 10
      ) x;
    exception when insufficient_privilege or object_not_in_prerequisite_state then lente:=null;
    end;
  end if;
  -- Stesse regole di oggetti_storage_azienda, in una sola scansione per tutti i tenant.
  with file as materialized (
    select o.bucket_id,coalesce(c.id,r.company_id) azienda,
      case when o.metadata->>'size' ~ '^[0-9]{1,18}$' then (o.metadata->>'size')::bigint end peso,
      case when o.metadata->>'eTag' ~ '^"?[a-fA-F0-9]{32}"?$' then o.metadata->>'eTag' end etag,
      o.metadata->>'mimetype'='application/json' as grezzo,
      o.bucket_id='company-exports' as copia
    from storage.objects o
    left join public.companies c on c.id::text=split_part(o.name,'/',1)
    left join public.orders r on o.bucket_id<>'company-exports' and r.id::text=
      case when split_part(o.name,'/',1)='orders' then split_part(o.name,'/',2) else split_part(o.name,'/',1) end
  ), gruppi as (
    select azienda,bucket_id,copia,peso,etag,count(*) n
    from file group by azienda,bucket_id,copia,peso,etag
  ), moduli as (
    select azienda,case when copia then 'Backup' else public.categoria_storage(bucket_id) end categoria,
      sum(n) as numero,coalesce(sum(peso*n),0) as byte,
      coalesce(sum((n-1)*peso) filter(where etag is not null and azienda is not null and not copia),0) as simili
    from gruppi group by 1,2
  ), righe as (
    select coalesce(c.name,'Non attribuiti') azienda, c.id, coalesce(c.storage_override_mb,p.max_storage_mb)::bigint*1048576 quota,
      coalesce(sum(m.byte) filter(where categoria<>'Backup'),0) spazio,
      coalesce(sum(m.byte) filter(where categoria='Backup'),0) backup,
      coalesce(sum(m.simili),0) simili,
      coalesce(jsonb_agg(jsonb_build_object('nome',categoria,'byte',byte,'numero',numero,'simili',simili)
          order by byte desc) filter(where categoria is not null),'[]') moduli
    from public.companies c full join moduli m on m.azienda=c.id
    left join public.subscription_plans p on p.id=c.subscription_plan_id
    where c.deleted_at is null or m.azienda is not null
    group by c.id,c.name,c.storage_override_mb,p.max_storage_mb
  ), candidati as materialized (
    -- Stima da catalogo prima della misura fisica, per non aprire migliaia di relazioni.
    select s.relid,s.schemaname,s.relname,s.n_dead_tup
    from pg_stat_user_tables s join pg_class c on c.oid=s.relid
    left join pg_class t on t.oid=c.reltoastrelid
    left join (select i.indrelid,sum(x.relpages) pagine from pg_index i join pg_class x on x.oid=i.indexrelid group by i.indrelid) ix on ix.indrelid=s.relid
    order by c.relpages+coalesce(t.relpages,0)+coalesce(ix.pagine,0) desc limit 32
  ), tabelle as (
    select schemaname||'.'||relname as nome,pg_total_relation_size(relid) as byte,
      pg_indexes_size(relid) indici,n_dead_tup obsolete
    from candidati order by byte desc limit 12
  )
  insert into private.spazio_giornaliero
  select giorno_it,now(),pg_database_size(current_database()),coalesce(sum(peso),0),
    jsonb_build_object('aziende',(select coalesce(jsonb_agg(to_jsonb(r) order by spazio desc),'[]') from righe r),
      'tabelle',(select coalesce(jsonb_agg(to_jsonb(t) order by byte desc),'[]') from tabelle t),
      'lente',lente,'mancanti',public.ops_backup_mancanti(2),
      'senza_peso',count(*) filter(where peso is null),
      'json_grandi',coalesce(sum(peso) filter(where copia and grezzo and peso>31457280),0))
  from file
  on conflict (giorno) do update set rilevato=excluded.rilevato,database_byte=excluded.database_byte,
    file_byte=excluded.file_byte,dati=excluded.dati;
end;
$$;
revoke all on function private.misura_spazio() from public,anon,authenticated,service_role;

create function public.admin_monitoraggio_spazio() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not coalesce(public.has_role(auth.uid(),'super_admin'::public.app_role),false)
      or coalesce(public.utente_bloccato(),true) then
    raise exception 'Accesso riservato al superadmin' using errcode='42501';
  end if;
  return (select g.dati || jsonb_build_object('rilevato',g.rilevato,'serie',(
    select jsonb_agg(jsonb_build_object('giorno',s.giorno,'db',s.database_byte,'file',s.file_byte) order by s.giorno)
    from private.spazio_giornaliero s where s.giorno>=g.giorno-365
  )) from private.spazio_giornaliero g order by g.giorno desc limit 1);
end;
$$;
revoke all on function public.admin_monitoraggio_spazio() from public,anon,authenticated,service_role;
grant execute on function public.admin_monitoraggio_spazio() to authenticated;
select cron.schedule('eic-monitoraggio-spazio','17 6 * * *','select private.misura_spazio()');
commit;
