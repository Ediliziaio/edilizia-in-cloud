-- 17/12/2026 — Il controllo commerciale non riconosceva gli utenti.
--
-- private.commercial_rpc_restricted ricava l'azienda dagli id che riceve
-- (contatti, opportunità, preventivi, commesse, …), ma non dagli utenti. Molte
-- funzioni avvolte da 20290801124900 ricevono proprio un utente: per esempio
-- ensure_user_silvio_channel(p_user_id). Con l'azienda sconosciuta e senza un
-- utente verificato (service role senza x-commercial-actor: trigger, brief del
-- mattino, automazioni programmate) basta che UNA azienda della piattaforma abbia
-- regole commerciali per rifiutare tutti. Succede dal 03/12/2026, quando la prima
-- azienda le ha configurate.
--
-- Effetto misurato il 17/12: dei 74 utenti creati da allora, 42 non hanno il
-- canale personale di Silvio (prima del 03/12: zero su 199). Il trigger
-- auto_create_silvio_channel_for_profile scrive solo un WARNING; silvio-daily-briefing
-- e automation-bulk-scheduler-runner non riescono a creare il canale e il brief
-- non arriva. Dall'app il canale si crea (utente autenticato), quindi chi apre
-- Silvio a mano non se ne accorge.
--
-- Lo stesso per le fatture (public.invoices): bank_external_payment_target(p_invoice),
-- chiamata da billing-payment-push col service role, era rifiutata ogni giorno.
--
-- Correzione: anche un utente (public.profiles) e una fattura (public.invoices)
-- portano alla loro azienda. Per le
-- aziende senza regole commerciali la chiamata torna sul percorso di sempre; per
-- quelle con le regole il controllo resta identico. Per un utente autenticato
-- che passa l'id di un utente di un'ALTRA azienda la risposta diventa «ristretto»
-- (percorso con i permessi veri di chi chiama): più severo, mai più largo.
--
-- La funzione si riscrive partendo dalla definizione in uso, aggiungendo una
-- sola sorgente all'elenco: chi l'ha cambiata dopo 20290823150600 non perde
-- niente. Idempotente: se la sorgente c'è già, non fa niente.

set local lock_timeout = '3s';

do $fix$
declare
  d text;
  ancora constant text := 'UNION SELECT company_id FROM public.ddt_righe WHERE id=ANY(p_entities)';
  nuova  constant text := ' UNION SELECT company_id FROM public.profiles WHERE id=ANY(p_entities)'
                       || ' UNION SELECT company_id FROM public.invoices WHERE id=ANY(p_entities)';
begin
  if to_regprocedure('private.commercial_rpc_restricted(uuid,uuid[])') is null then
    raise notice 'commercial_rpc_restricted assente, salto';
    return;
  end if;
  d := pg_get_functiondef('private.commercial_rpc_restricted(uuid,uuid[])'::regprocedure);
  if position('public.profiles WHERE id=ANY(p_entities)' in d) > 0 then
    raise notice 'commercial_rpc_restricted riconosce già gli utenti';
    return;
  end if;
  if position(ancora in d) = 0 then
    raise exception 'commercial_rpc_restricted è cambiata: elenco delle sorgenti non trovato, rivedere a mano';
  end if;
  execute replace(d, ancora, ancora || nuova);
end
$fix$;
