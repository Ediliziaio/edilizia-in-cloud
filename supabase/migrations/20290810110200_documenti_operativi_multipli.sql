-- Creata con Supabase CLI il 04/12/2026, ordinata dopo le dipendenze operative.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- La data non identifica un documento. Restano ID, numero e ricevuta di invio.
drop index if exists public.rendiconti_giornalieri_un_giorno;
drop index if exists public.ux_campo_rapportini_tipo_giorno;
alter table public.campo_rapportini drop constraint if exists campo_rapportini_user_order_day_key;
alter table public.campo_rapportini drop constraint if exists campo_rapportini_user_id_order_id_data_lavoro_key;
alter table public.rendiconti_giornalieri add column if not exists richiesta_id uuid;
create unique index if not exists rendiconto_richiesta_unica on public.rendiconti_giornalieri(order_id,richiesta_id) where richiesta_id is not null;

-- I core atomici esistenti sono SECURITY DEFINER: scrivono tabelle che il client
-- non può modificare direttamente e calcolano costi riservati. Il vecchio ramo
-- invoker tentava di eseguire helper volutamente privati (42501). Si conservano
-- quei core, aggiungendo il controllo puntuale della risorsa prima di esporli
-- esclusivamente al ruolo authenticated. Nessun grant agli helper dei prezzi.
create or replace function private.rendiconto_accesso_commerciale(p_order uuid,p_action text)
returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce((select auth.uid() is not null
   and public.user_can_access_company(o.company_id)
   and not public.utente_bloccato() and not public.utente_e_cliente_esterno()
   and private.commercial_ancestor_allowed(auth.uid(),o.company_id,to_jsonb(o),'view')
   and private.commercial_ancestor_allowed(auth.uid(),o.company_id,to_jsonb(o),p_action)
   and public.commercial_document_access(o.company_id,'orders',o.id,'view')
   and public.commercial_document_access(o.company_id,'orders',o.id,p_action)
   from public.orders o where o.id=p_order and o.deleted_at is null),false);
$$;
revoke all on function private.rendiconto_accesso_commerciale(uuid,text) from public,anon,authenticated;

do $patch$
declare definition text; revised text; proc record; raw_name text; raw_oid regprocedure; args text; order_expr text; save_suffix text;
begin
 save_suffix:=(regexp_match(pg_get_functiondef('public.rendiconto_giornaliero_salva(jsonb)'::regprocedure),'commercial_(?:guard|raw)_rpc_([0-9]+)'))[1];
 if save_suffix is null then raise exception 'Wrapper di salvataggio non riconosciuto';end if;
 definition:=pg_get_functiondef('private.rendiconto_giornaliero_puo_scrivere(uuid)'::regprocedure);
 if position('rendiconto_accesso_commerciale' in definition)=0 then
   revised:=regexp_replace(definition,'begin',E'begin\n  if private.rendiconto_accesso_commerciale(p_order, ''edit'') is not true then raise exception ''Non puoi modificare i rendiconti di questa commessa'' using errcode=''42501''; end if;', 'i');
   execute revised;
 end if;
 -- Aggiorna il core e la sua copia invoker: la migrazione resta compatibile con
 -- l'installazione in cui è già stato aggiunto il controllo commerciale.
 for proc in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='private' and p.proname in ('commercial_raw_rpc_'||save_suffix,'commercial_rls_rpc_'||save_suffix) loop
   definition:=pg_get_functiondef(proc.oid);
   revised:=regexp_replace(definition,
     E'  select g.numero into v_altro[\\s\\S]*?  end if;\\n', '', '');
   if position('richiesta_id' in revised)=0 then
     revised:=regexp_replace(revised,'  if v_id is not null then',E'  if v_id is null and nullif(p->>''richiesta_id'','''') is not null then\n    perform private.rendiconto_giornaliero_puo_scrivere(v_order);\n    perform pg_advisory_xact_lock(hashtextextended(''rendiconto_giornaliero:'' || v_order::text,0));\n    select id into v_id from public.rendiconti_giornalieri where order_id=v_order and richiesta_id=(p->>''richiesta_id'')::uuid;\n  end if;\n  if v_id is not null then');
     -- regexp_replace senza flag g modifica soltanto il primo IF.
     revised:=regexp_replace(revised,'insert into public.rendiconti_giornalieri \(company_id,','insert into public.rendiconti_giornalieri (richiesta_id, company_id,');
     revised:=replace(revised,'values (v_company, v_order, v_data,','values (nullif(p->>''richiesta_id'','''')::uuid, v_company, v_order, v_data,');
   end if;
   if position('Risolvi il trasporto' in revised)=0 then
     revised:=replace(revised, '    v_da_rap := nullif(v_r->>''da_rapportino_id'', '''')::uuid;', E'    v_da_rap := nullif(v_r->>''da_rapportino_id'', '''')::uuid;\n    -- Risolvi il trasporto dal nome esatto, solo con unità compatibile.\n    if v_r->>''categoria''=''trasporto'' and v_listino is null and v_atar is null and not coalesce((v_r->>''prezzo_a_mano'')::boolean,false) then\n      v_prezzo:=private.voce_materiale_per_nome(v_order,v_r->>''descrizione'',v_data);\n      if v_prezzo->>''appalto_tariffa_id'' is not null then\n        v_prezzo:=private.prezzo_tariffa_committente(v_order,(v_prezzo->>''appalto_tariffa_id'')::uuid,v_data);\n        if private.unita_normale(v_prezzo->>''unita'')=private.unita_normale(v_r->>''unita'') then v_atar:=(v_prezzo->>''appalto_tariffa_id'')::uuid; end if;\n      elsif v_prezzo->>''listino_voce_id'' is not null then\n        v_prezzo:=private.rendiconto_giornaliero_prezzo(v_order,(v_prezzo->>''listino_voce_id'')::uuid,v_data);\n        if private.unita_normale(v_prezzo->>''unita'')=private.unita_normale(v_r->>''unita'') then v_listino:=(v_prezzo->>''tariffa_id'')::uuid; end if;\n      end if;\n    end if;');
   end if;
   execute revised;
 end loop;
 for proc in select p.oid,p.proname,p.pronargs,pg_get_function_identity_arguments(p.oid) identity_args
   from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in (
     'rendiconto_giornaliero_salva','rendiconto_giornaliero_conferma','rendiconto_giornaliero_riapri',
     'rendiconto_giornaliero_annulla','rendiconto_giornaliero_da_rapportino','rendiconti_giornalieri_da_rapportini',
     'rendiconto_giornaliero_del_giorno','rendiconto_giornaliero_copia','rendiconto_giornaliero_riprendi',
     'rendiconto_voci_predefinite','rendiconto_listino_committente','rendiconto_giornaliero_rapportini_dentro')
   and not (p.proname in ('rendiconto_giornaliero_del_giorno','rendiconto_giornaliero_copia') and p.pronargs=3) loop
   definition:=pg_get_functiondef(proc.oid);
   raw_name:=(regexp_match(definition,'commercial_(?:guard|raw)_rpc_([0-9]+)'))[1];
   if raw_name is null then raise exception 'Wrapper operativo inatteso: %',proc.proname;end if;
   raw_name:='commercial_raw_rpc_'||raw_name;
   select p.oid::regprocedure into raw_oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace
     where n.nspname='private' and p.proname=raw_name;
   revised:=pg_get_functiondef(raw_oid);
   if position('rendiconto_giornaliero_puo_scrivere' in revised)=0 and position('rendiconto_accesso_commerciale' in revised)=0 then
     order_expr:=case when proc.proname='rendiconto_giornaliero_rapportini_dentro'
       then '(select order_id from public.rendiconti_giornalieri where id=p_id)' else 'p_order_id' end;
     revised:=regexp_replace(revised,'begin',format('begin if private.rendiconto_accesso_commerciale(%s,''view'') is not true then raise exception ''Rendiconto non accessibile'' using errcode=''42501''; end if;',order_expr),'i');
     execute revised;
   end if;
   if position('rendiconto_giornaliero_puo_scrivere' in revised)=0 and position('rendiconto_accesso_commerciale' in revised)=0 then
     raise exception 'Core senza controllo di accesso: %',raw_name;
   end if;
   execute format('revoke all on function %s from public, anon',raw_oid);
   execute format('grant execute on function %s to authenticated',raw_oid);
   select string_agg('$'||i,',' order by i) into args from generate_series(1,proc.pronargs)i;
   -- L'entry point resta invoker; delega soltanto al core privato già verificato.
   execute substring(definition from 1 for strpos(definition,'AS $function$')-1)
     ||format('AS $body$ begin return private.%I(%s); end $body$;',raw_name,args);
 end loop;
end $patch$;

-- Ripetere lo stesso invio dell'ufficio restituisce la stessa ricevuta; un nuovo
-- ID crea invece un altro rapportino, anche con la medesima data e persona.
do $office$
declare proc record; definition text; office_suffix text;
begin
 if to_regprocedure('public.ufficio_crea_rapportini(uuid,jsonb)') is null then return;end if;
 office_suffix:=(regexp_match(pg_get_functiondef('public.ufficio_crea_rapportini(uuid,jsonb)'::regprocedure),'commercial_(?:guard|raw)_rpc_([0-9]+)'))[1];
 if office_suffix is null then raise exception 'Wrapper dei rapportini non riconosciuto';end if;
 for proc in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='private' and p.proname in ('commercial_raw_rpc_'||office_suffix,'commercial_rls_rpc_'||office_suffix) loop
   definition:=pg_get_functiondef(proc.oid);
   if position('r->>''id''' in definition)=0 then
     definition:=replace(definition,'insert into public.campo_rapportini (company_id,','insert into public.campo_rapportini (id, company_id,');
     definition:=replace(definition,'values (c, p_order_id, v_autore,','values (coalesce(nullif(r->>''id'','''')::uuid, gen_random_uuid()), c, p_order_id, v_autore,');
     definition:=replace(definition,'    begin'||chr(10)||'      insert into public.campo_rapportini',
       E'    if nullif(r->>''id'','''') is not null and exists (select 1 from public.campo_rapportini cr where cr.id=(r->>''id'')::uuid and cr.company_id=c and cr.order_id=p_order_id and cr.ufficio_created_by=auth.uid()) then n:=n+1; continue; end if;\n    begin\n      insert into public.campo_rapportini');
     execute definition;
   end if;
 end loop;
end $office$;

-- Con più documenti per data, le operazioni dall'editor indicano SEMPRE l'ID.
-- Si riusa il core atomico esistente e la sua guardia; il nuovo overload pubblico
-- resta invoker. L'operazione senza ID mantiene il comportamento di raccolta per giorno.
do $targets$
declare suffix text; definition text; revised text; proc record;
begin
 if to_regprocedure('public.rendiconto_giornaliero_del_giorno(uuid,date)') is null then return;end if;
 suffix:=(regexp_match(pg_get_functiondef('public.rendiconto_giornaliero_del_giorno(uuid,date)'::regprocedure),'commercial_(?:guard|raw)_rpc_([0-9]+)'))[1];
 select pg_get_functiondef(p.oid) into definition from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='private' and p.proname='commercial_raw_rpc_'||suffix;
 if definition is null or position('rendiconto_giornaliero_puo_scrivere' in definition)=0 then raise exception 'Core di raccolta inatteso';end if;
 revised:=regexp_replace(definition,'FUNCTION private\.[^(]+\(p_order_id uuid, p_data date\)',
   'FUNCTION private.rendiconto_del_giorno_scelto(p_order_id uuid, p_data date, p_rendiconto_id uuid)');
 revised:=replace(revised,'g.data = p_data and g.stato', 'g.data = p_data and g.id = p_rendiconto_id and g.stato');
 revised:=replace(revised,'  select g.id, g.numero, g.stato, g.descrizione_lavori into v_rg',
   E'  if p_rendiconto_id is null or not exists(select 1 from public.rendiconti_giornalieri g where g.id=p_rendiconto_id and g.order_id=p_order_id and g.data=p_data and g.stato<>''annullato'') then raise exception ''Rendiconto non disponibile per questo giorno'' using errcode=''23514'';end if;\n  select g.id, g.numero, g.stato, g.descrizione_lavori into v_rg');
 if revised=definition or position('g.id = p_rendiconto_id' in revised)=0 then raise exception 'Raccolta per ID non applicata';end if;
 execute revised;
 execute 'revoke all on function private.rendiconto_del_giorno_scelto(uuid,date,uuid)from public,anon';
 execute 'grant execute on function private.rendiconto_del_giorno_scelto(uuid,date,uuid)to authenticated';
 execute 'create or replace function public.rendiconto_giornaliero_del_giorno(p_order_id uuid,p_data date,p_rendiconto_id uuid)returns jsonb language sql security invoker set search_path='''' as $body$select private.rendiconto_del_giorno_scelto(p_order_id,p_data,p_rendiconto_id)$body$';
 execute 'revoke all on function public.rendiconto_giornaliero_del_giorno(uuid,date,uuid)from public,anon';
 execute 'grant execute on function public.rendiconto_giornaliero_del_giorno(uuid,date,uuid)to authenticated';

 if to_regprocedure('public.rendiconto_giornaliero_copia(uuid,date)') is not null then
   suffix:=(regexp_match(pg_get_functiondef('public.rendiconto_giornaliero_copia(uuid,date)'::regprocedure),'commercial_(?:guard|raw)_rpc_([0-9]+)'))[1];
   select pg_get_functiondef(p.oid) into definition from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='private' and p.proname='commercial_raw_rpc_'||suffix;
   revised:=regexp_replace(definition,'FUNCTION private\.[^(]+\(p_origine uuid, p_data date\)',
     'FUNCTION private.rendiconto_copia_scelto(p_origine uuid,p_data date,p_destinazione uuid)');
   revised:=replace(revised,'public.rendiconto_giornaliero_del_giorno(v_o.order_id, p_data)', 'public.rendiconto_giornaliero_del_giorno(v_o.order_id, p_data, p_destinazione)');
   if revised=definition or position('rendiconto_giornaliero_puo_scrivere' in revised)=0 then raise exception 'Core copia inatteso';end if;
   execute revised;
   execute 'revoke all on function private.rendiconto_copia_scelto(uuid,date,uuid)from public,anon';
   execute 'grant execute on function private.rendiconto_copia_scelto(uuid,date,uuid)to authenticated';
   execute 'create or replace function public.rendiconto_giornaliero_copia(p_origine uuid,p_data date,p_destinazione uuid)returns jsonb language sql security invoker set search_path='''' as $body$select private.rendiconto_copia_scelto(p_origine,p_data,p_destinazione)$body$';
   execute 'revoke all on function public.rendiconto_giornaliero_copia(uuid,date,uuid)from public,anon';
   execute 'grant execute on function public.rendiconto_giornaliero_copia(uuid,date,uuid)to authenticated';
 end if;
 if to_regprocedure('public.rendiconto_giornaliero_riprendi(uuid,uuid)') is not null then
   suffix:=(regexp_match(pg_get_functiondef('public.rendiconto_giornaliero_riprendi(uuid,uuid)'::regprocedure),'commercial_(?:guard|raw)_rpc_([0-9]+)'))[1];
   for proc in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='private' and p.proname in ('commercial_raw_rpc_'||suffix,'commercial_rls_rpc_'||suffix) loop
     definition:=pg_get_functiondef(proc.oid);
     execute replace(definition,'public.rendiconto_giornaliero_del_giorno(v_rg.order_id, v_rg.data)', 'public.rendiconto_giornaliero_del_giorno(v_rg.order_id, v_rg.data, p_id)');
   end loop;
 end if;
end $targets$;
