-- Creata con Supabase CLI il 04/12/2026, dopo le dipendenze operative.
set local lock_timeout='3s';
set local statement_timeout='60s';

-- Il core originale deve poter leggere i costi per ricalcolare il rapportino.
-- Il client conserva i grant per colonna: nessuna apertura dei costi riservati.
do $patch$
declare wrapper text; core text; revised text; suffix text; signature regprocedure;
begin
 wrapper:=pg_get_functiondef('public.rapportino_correggi(uuid,timestamp with time zone,jsonb,text)'::regprocedure);
 suffix:=(regexp_match(wrapper,'commercial_(?:rls|raw|guard)_rpc_([0-9]+)'))[1];
 if suffix is null then raise exception 'Wrapper correzione rapportino non riconosciuto';end if;
 signature:=to_regprocedure('private.commercial_raw_rpc_'||suffix||'(uuid,timestamp with time zone,jsonb,text)');
 core:=pg_get_functiondef(signature);
 if core is null or position('assert_company_access' in core)=0 or position('can_edit_orders' in core)=0 then
  raise exception 'Core correzione rapportino senza le guardie attese';
 end if;
 if position('Rapportino non modificabile da questo utente' in core)=0 then
  revised:=regexp_replace(core,'begin',E'begin\n  if not exists(select 1 from public.campo_rapportini cr where cr.id=p_id and private.rendiconto_accesso_commerciale(cr.order_id,''edit'') and not public.utente_sola_lettura(cr.company_id)) then raise exception ''Rapportino non modificabile da questo utente'' using errcode=''42501'';end if;', 'i');
  if revised=core then raise exception 'Guardia della correzione non applicata';end if;
  execute revised;
 end if;
 execute format('revoke all on function %s from public,anon',signature);
 execute format('grant execute on function %s to authenticated',signature);
 execute substring(wrapper from 1 for strpos(wrapper,'AS $function$')-1)
  ||format('AS $body$ begin perform private.%I($1,$2,$3,$4);end $body$;','commercial_raw_rpc_'||suffix);
end $patch$;
