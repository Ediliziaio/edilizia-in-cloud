-- Saldi delle scadenze: i documenti si leggono per azienda, non fattura per fattura (08/12/2026).
--
-- `private.scadenze_saldi_core_scoped` è una funzione SQL SECURITY DEFINER con SET search_path:
-- Postgres 17 non la incorpora nella query chiamante e la pianifica senza conoscere i parametri
-- (piano generico). Con l'azienda ignota, la lettura dei documenti del blocco
-- (`documenti_fiscali_elenco_con_importate ... d.id in (fatture del blocco)`) diventava un giro
-- della vista per ogni fattura: 731 ms su 200 scadenze, contro 13 ms col valore noto.
--
-- Qui la vista si legge una volta per l'azienda (`offset 0` impedisce di rimescolare il filtro) e
-- poi si tengono le fatture del blocco: stesse righe, stessa vista, stesso filtro.
--
-- Provato su tutte le scadenze delle cinque aziende con più scadenze, blocchi da 200 come la vista
-- `scadenze_saldi_operativi`, versione precedente contro nuova: impronta md5 delle righe identica.
-- Tempi: 100 s → 1,5 s (2.341 righe), 64 s → 1,0 s (1.817), 4,8 s → 0,27 s (Demo 2, 1.505),
-- 2,1 s → 0,09 s, 1,0 s → 0,06 s.
--
-- Non cambiano proprietario, permessi, SECURITY DEFINER, search_path né lingua: CREATE OR REPLACE.
SET LOCAL lock_timeout = '3s';

DO $x$
DECLARE d text; n text;
BEGIN
  d := pg_get_functiondef('private.scadenze_saldi_core_scoped(uuid,uuid[])'::regprocedure);
  IF position('from(select x.*from public.documenti_fiscali_elenco_con_importate x where x.company_id=$1 offset 0)d' IN d) = 0 THEN
    n := replace(d,
      'select d.*from public.documenti_fiscali_elenco_con_importate d where d.company_id=$1 and d.id in(select invoice_id from eic_wanted_invoices))',
      'select d.*from(select x.*from public.documenti_fiscali_elenco_con_importate x where x.company_id=$1 offset 0)d where d.id in(select invoice_id from eic_wanted_invoices))');
    IF n = d THEN
      RAISE EXCEPTION 'scadenze_saldi_core_scoped: lettura dei documenti non trovata, nessuna modifica';
    END IF;
    EXECUTE n;
  END IF;
END $x$;
