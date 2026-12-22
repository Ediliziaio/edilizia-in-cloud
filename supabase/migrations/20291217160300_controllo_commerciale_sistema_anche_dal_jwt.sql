-- 17/12/2026 — Il lavoro di piattaforma senza azienda passa solo se è davvero il sistema.
--
-- 20291217160200 ha tolto dal ramo «nessuna azienda riconosciuta, basta che una
-- azienda abbia regole commerciali» chi è private.commercial_system_writer(). Quella
-- funzione però guarda solo il ruolo del database, non il JWT: un chiamante col ruolo
-- service_role ma un JWT che dice «authenticated» (senza utente) passava, mentre
-- prima veniva rifiutato. PostgREST non produce questa combinazione, ma la difesa è
-- voluta (prova scripts/fixtures/rapporto-mattino-servizio.sql) e la usano già gli
-- adattatori di servizio (mkt_rapporto_mattino_server, backup_*_server): il sistema
-- è il sistema se ruolo E JWT dicono service_role.
--
-- Correzione: l'esonero vale solo se il JWT, quando c'è, dice service_role. Senza
-- JWT (pg_cron, trigger interni, migrazioni) resta il controllo sul ruolo di prima.
-- Più severo di 20291217160200, mai più largo. Idempotente.

set local lock_timeout = '3s';

do $fix$
declare
  d text;
  prima constant text := 'IF actor IS NULL AND NOT private.commercial_system_writer() AND EXISTS(SELECT 1 FROM public.companies c WHERE';
  dopo  constant text := 'IF actor IS NULL AND NOT (private.commercial_system_writer() AND coalesce(auth.jwt()->>''role'',''service_role'')=''service_role'') AND EXISTS(SELECT 1 FROM public.companies c WHERE';
begin
  if to_regprocedure('private.commercial_rpc_restricted(uuid,uuid[])') is null then
    raise notice 'commercial_rpc_restricted assente, salto';
    return;
  end if;
  d := pg_get_functiondef('private.commercial_rpc_restricted(uuid,uuid[])'::regprocedure);
  if position(dopo in d) > 0 then
    raise notice 'commercial_rpc_restricted già corretta';
    return;
  end if;
  if (length(d) - length(replace(d, prima, ''))) / length(prima) <> 1 then
    raise exception 'commercial_rpc_restricted è cambiata: esonero del sistema non trovato una sola volta, rivedere a mano';
  end if;
  execute replace(d, prima, dopo);
end
$fix$;
