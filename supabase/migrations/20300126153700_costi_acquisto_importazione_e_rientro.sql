-- Gli ultimi due punti da cui un costo d'acquisto arrivava a chi non ha «Costi» o «Acquisti».
--
-- 1. Importazione di un documento di trasporto. La funzione `document-ai-linker` propone gli ordini del fornitore e ne
--    scriveva il totale per chiunque. Adesso chiede prima a `vede_costi_acquisto` se chi importa vede i costi.
-- 2. Rientro dei materiali. La copia ufficiale di materiale_rientro_magazzino rispondeva col costo unitario anche a chi
--    modifica le commesse senza vedere i costi. La copia che gira coi permessi di chi chiama lo nasconde già: qui si
--    porta la stessa riga nell'ufficiale. Il movimento di magazzino si scrive come prima, allo stesso costo.
--
-- La regola è una sola, `private.office_diritti_commessa_visibile`: vede i costi chi ha «Costi» o «Acquisti», gli
-- amministratori, il commercialista dell'azienda e il servizio.
-- Si può rilanciare: ogni passo riconosce il lavoro già fatto.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- ── 1. La regola, per le funzioni che stanno fuori dal database ──────────────────────────────────────────────
-- Risponde solo di chi chiama. Va chiesta col token della persona: al servizio direbbe sempre di sì.
create or replace function public.vede_costi_acquisto(p_company_id uuid)
returns boolean language sql stable security invoker set search_path = ''
as $fn$
  select coalesce((private.office_diritti_commessa_visibile(p_company_id)->>'costs')::boolean, false)
$fn$;
revoke all on function public.vede_costi_acquisto(uuid) from public, anon;
grant execute on function public.vede_costi_acquisto(uuid) to authenticated, service_role;

-- ── 2. Il rientro: il costo unitario nella risposta solo a chi vede i costi ──────────────────────────────────
do $rientro$
declare
  argomenti constant text := '(uuid,numeric,uuid,numeric)';
  vecchio constant text := $vecchio$'costo_unitario', round(v_costo_uscita, 4));$vecchio$;
  nuovo constant text := $nuovo$'costo_unitario', case when coalesce((private.office_diritti_commessa_visibile(o.company_id)->>'costs')::boolean,false) then round(v_costo_uscita,4) else null end);$nuovo$;
  numero text;
  copia regprocedure := ('public.materiale_rientro_magazzino' || argomenti)::regprocedure;
  prima record;
  dopo record;
  corpo text;
begin
  -- Dietro il controllo commerciale la copia ufficiale ha un numero diverso in ogni database: lo dice l'ingresso.
  select substring(p.prosrc from 'commercial_(?:rls|raw|guard)_rpc_([0-9]+)') into numero
    from pg_catalog.pg_proc p where p.oid = copia;
  if numero is not null then copia := ('private.commercial_raw_rpc_' || numero || argomenti)::regprocedure; end if;

  select * into strict prima from pg_catalog.pg_proc where oid = copia;
  corpo := prima.prosrc;
  if position(nuovo in corpo) = 0 then
    if cardinality(string_to_array(corpo, vecchio)) <> 2 then
      raise exception 'Versione inattesa di %: il punto da correggere non c''è una volta sola.', copia using errcode = '55000';
    end if;
    corpo := replace(corpo, vecchio, nuovo);
    execute replace(pg_get_functiondef(copia), prima.prosrc, corpo);
    select * into strict dopo from pg_catalog.pg_proc where oid = copia;
    if dopo.prosrc is distinct from corpo
       or row(prima.proowner, prima.proacl, prima.proconfig, prima.prosecdef, prima.proargtypes, prima.prorettype, prima.prolang, prima.provolatile)
          is distinct from row(dopo.proowner, dopo.proacl, dopo.proconfig, dopo.prosecdef, dopo.proargtypes, dopo.prorettype, dopo.prolang, dopo.provolatile)
    then raise exception 'Contratto di % alterato.', copia using errcode = '55000'; end if;
  end if;

  -- Il testo da cui il controllo commerciale ricostruirebbe la funzione prende il corpo corretto: se restasse quello
  -- vecchio, un domani la correzione sparirebbe in silenzio.
  if numero is not null and to_regclass('private.commercial_rpc_versions') is not null then
    update private.commercial_rpc_versions v
       set original_definition = left(v.original_definition, strpos(v.original_definition, 'AS $function$') + 12)
           || corpo || E'$function$\n'
     where v.signature = 'materiale_rientro_magazzino' || argomenti
       and strpos(v.original_definition, 'AS $function$') > 0 and strpos(v.original_definition, corpo) = 0;
  end if;
end
$rientro$;
