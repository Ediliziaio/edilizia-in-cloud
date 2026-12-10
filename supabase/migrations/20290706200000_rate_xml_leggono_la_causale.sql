-- ============================================================================
-- Le scadenze scritte a parole dentro la fattura (30/11/2026)
-- ----------------------------------------------------------------------------
-- Alcuni fornitori non compilano `DataScadenzaPagamento` in `DatiPagamento`,
-- ma scrivono le scadenze nella `Causale` del documento:
--
--   «Pagamento tramite RI.BA con scadenza 31/01/27 per euro 8800,00
--     con scadenza 28/02/27 per euro 8800,00»
--
-- Finora quel testo non lo leggeva nessuno: la rata nasceva senza data e
-- spariva da ogni mese dello scadenzario. Su Impresa Vulcano sono 25 fatture
-- CANDIANI su 29, per 81.103 € di Ri.Ba. mai cadute in un mese.
--
-- QUI NON SI INDOVINA NIENTE. Nel testo di una fattura ci sono molte date che
-- NON sono scadenze di pagamento, e prenderle sarebbe peggio del buco:
--   · «SCADENZA PERIODO ASSICURATIVO: 30/04/2027» (CSI BROKER) — la polizza;
--   · «Scadenza  Rimessa Diretta» (BARLOCCO) — nessuna data;
--   · le date dei DDT nelle descrizioni delle righe, che sono PRIMA della
--     fattura (CBC, AMG SISTEMI: «19.02.2026» su una fattura di maggio);
--   · «34-1-1759» (Bricocenter), «1.1.142» (CARRERA) — non sono date.
-- Peggio ancora: `xml_raw` contiene il PDF allegato in base64, e una ricerca
-- testuale sul grezzo pesca dentro quello (su Mercedes-Benz succede).

-- ----------------------------------------------------------------------------
-- rate_pagamento_da_xml: la Causale come riserva, e solo come riserva.
-- ----------------------------------------------------------------------------
-- Si comporta esattamente come prima quando l'XML dichiara una scadenza, con
-- `GiorniTerminiPagamento` compreso. La Causale entra in gioco SOLO se nessun
-- `DettaglioPagamento` ha una data: allora, se il testo passa le prove, le sue
-- rate sostituiscono quelle dichiarate — perché il testo dice anche QUANTE
-- sono (CANDIANI scrive sempre due Ri.Ba. a metà importo, mentre
-- `DatiPagamento` ne dichiara una sola con l'intero).
-- Modalità e IBAN restano quelli del primo `DettaglioPagamento`, tranne quando
-- la Causale nomina lo strumento: «RI.BA.» scritto a parole batte un MP05
-- dichiarato per sbaglio (su Vulcano: 4 fatture CANDIANI, 38.995 € finiti a
-- bonifico).
create or replace function public.rate_pagamento_da_xml(p_xml text, p_indice_corpo integer default 0)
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
  v_testi   jsonb;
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

  -- Riserva: nessuna scadenza dichiarata → si prova la Causale.
  if not exists (
    select 1 from jsonb_array_elements(v_out) e where e->>'scadenza' is not null
  ) then
    v_causale := nullif(btrim((xpath(
      'string(//*[local-name()="DatiGeneraliDocumento"]/*[local-name()="Causale"])', v_corpo))[1]::text), '');
    v_dataf := nullif(btrim((xpath(
      'string(//*[local-name()="DatiGeneraliDocumento"]/*[local-name()="Data"])', v_corpo))[1]::text), '');
    v_tot := nullif(btrim((xpath(
      'string(//*[local-name()="DatiGeneraliDocumento"]/*[local-name()="ImportoTotaleDocumento"])', v_corpo))[1]::text), '');

    if v_causale is not null and v_dataf ~ '^\d{4}-\d{2}-\d{2}$' then
      v_testi := public.scadenze_da_causale(
        v_causale,
        v_dataf::date,
        case when v_tot ~ '^-?\d+(\.\d+)?$' then abs(v_tot::numeric)
             else (select sum(abs((e->>'importo')::numeric)) from jsonb_array_elements(v_out) e
                    where e->>'importo' is not null) end
      );
      if jsonb_array_length(coalesce(v_testi, '[]'::jsonb)) > 0 then
        v_mp   := v_out->0->>'modalita';
        v_iban := v_out->0->>'iban';
        -- Lo strumento nominato a parole batte una modalità dichiarata diversa.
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
  end if;

  return v_out;
end
$$;

comment on function public.rate_pagamento_da_xml(text, integer) is
  'Le rate di pagamento di una fattura elettronica: DataScadenzaPagamento, altrimenti DataRiferimentoTerminiPagamento + GiorniTerminiPagamento, altrimenti — solo se nessun DettaglioPagamento ha una data — le scadenze scritte nella Causale (scadenze_da_causale), che dicono anche quante sono le rate. Legge l''XML analizzato, mai gli allegati.';
