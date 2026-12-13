-- LOCAL CANDIDATE. Receipt acknowledges persistence of an unapproved proposal, never a provider charge or approval.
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
 if r.stato<>'processing' then raise exception 'Esito incerto: nessun nuovo effetto autorizzato' using errcode='40001';end if;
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
