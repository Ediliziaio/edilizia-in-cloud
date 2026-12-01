-- ============================================================================
-- La correzione: un clic, una traccia, e si disfa (01/12/2026)
-- ----------------------------------------------------------------------------
-- `distinta_confronto` dice a quale famiglia appartiene una differenza e cosa
-- propone. Qui la proposta diventa un fatto, e resta scritto chi, quando e da
-- quale documento. Sei famiglie su otto aspettano questo clic: il sistema
-- propone, una persona decide, e quello che la persona scrive vince.
--
-- Le cinque azioni, e cosa toccano:
--   spezza_rata      una rata diventa N rate con gli importi e le date che la
--                    persona ha davanti. Gli importi devono fare, al centesimo,
--                    la rata di partenza: una rata spezzata che cambia il totale
--                    sarebbe un debito cambiato di nascosto.
--   correggi_metodo  la rata passa a Ri.Ba. (o a RID): la banca l'ha ritirata,
--                    e il nostro «bonifico» era sbagliato.
--   sposta_scadenza  la scadenza va dove la banca ha presentato l'effetto.
--   scrivi_netto     l'importo della rata diventa quello che la banca ha
--                    addebitato: è il netto a pagare (ritenuta, bollo) o
--                    l'arrotondamento. Le sole due famiglie che si chiudono
--                    da sé, perché la prova è esatta.
--   riapri_insoluto  le rate tornate indietro tornano aperte, e il debito
--                    verso il fornitore con loro.
--   accetta_senza_modifica  la differenza ha un nome e nessun dato da cambiare
--                    («non è partita», «la fattura non ce l'abbiamo»): si
--                    scrive il perché e la riga esce da «da decidere». Non è
--                    uno scarto che sparisce: è una decisione firmata.
--
-- SI DISFA. `prima` conserva com'erano le rate; `distinta_correzione_disfa` le
-- rimette come stavano e rifiuta se nel frattempo qualcuno ha pagato: una rata
-- già chiusa non si riapre da qui, si passa dalla riconciliazione.
-- ============================================================================

create or replace function public.distinta_correggi(
  p_movimento uuid,
  p_famiglia text,
  p_azione text,
  p_dati jsonb
) returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  t public.bank_transactions;
  r public.rate_fornitori;
  v_rata uuid;
  v_doc uuid;
  v_effetti jsonb;
  v_prima jsonb;
  v_dopo jsonb := '{}'::jsonb;
  v_nota text;
  v_importi numeric[];
  v_scadenze date[];
  v_somma numeric;
  v_nuove uuid[] := '{}';
  v_nuova uuid;
  v_numero integer;
  v_i integer;
  v_k integer;
  v_metodo text;
  v_scadenza date;
  v_importo numeric;
  v_id uuid;
  v_accordo jsonb := 'null'::jsonb;
  v_forn uuid;
  v_forn_nome text;
  v_forn_gg integer;
  v_forn_met text;
  v_data_fattura date;
begin
  select * into t from public.bank_transactions where id = p_movimento;
  if not found then
    raise exception 'Movimento bancario non trovato' using errcode = 'P0002';
  end if;
  if not (public.ai_is_service_role()
       or public.has_role(auth.uid(), 'super_admin'::public.app_role)
       or (public.puo_vedere_costi(t.company_id) and not public.utente_sola_lettura(t.company_id))) then
    raise exception 'Non hai il permesso di lavorare sui costi di questa azienda.' using errcode = '42501';
  end if;
  if jsonb_typeof(coalesce(p_dati, 'null'::jsonb)) <> 'object' then
    raise exception 'Servono i dati della correzione.' using errcode = '22023';
  end if;

  v_rata := nullif(p_dati->>'rata_id', '')::uuid;
  v_doc := nullif(p_dati->>'documento_id', '')::uuid;
  v_nota := nullif(btrim(coalesce(p_dati->>'nota', '')), '');
  v_effetti := case when jsonb_typeof(coalesce(p_dati->'effetti', 'null'::jsonb)) = 'array'
                    then p_dati->'effetti' else '[]'::jsonb end;

  -- Gli effetti citati devono venire da un documento di QUESTO addebito:
  -- altrimenti la traccia direbbe il falso su dove è nata la correzione.
  if jsonb_array_length(v_effetti) > 0 and exists (
    select 1 from jsonb_array_elements(v_effetti) e
    where nullif(e->>'id', '') is not null
      and not exists (select 1 from public.distinta_effetti_documento x
                       where x.id = (e->>'id')::uuid and x.movimento_id = p_movimento)) then
    raise exception 'Uno degli effetti citati non appartiene a questo addebito.' using errcode = '22023';
  end if;

  if v_rata is not null then
    select * into r from public.rate_fornitori
     where id = v_rata and company_id = t.company_id;
    if not found then
      raise exception 'Rata non trovata in questa azienda.' using errcode = 'P0002';
    end if;
    if p_azione <> 'accetta_senza_modifica' and r.stato in ('pagata', 'stornata') then
      raise exception 'Questa rata è già %: una correzione qui non cambierebbe il pagamento. Passa dalla riconciliazione.',
        r.stato using errcode = '22023';
    end if;
    v_prima := jsonb_build_object(
      'rata_id', r.id, 'importo', r.importo, 'scadenza', r.scadenza,
      'metodo', r.metodo, 'stato', r.stato, 'numero', r.numero, 'nota', r.nota);
  else
    if p_azione <> 'accetta_senza_modifica' then
      raise exception 'Questa correzione ha bisogno di una rata.' using errcode = '22023';
    end if;
    v_prima := '{}'::jsonb;
  end if;

  if p_azione = 'spezza_rata' then
    select array_agg(round(x::numeric, 2) order by ord), count(*)
      into v_importi, v_i
      from jsonb_array_elements_text(coalesce(p_dati->'importi', '[]'::jsonb)) with ordinality as q(x, ord);
    if coalesce(v_i, 0) < 2 then
      raise exception 'Per spezzare una rata servono almeno due importi.' using errcode = '22023';
    end if;
    if v_i > 24 then
      raise exception 'Troppe rate in una volta (%).', v_i using errcode = '22023';
    end if;
    select array_agg(x::date order by ord) into v_scadenze
      from jsonb_array_elements_text(coalesce(p_dati->'scadenze', '[]'::jsonb)) with ordinality as q(x, ord);
    -- Le date le mette la persona: dedurle sarebbe inventare una scadenza, che
    -- su questo progetto è già costato 147.424,82 € di rate senza data.
    if coalesce(array_length(v_scadenze, 1), 0) <> v_i then
      raise exception 'Servono tante scadenze quante sono le rate (% importi, % scadenze).',
        v_i, coalesce(array_length(v_scadenze, 1), 0) using errcode = '22023';
    end if;
    select sum(x) into v_somma from unnest(v_importi) x;
    if round(v_somma, 2) is distinct from round(r.importo, 2) then
      raise exception 'Gli importi fanno % € e la rata è di % €: spezzandola il totale non può cambiare.',
        private.euro_it(v_somma), private.euro_it(r.importo) using errcode = '22023';
    end if;
    if exists (select 1 from unnest(v_importi) x where x <= 0) then
      raise exception 'Una rata da zero (o negativa) non è una rata.' using errcode = '22023';
    end if;

    -- Spesso la rata da spezzare dice anche «bonifico» mentre la banca l'ha
    -- ritirata come Ri.Ba. (GALIMBERTI FTV/00843): un clic sistema entrambe le
    -- cose, perché sono lo stesso sbaglio visto da due lati.
    v_metodo := nullif(p_dati->>'metodo', '');
    if v_metodo is not null and v_metodo not in ('riba', 'rid') then
      raise exception 'Da una distinta il metodo si corregge in Ri.Ba. o RID, non in %.', v_metodo
        using errcode = '22023';
    end if;
    select coalesce(max(numero), 0) into v_numero
      from public.rate_fornitori where company_cost_id = r.company_cost_id;
    update public.rate_fornitori
       set importo = v_importi[1], scadenza = v_scadenze[1],
           metodo = coalesce(v_metodo, metodo, 'riba'),
           nota = left(btrim(coalesce(nota || ' · ', '') ||
                  format('Spezzata in %s dalla distinta del %s', v_i,
                         to_char(t.booking_date, 'DD/MM/YYYY'))), 500)
     where id = r.id;
    for v_k in 2..coalesce(array_length(v_importi, 1), 0) loop
      insert into public.rate_fornitori
        (company_id, company_cost_id, fattura_ricevuta_id, numero, scadenza, importo,
         metodo, iban, stato, origine, nota)
      values
        (r.company_id, r.company_cost_id, r.fattura_ricevuta_id, v_numero + v_k - 1,
         v_scadenze[v_k], v_importi[v_k], coalesce(v_metodo, r.metodo, 'riba'), r.iban, 'da_pagare',
         r.origine,
         format('Nata spezzando la rata %s dalla distinta del %s', r.numero,
                to_char(t.booking_date, 'DD/MM/YYYY')))
      returning id into v_nuova;
      v_nuove := v_nuove || v_nuova;
    end loop;
    v_dopo := jsonb_build_object('rate_nuove', to_jsonb(v_nuove),
                                 'importi', to_jsonb(v_importi), 'scadenze', to_jsonb(v_scadenze),
                                 'metodo', v_metodo);
    v_importo := r.importo;

    -- L'ACCORDO NASCE QUI. La prima volta che una distinta rivela «questa
    -- fattura la paga in tre», il fornitore ha un patto che nessuna causale
    -- dirà mai. Su Impresa Vulcano gli accordi sono zero su 504 fornitori, ed
    -- è la ragione per cui il sistema non può indovinare CAME in tre.
    -- Qui si PROPONE, non si scrive: la conferma è `accordi_fornitori_conferma`,
    -- un clic di una persona. E si propone solo quello che quei campi sanno
    -- tenere — i giorni e il metodo: il NUMERO di rate non ha una colonna, e
    -- inventargliene una che nessuno legge sarebbe peggio di non averla.
    select s.id, s.name, s.termini_giorni, s.payment_method
      into v_forn, v_forn_nome, v_forn_gg, v_forn_met
      from public.company_costs c
      join public.suppliers s on s.id = c.supplier_id and s.company_id = t.company_id
     where c.id = r.company_cost_id and c.company_id = t.company_id;
    if v_forn is not null then
      select f.data_fattura into v_data_fattura
        from public.fatture_ricevute f
       where f.id = r.fattura_ricevuta_id and f.company_id = t.company_id;
      v_accordo := jsonb_build_object(
        'fornitore_id', v_forn,
        'fornitore', v_forn_nome,
        'rate', v_i,
        -- I giorni della PRIMA rata dalla data della fattura: è il solo numero
        -- che si può dedurre senza indovinare.
        'giorni', case when v_data_fattura is not null
                       then greatest(0, (v_scadenze[1] - v_data_fattura)) end,
        'metodo', coalesce(v_metodo, r.metodo, 'riba'),
        'giorni_adesso', v_forn_gg,
        'metodo_adesso', v_forn_met,
        -- Da proporre solo se non c'è già un accordo scritto: quello che una
        -- persona ha scritto vince, e non si sovrascrive al giro dopo.
        'da_scrivere', (v_forn_gg is null or v_forn_met is null
                        or v_forn_met not in ('riba', 'rid')));
    end if;

  elsif p_azione = 'correggi_metodo' then
    v_metodo := coalesce(nullif(p_dati->>'metodo', ''), 'riba');
    if v_metodo not in ('riba', 'rid') then
      raise exception 'Da una distinta si corregge il metodo in Ri.Ba. o RID, non in %.', v_metodo
        using errcode = '22023';
    end if;
    update public.rate_fornitori set metodo = v_metodo where id = r.id;
    v_dopo := jsonb_build_object('metodo', v_metodo);
    v_importo := r.importo;

  elsif p_azione = 'sposta_scadenza' then
    v_scadenza := nullif(p_dati->>'scadenza', '')::date;
    if v_scadenza is null then
      raise exception 'Serve la nuova scadenza.' using errcode = '22023';
    end if;
    if v_scadenza < date '2000-01-01' or v_scadenza > date '2100-01-01' then
      raise exception 'Scadenza fuori da ogni anno plausibile: %.', v_scadenza using errcode = '22023';
    end if;
    update public.rate_fornitori set scadenza = v_scadenza where id = r.id;
    v_dopo := jsonb_build_object('scadenza', v_scadenza);
    v_importo := r.importo;

  elsif p_azione = 'scrivi_netto' then
    v_importo := round(nullif(p_dati->>'importo', '')::numeric, 2);
    if v_importo is null or v_importo <= 0 then
      raise exception 'Serve l''importo che la banca ha addebitato.' using errcode = '22023';
    end if;
    -- Un «netto» che si allontana più del 20% dalla rata non è una ritenuta né
    -- un arrotondamento: è un'altra fattura, e qui non si scrive.
    if abs(v_importo - r.importo) > round(r.importo * 0.2, 2) then
      raise exception 'Fra la rata (% €) e l''importo della banca (% €) c''è troppa differenza perché sia un netto a pagare.',
        private.euro_it(r.importo), private.euro_it(v_importo) using errcode = '22023';
    end if;
    update public.rate_fornitori
       set importo = v_importo,
           nota = left(btrim(coalesce(nota || ' · ', '') ||
                  format('%s: da %s € a %s €',
                         case p_famiglia when 'ritenuta_o_bollo' then 'Netto a pagare'
                                         else 'Arrotondamento o sconto' end,
                         private.euro_it(r.importo), private.euro_it(v_importo))), 500)
     where id = r.id;
    v_dopo := jsonb_build_object('importo', v_importo);

  elsif p_azione = 'riapri_insoluto' then
    update public.rate_fornitori set stato = 'insoluta' where id = r.id;
    v_dopo := jsonb_build_object('stato', 'insoluta');
    v_importo := r.importo;

  elsif p_azione = 'accetta_senza_modifica' then
    if v_nota is null then
      raise exception 'Una differenza si accetta solo con il perché scritto.' using errcode = '22023';
    end if;
    v_importo := coalesce(round(nullif(p_dati->>'importo', '')::numeric, 2),
                          case when v_rata is not null then r.importo end);

  else
    raise exception 'Azione sconosciuta: %.', p_azione using errcode = '22023';
  end if;

  insert into public.distinta_correzioni
    (company_id, movimento_id, documento_id, famiglia, azione, rata_id,
     fornitore_id, fattura_ricevuta_id, effetti, prima, dopo, importo, nota, fatta_da)
  values
    (t.company_id, p_movimento, v_doc, p_famiglia, p_azione, v_rata,
     coalesce(nullif(p_dati->>'fornitore_id', '')::uuid, v_forn),
     case when v_rata is not null then r.fattura_ricevuta_id end,
     v_effetti, v_prima, v_dopo, v_importo, v_nota, auth.uid())
  returning id into v_id;

  return jsonb_build_object('correzione_id', v_id, 'azione', p_azione,
                            'famiglia', p_famiglia, 'rate_nuove', v_dopo->'rate_nuove',
                            'accordo', v_accordo);
end
$$;

revoke all on function public.distinta_correggi(uuid, text, text, jsonb) from public, anon;
grant execute on function public.distinta_correggi(uuid, text, text, jsonb) to authenticated, service_role;

comment on function public.distinta_correggi(uuid, text, text, jsonb) is
  'Applica una correzione proposta dal classificatore di una distinta Ri.Ba. (spezza una rata, corregge il metodo o la scadenza, scrive il netto, riapre un insoluto, o accetta la differenza col perché scritto) e ne conserva la traccia, con quello che serve per disfarla.';

-- ----------------------------------------------------------------------------
-- La via di ritorno
-- ----------------------------------------------------------------------------

create or replace function public.distinta_correzione_disfa(p_correzione uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  c public.distinta_correzioni;
  v_rata uuid;
  v_quante integer := 0;
  v_stato text;
begin
  select * into c from public.distinta_correzioni where id = p_correzione;
  if not found then
    raise exception 'Correzione non trovata' using errcode = 'P0002';
  end if;
  if not (public.ai_is_service_role()
       or public.has_role(auth.uid(), 'super_admin'::public.app_role)
       or (public.puo_vedere_costi(c.company_id) and not public.utente_sola_lettura(c.company_id))) then
    raise exception 'Non hai il permesso di lavorare sui costi di questa azienda.' using errcode = '42501';
  end if;
  if c.disfatta_il is not null then
    return jsonb_build_object('correzione_id', c.id, 'disfatta', false);
  end if;

  if c.rata_id is not null and c.azione <> 'accetta_senza_modifica' then
    select stato into v_stato from public.rate_fornitori
     where id = c.rata_id and company_id = c.company_id;
    if v_stato is null then
      raise exception 'La rata di questa correzione non esiste più.' using errcode = 'P0002';
    end if;
    -- Una rata pagata nel frattempo non si rimette come era: il pagamento
    -- vale più della correzione, e si disfà dalla riconciliazione.
    if v_stato in ('pagata', 'stornata') then
      raise exception 'La rata è stata % dopo questa correzione: disfà prima il pagamento.', v_stato
        using errcode = '22023';
    end if;
  end if;

  if c.azione = 'spezza_rata' then
    for v_rata in select (x)::uuid from jsonb_array_elements_text(coalesce(c.dopo->'rate_nuove', '[]'::jsonb)) x loop
      select stato into v_stato from public.rate_fornitori where id = v_rata and company_id = c.company_id;
      if v_stato is null then continue; end if;
      if v_stato in ('pagata', 'stornata') then
        raise exception 'Una delle rate nate dalla spezzatura è %: disfà prima il pagamento.', v_stato
          using errcode = '22023';
      end if;
      delete from public.rate_fornitori where id = v_rata and company_id = c.company_id;
      v_quante := v_quante + 1;
    end loop;
    update public.rate_fornitori
       set importo = (c.prima->>'importo')::numeric,
           scadenza = nullif(c.prima->>'scadenza', '')::date,
           metodo = nullif(c.prima->>'metodo', ''),
           nota = nullif(c.prima->>'nota', '')
     where id = c.rata_id and company_id = c.company_id;

  elsif c.azione = 'correggi_metodo' then
    update public.rate_fornitori set metodo = nullif(c.prima->>'metodo', '')
     where id = c.rata_id and company_id = c.company_id;

  elsif c.azione = 'sposta_scadenza' then
    update public.rate_fornitori set scadenza = nullif(c.prima->>'scadenza', '')::date
     where id = c.rata_id and company_id = c.company_id;

  elsif c.azione = 'scrivi_netto' then
    update public.rate_fornitori
       set importo = (c.prima->>'importo')::numeric, nota = nullif(c.prima->>'nota', '')
     where id = c.rata_id and company_id = c.company_id;

  elsif c.azione = 'riapri_insoluto' then
    update public.rate_fornitori set stato = coalesce(nullif(c.prima->>'stato', ''), 'da_pagare')
     where id = c.rata_id and company_id = c.company_id;
  end if;

  update public.distinta_correzioni
     set disfatta_il = now(), disfatta_da = auth.uid()
   where id = p_correzione;

  return jsonb_build_object('correzione_id', c.id, 'disfatta', true, 'rate_cancellate', v_quante);
end
$$;

revoke all on function public.distinta_correzione_disfa(uuid) from public, anon;
grant execute on function public.distinta_correzione_disfa(uuid) to authenticated, service_role;

comment on function public.distinta_correzione_disfa(uuid) is
  'Rimette le rate come stavano prima di una correzione di distinta e segna la correzione disfatta. Rifiuta se nel frattempo la rata è stata pagata o stornata.';

-- ----------------------------------------------------------------------------
-- Chiudere la distinta
-- ----------------------------------------------------------------------------
-- Il comando che c'era già (`distinta_abbina`) pretende la somma al centesimo,
-- e continua a pretenderla. Qui si aggiunge quello che manca prima: niente di
-- aperto da decidere, e le due famiglie con la prova esatta scritte in
-- automatico (la ritenuta, l'arrotondamento sotto l'euro). Dopo, la somma
-- torna davvero — non perché l'abbiamo pareggiata, ma perché le rate adesso
-- dicono quello che la banca ha addebitato.

create or replace function public.distinta_chiudi(p_movimento uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_confronto jsonb;
  v_riga jsonb;
  v_auto integer := 0;
  v_rate uuid[];
begin
  v_confronto := public.distinta_confronto(p_movimento);
  if v_confronto->>'strumento' is null then
    raise exception 'Questo movimento non è una distinta Ri.Ba. né un addebito RID.' using errcode = '22023';
  end if;
  if (v_confronto->>'da_decidere')::int > 0 then
    raise exception 'Restano % differenze da decidere: finché hanno un nome ma non una decisione, la distinta non si chiude.',
      v_confronto->>'da_decidere' using errcode = '22023';
  end if;

  -- Le correzioni che si scrivono da sé, una per una e con la loro traccia.
  for v_riga in select x from jsonb_array_elements(v_confronto->'righe') x loop
    if coalesce((v_riga->>'automatica')::boolean, false)
       and v_riga->>'azione' = 'scrivi_netto'
       and nullif(v_riga->'nostro'->>'rata_id', '') is not null then
      perform public.distinta_correggi(
        p_movimento, v_riga->>'famiglia', 'scrivi_netto',
        jsonb_build_object(
          'rata_id', v_riga->'nostro'->>'rata_id',
          'importo', v_riga->'loro'->>'importo',
          'effetti', jsonb_build_array(jsonb_build_object('id', v_riga->'loro'->>'effetto_id')),
          'nota', v_riga->>'prova'));
      v_auto := v_auto + 1;
    end if;
  end loop;

  -- La proposta si rilegge dopo le correzioni: gli importi sono cambiati.
  select array_agg((r->>'rata_id')::uuid) into v_rate
  from jsonb_array_elements(public.distinta_proposta(p_movimento)->'rate') r
  where r->>'via' is not null;

  return public.distinta_abbina(p_movimento, coalesce(v_rate, '{}'::uuid[]))
         || jsonb_build_object('correzioni_automatiche', v_auto);
end
$$;

revoke all on function public.distinta_chiudi(uuid) from public, anon;
grant execute on function public.distinta_chiudi(uuid) to authenticated, service_role;

comment on function public.distinta_chiudi(uuid) is
  'Chiude una distinta Ri.Ba./RID dopo il confronto con i documenti: rifiuta se resta qualcosa da decidere, scrive le due famiglie con la prova esatta (ritenuta o bollo, arrotondamento sotto l''euro) lasciandone traccia, poi passa da distinta_abbina — che continua a pretendere la somma al centesimo.';

notify pgrst, 'reload schema';
