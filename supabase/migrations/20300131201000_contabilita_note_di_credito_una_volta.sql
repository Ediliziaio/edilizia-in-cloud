-- Il giornale e le note di credito: ogni storno conta una volta sola (28/12/2026).
--
-- 1. Una fattura emessa stornata per intero da una nota di credito diventa «stornata». Il giornale ne annullava la
--    scrittura e registrava anche la nota: il ricavo si toglieva due volte (−50.000 invece di 0) e il cliente restava
--    in avere. La liquidazione IVA tiene fattura e nota, e i due non tornavano. Ora la fattura stornata resta.
-- 2. Il pagamento di una fattura fornitore era sempre il netto intero, anche se una nota di credito ne aveva
--    chiuso una parte o tutto: usciva dalla banca un pagamento mai fatto. Ora si toglie lo storno, salvo che i saldi
--    dicano che era stata pagata di più prima della nota.
--
-- Tocca le due copie vive del generatore e il testo del registro. Le scritture si riallineano al giro successivo:
-- quelle provvisorie sul posto, quelle già stampate con uno storno. Solo funzioni, si può rilanciare.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace function private.contabilita_pagato_dopo_storni(p_company uuid, p_fattura uuid, p_netto numeric)
returns numeric language plpgsql stable security definer set search_path to '' as $$
declare v_storni numeric; v_pagato numeric;
begin
  select coalesce(sum(s.importo), 0) into v_storni from public.note_credito_storni s
   where s.company_id = p_company and s.fattura_id = p_fattura;
  if v_storni <= 0 then return p_netto; end if;
  select x.pagato into v_pagato from private.fatture_ricevute_calcola_saldi(p_company, null::integer, p_fattura) x where x.id = p_fattura;
  return least(p_netto, greatest(coalesce(v_pagato, 0), p_netto - v_storni, 0));
end $$;
revoke all on function private.contabilita_pagato_dopo_storni(uuid, uuid, numeric) from public, anon, authenticated;

do $contabilita_note$
declare
  v_def text; v_oid oid; v_raw oid; x record; v_n integer;
begin
  for v_oid in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'private' and p.proname ~ '^commercial_(raw|rls)_rpc_[0-9]+$'
       and p.prosrc like '%PERFORM pg_advisory_xact_lock(hashtextextended(''contabilita-genera:''%'
       -- Lo stesso lucchetto lo prendono anche storni, chiusure e protocolli: il generatore è quello che paga i fornitori.
       and strpos(p.prosrc, 'THEN rit := 0; netto := coalesce(r.imponibile_totale, 0); END IF;') > 0
  loop
    v_def := pg_get_functiondef(v_oid);
    if v_def like '%contabilita_pagato_dopo_storni%' then continue; end if;
    for x in select * from (values
      ($a$NOT IN ('bozza', 'annullata', 'stornata', 'draft', 'cancelled', 'canceled', 'void', 'deleted', 'rifiutata', 'scartata')$a$,
       $b$NOT IN ('bozza', 'annullata', 'draft', 'cancelled', 'canceled', 'void', 'deleted', 'rifiutata', 'scartata')$b$, 3),
      ($a$THEN rit := 0; netto := coalesce(r.imponibile_totale, 0); END IF;
        IF netto <= 0 AND rit <= 0 THEN CONTINUE; END IF;$a$,
       $b$THEN rit := 0; netto := coalesce(r.imponibile_totale, 0); END IF;
        -- Quello che una nota di credito ha già chiuso non esce dalla banca; la ritenuta segue in proporzione.
        IF netto > 0 THEN
          dif := private.contabilita_pagato_dopo_storni(p_company, e.id, netto);
          IF dif < netto THEN rit := round(rit * dif / netto, 2); netto := round(dif, 2); END IF;
        END IF;
        IF netto <= 0 AND rit <= 0 THEN
          IF public.contabilita_documento_registrato(p_company, 'pagamento', e.id) THEN
            PERFORM public.contabilita_storna_viva(p_company, 'pagamento', e.id, 'Fattura chiusa da una nota di credito, senza pagamento');
            n_rif := n_rif + 1;
          END IF;
          CONTINUE;
        END IF;$b$, 1)
    ) t(prima, dopo, volte) loop
      v_n := (length(v_def) - length(replace(v_def, x.prima, ''))) / length(x.prima);
      if v_n <> x.volte then
        raise exception 'contabilita_note: «%» c''è % volte invece di % in %', left(x.prima, 70), v_n, x.volte, v_oid::regprocedure;
      end if;
      v_def := replace(v_def, x.prima, x.dopo);
    end loop;
    -- La copia per i ruoli ristretti chiama le versioni private.
    if v_def like '%private.contabilita_documento_registrato(%' then
      v_def := replace(replace(v_def, 'public.contabilita_documento_registrato(', 'private.contabilita_documento_registrato('),
                       'public.contabilita_storna_viva(', 'private.contabilita_storna_viva(');
    end if;
    execute v_def;
    if v_oid::regproc::text ~ 'raw_rpc' then v_raw := v_oid; end if;
  end loop;

  if v_raw is not null and to_regclass('private.commercial_rpc_versions') is not null then
    select p.prosrc into v_def from pg_proc p where p.oid = v_raw;
    update private.commercial_rpc_versions v
       set original_definition = left(v.original_definition, strpos(v.original_definition, 'AS $function$') + 12) || v_def || E'$function$\n'
     where v.signature = 'contabilita_genera_da_documenti(uuid,integer,uuid)' and strpos(v.original_definition, 'AS $function$') > 0;
  end if;
end $contabilita_note$;
