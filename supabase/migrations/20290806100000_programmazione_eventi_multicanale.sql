-- SOLO LOCALE: matrice eventi sulle notifiche native, senza duplicarle.
-- Nessun trigger di invio, nessun cron o provider creato. Regole vuote e
-- simulazione di default; i task conservano il proprio motore e preferenze.
alter table public.company_governance_settings add column if not exists programmazione_eventi_email_owner uuid references public.profiles(id);
alter table public.notifications add column if not exists programmazione_evento jsonb;
create index if not exists programmazione_eventi_da_preparare on public.notifications(company_id,created_at)
 where programmazione_evento is not null and programmazione_dedup is null;

create or replace function private.programmazione_eventi_default()
returns jsonb language sql immutable set search_path=''as $$
 select '{"modalita":"simulazione","canali":[],"email_connessione":null,"whatsapp_numero":null,"regole":{"pubblicazione":[],"modifica":[],"rimozione":[],"incarichi":[]}}'::jsonb;
$$;
revoke all on function private.programmazione_eventi_default()from public,anon,authenticated;

-- La validazione dei ruoli e dei promemoria rimane quella collaudata in05.
do $m$declare d text;begin
 if to_regprocedure('private.programmazione_valida_config_base(uuid,jsonb,jsonb)')is null then
  d:=pg_get_functiondef('private.programmazione_valida_config(uuid,jsonb,jsonb)'::regprocedure);
  d:=replace(d,'private.programmazione_valida_config(', 'private.programmazione_valida_config_base(');execute d;
 end if;
end $m$;
revoke all on function private.programmazione_valida_config_base(uuid,jsonb,jsonb)from public,anon,authenticated;
create or replace function private.programmazione_valida_config(p_company uuid,p_nuova jsonb,p_vecchia jsonb)
returns void language plpgsql stable security definer set search_path=''as $$
declare e jsonb;r record;c text;
begin
 perform private.programmazione_valida_config_base(p_company,p_nuova-'eventi',p_vecchia-'eventi');
 e:=coalesce(p_nuova->'eventi',private.programmazione_eventi_default());
 if jsonb_typeof(e)is distinct from'object'or(e-array['modalita','canali','email_connessione','whatsapp_numero','regole'])<>'{}'::jsonb
 or coalesce(e->>'modalita','')not in('simulazione','automatico')or jsonb_typeof(e->'canali')is distinct from'array'or jsonb_array_length(e->'canali')>3
 or(jsonb_typeof(e->'email_connessione')not in('null','string'))or(jsonb_typeof(e->'whatsapp_numero')not in('null','string'))
 or jsonb_typeof(e->'regole')is distinct from'object'or((e->'regole')-array['pubblicazione','modifica','rimozione','incarichi'])<>'{}'::jsonb
 then raise exception 'Regole evento non valide.'using errcode='22023';end if;
 foreach c in array array['pubblicazione','modifica','rimozione','incarichi']loop
  if jsonb_typeof(e->'regole'->c)is distinct from'array'or jsonb_array_length(e->'regole'->c)>3 then raise exception 'Canali evento non validi.'using errcode='22023';end if;
 end loop;
 for c in select jsonb_array_elements_text(e->'canali')loop
  if c not in('push','email','whatsapp')then raise exception 'Canale evento non supportato.'using errcode='22023';end if;
 end loop;
 for r in select key,value from jsonb_each(e->'regole')loop
  for c in select jsonb_array_elements_text(r.value)loop
   if c not in('push','email','whatsapp')or not(e->'canali'?c)then raise exception 'Abilita il canale nella configurazione eventi.'using errcode='22023';end if;
   if e->>'modalita'='automatico'then
    if not exists(select 1 from jsonb_array_elements(private.programmazione_connettori(p_company))a where a->>'id'=c and(a->>'disponibile')::boolean)then raise exception 'Il canale % non è disponibile.',c using errcode='22023';end if;
    if c='email'and not exists(select 1 from public.email_oauth_connections x where x.company_id=p_company and x.id::text=e->>'email_connessione'and x.status='active'and x.user_id=auth.uid())then raise exception 'Scegli una tua casella personale collegata.'using errcode='22023';end if;
    if c='whatsapp'and not exists(select 1 from public.ai_whatsapp_numbers x where x.company_id=p_company and x.id::text=e->>'whatsapp_numero'and x.purpose='bot_operativo'and x.deleted_at is null and x.stato in('connected','attivo','connesso','active'))then raise exception 'Scegli un numero operativo collegato.'using errcode='22023';end if;
   end if;
  end loop;
 end loop;
end $$;
revoke all on function private.programmazione_valida_config(uuid,jsonb,jsonb)from public,anon,authenticated;

-- Consenso personale eventi catturato nello stesso trigger amministrativo.
do $m$declare d text;begin
 d:=pg_get_functiondef('private.programmazione_config_guardia()'::regprocedure);
 if position('programmazione_eventi_email_owner'in d)=0 then
  d:=replace(d,$txt$if tg_op='UPDATE'and new.programmazione_email_owner is distinct from old.programmazione_email_owner$txt$, $txt$if tg_op='UPDATE'and new.programmazione_eventi_email_owner is distinct from old.programmazione_eventi_email_owner and auth.uid()is not null then raise exception 'Consenso eventi gestito dal server.'using errcode='42501';end if;
 if tg_op='UPDATE'and new.programmazione_email_owner is distinct from old.programmazione_email_owner$txt$);
  d:=replace(d,'if coalesce(new.programmazione->>', $txt$if new.programmazione->'eventi'->>'modalita'='automatico'and exists(select 1 from jsonb_each(new.programmazione->'eventi'->'regole')r where r.value?'email')then new.programmazione_eventi_email_owner:=auth.uid();end if;
 if coalesce(new.programmazione->>$txt$);execute d;
 end if;
end $m$;

-- Estende il readmodel senza cambiare la firma pubblica né le altre preferenze.
do $m$declare d text;begin
 d:=pg_get_functiondef('public.programmazione_impostazioni(uuid)'::regprocedure);
 if position($txt$'eventi',$txt$in d)=0 then
  if position($txt$'preferenze',jsonb_build_object$txt$in d)=0 then raise exception 'Readmodel impostazioni non riconosciuto';end if;
  d:=replace(d,$txt$'preferenze',jsonb_build_object$txt$,$txt$'eventi',coalesce(cfg->'eventi',private.programmazione_eventi_default()),'preferenze',jsonb_build_object$txt$);execute d;
 end if;
end $m$;

-- I vecchi client che non inviano eventi conservano la matrice già salvata.
do $m$declare d text;begin
 d:=pg_get_functiondef('public.programmazione_impostazioni_salva(uuid,jsonb,integer)'::regprocedure);
 if position($txt$p_impostazioni?'eventi'$txt$in d)=0 then
  if position($txt$cfg:=(p_impostazioni-'versione')$txt$in d)=0 then raise exception 'Salvataggio impostazioni non riconosciuto';end if;
  d:=replace(d,$txt$cfg:=(p_impostazioni-'versione')$txt$, $txt$if not(p_impostazioni?'eventi')and vecchia?'eventi'then p_impostazioni:=p_impostazioni||jsonb_build_object('eventi',vecchia->'eventi');end if;cfg:=(p_impostazioni-'versione')$txt$);execute d;
 end if;
end $m$;

create or replace function private.programmazione_evento_istantanea(p_company uuid,p_user uuid,p_evento jsonb)
returns text language sql stable security definer set search_path=''as $$
 select case when p_evento->>'evento'='incarichi'then md5(jsonb_build_array(
  coalesce((select jsonb_agg(to_jsonb(i)order by i.id)from public.programmazione_incarichi_cantiere i where i.company_id=p_company and p_evento->'cantieri'?i.order_id::text),'[]'::jsonb),
  coalesce((select jsonb_agg(jsonb_build_array(t.id,t.responsabile_hr_profilo_id,t.is_active,sc.hr_profilo_id)order by t.id,sc.hr_profilo_id)from public.external_teams t left join public.squadre_componenti sc on sc.squadra_id=t.id and sc.company_id=p_company where t.company_id=p_company and exists(select 1 from public.programmazione_incarichi_cantiere i where i.company_id=p_company and i.squadra_id=t.id and p_evento->'cantieri'?i.order_id::text)),'[]'::jsonb),
  coalesce((select jsonb_agg(jsonb_build_array(h.id,h.user_id,h.attivo)order by h.id)from public.hr_profili h where h.company_id=p_company and(h.user_id=p_user or exists(select 1 from public.programmazione_incarichi_cantiere i where i.company_id=p_company and p_evento->'cantieri'?i.order_id::text and(i.hr_profilo_id=h.id or exists(select 1 from public.external_teams t where t.id=i.squadra_id and t.company_id=p_company and(t.responsabile_hr_profilo_id=h.id or exists(select 1 from public.squadre_componenti sc where sc.squadra_id=t.id and sc.company_id=p_company and sc.hr_profilo_id=h.id))))))),'[]'::jsonb))::text)
 else(select md5(coalesce(jsonb_agg(jsonb_build_array(i.id,to_jsonb(i),pp.hr_profilo_id)order by i.id,pp.hr_profilo_id)::text,'[]'))from public.programmazione_interventi i left join public.programmazione_persone pp on pp.intervento_id=i.id and pp.company_id=p_company where i.giornata_id::text=p_evento->>'giornata_id'and i.company_id=p_company)end;
$$;
revoke all on function private.programmazione_evento_istantanea(uuid,uuid,jsonb)from public,anon,authenticated;
create or replace function private.programmazione_evento_marca(p_company uuid,p_user uuid,p_evento jsonb)
returns jsonb language sql stable security definer set search_path=''as $$
 select p_evento||jsonb_build_object('firma',private.programmazione_evento_istantanea(p_company,p_user,p_evento),'config_versione',(select g.programmazione->'versione'from public.company_governance_settings g where g.company_id=p_company));
$$;
revoke all on function private.programmazione_evento_marca(uuid,uuid,jsonb)from public,anon,authenticated;
create or replace function private.programmazione_evento_incarichi(p_company uuid,p_user uuid,p_changes jsonb,p_operazione text,p_sostitutiva uuid)
returns jsonb language sql stable security definer set search_path=''as $$
 select private.programmazione_evento_marca(p_company,p_user,jsonb_build_object('evento','incarichi','operazione',p_operazione,'cantieri',coalesce(jsonb_agg(distinct c->>'cantiere_id'),'[]'::jsonb)))
 from jsonb_array_elements(p_changes)c where exists(select 1 from public.hr_profili h where h.company_id=p_company and h.user_id=p_user and(h.id::text=c->>'hr_profilo_id'or(p_operazione='sostituisci'and h.id=p_sostitutiva)or exists(select 1 from public.external_teams t where t.company_id=p_company and t.id::text=c->>'squadra_id'and(t.responsabile_hr_profilo_id=h.id or exists(select 1 from public.squadre_componenti sc where sc.squadra_id=t.id and sc.company_id=p_company and sc.hr_profilo_id=h.id)))));
$$;
revoke all on function private.programmazione_evento_incarichi(uuid,uuid,jsonb,text,uuid)from public,anon,authenticated;

-- Firma della fonte, non del titolo della notifica. Per gli incarichi include
-- registro, composizione squadre e HR: una revoca o cambio squadra invalida
-- la consegna precedente. Le rimozioni sono avvisi, non concedono accessi.
create or replace function private.programmazione_evento_firma(p_company uuid,p_user uuid,p_evento jsonb)
returns text language plpgsql stable security definer set search_path=''as $$
declare g public.programmazione_giornate;s text;
begin
 if p_evento->>'evento'not in('pubblicazione','modifica','rimozione','incarichi')or not public.account_della_azienda(p_user,p_company)
 or not exists(select 1 from public.profiles p where p.id=p_user and not coalesce(p.is_blocked,true))
 or not exists(select 1 from public.hr_profili h where h.company_id=p_company and h.user_id=p_user and coalesce(h.attivo,true))then return null;end if;
 if p_evento->>'evento'='incarichi'then
  if jsonb_typeof(p_evento->'cantieri')is distinct from'array'or jsonb_array_length(p_evento->'cantieri')not between 1 and 200 then return null;end if;
  if exists(select 1 from jsonb_array_elements_text(p_evento->'cantieri')x where not exists(select 1 from public.orders o where o.id::text=x and o.company_id=p_company and o.deleted_at is null and private.programmazione_scope_cantiere(p_company,o.id,p_user)and(p_evento->>'operazione'='rimuovi'or private.programmazione_intervento_operativo(o.id,p_company))))then return null;end if;
  s:=private.programmazione_evento_istantanea(p_company,p_user,p_evento);return case when s=p_evento->>'firma'then s else null end;
 end if;
 select*into g from public.programmazione_giornate where company_id=p_company and id::text=p_evento->>'giornata_id';
 if g.id is null or g.stato<>'pubblicata'or coalesce(g.modificata_dopo,false)or g.versione::text is distinct from p_evento->>'versione'or g.giorno::text is distinct from p_evento->>'giorno'then return null;end if;
 if exists(select 1 from public.programmazione_interventi i where i.giornata_id=g.id and exists(select 1 from public.programmazione_persone pp join public.hr_profili hp on hp.id=pp.hr_profilo_id and hp.company_id=p_company and hp.user_id=p_user where pp.intervento_id=i.id and pp.company_id=p_company)and(not private.programmazione_scope_fonte(p_company,to_jsonb(i),p_user)or not private.programmazione_intervento_operativo(i.order_id,p_company)or(i.order_id is not null and not private.programmazione_scope_cantiere(p_company,i.order_id,p_user))))then return null;end if;
 if(p_evento->>'evento'='rimozione')is not distinct from exists(select 1 from public.programmazione_interventi i join public.programmazione_persone pp on pp.intervento_id=i.id and pp.company_id=p_company join public.hr_profili h on h.id=pp.hr_profilo_id and h.company_id=p_company where i.giornata_id=g.id and h.user_id=p_user)then return null;end if;
 s:=private.programmazione_evento_istantanea(p_company,p_user,p_evento);return case when s=p_evento->>'firma'then s else null end;
end $$;
revoke all on function private.programmazione_evento_firma(uuid,uuid,jsonb)from public,anon,authenticated;

-- La colonna sorgente non è un comando che il client possa costruire.
-- Le funzioni applicative SECURITY DEFINER scrivono con il proprietario DB;
-- il ruolo corrente di una query diretta resta authenticated/anon.
create or replace function private.programmazione_evento_guardia()
returns trigger language plpgsql set search_path=''as $$begin
 if current_user not in('authenticated','anon')then return case when tg_op='DELETE'then old else new end;end if;
 if tg_op='DELETE'then
  if old.programmazione_evento is not null then raise exception 'L’avviso conserva la fonte: puoi archiviarlo, non cancellarlo.'using errcode='42501';end if;return old;
 end if;
 if new.programmazione_evento is not null or(tg_op='UPDATE'and old.programmazione_evento is not null)then
  if tg_op='INSERT'or new.programmazione_evento is distinct from old.programmazione_evento or new.company_id is distinct from old.company_id
   or new.user_id is distinct from old.user_id or new.type is distinct from old.type or new.title is distinct from old.title or new.body is distinct from old.body
   or new.entity_id is distinct from old.entity_id or new.entity_type is distinct from old.entity_type or new.action_url is distinct from old.action_url or new.created_at is distinct from old.created_at
  then raise exception 'Fonte e contenuto evento gestiti dal server.'using errcode='42501';end if;
 end if;return new;
end $$;
revoke all on function private.programmazione_evento_guardia()from public,anon,authenticated;
drop trigger if exists programmazione_evento_guardia on public.notifications;
create trigger programmazione_evento_guardia before insert or update or delete on public.notifications for each row execute function private.programmazione_evento_guardia();

-- Tag strutturati aggiunti ai medesimi INSERT nativi, nessun secondo avviso.
-- Unica operazione self-only, senza actor/payload di notifica arbitrari.
create or replace function private.programmazione_pubblica_verificata(p_company_id uuid,p_giorno date,p_versione integer)
returns jsonb language plpgsql volatile security definer set search_path=''as $$
declare g public.programmazione_giornate;src regprocedure;chiamata text;risultato jsonb;
begin
 perform private.programmazione_incarichi_autorizza(p_company_id,true);
 if public.has_permission_for_company(auth.uid(),'can_view_operai',p_company_id)is not true or p_giorno is null or p_versione is null then raise exception 'Pubblicazione non autorizzata o versione mancante.'using errcode='42501';end if;
 select*into g from public.programmazione_giornate x where x.company_id=p_company_id and x.giorno=p_giorno;
 if g.id is null then raise exception 'Prima salva la giornata.'using errcode='P0002';end if;
 if exists(select 1 from public.programmazione_interventi i left join public.orders o on o.id=i.order_id and o.company_id=p_company_id
 where i.giornata_id=g.id and(i.company_id<>p_company_id or(i.order_id is not null and(o.id is null or not public.can_see_order(o.id,o.assigned_to,o.destination_warehouse_id)or not private.programmazione_scope_cantiere(p_company_id,o.id)or not private.programmazione_scope_cantiere(p_company_id,o.id,auth.uid(),'edit')))
 or not public.commercial_ancestor_access(p_company_id,to_jsonb(i),'view')or not public.commercial_ancestor_access(p_company_id,to_jsonb(i),'edit')))then raise exception 'Fonte della giornata non accessibile.'using errcode='42501';end if;
 if exists(select 1 from public.programmazione_persone pp join public.programmazione_interventi i on i.id=pp.intervento_id left join public.hr_profili h on h.id=pp.hr_profilo_id and h.company_id=p_company_id
 where i.giornata_id=g.id and(pp.company_id<>p_company_id or h.id is null or not public.commercial_ancestor_access(p_company_id,to_jsonb(h),'view')))then raise exception 'Personale della giornata non accessibile.'using errcode='42501';end if;
 src:=private.programmazione_sorgente_nativa('public.programmazione_pubblica(uuid,date,integer)');
 select format('%I.%I',n.nspname,p.proname)into chiamata from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.oid=src;
 execute 'select '||chiamata||'($1,$2,$3)'into risultato using p_company_id,p_giorno,p_versione;return risultato;
end $$;
revoke all on function private.programmazione_pubblica_verificata(uuid,date,integer)from public,anon;
grant execute on function private.programmazione_pubblica_verificata(uuid,date,integer)to authenticated;

do $m$declare d text;before text;sig regprocedure;sigs regprocedure[];base regprocedure;rls regprocedure;rls_nome text;begin
 sig:=to_regprocedure('public.programmazione_pubblica(uuid,date,integer)');
 if sig is null then raise exception 'Manca il flusso nativo di pubblicazione';end if;
 base:=private.programmazione_sorgente_nativa('public.programmazione_pubblica(uuid,date,integer)');sigs:=array[base];
 if base<>sig then
  select to_regprocedure(format('%I.%I(%s)',n.nspname,replace(p.proname,'commercial_raw_rpc_','commercial_rls_rpc_'),oidvectortypes(p.proargtypes)))into rls from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.oid=base;
  if rls is null then raise exception 'Manca il ramo RLS di pubblicazione';end if;sigs:=array_append(sigs,rls);
 end if;
 foreach sig in array sigs loop
 if sig=rls then continue;end if;
 d:=pg_get_functiondef(sig);before:=d;
 if position('private.programmazione_incarichi_autorizza'in d)=0 then
  if position($txt$if not public.has_permission_for_company(auth.uid(), 'can_edit_orders', p_company_id) then$txt$in d)=0 then raise exception 'Autorizzazione pubblicazione non riconosciuta';end if;
  d:=replace(d,$txt$if not public.has_permission_for_company(auth.uid(), 'can_edit_orders', p_company_id) then$txt$,$txt$perform private.programmazione_incarichi_autorizza(p_company_id,true);
  if not public.has_permission_for_company(auth.uid(), 'can_edit_orders', p_company_id) then$txt$);
  d:=replace(d,'v_quando := case', $txt$if exists(select 1 from public.programmazione_interventi i left join public.orders o on o.id=i.order_id and o.company_id=p_company_id where i.giornata_id=v_g.id and i.order_id is not null and(o.id is null or not coalesce(public.can_see_order(o.id,o.assigned_to,o.destination_warehouse_id)and private.programmazione_scope_cantiere(o.company_id,o.id)and private.programmazione_scope_cantiere(o.company_id,o.id,auth.uid(),'edit'),false)))then raise exception 'Non puoi pubblicare uno dei cantieri della giornata.'using errcode='42501';end if;
  v_quando := case$txt$);
 end if;
 if position('programmazione_evento'in d)=0 then
  d:=replace(d,$dest$where i.giornata_id = v_g.id and i.order_id is not null
     order by$dest$,$dest$where i.giornata_id = v_g.id and i.order_id is not null and private.programmazione_scope_cantiere(p_company_id,i.order_id,h.user_id)and private.programmazione_scope_fonte(p_company_id,to_jsonb(i),h.user_id)
     order by$dest$);
  d:=replace(d,$dest$where i.giornata_id = v_g.id
       group by h.id, h.user_id$dest$,$dest$where i.giornata_id = v_g.id and private.programmazione_scope_fonte(p_company_id,to_jsonb(i),h.user_id)and(i.order_id is null or private.programmazione_scope_cantiere(p_company_id,i.order_id,h.user_id)) -- programmazione_destinatario_scope
       group by h.id, h.user_id$dest$);
  if position('programmazione_destinatario_scope'in d)=0 then raise exception 'Sorgente destinatari pubblicazione non riconosciuta';end if;
  d:=replace(d,'entity_id, action_url)','entity_id, action_url, programmazione_evento)');
  d:=replace(d,$txt$v_g.id, '/campo?programma=' || p_giorno
    from jsonb_to_recordset$txt$, $txt$v_g.id, '/campo?programma=' || p_giorno, private.programmazione_evento_marca(p_company_id,x.user_id,jsonb_build_object('evento',case when a.firma is null then 'pubblicazione'else 'modifica'end,'giornata_id',v_g.id,'giorno',p_giorno,'versione',v_g.versione))
    from jsonb_to_recordset$txt$);
  d:=replace(d,$txt$v_g.id, '/campo?programma=' || p_giorno
    from public.programmazione_avvisi$txt$, $txt$v_g.id, '/campo?programma=' || p_giorno, private.programmazione_evento_marca(p_company_id,h.user_id,jsonb_build_object('evento','rimozione','giornata_id',v_g.id,'giorno',p_giorno,'versione',v_g.versione))
    from public.programmazione_avvisi$txt$);
  if d=before or position($txt$'evento','rimozione'$txt$in d)=0 or position($txt$'pubblicazione'else 'modifica'$txt$in d)=0 then raise exception 'Sorgente pubblicazione non riconosciuta';end if;execute d;
 end if;
 end loop;
 if rls is not null then
  select format('%I.%I',n.nspname,p.proname)into rls_nome from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.oid=rls;
  execute format($call$create or replace function %s(p_company_id uuid,p_giorno date,p_versione integer)returns jsonb language sql volatile security invoker set search_path=''as $body$select private.programmazione_pubblica_verificata($1,$2,$3)$body$$call$,rls_nome);
 end if;
 sig:='public.programmazione_incarichi_operazione(uuid,text,uuid[],uuid[],uuid[],text,date,date,boolean,boolean,text,text,uuid,boolean)'::regprocedure;
 d:=pg_get_functiondef(sig);before:=d;
 if position('programmazione_evento'in d)=0 then
  d:=replace(d,'entity_id,action_url)','entity_id,action_url,programmazione_evento)');
  d:=replace(d,$txt$'programmazione',gen_random_uuid(),'/campo/lavori'$txt$, $txt$'programmazione',gen_random_uuid(),'/campo?cantieri=assegnati',private.programmazione_evento_incarichi(p_company_id,h.user_id,v_changes,p_operazione,p_persona_sostitutiva)$txt$);
  if d=before or position('private.programmazione_evento_incarichi'in d)=0 then raise exception 'Sorgente incarichi non riconosciuta';end if;execute d;
 end if;
end $m$;

create or replace function private.programmazione_eventi_canali(p_company uuid,p_user uuid,p_evento text)
returns text[]language sql stable security definer set search_path=''as $$
 select coalesce(array_agg(distinct c order by c),'{}')from public.company_governance_settings g cross join lateral jsonb_array_elements_text(g.programmazione->'eventi'->'regole'->p_evento)c
 where g.company_id=p_company and c in('push','email','whatsapp')and g.programmazione->'eventi'->'canali'?c
 and c=any(coalesce((select p.programmazione_canali from public.notifiche_preferenze p where p.company_id=p_company and p.utente_id=p_user),array['in_app']));
$$;
revoke all on function private.programmazione_eventi_canali(uuid,uuid,text)from public,anon,authenticated;

create or replace function public.programmazione_eventi_prepara(p_company_id uuid,p_adesso timestamptz default now(),p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path=''as $$
declare n public.notifications;cfg jsonb;canali text[];c text;firma text;lista jsonb:='[]';consegne jsonb;accodati integer:=0;
begin
 if p_company_id is null or p_adesso is null or p_dry_run is null then raise exception 'Parametri evento non validi.'using errcode='22023';end if;
 select programmazione into cfg from public.company_governance_settings where company_id=p_company_id;
 if not p_dry_run and cfg->'eventi'->>'modalita'is distinct from'automatico'then return jsonb_build_object('dry_run',false,'accodati',0,'messaggi',lista);end if;
 for n in select x.*from public.notifications x where x.company_id=p_company_id and x.type='programmazione'and x.programmazione_evento is not null and x.programmazione_dedup is null
 and x.created_at<=p_adesso and x.created_at>p_adesso-interval'48 hours'
 and coalesce((x.programmazione_evento->>'giorno')::date>=(p_adesso at time zone'Europe/Rome')::date,true)
 and x.programmazione_evento->'config_versione'=cfg->'versione'
 and cardinality(private.programmazione_eventi_canali(p_company_id,x.user_id,x.programmazione_evento->>'evento'))>0
 and private.programmazione_evento_firma(p_company_id,x.user_id,x.programmazione_evento)is not null
 order by x.created_at,x.id limit 100 for update skip locked loop
  canali:=private.programmazione_eventi_canali(p_company_id,n.user_id,n.programmazione_evento->>'evento');
  if cardinality(canali)=0 or n.programmazione_evento->'config_versione'is distinct from cfg->'versione'then continue;end if;
  firma:=private.programmazione_evento_firma(p_company_id,n.user_id,n.programmazione_evento);if firma is null then continue;end if;
  lista:=lista||jsonb_build_array(jsonb_build_object('id',n.id,'evento',n.programmazione_evento->>'evento','user_id',n.user_id,'canali',canali));
  if p_dry_run then continue;end if;
  consegne:='{}';foreach c in array canali loop consegne:=consegne||jsonb_build_object(c,jsonb_build_object('stato','pending','tentativi',0));end loop;
  update public.notifications set programmazione_dedup='evento:'||n.id,programmazione_meta=jsonb_build_object('versione',cfg->'versione','evento',n.programmazione_evento->>'evento','fonte_firma',firma),programmazione_consegne=consegne,programmazione_visibile=true where id=n.id;
  accodati:=accodati+1;
 end loop;
 if accodati>0 then insert into public.central_audit_log(company_id,table_name,operation,after_data,notes)values(p_company_id,'notifications','RPC',jsonb_build_object('eventi_accodati',accodati),'Canali aggiunti ad avvisi nativi di programmazione');end if;
 return jsonb_build_object('dry_run',p_dry_run,'accodati',accodati,'messaggi',lista);
end $$;
revoke all on function public.programmazione_eventi_prepara(uuid,timestamptz,boolean)from public,anon,authenticated;
grant execute on function public.programmazione_eventi_prepara(uuid,timestamptz,boolean)to service_role;
create or replace function public.programmazione_eventi_simula(p_company_id uuid,p_adesso timestamptz default now())
returns jsonb language plpgsql security definer set search_path=''as $$begin
 perform private.programmazione_incarichi_autorizza(p_company_id,true);
 if not coalesce(public.e_amministratore_di(p_company_id),false)then raise exception 'Solo un amministratore simula gli avvisi.'using errcode='42501';end if;
 return public.programmazione_eventi_prepara(p_company_id,p_adesso,true);
end $$;
revoke all on function public.programmazione_eventi_simula(uuid,timestamptz)from public,anon;
grant execute on function public.programmazione_eventi_simula(uuid,timestamptz)to authenticated;

-- Un'unica coda/claim per reminder ed eventi, con verifica fonte prima dei
-- connettori. Una riga già inviata/incerta non viene ritentata.
create or replace function private.programmazione_evento_consegnabile(p_n public.notifications,p_cfg jsonb,p_canale text,p_adesso timestamptz)
returns boolean language sql stable security definer set search_path=''as $$
 select coalesce(p_cfg->'eventi'->>'modalita'='automatico'and p_cfg->'versione'=p_n.programmazione_meta->'versione'
 and p_n.created_at<=p_adesso and p_n.created_at>p_adesso-interval'48 hours'
 and coalesce((p_n.programmazione_evento->>'giorno')::date>=(p_adesso at time zone'Europe/Rome')::date,true)
 and p_canale=any(private.programmazione_eventi_canali(p_n.company_id,p_n.user_id,p_n.programmazione_meta->>'evento'))
 and p_n.programmazione_meta->>'fonte_firma'=private.programmazione_evento_firma(p_n.company_id,p_n.user_id,p_n.programmazione_evento),false);
$$;
revoke all on function private.programmazione_evento_consegnabile(public.notifications,jsonb,text,timestamptz)from public,anon,authenticated;
do $m$declare d text;old text;begin
 d:=pg_get_functiondef('public.programmazione_promemoria_prendi(uuid,integer,boolean,timestamptz)'::regprocedure);
 if position('private.programmazione_evento_consegnabile'in d)=0 then
  old:=$old$if coalesce((cfg->'promemoria'->>'attivo')::boolean,false)is not true or cfg->'versione'is distinct from n.programmazione_meta->'versione'
    or not(c=any(private.programmazione_canali_effettivi(p_company_id,n.user_id)))
    or(n.programmazione_meta->>'giorno')::date is distinct from((p_adesso at time zone'Europe/Rome')::date+case when n.programmazione_meta->>'tipo'='domani'then 1 else 0 end)
    or n.programmazione_meta->>'fonti_firma'is distinct from private.programmazione_promemoria_firma(p_company_id,n.user_id,(n.programmazione_meta->>'giorno')::date,n.programmazione_meta->>'tipo')$old$;
  if position(old in d)=0 then raise exception 'Claim promemoria non riconosciuto';end if;
  d:=replace(d,old,'if (case when n.programmazione_evento is not null then not private.programmazione_evento_consegnabile(n,cfg,c,p_adesso) else ('||substring(old from 4)||')end)');
  d:=replace(d,$txt$cfg->'promemoria'->>'email_connessione'$txt$, $txt$cfg->(case when n.programmazione_evento is not null then 'eventi'else 'promemoria'end)->>'email_connessione'$txt$);
  d:=replace(d,$txt$cfg->'promemoria'->>'whatsapp_numero'$txt$, $txt$cfg->(case when n.programmazione_evento is not null then 'eventi'else 'promemoria'end)->>'whatsapp_numero'$txt$);
  d:=replace(d,'g.programmazione_email_owner from', $txt$(case when n.programmazione_evento is not null then g.programmazione_eventi_email_owner else g.programmazione_email_owner end)from$txt$);execute d;
 end if;
end $m$;

-- L'azienda può automatizzare gli eventi lasciando i promemoria in
-- simulazione: il giro comune NON deve convertirli in invii automatici.
do $m$declare d text;begin
 d:=pg_get_functiondef('public.programmazione_promemoria_tick(uuid,timestamptz,boolean)'::regprocedure);
 if position('p_dry_run or'in d)=0 then
  if position('dovuto:=coalesce('in d)=0 then raise exception 'Pianificatore promemoria non riconosciuto';end if;
  d:=replace(d,'dovuto:=coalesce(', $txt$dovuto:=(p_dry_run or p->>'modalita'='automatico')and coalesce($txt$);execute d;
 end if;
 d:=pg_get_functiondef('public.programmazione_promemoria_prendi(uuid,integer,boolean,timestamptz)'::regprocedure);
 if position($txt$cfg->'promemoria'->>'modalita'$txt$in d)=0 then
  d:=replace(d,$txt$coalesce((cfg->'promemoria'->>'attivo')::boolean,false)is not true$txt$, $txt$(coalesce((cfg->'promemoria'->>'attivo')::boolean,false)is not true or cfg->'promemoria'->>'modalita'is distinct from'automatico')$txt$);execute d;
 end if;
end $m$;

create or replace function public.programmazione_promemoria_aziende(p_company_id uuid default null,p_limit integer default 20)
returns table(company_id uuid)language plpgsql security definer set search_path=''as $$begin
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'Limite non valido.'using errcode='22023';end if;
 return query select g.company_id from public.company_governance_settings g where(p_company_id is null or g.company_id=p_company_id)and(
 (coalesce((g.programmazione->'promemoria'->>'attivo')::boolean,false)and g.programmazione->'promemoria'->>'modalita'='automatico'
 and(now()at time zone'Europe/Rome')::time>=(g.programmazione->'promemoria'->>'ora')::time
 and extract(isodow from now()at time zone'Europe/Rome')::int in(select x::int from jsonb_array_elements_text(g.programmazione->'promemoria'->'giorni')x))
 or(g.programmazione->'eventi'->>'modalita'='automatico'and exists(select 1 from public.notifications n where n.company_id=g.company_id and n.programmazione_evento is not null and n.created_at>now()-interval'48 hours'and((n.programmazione_dedup is null and cardinality(private.programmazione_eventi_canali(g.company_id,n.user_id,n.programmazione_evento->>'evento'))>0 and n.programmazione_evento->'config_versione'=g.programmazione->'versione')or exists(select 1 from jsonb_each(n.programmazione_consegne)e where e.value->>'stato'in('pending','sending'))))))
 order by g.programmazione_ultimo_tick asc nulls first,g.company_id limit p_limit;
end $$;
revoke all on function public.programmazione_promemoria_aziende(uuid,integer)from public,anon,authenticated;
grant execute on function public.programmazione_promemoria_aziende(uuid,integer)to service_role;
