-- ============================================================================
-- Le rate lette dall'XML: dopo la causale, le frasi di pagamento immediato
-- (30/11/2026)
-- ----------------------------------------------------------------------------
-- `rate_pagamento_da_xml` ha già due letture: i `DettaglioPagamento`, e — se
-- nessuno di quelli porta una data — la `Causale` del documento. Qui si
-- aggiunge il terzo gradino, nell'ordine che conta:
--
--   1. DataScadenzaPagamento (o DataRiferimento + GiorniTermini)
--   2. le rate scritte a parole nella Causale   → `scadenze_da_causale`
--   3. le frasi di pagamento contestuale        → `pagamento_immediato_da_testo`
--   4. (fuori da qui, in `crea_rate_fornitore`) l'accordo del fornitore
--
-- La causale viene prima delle frasi perché è più precisa: dichiara le date e
-- gli importi. Una frase dice solo «alla ricezione». E l'accordo del fornitore
-- viene per ultimo, perché è l'unica delle quattro che non è scritta su QUESTA
-- fattura: è una regola generale, e una regola generale non può smentire ciò
-- che il documento dichiara.
--
-- I testi liberi si prendono dall'XML ANALIZZATO (Causale e descrizioni delle
-- righe del corpo giusto), mai da `xml_raw`: là dentro c'è il PDF allegato in
-- base64 e una ricerca testuale pesca qualunque cosa.
-- ============================================================================

create or replace function public.rate_pagamento_da_xml(p_xml text, p_indice_corpo integer DEFAULT 0)
returns jsonb
language plpgsql
stable
set search_path to ''
as $$
declare
  v_testo   text;
  v_doc     xml;
  v_corpo   xml;
  v_rata    xml;
  v_out     jsonb := '[]'::jsonb;
  v_scad    text;
  v_giorni  text;
  v_rif     text;
  v_imp     text;
  v_data    date;
  v_cond    text;
  v_causale text;
  v_dataf   text;
  v_tot     text;
  v_totale  numeric;
  v_testi   jsonb;
  v_liberi  text[];
  v_mp      text;
  v_iban    text;
  v_e       jsonb;
begin
  if p_xml is null or btrim(p_xml) = '' then
    return v_out;
  end if;
  v_testo := regexp_replace(p_xml, '^' || chr(65279), '');
  v_testo := regexp_replace(v_testo, '^\s*<\?xml[^>]*\?>', '');
  begin
    v_doc := xmlparse(document v_testo);
  exception when others then
    return v_out;
  end;

  v_corpo := (xpath('(//*[local-name()="FatturaElettronicaBody"])['
                    || (coalesce(p_indice_corpo, 0) + 1) || ']', v_doc))[1];
  if v_corpo is null then
    return v_out;
  end if;

  v_cond := nullif(btrim((xpath(
    'string(//*[local-name()="DatiPagamento"]/*[local-name()="CondizioniPagamento"])',
    v_corpo))[1]::text), '');

  for v_rata in
    select unnest(xpath('//*[local-name()="DettaglioPagamento"]', v_corpo))
  loop
    v_scad   := nullif(btrim((xpath('string(/*/*[local-name()="DataScadenzaPagamento"])', v_rata))[1]::text), '');
    v_giorni := nullif(btrim((xpath('string(/*/*[local-name()="GiorniTerminiPagamento"])', v_rata))[1]::text), '');
    v_rif    := nullif(btrim((xpath('string(/*/*[local-name()="DataRiferimentoTerminiPagamento"])', v_rata))[1]::text), '');
    v_imp    := nullif(btrim((xpath('string(/*/*[local-name()="ImportoPagamento"])', v_rata))[1]::text), '');

    v_data := null;
    if v_scad ~ '^\d{4}-\d{2}-\d{2}$' then
      v_data := v_scad::date;
    elsif v_rif ~ '^\d{4}-\d{2}-\d{2}$' and (v_giorni is null or v_giorni ~ '^\d{1,3}$') then
      v_data := v_rif::date + coalesce(v_giorni::int, 0);
    end if;

    v_out := v_out || jsonb_build_object(
      'scadenza',   v_data,
      'importo',    case when v_imp ~ '^-?\d+(\.\d+)?$' then v_imp::numeric end,
      'modalita',   nullif(btrim((xpath('string(/*/*[local-name()="ModalitaPagamento"])', v_rata))[1]::text), ''),
      'iban',       nullif(btrim((xpath('string(/*/*[local-name()="IBAN"])', v_rata))[1]::text), ''),
      'condizioni', v_cond
    );
  end loop;

  -- Niente date nei DettaglioPagamento: si guarda il testo del documento.
  -- Prima la Causale (`scadenze_da_causale`, che sa leggere le rate scritte a
  -- parole), poi le frasi di pagamento contestuale
  -- (`pagamento_immediato_da_testo`). Mai il contrario: una causale che
  -- dichiara le date è più precisa di una frase che dice «alla ricezione».
  if not exists (
    select 1 from jsonb_array_elements(v_out) e where e->>'scadenza' is not null
  ) then
    v_causale := nullif(btrim((xpath(
      'string(//*[local-name()="DatiGeneraliDocumento"]/*[local-name()="Causale"])', v_corpo))[1]::text), '');
    v_dataf := nullif(btrim((xpath(
      'string(//*[local-name()="DatiGeneraliDocumento"]/*[local-name()="Data"])', v_corpo))[1]::text), '');
    v_tot := nullif(btrim((xpath(
      'string(//*[local-name()="DatiGeneraliDocumento"]/*[local-name()="ImportoTotaleDocumento"])', v_corpo))[1]::text), '');
    v_totale := case when v_tot ~ '^-?\d+(\.\d+)?$' then abs(v_tot::numeric)
                     else (select sum(abs((e->>'importo')::numeric)) from jsonb_array_elements(v_out) e
                            where e->>'importo' is not null) end;
    v_mp   := v_out->0->>'modalita';
    v_iban := v_out->0->>'iban';

    if v_causale is not null and v_dataf ~ '^\d{4}-\d{2}-\d{2}$' then
      v_testi := public.scadenze_da_causale(v_causale, v_dataf::date, v_totale);
      if jsonb_array_length(coalesce(v_testi, '[]'::jsonb)) > 0 then
        if v_causale ~* 'ri\.?\s?ba|ricevuta bancaria' then
          v_mp := 'MP12';
        end if;
        v_out := '[]'::jsonb;
        for v_e in select e from jsonb_array_elements(v_testi) as t(e) loop
          v_out := v_out || jsonb_build_object(
            'scadenza',   v_e->>'scadenza',
            'importo',    (v_e->>'importo')::numeric,
            'modalita',   v_mp,
            'iban',       v_iban,
            'condizioni', v_cond,
            'origine',    'causale'
          );
        end loop;
      end if;
    end if;

    -- Pagamento contestuale: i testi liberi dell'XML ANALIZZATO (Causale e
    -- descrizioni delle righe), mai `xml_raw`, dove c'è il PDF in base64.
    if not exists (
      select 1 from jsonb_array_elements(v_out) e where e->>'scadenza' is not null
    ) and v_dataf ~ '^\d{4}-\d{2}-\d{2}$' then
      v_liberi := array(
        select btrim(regexp_replace(t::text, '<[^>]*>', ' ', 'g'))
          from unnest(xpath(
                 '//*[local-name()="DatiGeneraliDocumento"]/*[local-name()="Causale"]'
              || '|//*[local-name()="DettaglioLinee"]/*[local-name()="Descrizione"]',
                 v_corpo)) t);
      v_testi := public.pagamento_immediato_da_testo(v_liberi, v_dataf::date, v_totale);
      if jsonb_array_length(coalesce(v_testi, '[]'::jsonb)) > 0 then
        v_out := jsonb_build_array(jsonb_build_object(
          'scadenza',   v_testi->0->>'scadenza',
          'importo',    (v_testi->0->>'importo')::numeric,
          'modalita',   v_mp,
          'iban',       v_iban,
          'condizioni', v_cond,
          'origine',    'immediato',
          'gia_pagata', (v_testi->0->>'gia_pagata')::boolean,
          'nota',       case when (v_testi->0->>'gia_pagata')::boolean
                          then 'Il fornitore dichiara la fattura già pagata («'
                               || (v_testi->0->>'frase')
                               || '»): la scadenza è la data della fattura, il pagamento va verificato e registrato'
                          else 'Scadenza alla data della fattura: il fornitore dichiara il pagamento contestuale («'
                               || (v_testi->0->>'frase') || '»)' end
        ));
      end if;
    end if;
  end if;

  return v_out;
end
$$;

comment on function public.rate_pagamento_da_xml(text, integer) is
  'Le rate di pagamento dichiarate da una fattura ricevuta: i DettaglioPagamento, poi — se nessuno porta una data — le rate scritte nella Causale (origine «causale»), poi le frasi di pagamento contestuale nei testi del documento (origine «immediato»). Oltre questo non si indovina: la scadenza la dà l''accordo del fornitore, in crea_rate_fornitore.';
