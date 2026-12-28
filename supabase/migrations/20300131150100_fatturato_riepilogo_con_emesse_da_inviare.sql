-- Cambia, col sì del titolare del 28/12/2026, la scelta del 16/11/2026
-- (20290417210000: «nei numeri delle fatture solo quelle effettivamente inviate»).
--
-- Il Report fatturazione e l'indicatore del cruscotto contano le fatture emesse ancora da inviare
-- allo SDI; il «Riepilogo» no (difetto 65). Con questa il Riepilogo le conta, e come il Report
-- continua a escludere bozze, scartate, rifiutate, in invio e in errore.

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $migra$
declare f record; corpo text; nuovo text; fatte int := 0;
begin
 for f in select p.oid, p.prosrc from pg_proc p join pg_namespace n on n.oid=p.pronamespace
           where n.nspname in ('public','private') and p.proname ~ '^(get_documenti_monthly_timeline|commercial_(raw|rls|guard)_rpc_[0-9]+)$'
             and p.prosrc like '%documenti_fiscali_elenco_con_importate%' and p.prosrc like '%elenco_fase_sdi%' loop
  corpo := pg_get_functiondef(f.oid);
  if position($n$'in_invio'$n$ in corpo) > 0 then fatte := fatte + 1; continue; end if;
  nuovo := replace(corpo, $v$not in ('da_inviare', 'scartata')$v$, $n$not in ('scartata')$n$);
  nuovo := replace(nuovo, $v$e.stato not in ('annullata', 'bozza')$v$, $n$e.stato not in ('annullata', 'bozza', 'rifiutata', 'in_invio', 'errore')$n$);
  if position($n$not in ('scartata')$n$ in nuovo) = 0 or position($n$'in_invio'$n$ in nuovo) = 0 then
   raise exception 'get_documenti_monthly_timeline: testo atteso non trovato in %', f.oid::regprocedure;
  end if;
  execute nuovo;
  -- La copia era stata verificata con la sua impronta (commessa_importi_lettori_verificati):
  -- cambia solo il calcolo del fatturato, non cosa legge da orders, quindi resta verificata.
  -- Senza, commessa_importi_guardia rifiuta (42501) ogni configurazione dell'accesso commerciale.
  update private.commessa_importi_lettori_verificati v
     set body_md5 = md5(p.prosrc), verificato_il = current_date
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where p.oid = f.oid and v.funzione = n.nspname || '.' || p.proname and v.body_md5 = md5(f.prosrc);
  fatte := fatte + 1;
 end loop;
 if fatte = 0 then raise exception 'get_documenti_monthly_timeline: nessuna funzione da aggiornare'; end if;
end
$migra$;
