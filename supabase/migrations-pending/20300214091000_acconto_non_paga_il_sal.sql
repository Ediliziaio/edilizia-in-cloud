-- 20300214091000_acconto_non_paga_il_sal.sql
--
-- IN ATTESA: non è applicata. Non dipende dall'altra migrazione in attesa né dall'app: si può applicare da sola.
--
-- Il netto di un SAL è già senza l'acconto recuperato (20290415120000). Ma per pagare il SAL
-- «pagamenti_sal_candidati» offriva anche il pagamento della fattura d'acconto, e la finestra lo
-- proponeva per primo: collegandolo, l'acconto si scalava una seconda volta e la ditta riceveva di
-- meno. E un pagamento nuovo finiva sul costo della fattura d'acconto, unica fattura del contratto.
-- Riprodotto in dev/multi-subappaltatori/sal.test.mjs: SAL da 422,50 netti, acconto 100 → ne restavano 322,50.
--
-- Ora le fatture d'acconto (fatture_ricevute.subappalto_acconto) non pagano i SAL. I pagamenti già
-- attribuiti non si toccano: si trovano con la query in fondo e si decide caso per caso.
--
-- Si correggono i corpi presenti (pubblico e copie private), senza cambiare firma, permessi o security.

begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';
do $patch$
declare
  f record; d text; n integer := 0;
  vecchio constant text := 'contratto_subappalto_id=s.contratto_id';
  nuovo constant text := 'contratto_subappalto_id=s.contratto_id and not coalesce(subappalto_acconto,false)';
begin
  for f in select p.oid, p.prosrc, p.oid::regprocedure::text as firma from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
            where ns.nspname in ('public', 'private')
              and position(vecchio in p.prosrc) > 0
              and (position('public.sal_sub_pagamenti' in p.prosrc) > 0)
              and (position('Approva il SAL prima di registrare il pagamento' in p.prosrc) > 0
                   or position('jsonb_build_object(''documenti'',documenti,''pagamenti'',pagamenti)' in p.prosrc) > 0)
  loop
    n := n + 1;
    continue when position('subappalto_acconto' in f.prosrc) > 0;
    d := pg_get_functiondef(f.oid);
    execute replace(d, vecchio, nuovo);
  end loop;
  if n < 2 then raise exception 'Trovate % funzioni su almeno 2: verificare i corpi attuali prima di applicare', n; end if;
end $patch$;
commit;

-- SAL già pagati (in tutto o in parte) col pagamento di una fattura d'acconto, da rivedere a mano:
--   select q.company_id, q.sal_id, s.numero_sal, q.importo, f.numero_fattura
--     from sal_sub_pagamenti q join prima_nota_entries p on p.id = q.prima_nota_id
--     join fatture_ricevute f on f.company_cost_id = p.cost_id and f.subappalto_acconto
--     join sal_subappaltatori s on s.id = q.sal_id;
--
-- Ripristino: stesso blocco con «vecchio» e «nuovo» scambiati.
