-- Due persone sulla stessa scheda (28/12/2026): il secondo «Salva» riscriveva le righe e cancellava in silenzio le modifiche
-- del primo. La scheda ora manda `versione_vista`, l'`updated_at` letto all'apertura: se intanto il rendiconto è cambiato si
-- rifiuta con PT409. Il controllo sta dopo il permesso, con la riga già bloccata da `for update`. Chi non la manda (giorno
-- nuovo, copia, app non aggiornata) salva come prima. Non tocca dati.
-- Il corpo sta nella funzione pubblica oppure, dove è stata avvolta, nelle gemelle `private.commercial_*_rpc_N`: si cambia
-- quello che c'è, senza riscriverlo, come in 20291213153000.
set local lock_timeout = '3s';

do $patch$
declare
  f record;
  n integer := 0;
  numero text;
  ancora constant text := 'v_company := private.rendiconto_giornaliero_puo_scrivere(v_order);';
  verifica constant text := $v$
  -- Due «if»: su un rendiconto nuovo `v_rg` non è assegnato, e leggerne un campo è un errore anche dopo un «and».
  if v_id is not null then
    if nullif(p->>'versione_vista', '') is not null and v_rg.updated_at is distinct from (p->>'versione_vista')::timestamptz then
      raise exception 'Il rendiconto è cambiato dopo che l''hai aperto: carica la versione aggiornata.' using errcode = 'PT409';
    end if;
  end if;$v$;
begin
  select coalesce(substring(w.prosrc from 'commercial_(?:rls|raw)_rpc_([0-9]+)'), w.oid::text) into numero
    from pg_catalog.pg_proc w where w.oid = to_regprocedure('public.rendiconto_giornaliero_salva(jsonb)');
  for f in select oid, prosrc from pg_catalog.pg_proc
    where oid in (to_regprocedure('public.rendiconto_giornaliero_salva(jsonb)'),
                  to_regprocedure(format('private.commercial_raw_rpc_%s(jsonb)', numero)),
                  to_regprocedure(format('private.commercial_rls_rpc_%s(jsonb)', numero)))
      and position('v_era_confermato' in prosrc) > 0
  loop
    n := n + 1;
    if position('versione_vista' in f.prosrc) > 0 then continue; end if;
    if length(f.prosrc) - length(replace(f.prosrc, ancora, '')) <> length(ancora) then
      raise exception 'Versione salvataggio rendiconto inattesa %', md5(f.prosrc);
    end if;
    execute replace(pg_get_functiondef(f.oid), ancora, ancora || verifica);
  end loop;
  if n = 0 then raise exception 'Salvataggio rendiconto assente'; end if;
end $patch$;
