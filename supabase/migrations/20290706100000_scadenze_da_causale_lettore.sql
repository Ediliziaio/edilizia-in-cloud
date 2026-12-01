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
--
-- Quindi: si legge SOLO la `Causale` del corpo giusto, presa dall'XML
-- analizzato (mai gli allegati), e si accetta il risultato solo se passa tutti
-- i controlli di `scadenze_da_causale`. Se un controllo non passa, la rata
-- resta senza data: la quadratura dello scadenzario la mostrerà a una persona,
-- che è l'esito giusto. Una data finta no.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- scadenze_da_causale: le rate lette dal testo, o un array vuoto.
-- ----------------------------------------------------------------------------
-- Regole, tutte obbligatorie:
--  1. il testo parla di pagamento (`pagament…`, `pagato`, `saldo`);
--  2. non parla d'altro che scade (polizza, licenza, abbonamento, garanzia,
--     DDT/bolla): in quel caso si rinuncia, anche se una data c'è;
--  3. le date si cercano solo dopo una parola di scadenza
--     (`scadenza`/`scadente`/`scandenza`/`scandente`: i fornitori le scrivono
--     anche con l'errore di battitura);
--  4. ogni data deve essere valida e non anteriore alla data della fattura;
--  5. gli importi sono quelli con i decimali a virgola o preceduti da
--     «euro»/«€»; le date vengono rimosse dal testo PRIMA di cercarli, altrimenti
--     il «31» di «31/12/26» diventerebbe un importo;
--  6. se ci sono importi, devono essere tanti quante le date e la loro somma
--     deve fare il totale del documento al centesimo;
--  7. se non ci sono importi, si accetta UNA sola data e la rata è intera;
--  8. al massimo 24 rate.
-- `p_totale` è il netto a pagare (o il totale documento): è lui che fa da prova.
create or replace function public.scadenze_da_causale(
  p_causale      text,
  p_data_fattura date,
  p_totale       numeric
) returns jsonb
language plpgsql
immutable
set search_path to ''
as $$
declare
  v_txt     text;
  v_senza   text;
  v_date    date[] := '{}';
  v_importi numeric[] := '{}';
  v_m       text[];
  v_g       text;
  v_d       int;
  v_mo      int;
  v_y       int;
  v_data    date;
  v_somma   numeric := 0;
  v_out     jsonb := '[]'::jsonb;
  i         int;
begin
  if p_causale is null or p_data_fattura is null then
    return v_out;
  end if;
  v_txt := lower(btrim(p_causale));
  if v_txt = '' then
    return v_out;
  end if;

  -- (1) deve parlare di pagamento.
  if v_txt !~ 'pagament|pagato|pagata|saldo' then
    return v_out;
  end if;

  -- (2) se nel testo scade qualcos'altro, non si tocca niente.
  if v_txt ~ 'periodo assicurativ|polizza|assicurat|licenz|abbonament|garanzi|documento di trasporto|\mddt\M|\mbolla\M|contratto scade' then
    return v_out;
  end if;

  -- (3) le date, solo dopo una parola di scadenza, nell'ordine in cui compaiono.
  for v_m in
    select m from regexp_matches(
      v_txt,
      '(?:scaden|scadent|scanden|scandent)[a-z]*\s*(?:il|al|del)?\s*(\d{1,2})[/\-\.](\d{1,2})(?:[/\-\.](\d{2,4}))?',
      'g'
    ) as t(m)
  loop
    v_d  := v_m[1]::int;
    v_mo := v_m[2]::int;
    v_g  := v_m[3];
    if v_d < 1 or v_d > 31 or v_mo < 1 or v_mo > 12 then
      return '[]'::jsonb;                      -- (4) data malformata: si rinuncia
    end if;
    if v_g is null then
      -- anno non scritto: il primo che non manda la scadenza prima della fattura.
      v_y := extract(year from p_data_fattura)::int;
    else
      v_y := v_g::int;
      if v_y < 100 then
        v_y := 2000 + v_y;
      end if;
    end if;
    begin
      v_data := make_date(v_y, v_mo, v_d);
    exception when others then
      return '[]'::jsonb;
    end;
    if v_g is null and v_data < p_data_fattura then
      v_data := make_date(v_y + 1, v_mo, v_d);
    end if;
    if v_data < p_data_fattura then
      return '[]'::jsonb;                      -- (4) una scadenza non precede la fattura
    end if;
    v_date := v_date || v_data;
  end loop;

  if array_length(v_date, 1) is null then
    return v_out;
  end if;
  if array_length(v_date, 1) > 24 then         -- (8)
    return v_out;
  end if;

  -- (5) gli importi, dopo aver cancellato le date dal testo.
  v_senza := regexp_replace(v_txt, '\d{1,2}[/\-\.]\d{1,2}(?:[/\-\.]\d{2,4})?', ' ', 'g');
  for v_m in
    select m from regexp_matches(
      v_senza,
      '(?:euro|eur|€)\s*(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:,\d{1,2})?)|(\d{1,3}(?:\.\d{3})*,\d{2})',
      'g'
    ) as t(m)
  loop
    v_g := coalesce(v_m[1], v_m[2]);
    if v_g is not null then
      v_importi := v_importi || replace(replace(v_g, '.', ''), ',', '.')::numeric;
    end if;
  end loop;

  if array_length(v_importi, 1) is null then
    -- (7) nessun importo: una sola data, rata intera.
    if array_length(v_date, 1) <> 1 or p_totale is null then
      return v_out;
    end if;
    return jsonb_build_array(jsonb_build_object('scadenza', v_date[1], 'importo', p_totale));
  end if;

  -- (6) tanti importi quante date, e la somma deve fare il totale.
  if array_length(v_importi, 1) <> array_length(v_date, 1) or p_totale is null then
    return v_out;
  end if;
  select sum(x) into v_somma from unnest(v_importi) x;
  if abs(v_somma - p_totale) > 0.01 then
    return v_out;
  end if;

  for i in 1 .. array_length(v_date, 1) loop
    v_out := v_out || jsonb_build_object('scadenza', v_date[i], 'importo', v_importi[i]);
  end loop;
  return v_out;
end
$$;

comment on function public.scadenze_da_causale(text, date, numeric) is
  'Le rate scritte a parole nella Causale di una fattura ricevuta, o []. Accetta solo se il testo parla di pagamento, nessun''altra scadenza (polizza, licenza, DDT) lo confonde, ogni data è valida e non anteriore alla fattura, e gli importi sommano al totale al centesimo. Senza prova non restituisce niente: meglio una rata senza data che una data inventata.';

revoke all on function public.scadenze_da_causale(text, date, numeric) from public, anon;
grant execute on function public.scadenze_da_causale(text, date, numeric) to authenticated, service_role;

