-- 17/12/2026 — I lavori di piattaforma senza azienda fermati dal controllo commerciale.
--
-- private.commercial_rpc_restricted, quando non riesce a ricavare nessuna azienda
-- dalla chiamata e non c'è un utente verificato, risponde «ristretto» se UNA
-- azienda qualsiasi ha regole commerciali (20290823150600). Dal 03/12/2026 una
-- c'è, e da allora falliscono ogni giorno, col service role e senza utente:
--   get_company_health_data()        compute-health-scores, 03:40
--   silvio_list_tickets/leads()      silvio-chief-of-staff, 06:15
--   mkt_rapporto_mattino(date)       rapporto del mattino del marketing
--   admin_platform_health(), admin_home_*(), admin_errori_raggruppati()
-- Sono funzioni di piattaforma: non hanno un'azienda da proteggere, e il service
-- role legge comunque ogni tabella senza regole di riga.
--
-- Correzione: quel ramo resta solo per chi non è il sistema, cioè l'anonimo.
-- Restano identici:
--   - le chiamate in cui l'azienda si riconosce (parametro o entità): con regole
--     commerciali e senza un utente amministratore la risposta è sempre
--     «ristretto», anche per il service role (commercialPrivilegedRpcBoundary);
--   - gli utenti autenticati: contano le loro aziende, come dal 07/12;
--   - l'anonimo: continua a essere fermato dal ramo su tutte le aziende.
--
-- La funzione si riscrive dalla definizione in uso, cambiando solo quella
-- condizione. Idempotente.

set local lock_timeout = '3s';

do $fix$
declare
  d text;
  prima constant text := 'IF actor IS NULL AND EXISTS(SELECT 1 FROM public.companies c WHERE';
  dopo  constant text := 'IF actor IS NULL AND NOT private.commercial_system_writer() AND EXISTS(SELECT 1 FROM public.companies c WHERE';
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
    raise exception 'commercial_rpc_restricted è cambiata: condizione senza utente non trovata una sola volta, rivedere a mano';
  end if;
  execute replace(d, prima, dopo);
end
$fix$;
