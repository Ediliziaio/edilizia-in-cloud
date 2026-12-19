-- P0 masterprompt MP-MCP: sblocco dei rami di mcp_superadmin_chiama rotti dal
-- wrapper "commercial" generato (11/12/2026).
--
-- SINTOMO: dal server MCP di piattaforma, statistiche_piattaforma,
-- aziende_piattaforma, scheda_azienda_piattaforma, salute_piattaforma,
-- registro_attivita e aziende_a_rischio rispondevano sempre 42501
-- "Authenticated resource-aware reader required", qualunque fosse l'attore.
--
-- CAUSA (riprodotta dal vivo in transazioni annullate, mai letta solo dal
-- codice): mcp_superadmin_chiama è SECURITY DEFINER, owner postgres. Dentro
-- una funzione SECURITY DEFINER, current_user è SEMPRE l'owner (postgres) e
-- Postgres VIETA di cambiare il GUC "role" da dentro una funzione
-- security-definer ("cannot set parameter "role" within security-definer
-- function"). Le funzioni admin_home_soldi, admin_home_aziende,
-- admin_platform_health, admin_errori_raggruppati e admin_audit_search
-- hanno una guardia iniettata da un generatore di codice ("commercial
-- wrapper") che pretende SIA current_setting('role')='authenticated' SIA
-- current_user='authenticated': condizione irraggiungibile per costruzione
-- da un ponte SECURITY DEFINER, indipendentemente da chi sia il vero attore.
--
-- SOLUZIONE: per questi 5 rami, il ponte chiama direttamente il corpo "raw"
-- generato (private.commercial_raw_rpc_<oid>), che è esso stesso SECURITY
-- DEFINER e fa il proprio controllo corretto (is_super_admin(auth.uid())
-- o has_role(..., 'super_admin')) — funziona perché mcp_superadmin_chiama ha
-- già verificato PRIMA del case che p_actor è super_admin, e ha impostato
-- auth.uid() = p_actor con set_config.
--
-- Il nome del raw NON è scritto a mano: si risolve a runtime con
-- to_regprocedure('public.<funzione>(...)')::oid, che è l'OID del wrapper
-- pubblico — lo stesso suffisso numerico usato dal generatore. CREATE OR
-- REPLACE FUNCTION non cambia l'OID: il riferimento dinamico resta sincrono
-- anche se admin_home_soldi (o le altre) vengono rigenerate. Solo un
-- DROP+CREATE (non un CREATE OR REPLACE) cambierebbe l'OID: evento più raro,
-- e in quel caso la chiamata fallisce rumorosamente ("function ...
-- does not exist"), mai in silenzio.
--
-- CASO A PARTE — home_soldi: il raw di admin_home_soldi chiama al suo
-- interno public.get_platform_consumption_summary(), un'ALTRA funzione con
-- la stessa guardia irraggiungibile: bypassare un solo livello non basta,
-- fallisce di nuovo un livello più sotto. Qui si ricalcola lo stesso
-- aggregato leggendo le stesse fonti (mv_company_metrics, v_insoluti, già
-- usate dalla pagina admin) e si risolve SOLO il nome del raw annidato
-- dinamicamente dall'OID — stessa tecnica, non un suffisso scritto a mano.
--
-- NON TOCCATO: private.commercial_rpc_restricted, i corpi admin_* pubblici
-- (restano usati identici dalla pagina admin del browser), nessuna RLS,
-- nessuna tabella. I rami home_outreach, cambia_stato, proroga_prova,
-- regala_piano restano testualmente identici: non avevano il wrapper e
-- funzionavano già (verificato dal vivo).
--
-- Validato dal vivo, in transazioni annullate, con ruolo di sessione
-- service_role (come fa il server MCP): tutti e 5 i rami tornano dati
-- corretti; i rami invariati e le funzioni admin_* pubbliche (usate
-- dall'app col browser) restano identiche.
--
-- Idempotente (CREATE OR REPLACE).

create or replace function public.mcp_superadmin_chiama(p_actor uuid, p_cosa text, p_param jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  v jsonb;
  p jsonb := coalesce(p_param, '{}'::jsonb);
  v_claims text := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}');
  v_sub text := coalesce(current_setting('request.jwt.claim.sub', true), '');
  -- Nome del corpo "raw" risolto a runtime dall'OID del wrapper pubblico: mai
  -- un suffisso scritto a mano (vedi commento in testa al file).
  v_raw text;
  v_costo_mese numeric;
begin
  if p_actor is null or not public.has_role(p_actor, 'super_admin'::public.app_role) then
    raise exception 'Solo il super admin' using errcode = '42501';
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_actor, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_actor::text, true);

  case p_cosa
    when 'home_soldi' then
      v_raw := format('%I.%I', 'private', 'commercial_raw_rpc_' || to_regprocedure('public.get_platform_consumption_summary(timestamp with time zone)')::oid);
      execute format('select coalesce(sum(total_eur),0) from %s($1)', v_raw) into v_costo_mese using date_trunc('month', now());
      with a as (
        select m.* from public.mv_company_metrics m
          join public.companies c on c.id = m.company_id
         where c.deleted_at is null and coalesce(c.is_platform_admin_company, false) = false
      ), ins as (
        select count(*) as n, coalesce(sum(importo_dovuto), 0) / 100.0 as totale
          from public.v_insoluti where not coalesce(in_omaggio, false)
      )
      select jsonb_build_object(
        'mrr_incassato', (select coalesce(sum(mrr_incassato), 0) from a),
        'aziende_paganti', (select count(*) from a where coalesce(mrr_incassato, 0) > 0),
        'a_listino_non_fatturato', (select coalesce(sum(mrr_listino), 0) from a
                                      where coalesce(mrr_incassato, 0) = 0 and status in ('active', 'free')),
        'aziende_comped', (select count(*) from a
                            where coalesce(mrr_incassato, 0) = 0 and coalesce(mrr_listino, 0) > 0
                              and status in ('active', 'free')),
        'insoluti_n', (select n from ins),
        'insoluti_totale', (select totale from ins),
        'tool_a_costo_mese', v_costo_mese,
        'calcolato_il', now())
      into v;
    when 'home_aziende' then
      v_raw := format('%I.%I', 'private', 'commercial_raw_rpc_' || to_regprocedure('public.admin_home_aziende()')::oid);
      execute format('select %s()', v_raw) into v;
    when 'home_outreach' then v := public.admin_home_outreach();
    when 'salute' then
      v_raw := format('%I.%I', 'private', 'commercial_raw_rpc_' || to_regprocedure('public.admin_platform_health()')::oid);
      execute format('select %s()', v_raw) into v;
    when 'errori' then
      v_raw := format('%I.%I', 'private', 'commercial_raw_rpc_' || to_regprocedure('public.admin_errori_raggruppati(integer,text,integer)')::oid);
      execute format('select coalesce(jsonb_agg(to_jsonb(e)), ''[]''::jsonb) from %s($1,$2,$3) e', v_raw)
        into v using coalesce((p->>'ore')::int, 48), null::text, coalesce((p->>'limite')::int, 30);
    when 'audit' then
      v_raw := format('%I.%I', 'private', 'commercial_raw_rpc_' || to_regprocedure('public.admin_audit_search(timestamp with time zone,timestamp with time zone,uuid,uuid,text,boolean,integer,integer)')::oid);
      execute format('select coalesce(jsonb_agg(jsonb_build_object(
          ''quando'', a.avvenuto_il, ''chi'', a.attore_email, ''ruolo'', a.attore_ruolo, ''azienda'', a.azienda_nome,
          ''azione'', a.azione, ''oggetto'', a.oggetto_tipo, ''campi'', a.campi_modificati, ''note'', a.note,
          ''impersonando'', a.in_impersonation)), ''[]''::jsonb) from %s($1,$2,$3,$4,$5,$6,$7,$8) a', v_raw)
        into v using (p->>'dal')::timestamptz, (p->>'al')::timestamptz, (p->>'company_id')::uuid, null::uuid,
                      nullif(p->>'cerca', ''), false, least(coalesce((p->>'limite')::int, 30), 100), 0;
    when 'cambia_stato' then
      v := public.admin_azienda_cambia_stato((p->>'company_id')::uuid, p->>'stato', p->>'note');
    when 'proroga_prova' then
      v := public.admin_azienda_proroga_prova((p->>'company_id')::uuid, (p->>'giorni')::int);
    when 'regala_piano' then
      v := public.admin_regala_piano((p->>'company_id')::uuid, (p->>'plan_id')::uuid, p->>'motivo', (p->>'scadenza')::date);
    else
      raise exception 'Operazione non prevista: %', p_cosa;
  end case;

  perform set_config('request.jwt.claims', v_claims, true);
  perform set_config('request.jwt.claim.sub', v_sub, true);
  return v;
end $$;

revoke all on function public.mcp_superadmin_chiama(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.mcp_superadmin_chiama(uuid, text, jsonb) to service_role;
