-- D11 (30/12/2026): una nota di credito collegata a una fattura già pagata lascia un credito che
-- in Prima nota si può usare per un'altra fattura dello stesso fornitore.
--
-- Il credito si SPOSTA dalla vecchia quota alla nuova (note_credito_storni): la somma delle quote
-- non supera mai la nota, quindi lo stesso credito non si conta due volte. Disponibile è solo:
--   * la parte della nota non assegnata a nessuna fattura;
--   * la parte di una quota rimasta senza rate (credito_residuo) su una fattura che risulta pagata
--     più del dovuto (dai versamenti), o con tutte le rate pagate.
-- Il solo credito_residuo non basta: su una fattura senza rate vale l'intera quota anche se il
-- debito è già stato ridotto.
--
-- Le funzioni già in produzione si correggono partendo dalla loro definizione (replace mirato):
-- se il testo atteso non c'è, la migrazione si ferma.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

alter table public.prima_nota_gruppi add column if not exists note_credito_spostate jsonb not null default '[]'::jsonb;

-- Quanto di ogni nota GIÀ COLLEGATA si può ancora usare, e da dove si prende
-- (da_riga null = parte non assegnata). Solo importi: chi la chiama filtra le note che può vedere.
create or replace function private.note_credito_disponibile(p_company uuid, p_nota uuid default null)
returns table(nota_id uuid, da_riga uuid, disponibile numeric)
language sql stable security definer set search_path to ''
as $function$
  with collegate as (
    select n.id, public.nota_credito_importo(n.totale_documento, n.imponibile_totale, n.iva_totale, n.ritenuta_importo) as importo
      from public.fatture_ricevute n
     where n.company_id = p_company and (p_nota is null or n.id = p_nota)
       and n.stato <> 'rifiutata' and public.e_nota_credito_ricevuta(n.tipo_documento)
       and not coalesce(n.storico_esterno, false) and n.pagata_il is null
       and exists (select 1 from public.note_credito_storni s where s.company_id = p_company and s.nota_id = n.id)
       -- Rettifica di un costo d'ordine, o rimborso già arrivato in banca: non si sposta da qui.
       and not exists (select 1 from public.note_credito_storni s where s.nota_id = n.id and s.nota_costo_prima is not null)
       and not exists (select 1 from public.bank_reconciliations b
                        where b.company_id = p_company and b.fattura_ricevuta_id = n.id and b.unmatched_at is null)
  ), fatture as (
    select distinct s.fattura_id
      from public.note_credito_storni s join collegate c on c.id = s.nota_id
     where s.company_id = p_company and s.credito_residuo > 0
  ), avanzi as (
    select f.id as fattura_id,
      case
        when coalesce(x.pagato, 0) > 0 and coalesce(x.dovuto, 0) > 0 then greatest(0, x.pagato - x.dovuto)
        when coalesce(x.pagato, 0) > 0 then greatest(0, x.pagato
          + (select coalesce(sum(s.importo), 0) from public.note_credito_storni s where s.fattura_id = f.id)
          - coalesce(f.netto_a_pagare, f.totale_documento - coalesce(f.ritenuta_importo, 0)))
        when exists (select 1 from public.rate_fornitori r where r.fattura_ricevuta_id = f.id and r.stato = 'pagata')
         and not exists (select 1 from public.rate_fornitori r where r.fattura_ricevuta_id = f.id and r.stato not in ('pagata', 'stornata'))
          then (select sum(s.credito_residuo) from public.note_credito_storni s where s.fattura_id = f.id)
        else 0
      end as avanzo
      from fatture t
      join public.fatture_ricevute f on f.id = t.fattura_id and f.company_id = p_company
      left join lateral private.fatture_ricevute_calcola_saldi(p_company, null, f.id) x on true
  ), quote as (
    -- Più note sulla stessa fattura si dividono l'avanzo, senza superarlo.
    select s.nota_id, s.id, s.fattura_id, s.credito_residuo,
      coalesce(sum(s.credito_residuo) over (partition by s.fattura_id order by s.created_at, s.id
        rows between unbounded preceding and 1 preceding), 0) as prima
      from public.note_credito_storni s
     where s.company_id = p_company and s.credito_residuo > 0
       and s.fattura_id in (select fattura_id from fatture)
  )
  select q.nota_id, q.id, round(least(q.credito_residuo, a.avanzo - q.prima), 2)
    from quote q join avanzi a on a.fattura_id = q.fattura_id join collegate c on c.id = q.nota_id
   where least(q.credito_residuo, a.avanzo - q.prima) > 0.004
  union all
  select c.id, null::uuid, round(c.importo - sum(s.importo), 2)
    from collegate c join public.note_credito_storni s on s.nota_id = c.id
   group by c.id, c.importo
  having c.importo - sum(s.importo) > 0.004;
$function$;

-- Le note collegate con un resto, per gli elenchi: invoker, così vale la visibilità di chi guarda.
create or replace function private.note_credito_con_resto(p_company uuid)
returns table(tipo text, id uuid, numero text, data date, controparte text, totale numeric, residuo numeric, order_id uuid, order_code text)
language sql stable security invoker set search_path to ''
as $function$
  select 'nota_credito'::text, n.id, n.numero_fattura, n.data_fattura, n.cedente_ragione_sociale,
         public.nota_credito_importo(n.totale_documento, n.imponibile_totale, n.iva_totale, n.ritenuta_importo),
         d.disponibile, null::uuid, null::text
    from (select x.nota_id, sum(x.disponibile) as disponibile
            from private.note_credito_disponibile(p_company) x group by x.nota_id) d
    join public.fatture_ricevute n on n.id = d.nota_id and n.company_id = p_company;
$function$;

-- Sposta p_importo del credito di una nota già collegata sulla fattura p_fattura.
create or replace function private.nota_credito_usa_resto(p_nota uuid, p_fattura uuid, p_importo numeric, p_gruppo uuid)
returns void
language plpgsql security definer set search_path to '' set lock_timeout to '3s'
as $function$
declare
  n public.fatture_ricevute%rowtype;
  f public.fatture_ricevute%rowtype;
  s public.note_credito_storni%rowtype;
  primo public.note_credito_storni%rowtype;
  v_importo_nota numeric; v_imponibile_nota numeric; v_disponibile numeric; v_resto numeric;
  v_prendi numeric; v_imp numeric; v_rid numeric; v_imp_nuovo numeric := 0; v_testo text;
  v_cost uuid; v_amount numeric; v_nuova uuid; v_fonti jsonb := '[]'::jsonb; r record;
begin
  select * into n from public.fatture_ricevute where id = p_nota for update;
  if not found then raise exception 'Nota di credito non trovata.' using errcode = 'P0002'; end if;
  if not public.puo_registrare_costi(n.company_id) then
    raise exception 'Il tuo ruolo non permette di registrare i costi.' using errcode = '42501';
  end if;
  if private.commercial_rpc_restricted(null::uuid, array[p_nota, p_fattura]) then
    perform private.commercial_rpc_entita_visibili(null::uuid, array[p_nota, p_fattura], 'edit');
  end if;
  if not exists (select 1 from public.prima_nota_gruppi g where g.id = p_gruppo and g.company_id = n.company_id) then
    raise exception 'Movimento non trovato.' using errcode = 'P0002';
  end if;
  if not public.e_nota_credito_ricevuta(n.tipo_documento) or n.stato = 'rifiutata' then
    raise exception 'Questa nota di credito non si può usare.' using errcode = 'P0001';
  end if;
  if p_importo is null or p_importo <= 0 then raise exception 'Importo della nota non valido.' using errcode = '22023'; end if;

  select * into f from public.fatture_ricevute where id = p_fattura for update;
  if not found or f.company_id <> n.company_id then raise exception 'Una fattura non è di questa azienda.' using errcode = '42501'; end if;
  if f.id = n.id or f.stato = 'rifiutata' or public.e_nota_credito_ricevuta(f.tipo_documento) or public.e_autofattura_ricevuta(f.tipo_documento) then
    raise exception 'La fattura % non si può stornare con una nota di credito.', f.numero_fattura using errcode = 'P0001';
  end if;
  if not ((public.partner_tax_key(n.cedente_piva) <> '' and public.partner_tax_key(f.cedente_piva) = public.partner_tax_key(n.cedente_piva))
          or (public.partner_tax_key(n.cedente_cf) <> '' and public.partner_tax_key(f.cedente_cf) = public.partner_tax_key(n.cedente_cf))
          or (n.fornitore_id is not null and f.fornitore_id = n.fornitore_id)) then
    raise exception 'La fattura % è di un altro fornitore.', f.numero_fattura using errcode = 'P0001';
  end if;
  perform 1 from public.note_credito_storni x where x.nota_id = n.id order by x.id for update;
  if exists (select 1 from public.note_credito_storni x where x.nota_id = n.id and x.fattura_id = f.id) then
    raise exception 'La nota di credito è già collegata alla fattura %: usa il resto su un''altra.', f.numero_fattura using errcode = 'P0001';
  end if;
  if p_importo + (select coalesce(sum(x.importo), 0) from public.note_credito_storni x where x.fattura_id = f.id)
       > abs(coalesce(f.totale_documento, 0)) + 0.01 then
    raise exception 'La fattura % non può ricevere un importo così alto.', f.numero_fattura using errcode = 'P0001';
  end if;
  select coalesce(sum(d.disponibile), 0) into v_disponibile from private.note_credito_disponibile(n.company_id, n.id) d;
  if p_importo > v_disponibile + 0.004 then
    raise exception 'Della nota di credito % restano da usare % €.', n.numero_fattura,
      replace(to_char(v_disponibile, 'FM999999990.00'), '.', ',') using errcode = '22023';
  end if;

  v_cost := f.company_cost_id;
  if v_cost is null and not coalesce(f.storico_esterno, false) then
    v_cost := (public.contabilizza_fattura_ricevuta(f.id)->>'company_cost_id')::uuid;
  end if;

  v_importo_nota := public.nota_credito_importo(n.totale_documento, n.imponibile_totale, n.iva_totale, n.ritenuta_importo);
  v_imponibile_nota := abs(coalesce(n.imponibile_totale, coalesce(n.totale_documento, 0) - coalesce(n.iva_totale, 0)));
  select * into primo from public.note_credito_storni x where x.nota_id = n.id order by x.created_at, x.id limit 1;

  -- Prima il credito rimasto sulle fatture pagate, poi la parte mai assegnata.
  v_resto := p_importo;
  for r in select d.da_riga, d.disponibile from private.note_credito_disponibile(n.company_id, n.id) d
            where d.da_riga is not null order by d.da_riga
  loop
    exit when v_resto <= 0;
    select * into s from public.note_credito_storni where id = r.da_riga;
    v_prendi := least(r.disponibile, v_resto);
    v_imp := round(s.imponibile * v_prendi / s.importo, 2);
    v_rid := round(s.costo_ridotto_di * v_prendi / s.importo, 2);
    v_testo := case when s.costo_nota is not null and s.costo_ridotto_di - v_rid > 0 then
      replace(s.costo_nota, 'Ridotto di ' || replace(to_char(s.costo_ridotto_di, 'FM999999990.00'), '.', ',') || ' €',
                            'Ridotto di ' || replace(to_char(s.costo_ridotto_di - v_rid, 'FM999999990.00'), '.', ',') || ' €') end;
    if s.company_cost_id is not null and v_rid > 0 then
      update public.company_costs
         set amount = coalesce(amount, 0) + v_rid,
             notes = case when s.costo_nota is null then notes else nullif(replace(coalesce(notes, ''), s.costo_nota, coalesce(v_testo, '')), '') end,
             updated_at = now()
       where id = s.company_cost_id;
    end if;
    if v_prendi >= s.importo then
      delete from public.note_credito_storni where id = s.id;
    else
      update public.note_credito_storni
         set importo = importo - v_prendi, imponibile = greatest(0, imponibile - v_imp),
             costo_ridotto_di = greatest(0, costo_ridotto_di - v_rid),
             credito_residuo = greatest(0, credito_residuo - v_prendi), costo_nota = v_testo
       where id = s.id;
    end if;
    v_fonti := v_fonti || jsonb_build_object('riga', to_jsonb(s), 'preso', v_prendi, 'imponibile', v_imp, 'costo', v_rid);
    v_imp_nuovo := v_imp_nuovo + v_imp;
    v_resto := v_resto - v_prendi;
  end loop;
  if v_resto > 0 then
    v_imp_nuovo := v_imp_nuovo + least(round(v_imponibile_nota * v_resto / v_importo_nota, 2),
      greatest(0, v_imponibile_nota - v_imp_nuovo - (select coalesce(sum(x.imponibile), 0) from public.note_credito_storni x where x.nota_id = n.id)));
  end if;

  v_rid := 0; v_testo := null;
  if v_cost is not null then
    select amount into v_amount from public.company_costs where id = v_cost for update;
    v_rid := greatest(0, least(v_imp_nuovo, coalesce(v_amount, 0)));
    v_testo := 'Ridotto di ' || replace(to_char(v_rid, 'FM999999990.00'), '.', ',') || ' € dalla nota di credito '
               || coalesce(n.numero_fattura, '') || ' del ' || to_char(n.data_fattura, 'DD/MM/YYYY');
    update public.company_costs
       set amount = coalesce(amount, 0) - v_rid, notes = coalesce(notes || ' · ', '') || v_testo, updated_at = now()
     where id = v_cost;
  end if;
  insert into public.note_credito_storni
    (company_id, nota_id, fattura_id, company_cost_id, importo, imponibile, costo_ridotto_di, costo_nota,
     nota_stato_prima, nota_costo_prima, fattura_stato_prima, creato_da)
  values (n.company_id, n.id, f.id, v_cost, p_importo, v_imp_nuovo, v_rid, v_testo,
     primo.nota_stato_prima, primo.nota_costo_prima, null, auth.uid())
  returning id into v_nuova;
  if not (coalesce(f.storico_esterno, false) and f.company_cost_id is null) then
    perform public.nota_credito_riduci_rate(v_nuova, p_importo);
  end if;
  perform public.nota_credito_riallinea(n.id, primo.nota_stato_prima, primo.nota_costo_prima);

  -- Annullando il movimento si torna indietro solo di questo, non si scollega tutta la nota.
  update public.prima_nota_gruppi
     set note_credito = array_remove(note_credito, n.id),
         note_credito_spostate = note_credito_spostate || jsonb_build_object('nota', n.id, 'storno', v_nuova,
           'stato_prima', primo.nota_stato_prima, 'costo_prima', primo.nota_costo_prima, 'fonti', v_fonti)
   where id = p_gruppo;
end
$function$;

create or replace function private.nota_credito_annulla_resto(p_gruppo uuid)
returns void
language plpgsql security definer set search_path to ''
as $function$
declare g public.prima_nota_gruppi%rowtype; m jsonb; fonte jsonb; s public.note_credito_storni%rowtype;
begin
  select * into g from public.prima_nota_gruppi where id = p_gruppo;
  if not found then return; end if;
  if not public.puo_registrare_costi(g.company_id) then
    raise exception 'Il tuo ruolo non permette di registrare i costi.' using errcode = '42501';
  end if;
  for m in select value from jsonb_array_elements(g.note_credito_spostate) loop
    -- Se la nota è stata scollegata o rifatta a mano nel frattempo, quella riga non c'è più: non si tocca niente.
    continue when not exists (select 1 from public.note_credito_storni x
                               where x.id = (m->>'storno')::uuid and x.company_id = g.company_id);
    perform public.nota_credito_annulla_storno((m->>'storno')::uuid, false);
    for fonte in select value from jsonb_array_elements(m->'fonti') loop
      s := jsonb_populate_record(null::public.note_credito_storni, fonte->'riga');
      if s.company_cost_id is not null and (fonte->>'costo')::numeric > 0 then
        update public.company_costs set amount = coalesce(amount, 0) - (fonte->>'costo')::numeric, updated_at = now()
         where id = s.company_cost_id;
      end if;
      if exists (select 1 from public.note_credito_storni x where x.id = s.id) then
        update public.note_credito_storni
           set importo = importo + (fonte->>'preso')::numeric, imponibile = imponibile + (fonte->>'imponibile')::numeric,
               costo_ridotto_di = costo_ridotto_di + (fonte->>'costo')::numeric,
               credito_residuo = credito_residuo + (fonte->>'preso')::numeric, costo_nota = s.costo_nota
         where id = s.id;
      else
        insert into public.note_credito_storni select (s).*;
      end if;
    end loop;
    perform public.nota_credito_riallinea((m->>'nota')::uuid, m->>'stato_prima', (m->>'costo_prima')::uuid);
  end loop;
end
$function$;

revoke all on function private.note_credito_disponibile(uuid, uuid) from public, anon;
revoke all on function private.note_credito_con_resto(uuid) from public, anon;
revoke all on function private.nota_credito_usa_resto(uuid, uuid, numeric, uuid) from public, anon;
revoke all on function private.nota_credito_annulla_resto(uuid) from public, anon;
grant execute on function private.note_credito_disponibile(uuid, uuid) to authenticated, service_role;
grant execute on function private.note_credito_con_resto(uuid) to authenticated, service_role;
grant execute on function private.nota_credito_usa_resto(uuid, uuid, numeric, uuid) to authenticated, service_role;
grant execute on function private.nota_credito_annulla_resto(uuid) to authenticated, service_role;

-- Gli esecutori del registro (autorizzazioni per azione) chiamano le stesse funzioni.
do $grants$
declare r text;
begin
  foreach r in array array['eic_ledger_split_executor', 'eic_ledger_reversal_executor'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('grant execute on function private.note_credito_disponibile(uuid, uuid), private.note_credito_con_resto(uuid), private.nota_credito_usa_resto(uuid, uuid, numeric, uuid), private.nota_credito_annulla_resto(uuid) to %I', r);
    end if;
  end loop;
end $grants$;

do $patch$
declare
  v_nome text; v_def text; v_nuovo text;
  -- Le copie private hanno nel nome il numero interno della funzione pubblica, diverso in ogni
  -- database: si leggono dal corpo della funzione pubblica.
  v_aperti text := pg_get_functiondef('public.prima_nota_documenti_aperti(uuid,text)'::regprocedure);
  v_annulla text := pg_get_functiondef('public.prima_nota_annulla_gruppo(uuid,text)'::regprocedure);
  v_raw text; v_rls text; v_raw_annulla text;
begin
  v_raw := 'private.' || (regexp_match(v_aperti, 'commercial_raw_rpc_[0-9]+'))[1];
  v_rls := 'private.' || (regexp_match(v_aperti, 'commercial_rls_rpc_[0-9]+'))[1];
  v_raw_annulla := 'private.' || (regexp_match(v_annulla, 'commercial_raw_rpc_[0-9]+'))[1];
  if v_raw is null or v_rls is null or v_raw_annulla is null then
    raise exception 'Copie private delle funzioni di Prima nota non trovate';
  end if;

  -- 1) I tre elenchi di Prima nota mostrano anche le note collegate con un resto.
  foreach v_nome in array array[v_raw, v_rls, 'public.authorization_ledger_open_documents'] loop
    v_def := pg_get_functiondef(v_nome::regproc);
    continue when position('note_credito_con_resto' in v_def) > 0;
    v_nuovo := regexp_replace(v_def, '(n\.ritenuta_importo\) > 0\.005);(\s*END)',
      E'\\1\n  UNION ALL\n  SELECT * FROM private.note_credito_con_resto(p_company) WHERE p_direction = ''uscita'';\\2');
    if v_nuovo = v_def then raise exception 'Definizione inattesa di %', v_nome; end if;
    execute v_nuovo;
  end loop;

  -- 2) La registrazione: una nota già collegata usa il resto invece di essere rifiutata.
  v_def := pg_get_functiondef('private.prima_nota_divisa_scrivi'::regproc);
  if position('nota_credito_usa_resto' in v_def) = 0 then
    v_nuovo := regexp_replace(v_def,
      'IF EXISTS \(SELECT 1 FROM public\.note_credito_storni s WHERE s\.nota_id = \(q->>''id''\)::uuid\) THEN\s*RAISE EXCEPTION [^;]+;\s*END IF;\s*(PERFORM public\.nota_credito_collega\([^;]+;)',
      E'IF EXISTS (SELECT 1 FROM public.note_credito_storni s WHERE s.nota_id = (q->>''id'')::uuid) THEN\n      PERFORM private.nota_credito_usa_resto((q->>''id'')::uuid, (q->>''fattura_id'')::uuid, round((q->>''importo'')::numeric, 2), v_gruppo);\n    ELSE\n      \\1\n    END IF;');
    if v_nuovo = v_def then raise exception 'Definizione inattesa di prima_nota_divisa_scrivi'; end if;
    execute v_nuovo;
  end if;

  -- 3) L'annullo del movimento restituisce il credito spostato.
  v_def := pg_get_functiondef(v_raw_annulla::regproc);
  if position('nota_credito_annulla_resto' in v_def) = 0 then
    v_nuovo := replace(v_def, 'UPDATE public.prima_nota_gruppi SET annullato_il',
      E'PERFORM private.nota_credito_annulla_resto(g.id);\n  UPDATE public.prima_nota_gruppi SET annullato_il');
    if v_nuovo = v_def then raise exception 'Definizione inattesa di %', v_raw_annulla; end if;
    execute v_nuovo;
  end if;
end $patch$;
