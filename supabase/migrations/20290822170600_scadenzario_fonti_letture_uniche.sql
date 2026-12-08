-- Scadenzario: le fonti si leggono una volta sola (08/12/2026).
--
-- `scadenzario_fonti` impiegava 28 secondi su un'azienda con 1.500 scadenze:
-- - la vista `scadenze_saldi_operativi` (circa 6 s: ogni scadenza passa dal controllo dei saldi,
--   `private.scadenze_saldi_core_scoped`, a blocchi di 200) si leggeva tre volte: per le scadenze,
--   per il controllo dei piani da verificare e per le righe da verificare. Ora si legge una volta in
--   un elenco e le tre parti lavorano su quello. Stessa vista, stesso ruolo, stessa istantanea.
-- - le rate delle commesse costavano 9 s: la funzione delle rate e le commesse visibili si
--   ricalcolavano dentro il giro, e il confronto «fattura o nota» rileggeva la tabella delle
--   scadenze (con le sue regole) a ogni rata. Ora rate, commesse e scadenze dell'azienda si leggono
--   una volta; il confronto con l'OR diventa due NOT EXISTS, che è la stessa condizione.
--
-- Provato come utente su Demo 2 contro la versione precedente: 1.825 righe, impronta md5 delle
-- righe identica; da 28,0 a 6,7 secondi. I 6 secondi che restano sono il calcolo dei saldi stesso
-- (`scadenze_saldi_core_scoped`, circa 3,4 ms per scadenza), che qui non si tocca.
--
-- Non cambia né il proprietario né i permessi né la modalità (resta INVOKER): CREATE OR REPLACE.
SET LOCAL lock_timeout = '3s';

DO $x$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.scadenzario_fonti(uuid)'::regprocedure);
  IF position('v_saldi public.scadenze_saldi_operativi[]' IN d) = 0 THEN
    d := replace(d, E'AS $function$\nbegin\n', E'AS $function$\ndeclare\n  -- Saldi letti una volta (20290822170600): la vista costa circa 6 s su mille scadenze e prima si leggeva tre volte.\n  v_saldi public.scadenze_saldi_operativi[];\nbegin\n');
    d := replace(d, E'\n  return query select r.*\n    from public.scadenze_saldi_operativi s\n',
  E'\n  select coalesce(array_agg(s), array[]::public.scadenze_saldi_operativi[]) into v_saldi\n    from public.scadenze_saldi_operativi s where s.company_id = p_company_id;\n\n  return query select r.*\n    from unnest(v_saldi) s\n');
    d := replace(d, 'if exists(select 1 from public.scadenze_saldi_operativi s where', 'if exists(select 1 from unnest(v_saldi) s where');
    d := replace(d, E'    from public.scadenze_saldi_operativi s\n    where s.company_id=p_company_id and s.piano_nc_da_verificare and s.invoice_id is not null',
  E'    from unnest(v_saldi) s\n    where s.company_id=p_company_id and s.piano_nc_da_verificare and s.invoice_id is not null');
    d := replace(d, E'    )\n    select costruita.*\n    from permesso_commesse permission\n    cross join lateral public.cruscotto_rate_da_incassare(permission.company_id) r\n    join public.orders_visibili o on o.id=r.order_id and o.company_id=p_company_id and o.deleted_at is null\n',
  E'    ), rate_commesse as materialized (\n      -- Calcolate una volta (20290822170600): dentro il giro riga per riga costavano 9 s.\n      select r.* from permesso_commesse permission\n      cross join lateral public.cruscotto_rate_da_incassare(permission.company_id) r\n    ), ordini as materialized (\n      select o.* from public.orders_visibili o where o.company_id=p_company_id and o.deleted_at is null\n    ), scadenze_azienda as materialized (\n      -- Lette una volta: il confronto per fattura o per nota rileggeva la tabella a ogni rata (3,6 s).\n      select s.order_id, s.direction, s.status, s.invoice_id, s.notes from public.scadenze s where s.company_id=p_company_id\n    )\n    select costruita.*\n    from rate_commesse r\n    join ordini o on o.id=r.order_id\n');
    d := replace(d, E'      and not exists(select 1 from public.scadenze s where s.company_id=o.company_id\n        and s.order_id=o.id and s.direction=''entrata'' and s.status<>''annullata'')\n      and not exists(select 1 from public.scadenze s where s.company_id=o.company_id and (\n        s.invoice_id=i.invoice_id or s.notes like ''%[DOC:''||coalesce(i.documento_fiscale_id::text,r.id)||'']%''));',
  E'      and not exists(select 1 from scadenze_azienda s\n        where s.order_id=o.id and s.direction=''entrata'' and s.status<>''annullata'')\n      and not exists(select 1 from scadenze_azienda s where s.invoice_id=i.invoice_id)\n      and not exists(select 1 from scadenze_azienda s where s.notes like ''%[DOC:''||coalesce(i.documento_fiscale_id::text,r.id)||'']%'');');
    IF (length(d) - length(replace(d, 'public.scadenze_saldi_operativi s', ''))) / length('public.scadenze_saldi_operativi s') <> 1
    or (length(d) - length(replace(d, 'unnest(v_saldi) s', ''))) / length('unnest(v_saldi) s') <> 3
    or position('from rate_commesse r' in d) = 0 or position('from scadenze_azienda s where s.notes like' in d) = 0 or position('from public.scadenze s where s.company_id=o.company_id' in d) > 0 or position('v_saldi public.scadenze_saldi_operativi[]' in d) = 0 then
   raise exception 'scadenzario_fonti: correzione non applicata per intero';
    END IF;
    EXECUTE d;
  END IF;
END $x$;
