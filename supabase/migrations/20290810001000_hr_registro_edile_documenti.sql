-- Append-only history for company rules, Cassa assignments, minute ledgers,
-- document versions and immutable consultant exports. No production backfill.
create table if not exists public.hr_personale_registro(
 id uuid primary key default gen_random_uuid(),company_id uuid not null references public.companies(id),
 profilo_id uuid references public.hr_profili(id),tipo text not null check(tipo in ('regole','cassa','movimento','documento','export')),
 entita_id uuid not null,revisione integer not null check(revisione>0),dati jsonb not null,
 richiesta_id uuid not null,created_at timestamptz not null default now(),created_by uuid not null default auth.uid(),
 comando jsonb not null,unique(company_id,richiesta_id),unique(company_id,entita_id,revisione)
);
create index if not exists hr_registro_persona_tipo on public.hr_personale_registro(company_id,profilo_id,tipo,created_at desc);
alter table public.hr_personale_registro enable row level security;
drop policy if exists hr_registro_read on public.hr_personale_registro;
create policy hr_registro_read on public.hr_personale_registro for select to authenticated using(public.puo_vedere_persone(company_id));
drop policy if exists hr_registro_insert on public.hr_personale_registro;
create policy hr_registro_insert on public.hr_personale_registro for insert to authenticated with check(public.puo_modificare_persone(company_id) and created_by=auth.uid() and (profilo_id is null or exists(select 1 from public.hr_profili p where p.id=profilo_id and p.company_id=hr_personale_registro.company_id)));
grant select,insert on public.hr_personale_registro to authenticated;
revoke update,delete on public.hr_personale_registro from anon,authenticated;

create or replace function public.hr_valida_registro_personale()returns trigger language plpgsql set search_path=public,pg_temp as $$
declare previous public.hr_personale_registro;day_json jsonb;d date;v_minutes numeric;k text;regola boolean;negativo boolean;altra record;
begin
 new.created_at:=clock_timestamp();new.created_by:=auth.uid();
 perform pg_advisory_xact_lock(hashtextextended('hr-registro:'||new.company_id::text,0));
 if jsonb_typeof(new.dati) is distinct from 'object' or octet_length(new.dati::text)>1048576 then raise exception 'Dati del registro non validi';end if;
 select * into previous from public.hr_personale_registro where company_id=new.company_id and entita_id=new.entita_id order by revisione desc limit 1;
 if new.revisione<>coalesce(previous.revisione,0)+1 then raise exception 'Revisione del registro non consecutiva';end if;
 if previous.id is not null and (previous.profilo_id is distinct from new.profilo_id or previous.tipo<>new.tipo) then raise exception 'Persona e tipo non modificabili';end if;
 if new.tipo in('regole','movimento')and jsonb_typeof(new.dati->'nota')is distinct from 'string'then raise exception 'Nota non valida';end if;
 if new.tipo='regole' then
  if jsonb_typeof(new.dati->'consentiSaldoNegativo') is distinct from 'boolean' or length(btrim(coalesce(new.dati->>'nota','')))=0 then raise exception 'Regole aziendali incomplete';end if;
 elsif new.tipo='movimento' then
  if new.profilo_id is null or coalesce(new.dati->>'causale','') not in ('ferie','permesso_retribuito','permesso_non_retribuito_giustificato') or coalesce(new.dati->>'tipo','') not in ('saldo_iniziale','maturazione','rettifica','assenza') or coalesce(new.dati->>'stato','') not in ('approvata','consuntivata','annullata') or length(btrim(coalesce(new.dati->>'nota','')))=0 then raise exception 'Movimento incompleto o causale da configurare';end if;
  if new.dati->>'causale'='permesso_non_retribuito_giustificato' and new.dati->>'tipo'<>'assenza' then raise exception 'La causale non ha saldo';end if;
  if jsonb_typeof(new.dati->'giorni') is distinct from 'array' then raise exception 'Giornate mancanti';end if;
  if jsonb_array_length(new.dati->'giorni') not between 1 and 366 then raise exception 'Numero giornate non valido';end if;
  if new.dati->>'tipo'='saldo_iniziale'and jsonb_array_length(new.dati->'giorni')<>1 then raise exception 'Il saldo iniziale richiede una sola decorrenza';end if;
  if (select count(*)<>count(distinct value->>'data') from jsonb_array_elements(new.dati->'giorni'))then raise exception 'Giornata duplicata';end if;
  for day_json in select value from jsonb_array_elements(new.dati->'giorni')loop
   if coalesce(day_json->>'data','')!~'^\d{4}-\d{2}-\d{2}$' then raise exception 'Data non valida';end if;d:=(day_json->>'data')::date;
   if to_char(d,'YYYY-MM-DD')<>day_json->>'data' or jsonb_typeof(day_json->'minuti') is distinct from 'number' then raise exception 'Giornata non valida';end if;
   v_minutes:=(day_json->>'minuti')::numeric;if v_minutes<>trunc(v_minutes) or abs(v_minutes)>10000000 or (new.dati->>'tipo'='assenza' and v_minutes not between 1 and 1440) or (new.dati->>'tipo'='maturazione' and v_minutes<0)then raise exception 'Minuti non validi';end if;
   if day_json->>'orderId' is not null and not exists(select 1 from public.orders o where o.id=(day_json->>'orderId')::uuid and o.company_id=new.company_id)then raise exception 'Commessa non accessibile';end if;
  end loop;
  if previous.id is not null and previous.dati-'stato' is distinct from new.dati-'stato' then raise exception 'Per correggere gli importi registra una rettifica';end if;
  if new.dati->>'origine' is not null and exists(select 1 from (select distinct on(entita_id) * from public.hr_personale_registro where company_id=new.company_id and profilo_id=new.profilo_id and tipo='movimento' order by entita_id,revisione desc)r where r.entita_id<>new.entita_id and r.dati->>'origine'=new.dati->>'origine'and r.dati->>'stato'<>'annullata')then raise exception 'Origine già registrata';end if;
  if new.dati->>'tipo'='saldo_iniziale' and new.dati->>'stato'<>'annullata' and exists(select 1 from (select distinct on(entita_id)* from public.hr_personale_registro where company_id=new.company_id and profilo_id=new.profilo_id and tipo='movimento' order by entita_id,revisione desc)r where r.entita_id<>new.entita_id and r.dati->>'tipo'='saldo_iniziale' and r.dati->>'causale'=new.dati->>'causale' and r.dati->>'stato'<>'annullata')then raise exception 'Saldo iniziale già registrato: usa una rettifica';end if;
  with latest as(select distinct on(entita_id) dati from public.hr_personale_registro where company_id=new.company_id and profilo_id=new.profilo_id and tipo='movimento' and entita_id<>new.entita_id order by entita_id,revisione desc), ledger as(select dati from latest union all select new.dati), giorni as(select jsonb_array_elements(dati->'giorni')g from ledger where dati->>'tipo'='assenza' and dati->>'stato'<>'annullata')select exists(select 1 from giorni group by g->>'data' having sum((g->>'minuti')::numeric)>1440)into negativo;
  if negativo then raise exception 'Le assenze superano 24 ore nella stessa giornata';end if;
  select coalesce((r.dati->>'consentiSaldoNegativo')::boolean,false)into regola from (select distinct on(entita_id)* from public.hr_personale_registro where company_id=new.company_id and (profilo_id is null or profilo_id=new.profilo_id)and tipo='regole' order by entita_id,revisione desc)r order by (r.profilo_id is not null)desc,r.created_at desc limit 1;
  if not coalesce(regola,false)then
   with latest as(select distinct on(entita_id)dati from public.hr_personale_registro where company_id=new.company_id and profilo_id=new.profilo_id and tipo='movimento' and entita_id<>new.entita_id order by entita_id,revisione desc),ledger as(select dati from latest union all select new.dati),daily as(select g->>'data' giorno,sum(case when dati->>'tipo'='assenza' then -(g->>'minuti')::numeric else (g->>'minuti')::numeric end) minuti,count(*)filter(where dati->>'tipo'='saldo_iniziale')config from ledger cross join lateral jsonb_array_elements(dati->'giorni')g where dati->>'causale'=new.dati->>'causale' and dati->>'stato'<>'annullata' and g->>'data'>=coalesce((select min(o->>'data')from ledger l2 cross join lateral jsonb_array_elements(l2.dati->'giorni')o where l2.dati->>'causale'=new.dati->>'causale'and l2.dati->>'tipo'='saldo_iniziale'and l2.dati->>'stato'<>'annullata'),'0001-01-01') group by g->>'data'),running as(select sum(minuti)over(order by giorno)saldo,sum(config)over(order by giorno)config from daily)select exists(select 1 from running where config>0 and saldo<0)into negativo;
   if negativo then raise exception 'Saldo insufficiente';end if;
  end if;
 elsif new.tipo='cassa' then
  if jsonb_typeof(new.dati->'mappatura')is distinct from 'object' then raise exception 'Mappatura non valida';end if;
  foreach k in array array['nome','codice','matricolaAzienda','matricolaLavoratore','piattaforma','versione','motivo']loop
   if new.dati?k and jsonb_typeof(new.dati->k)is distinct from 'string' then raise exception 'Campo Cassa non valido: %',k;end if;
  end loop;
  d:=(new.dati->>'dal')::date;if d is null then raise exception 'Decorrenza mancante';end if;
  if new.dati->>'al' is not null and (new.dati->>'al')::date<d then raise exception 'Periodo non valido';end if;
  if jsonb_typeof(new.dati->'nonApplicabile')is distinct from 'boolean' then raise exception 'Applicabilità da configurare';end if;
  if (new.dati->>'nonApplicabile')::boolean then
   if length(btrim(coalesce(new.dati->>'motivo','')))=0 then raise exception 'Motivazione mancante';end if;
  elsif length(btrim(coalesce(new.dati->>'nome','')))=0 or length(btrim(coalesce(new.dati->>'codice','')))=0 or length(btrim(coalesce(new.dati->>'matricolaAzienda','')))=0 then raise exception 'Dati Cassa incompleti';end if;
  for k in select jsonb_object_keys(new.dati->'mappatura')loop
   if k!~'^[a-z][a-z0-9_]{0,60}$'or jsonb_typeof(new.dati->'mappatura'->k)is distinct from 'string'or length(new.dati->'mappatura'->>k)>80 then raise exception 'Corrispondenza causale non valida';end if;
  end loop;
  if coalesce(new.dati->'mappatura'->>'permesso_virtuale','')<>'' then raise exception 'Permessi virtuali non esportabili';end if;
  if new.dati->>'orderId'is not null and not exists(select 1 from public.orders o where o.id=(new.dati->>'orderId')::uuid and o.company_id=new.company_id)then raise exception 'Commessa non accessibile';end if;
  if exists(select 1 from (select distinct on(entita_id)* from public.hr_personale_registro where company_id=new.company_id and profilo_id is not distinct from new.profilo_id and tipo='cassa' and entita_id<>new.entita_id order by entita_id,revisione desc)r where r.dati->>'orderId' is not distinct from new.dati->>'orderId' and (r.dati->>'dal')::date<=coalesce((new.dati->>'al')::date,'9999-12-31')and d<=coalesce((r.dati->>'al')::date,'9999-12-31'))then raise exception 'Destinazioni Cassa sovrapposte';end if;
 elsif new.tipo='documento' then
  foreach k in array array['categoria','titolo','ente','file_path','file_name','note']loop
   if new.dati?k and jsonb_typeof(new.dati->k)not in('string','null')then raise exception 'Campo documento non valido: %',k;end if;
  end loop;
  if new.profilo_id is null or new.dati->>'company_id' is distinct from new.company_id::text or new.dati->>'hr_profilo_id' is distinct from new.profilo_id::text then raise exception 'Documento fuori contesto';end if;
  if new.dati->>'file_path' is not null and position(new.company_id::text||'/'||new.profilo_id::text||'/' in new.dati->>'file_path')<>1 then raise exception 'Percorso documento non valido';end if;
  if new.dati->>'data_scadenza' is not null then d:=(new.dati->>'data_scadenza')::date;end if;if new.dati->>'data_rilascio' is not null then d:=(new.dati->>'data_rilascio')::date;end if;
  if new.dati->>'scadenza_tipo'='non_prevista' and length(btrim(coalesce(new.dati->>'note','')))=0 then raise exception 'Motiva la scadenza non prevista';end if;
 elsif new.tipo='export' then
  if previous.id is not null then raise exception 'Esportazione storica immutabile';end if;
  if new.profilo_id is null or coalesce(new.dati->>'mese','')!~'^\d{4}-(0[1-9]|1[0-2])$'then raise exception 'Mese o persona non validi';end if;
  new.dati:=jsonb_build_object('versione',1,'mese',new.dati->>'mese','persona',new.profilo_id,'generatoIl',new.created_at,
  'movimenti',coalesce((select jsonb_agg(to_jsonb(r))from public.hr_personale_registro r where r.company_id=new.company_id and r.profilo_id=new.profilo_id and r.tipo='movimento'),'[]'::jsonb),
  'casse',coalesce((select jsonb_agg(to_jsonb(r))from public.hr_personale_registro r where r.company_id=new.company_id and(r.profilo_id=new.profilo_id or r.profilo_id is null)and r.tipo='cassa'),'[]'::jsonb),
  'contratti',coalesce((select jsonb_agg(to_jsonb(r))from public.hr_contratti_configurati r where r.company_id=new.company_id and(r.profilo_id=new.profilo_id or r.profilo_id is null)),'[]'::jsonb),
  'personaNome',(select concat_ws(' ',p.nome,p.cognome)from public.hr_profili p where p.company_id=new.company_id and p.id=new.profilo_id),
  'aziendaNome',(select c.name from public.companies c where c.id=new.company_id),
  'presenzeHr',coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'data',g.data,'ore_lavorate',g.ore_lavorate,'ore_straordinario',g.ore_straordinario,'stato',g.stato,'anomalia',g.anomalia))from public.hr_giornate g where g.company_id=new.company_id and g.profilo_id=new.profilo_id and to_char(g.data,'YYYY-MM')=new.dati->>'mese'),'[]'::jsonb),
  'richiesteHr',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'tipo',r.tipo,'data_inizio',r.data_inizio,'data_fine',r.data_fine,'ore_richieste',r.ore_richieste,'stato',r.stato))from public.hr_richieste r where r.company_id=new.company_id and r.profilo_id=new.profilo_id and r.stato='approvata' and r.data_inizio<=((new.dati->>'mese')||'-01')::date+interval '1 month'-interval '1 day' and r.data_fine>=((new.dati->>'mese')||'-01')::date),'[]'::jsonb));
 end if;
 if octet_length(new.dati::text)>1048576 then raise exception 'Copia storica troppo estesa';end if;
 return new;
end $$;
revoke all on function public.hr_valida_registro_personale()from public,anon,authenticated;
drop trigger if exists hr_registro_validate on public.hr_personale_registro;
create trigger hr_registro_validate before insert on public.hr_personale_registro for each row execute function public.hr_valida_registro_personale();
create or replace function public.hr_scrivi_registro_personale(p_company uuid,p_profilo uuid,p_comando jsonb)returns public.hr_personale_registro language plpgsql security invoker set search_path=public,pg_temp as $$
declare old public.hr_personale_registro;row public.hr_personale_registro;rev integer;
begin
 if auth.uid()is null or public.puo_modificare_persone(p_company)is distinct from true then raise exception 'Operazione non consentita'using errcode='42501';end if;
 if p_profilo is not null and not exists(select 1 from public.hr_profili where id=p_profilo and company_id=p_company)then raise exception 'Persona non accessibile';end if;
 if (p_comando->>'attesa')::integer<0 or p_comando->>'entita'is null or p_comando->>'richiesta'is null then raise exception 'Comando incompleto';end if;
 perform pg_advisory_xact_lock(hashtextextended('hr-registro:'||p_company::text,0));
 select * into old from public.hr_personale_registro where company_id=p_company and richiesta_id=(p_comando->>'richiesta')::uuid;
 if found then if old.comando is distinct from p_comando or old.profilo_id is distinct from p_profilo then raise exception 'Richiesta già usata con dati diversi';end if;return old;end if;
 select coalesce(max(revisione),0)into rev from public.hr_personale_registro where company_id=p_company and entita_id=(p_comando->>'entita')::uuid;
 if rev is distinct from (p_comando->>'attesa')::integer then raise exception 'Registro aggiornato da un altro utente'using errcode='PT409';end if;
 insert into public.hr_personale_registro(company_id,profilo_id,tipo,entita_id,revisione,dati,richiesta_id,created_by,comando)values(p_company,p_profilo,p_comando->>'tipo',(p_comando->>'entita')::uuid,rev+1,p_comando->'dati',(p_comando->>'richiesta')::uuid,auth.uid(),p_comando)returning * into row;return row;
end $$;
revoke all on function public.hr_scrivi_registro_personale(uuid,uuid,jsonb)from public,anon;
grant execute on function public.hr_scrivi_registro_personale(uuid,uuid,jsonb)to authenticated;

-- A single JSON response preserves a coherent read and avoids the REST
-- default row limit truncating older entries and changing balances silently.
create or replace function public.hr_leggi_registro_personale(p_company uuid,p_profilo uuid,p_documenti_azienda boolean default false)returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare result jsonb;
begin
 if auth.uid()is null or public.puo_vedere_persone(p_company)is distinct from true then raise exception 'Accesso non consentito'using errcode='42501';end if;
 if p_profilo is not null and not exists(select 1 from public.hr_profili where id=p_profilo and company_id=p_company)then raise exception 'Persona non accessibile';end if;
 select coalesce(jsonb_agg(to_jsonb(r)-'comando' order by r.created_at desc,r.revisione desc),'[]'::jsonb)into result from public.hr_personale_registro r
 where r.company_id=p_company and case when p_documenti_azienda then r.tipo='documento'else(r.profilo_id is null or r.profilo_id=p_profilo)end;
 return result;
end $$;
revoke all on function public.hr_leggi_registro_personale(uuid,uuid,boolean)from public,anon;
grant execute on function public.hr_leggi_registro_personale(uuid,uuid,boolean)to authenticated;
