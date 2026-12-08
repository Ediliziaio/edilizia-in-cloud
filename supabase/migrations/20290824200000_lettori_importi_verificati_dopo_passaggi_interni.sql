-- 20290824200000_lettori_importi_verificati_dopo_passaggi_interni.sql
--
-- 08/12/2026. Dopo 20290823150700/150800/151000 (i rami ristretti chiamano i passaggi interni
-- private.<aiuto>( al posto di public.<aiuto>(), private.commessa_importi_lettori_scoperti non era
-- più vuota, e commessa_importi_guardia rifiutava a QUALUNQUE azienda di configurare l'accesso
-- commerciale («Prima di configurare l'accesso commerciale vanno sistemate le funzioni…»).
-- Visto dalla ricostruzione completa in CI (commercial-financial-activation, 42501) e rifatto
-- in produzione in una transazione annullata.
--
-- 1. Diciassette rami invoker (private.commercial_rls_rpc_*) erano già verificati a mano con
--    l'impronta del corpo (body_md5). L'unica differenza dal corpo verificato è il nome
--    dell'aiuto: riportando private.<aiuto>( a public.<aiuto>( l'impronta torna identica
--    (provato una per una in produzione l'08/12). Si aggiorna l'impronta SOLO quando è così:
--    qualunque altra modifica al corpo resta scoperta e ferma la guardia.
-- 2. private.office_quadro_pagamenti_raw: invoker, legge orders con i permessi di chi la
--    chiama (i GRANT per colonna di authenticated restano la protezione). 20290823151000 l'ha
--    resa eseguibile da authenticated perché la chiama il ramo ristretto
--    commercial_rls_rpc_<OID di public.office_quadro_pagamenti(uuid)>. Si iscrive col motivo.
--
-- Generico (nessun OID scritto a mano) e idempotente.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

do $verificati$
declare
  r record;
  aiuti text[];
  indietro text;
  aggiornate integer := 0;
begin
  for r in
    select v.funzione, v.body_md5, p.prosrc
      from private.commessa_importi_lettori_verificati v
      join pg_catalog.pg_namespace n on n.nspname = split_part(v.funzione, '.', 1)
      join pg_catalog.pg_proc p on p.pronamespace = n.oid and p.proname = split_part(v.funzione, '.', 2)
     where v.body_md5 is not null
       and v.body_md5 <> md5(p.prosrc)
       and not p.prosecdef
  loop
    select array_agg(distinct m[1]) into aiuti
      from regexp_matches(r.prosrc, 'private\.([a-z0-9_]+)\(', 'g') m
     where exists (select 1 from pg_catalog.pg_proc q
                     join pg_catalog.pg_namespace qn on qn.oid = q.pronamespace
                    where qn.nspname = 'public' and q.proname = m[1]);
    if aiuti is null then continue; end if;
    indietro := regexp_replace(r.prosrc, 'private\.(' || array_to_string(aiuti, '|') || ')\(', 'public.\1(', 'g');
    if md5(indietro) = r.body_md5 then
      update private.commessa_importi_lettori_verificati
         set body_md5 = md5(r.prosrc), verificato_il = current_date
       where funzione = r.funzione;
      aggiornate := aggiornate + 1;
    end if;
  end loop;
  raise notice 'Impronte aggiornate dopo i passaggi interni: %', aggiornate;
end
$verificati$;

do $quadro$
declare
  corpo text;
begin
  select p.prosrc into corpo
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname = 'office_quadro_pagamenti_raw' and not p.prosecdef;
  if corpo is null then return; end if;
  insert into private.commessa_importi_lettori_verificati(funzione, motivo, body_md5)
  values ('private.office_quadro_pagamenti_raw',
          'Invoker: legge orders con i permessi di chi chiama (GRANT per colonna di authenticated). '
          || 'Eseguibile da authenticated dal 20290823151000 perché la chiama il ramo ristretto di '
          || 'public.office_quadro_pagamenti; non è esposta dall''API (schema private).',
          md5(corpo))
  on conflict (funzione) do update
    set motivo = excluded.motivo, body_md5 = excluded.body_md5, verificato_il = current_date;
end
$quadro$;

do $controllo$
begin
  if exists (select 1 from private.commessa_importi_lettori_scoperti) then
    raise exception 'Restano lettori degli importi non verificati: %',
      (select string_agg(funzione, ', ') from private.commessa_importi_lettori_scoperti)
      using errcode = '55000';
  end if;
end
$controllo$;
