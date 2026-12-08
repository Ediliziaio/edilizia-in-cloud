-- OS360 tappa 2 (docs/operations-os360/PIANO_SQL_IN_PRODUZIONE.md): fine giornata del caposquadra e ricevute del rapportino a voce.
-- Da sql-candidates/campo-server-sync.sql e campo-voice-receipts.sql (in quest'ordine: la seconda usa private.campo_os_verifica).
-- Solo tabelle e funzioni nuove; nessun dato esistente toccato.
set local lock_timeout = '3s';
create schema if not exists private;
create table if not exists private.campo_materiali_fine_giornata (
 company_id uuid not null references public.companies(id), order_id uuid not null references public.orders(id),
 giorno date not null, scope_key text not null, squadra_id uuid references public.external_teams(id),
 user_id uuid not null references public.profiles(id), stato text not null check(stato in('non_risposto','nessuna_necessita_dichiarata')),
 revision bigint not null check(revision>0), updated_at timestamptz not null default clock_timestamp(),
 primary key(company_id,order_id,giorno,scope_key)
);
alter table private.campo_materiali_fine_giornata enable row level security;
revoke all on private.campo_materiali_fine_giornata from public,anon,authenticated;
create table if not exists private.campo_materiali_ricevute (
 company_id uuid not null,user_id uuid not null,request_id uuid not null,payload jsonb not null,result jsonb not null,
 created_at timestamptz not null default clock_timestamp(),primary key(company_id,user_id,request_id)
);
alter table private.campo_materiali_ricevute enable row level security;
revoke all on private.campo_materiali_ricevute from public,anon,authenticated;

create or replace function private.campo_os_verifica(p_company uuid,p_order uuid default null,p_giorno date default current_date,p_squadra uuid default null,p_write boolean default false,p_responsabile boolean default true)
returns void language plpgsql stable security definer set search_path='' as $$
declare ruolo jsonb; sessione text;
begin
 sessione:=auth.jwt()->>'session_id';
 if sessione is null or sessione !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then raise exception 'Sessione scaduta o revocata' using errcode='42501';end if;
 if not exists(select 1 from auth.sessions s where s.id=sessione::uuid and s.user_id=auth.uid() and(s.not_after is null or s.not_after>now())) then
 raise exception 'Sessione scaduta o revocata' using errcode='42501';end if;
 if auth.uid() is null or p_company is null or p_company is distinct from public.get_effective_company_id()
 or not coalesce(public.user_can_access_company(p_company),false) or coalesce(public.utente_bloccato(),true)
 or coalesce(public.utente_e_cliente_esterno(),true)
 or p_write and coalesce(public.utente_sola_lettura(p_company),true) then
 raise exception 'Sessione o azienda non autorizzata' using errcode='42501';end if;
 if p_giorno is null or p_giorno > (now() at time zone 'Europe/Rome')::date + 1 or p_giorno < (now() at time zone 'Europe/Rome')::date - 90 then
 raise exception 'Giornata fuori intervallo' using errcode='22023';end if;
 if p_order is null then return;end if;
 if not exists(select 1 from public.orders o where o.id=p_order and o.company_id=p_company and o.deleted_at is null)
 or not (coalesce(public.campo_lavoro_su_commessa(p_order),false) or public.has_permission_for_company(auth.uid(),'can_edit_orders',p_company)) then
 raise exception 'Commessa non autorizzata' using errcode='42501';end if;
 ruolo:=public.campo_mio_ruolo(p_order);
 if p_responsabile and not(coalesce((ruolo->>'capocantiere')::boolean,false) or coalesce((ruolo->>'caposquadra')::boolean,false)
 or public.has_permission_for_company(auth.uid(),'can_edit_orders',p_company)) then
 raise exception 'Serve il responsabile della commessa o squadra' using errcode='42501';end if;
 if p_responsabile and p_squadra is null and not(coalesce((ruolo->>'capocantiere')::boolean,false) or public.has_permission_for_company(auth.uid(),'can_edit_orders',p_company)) then raise exception 'Seleziona la squadra responsabile' using errcode='22023';end if;
 if p_squadra is not null and not exists(select 1 from public.squadre_commesse sc join public.external_teams t on t.id=sc.squadra_id
 where sc.order_id=p_order and sc.squadra_id=p_squadra and t.company_id=p_company and t.is_active
 and (sc.dal is null or sc.dal<=p_giorno) and(sc.al is null or sc.al>=p_giorno)
 and(p_squadra in(select public.campo_mie_squadre_capo()) or public.has_permission_for_company(auth.uid(),'can_edit_orders',p_company))) then
 raise exception 'Squadra non autorizzata per questa giornata' using errcode='42501';end if;
end$$;
revoke all on function private.campo_os_verifica(uuid,uuid,date,uuid,boolean,boolean) from public,anon,authenticated;

create or replace function private.campo_fine_giornata_stato(p_company uuid,p_giorno date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare scheda jsonb; ordine uuid; squadra uuid; codice text; output jsonb:='[]'; risposta record; chiave text; team_name text;
begin
 perform private.campo_os_verifica(p_company,null,p_giorno);
 for scheda in select c.value from jsonb_array_elements(public.campo_mia_giornata(p_giorno,1)->'giorni') g
 cross join lateral jsonb_array_elements(g.value->'cantieri') c
 where (g.value->>'giorno')::date=p_giorno
 loop
  ordine:=(scheda->>'order_id')::uuid;
  if not exists(select 1 from public.orders o where o.id=ordine and o.company_id=p_company and o.deleted_at is null)
   or not(coalesce((scheda->>'sono_capocantiere')::boolean,false) or coalesce((scheda->'squadra'->>'sono_caposquadra')::boolean,false)) then continue;end if;
  -- No raw orders grant is needed by Campo: current ACL is enforced inside this closed DTO adapter.
  perform private.campo_os_verifica(p_company,ordine,p_giorno,null,false,false);
  for squadra,team_name in
   select null::uuid,null::text where coalesce((scheda->>'sono_capocantiere')::boolean,false)
   union all select distinct t.id,t.name from public.squadre_commesse sc join public.external_teams t on t.id=sc.squadra_id
    where not coalesce((scheda->>'sono_capocantiere')::boolean,false) and sc.order_id=ordine and t.company_id=p_company
    and t.is_active and t.id in(select public.campo_mie_squadre_capo())
    and(sc.dal is null or sc.dal<=p_giorno)and(sc.al is null or sc.al>=p_giorno)
  loop
   chiave:=case when squadra is null then 'user:'||auth.uid()::text else 'team:'||squadra::text end;
   select * into risposta from private.campo_materiali_fine_giornata m where m.company_id=p_company and m.order_id=ordine and m.giorno=p_giorno and m.scope_key=chiave;
   output:=output||jsonb_build_object('order_id',ordine,'codice',scheda->>'codice','squadra_id',squadra,'squadra_nome',team_name,
    'rapportino_inviato',exists(select 1 from public.campo_rapportini r where r.company_id=p_company and r.order_id=ordine and r.data_lavoro=p_giorno and r.user_id=auth.uid() and r.stato in('inviato','approvato')),
    'materiali',jsonb_build_object('stato',coalesce(risposta.stato,'non_risposto'),'revision',coalesce(risposta.revision,0),'updated_at',risposta.updated_at));
  end loop;
 end loop;
 return jsonb_build_object('company_id',p_company,'user_id',auth.uid(),'giorno',p_giorno,'can_write',not coalesce(public.utente_sola_lettura(p_company),true),'cantieri',output);
end$$;
revoke all on function private.campo_fine_giornata_stato(uuid,date) from public,anon;
grant execute on function private.campo_fine_giornata_stato(uuid,date) to authenticated;
create or replace function public.campo_fine_giornata_stato(p_company uuid,p_giorno date)
returns jsonb language sql stable security invoker set search_path='' return private.campo_fine_giornata_stato(p_company,p_giorno);
revoke all on function public.campo_fine_giornata_stato(uuid,date) from public,anon;
grant execute on function public.campo_fine_giornata_stato(uuid,date) to authenticated;

create or replace function private.campo_fine_giornata_materiali_salva(p_company uuid,p_order uuid,p_giorno date,p_stato text,p_expected_revision bigint,p_request_id uuid,p_squadra uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare chiave text; dati jsonb; ricevuta record; r private.campo_materiali_fine_giornata; result jsonb;
begin
 perform private.campo_os_verifica(p_company,p_order,p_giorno,p_squadra,true);
 if p_request_id is null or p_expected_revision is null or p_expected_revision<0 or p_stato is null or p_stato not in('non_risposto','nessuna_necessita_dichiarata') then
 raise exception 'Dichiarazione non valida' using errcode='22023';end if;
 if not exists(select 1 from jsonb_array_elements(public.campo_mia_giornata(p_giorno,1)->'giorni') g cross join lateral jsonb_array_elements(g.value->'cantieri') c where(g.value->>'giorno')::date=p_giorno and(c.value->>'order_id')::uuid=p_order) then
 raise exception 'Commessa non presente nella giornata assegnata' using errcode='42501';end if;
 chiave:=case when p_squadra is null then 'user:'||auth.uid()::text else 'team:'||p_squadra::text end;
 dati:=jsonb_build_object('order',p_order,'giorno',p_giorno,'stato',p_stato,'expected_revision',p_expected_revision,'squadra',p_squadra);
 -- Both the receipt and resource locks cover first insert as well as updates.
 perform pg_advisory_xact_lock(hashtextextended('campo-materiali-request:'||p_company::text||':'||auth.uid()::text||':'||p_request_id::text,0));
 select * into ricevuta from private.campo_materiali_ricevute where company_id=p_company and user_id=auth.uid() and request_id=p_request_id;
 if found then
  if ricevuta.payload<>dati then raise exception 'Identità della richiesta già usata con dati diversi' using errcode='22023';end if;
  return ricevuta.result;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('campo-materiali:'||p_company::text||':'||p_order::text||':'||p_giorno::text||':'||chiave,0));
 select * into r from private.campo_materiali_fine_giornata where company_id=p_company and order_id=p_order and giorno=p_giorno and scope_key=chiave for update;
 if coalesce(r.revision,0)<>p_expected_revision then raise exception 'Risposta modificata da un altro dispositivo: rileggi prima di salvare' using errcode='PT409';end if;
 insert into private.campo_materiali_fine_giornata(company_id,order_id,giorno,scope_key,squadra_id,user_id,stato,revision)
 values(p_company,p_order,p_giorno,chiave,p_squadra,auth.uid(),p_stato,p_expected_revision+1)
 on conflict(company_id,order_id,giorno,scope_key) do update set stato=excluded.stato,user_id=excluded.user_id,revision=excluded.revision,updated_at=clock_timestamp()
 returning * into r;
 result:=jsonb_build_object('request_id',p_request_id,'company_id',p_company,'order_id',p_order,'giorno',p_giorno,'squadra_id',p_squadra,'stato',r.stato,'revision',r.revision,'updated_at',r.updated_at);
 insert into private.campo_materiali_ricevute values(p_company,auth.uid(),p_request_id,dati,result,clock_timestamp());
 return result;
end$$;
revoke all on function private.campo_fine_giornata_materiali_salva(uuid,uuid,date,text,bigint,uuid,uuid) from public,anon;
grant execute on function private.campo_fine_giornata_materiali_salva(uuid,uuid,date,text,bigint,uuid,uuid) to authenticated;
create or replace function public.campo_fine_giornata_materiali_salva(p_company uuid,p_order uuid,p_giorno date,p_stato text,p_expected_revision bigint,p_request_id uuid,p_squadra uuid default null)
returns jsonb language sql security invoker set search_path='' return private.campo_fine_giornata_materiali_salva(p_company,p_order,p_giorno,p_stato,p_expected_revision,p_request_id,p_squadra);
revoke all on function public.campo_fine_giornata_materiali_salva(uuid,uuid,date,text,bigint,uuid,uuid) from public,anon;
grant execute on function public.campo_fine_giornata_materiali_salva(uuid,uuid,date,text,bigint,uuid,uuid) to authenticated;

create schema if not exists private;
create table if not exists private.campo_voce_ricevute(
 company_id uuid not null references public.companies(id),user_id uuid not null references public.profiles(id),operation_id uuid not null,
 order_id uuid not null references public.orders(id),giorno date not null,manifest jsonb not null,
 stato text not null check(stato in('prepared','processing','completed','uncertain')),claim_token uuid not null default gen_random_uuid(),
 result jsonb,created_at timestamptz not null default clock_timestamp(),updated_at timestamptz not null default clock_timestamp(),
 primary key(company_id,user_id,operation_id)
);
alter table private.campo_voce_ricevute enable row level security;
revoke all on private.campo_voce_ricevute from public,anon,authenticated;
create or replace function private.campo_voce_ricevuta(p_company uuid,p_operation uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r private.campo_voce_ricevute;
begin
 perform private.campo_os_verifica(p_company,null,current_date,null,false,false);
 if p_operation is null then raise exception 'Identità operazione richiesta' using errcode='22023';end if;
 select * into r from private.campo_voce_ricevute where company_id=p_company and user_id=auth.uid() and operation_id=p_operation;
 if not found then return jsonb_build_object('stato','new');end if;
 perform private.campo_os_verifica(p_company,r.order_id,r.giorno,null,false,false);
 return jsonb_build_object('stato',case when r.stato='prepared' and r.updated_at<clock_timestamp()-interval '60 seconds' then 'new' when r.stato='processing' and r.updated_at<clock_timestamp()-interval '5 minutes' then 'uncertain' else r.stato end,'operation_id',r.operation_id,'order_id',r.order_id,'giorno',r.giorno,'manifest',r.manifest,'result',r.result,'updated_at',r.updated_at);
end$$;
revoke all on function private.campo_voce_ricevuta(uuid,uuid) from public,anon;
grant execute on function private.campo_voce_ricevuta(uuid,uuid) to authenticated;
create or replace function public.campo_voce_ricevuta(p_company uuid,p_operation uuid)
returns jsonb language sql stable security invoker set search_path='' return private.campo_voce_ricevuta(p_company,p_operation);
revoke all on function public.campo_voce_ricevuta(uuid,uuid) from public,anon;
grant execute on function public.campo_voce_ricevuta(uuid,uuid) to authenticated;

create or replace function private.campo_voce_avvia(p_company uuid,p_operation uuid,p_order uuid,p_giorno date,p_manifest jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r private.campo_voce_ricevute; durata numeric; percorso text;
begin
 perform private.campo_os_verifica(p_company,p_order,p_giorno,null,true,false);
 if p_operation is null or p_manifest is null or jsonb_typeof(p_manifest)<>'object' then raise exception 'Manifest vocale non valido' using errcode='22023';end if;
 durata:=(p_manifest->>'duration_sec')::numeric;percorso:=p_manifest->>'audio_path';
 if durata is null or durata<3 or durata>180 or percorso is null
 or percorso !~ ('^'||auth.uid()::text||'/'||p_giorno::text||'/'||p_operation::text||'\.(webm|m4a|ogg|wav)$')
 or coalesce(p_manifest->>'audio_sha256','')!~'^[a-f0-9]{64}$' then raise exception 'Audio fuori contesto o limite' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('campo-voce-quota:'||p_company::text||':'||auth.uid()::text||':'||(now() at time zone 'Europe/Rome')::date::text,0));
 perform pg_advisory_xact_lock(hashtextextended('campo-voce:'||p_company::text||':'||auth.uid()::text||':'||p_operation::text,0));
 select * into r from private.campo_voce_ricevute where company_id=p_company and user_id=auth.uid() and operation_id=p_operation for update;
 if found then
  if r.order_id<>p_order or r.giorno<>p_giorno or r.manifest<>p_manifest then raise exception 'Operazione vocale già usata con dati diversi' using errcode='22023';end if;
  if r.stato='prepared' and r.updated_at<clock_timestamp()-interval '60 seconds' then
   update private.campo_voce_ricevute set claim_token=gen_random_uuid(),updated_at=clock_timestamp() where company_id=p_company and user_id=auth.uid() and operation_id=p_operation returning * into r;
   return jsonb_build_object('stato','claimed','claim_token',r.claim_token);
  end if;
  return jsonb_build_object('stato',r.stato,'result',r.result);
 end if;
 if(select count(*) from private.campo_voce_ricevute q where q.company_id=p_company and q.user_id=auth.uid() and(q.created_at at time zone 'Europe/Rome')::date=(now() at time zone 'Europe/Rome')::date)>=20 then raise exception 'Limite giornaliero registrazioni raggiunto' using errcode='22023';end if;
 insert into private.campo_voce_ricevute(company_id,user_id,operation_id,order_id,giorno,manifest,stato)
 values(p_company,auth.uid(),p_operation,p_order,p_giorno,p_manifest,'prepared')returning * into r;
 return jsonb_build_object('stato','claimed','claim_token',r.claim_token);
end$$;
revoke all on function private.campo_voce_avvia(uuid,uuid,uuid,date,jsonb) from public,anon;
grant execute on function private.campo_voce_avvia(uuid,uuid,uuid,date,jsonb) to authenticated;
create or replace function public.campo_voce_avvia(p_company uuid,p_operation uuid,p_order uuid,p_giorno date,p_manifest jsonb)
returns jsonb language sql security invoker set search_path='' return private.campo_voce_avvia(p_company,p_operation,p_order,p_giorno,p_manifest);
revoke all on function public.campo_voce_avvia(uuid,uuid,uuid,date,jsonb) from public,anon;
grant execute on function public.campo_voce_avvia(uuid,uuid,uuid,date,jsonb) to authenticated;

-- Authenticated actor finalizes only their own unapproved draft. This grants no approval,
-- paid-call receipt, alert creation or business action; AI and manual proposal text are untrusted.
create or replace function private.campo_voce_concludi(p_company uuid,p_operation uuid,p_claim uuid,p_result jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r private.campo_voce_ricevute; v_result jsonb; dati jsonb; entity uuid;
begin
 select * into r from private.campo_voce_ricevute where company_id=p_company and user_id=auth.uid() and operation_id=p_operation for update;
 if not found then raise exception 'Ricevuta non disponibile' using errcode='42501';end if;
 perform private.campo_os_verifica(p_company,r.order_id,r.giorno,null,true,false);
 if r.claim_token is distinct from p_claim then raise exception 'Presa in carico non valida' using errcode='42501';end if;
 if r.stato='completed' then return r.result;end if;
 if r.stato<>'processing' then raise exception 'Esito incerto: nessun nuovo effetto autorizzato' using errcode='PT409';end if;
 if p_result is null or coalesce(jsonb_typeof(p_result),'')<>'object' or length(coalesce(p_result->>'trascrizione',''))<1 or length(p_result->>'trascrizione')>50000
 or coalesce(jsonb_typeof(p_result->'dati_estratti'),'')<>'object' then raise exception 'Proposta vocale non valida' using errcode='22023';end if;
 dati:=p_result->'dati_estratti';
 -- Reuse the canonical draft table. No client-controlled author, status, approval or entity ID.
 insert into public.rapportini_vocali(id,company_id,order_id,operaio_id,audio_url,audio_duration_sec,trascrizione,dati_estratti,ore_lavorate,lavorazione,materiali_usati,note,stato)
 values(gen_random_uuid(),p_company,r.order_id,auth.uid(),nullif(p_result->>'audio_url',''),(r.manifest->>'duration_sec')::integer,left(p_result->>'trascrizione',50000),dati,
 case when jsonb_typeof(dati->'ore_lavorate')='number' and(dati->>'ore_lavorate')::numeric between 0 and 24 then(dati->>'ore_lavorate')::numeric else null end,
 left(dati->>'lavorazione',10000),case when jsonb_typeof(dati->'materiali')='array'then dati->'materiali'else'[]'::jsonb end,left(dati->>'note',10000),'bozza')returning id into entity;
 v_result:=jsonb_build_object('trascrizione',p_result->>'trascrizione','dati_estratti',dati,'rapportino_id',entity,'operation_id',p_operation,
 'safety_alert_status',case when coalesce((dati->'sicurezza_alert'->>'rilevato')::boolean,false) then 'failed' else 'not_detected' end);
 update private.campo_voce_ricevute set stato='completed',result=v_result,updated_at=clock_timestamp()
 where company_id=p_company and user_id=auth.uid() and operation_id=p_operation;
 return v_result;
end$$;
revoke all on function private.campo_voce_concludi(uuid,uuid,uuid,jsonb) from public,anon;
grant execute on function private.campo_voce_concludi(uuid,uuid,uuid,jsonb) to authenticated;
create or replace function public.campo_voce_concludi(p_company uuid,p_operation uuid,p_claim uuid,p_result jsonb)
returns jsonb language sql security invoker set search_path='' return private.campo_voce_concludi(p_company,p_operation,p_claim,p_result);
revoke all on function public.campo_voce_concludi(uuid,uuid,uuid,jsonb) from public,anon;
grant execute on function public.campo_voce_concludi(uuid,uuid,uuid,jsonb) to authenticated;

-- Only the trusted edge can attest the actual alert RPC outcome. This never approves the draft.
create or replace function public.campo_voce_avviso_stato(p_company uuid,p_user uuid,p_operation uuid,p_claim uuid,p_stato text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
 if p_stato is null or p_stato not in('not_detected','registered','failed') then raise exception 'Esito avviso non valido' using errcode='22023';end if;
 update private.campo_voce_ricevute r set result=jsonb_set(r.result,'{safety_alert_status}',to_jsonb(p_stato)),updated_at=clock_timestamp()
 where r.company_id=p_company and r.user_id=p_user and r.operation_id=p_operation and r.claim_token=p_claim and r.stato='completed' returning r.result into result;
 if result is null then raise exception 'Ricevuta avviso non disponibile' using errcode='42501';end if;
 return result;
end$$;
revoke all on function public.campo_voce_avviso_stato(uuid,uuid,uuid,uuid,text) from public,anon,authenticated;
grant usage on schema private to service_role;
grant select,update on private.campo_voce_ricevute to service_role;
grant execute on function public.campo_voce_avviso_stato(uuid,uuid,uuid,uuid,text) to service_role;

-- Rotate/reclaim a preparation lease only before any provider started. Processing is never blindly reclaimed.
create or replace function private.campo_voce_provider_avvia(p_company uuid,p_operation uuid,p_claim uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare r private.campo_voce_ricevute;
begin
 select * into r from private.campo_voce_ricevute where company_id=p_company and user_id=auth.uid() and operation_id=p_operation for update;
 if not found then raise exception 'Ricevuta non disponibile' using errcode='42501';end if;
 perform private.campo_os_verifica(p_company,r.order_id,r.giorno,null,true,false);
 if r.stato<>'prepared' or r.claim_token is distinct from p_claim then return false;end if;
 update private.campo_voce_ricevute set stato='processing',updated_at=clock_timestamp() where company_id=p_company and user_id=auth.uid() and operation_id=p_operation;
 return true;
end$$;
revoke all on function private.campo_voce_provider_avvia(uuid,uuid,uuid) from public,anon;
grant execute on function private.campo_voce_provider_avvia(uuid,uuid,uuid) to authenticated;
create or replace function public.campo_voce_provider_avvia(p_company uuid,p_operation uuid,p_claim uuid)
returns boolean language sql security invoker set search_path='' return private.campo_voce_provider_avvia(p_company,p_operation,p_claim);
revoke all on function public.campo_voce_provider_avvia(uuid,uuid,uuid) from public,anon;
grant execute on function public.campo_voce_provider_avvia(uuid,uuid,uuid) to authenticated;
