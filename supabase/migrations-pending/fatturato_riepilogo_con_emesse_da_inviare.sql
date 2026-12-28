-- NON APPLICATA: serve il sì di Florin, perché cambia una sua scelta del 16/11/2026
-- (20290417210000: «nei numeri delle fatture solo quelle effettivamente inviate»).
-- Poi: apply_migration, riallineare la versione, spostare in supabase/migrations.
--
-- Il Report fatturazione e l'indicatore del cruscotto contano le fatture emesse ancora da inviare
-- allo SDI; il «Riepilogo» no (difetto 65). Con questa il Riepilogo le conta, e come il Report
-- continua a escludere bozze, scartate, rifiutate, in invio e in errore.

do $migra$
declare f record; corpo text; nuovo text; fatte int := 0;
begin
 for f in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace
           where n.nspname='private' and p.proname in ('commercial_raw_rpc_1218622','commercial_rls_rpc_1218622') loop
  corpo := pg_get_functiondef(f.oid);
  if position($n$'in_invio'$n$ in corpo) > 0 then fatte := fatte + 1; continue; end if;
  nuovo := replace(corpo, $v$not in ('da_inviare', 'scartata')$v$, $n$not in ('scartata')$n$);
  nuovo := replace(nuovo, $v$e.stato not in ('annullata', 'bozza')$v$, $n$e.stato not in ('annullata', 'bozza', 'rifiutata', 'in_invio', 'errore')$n$);
  if position($n$not in ('scartata')$n$ in nuovo) = 0 or position($n$'in_invio'$n$ in nuovo) = 0 then
   raise exception 'get_documenti_monthly_timeline: testo atteso non trovato in %', f.oid::regprocedure;
  end if;
  execute nuovo;
  fatte := fatte + 1;
 end loop;
 if fatte <> 2 then raise exception 'get_documenti_monthly_timeline: attese 2 copie, trovate %', fatte; end if;
end
$migra$;
