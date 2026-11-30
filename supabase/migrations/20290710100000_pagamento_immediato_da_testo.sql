-- ============================================================================
-- «Pagamento alla ricezione»: la scadenza è la data della fattura (30/11/2026)
-- ----------------------------------------------------------------------------
-- Alcuni fornitori non compilano `DataScadenzaPagamento` e non scrivono date in
-- nessun posto, perché per loro non c'è niente da aspettare: il pagamento è
-- contestuale. Lo dicono a parole, e su Impresa Vulcano sono otto fatture:
--   · «Pagamento alla ricezione» (CT Srl, TAICO) — nella Causale;
--   · «Tipo Pagamento Rimessa Diretta   Scadenza Rimessa Diretta» (BARLOCCO)
--     — dentro una riga del dettaglio, perché il loro gestionale stampa lì il
--     piede del documento;
--   · «FATTURA GIA' PAGATA» (ARUBA, TINEXTA INFOCERT) — nella Causale.
--
-- In questi casi la scadenza è la data della fattura: non è un'ipotesi, è
-- quello che il fornitore dichiara. La prova che non ci stiamo sbagliando: su
-- 1.349 fatture, l'unica che contiene una di queste frasi E dichiara anche una
-- `DataScadenzaPagamento` (TeamSystem) dichiara zero giorni — la stessa
-- risposta.
--
-- «Già pagata» NON diventa un pagamento registrato. Su questo progetto un
-- pagamento vale solo se registrato, e la parola del fornitore non è una
-- registrazione: la rata nasce con la sua scadenza e una nota che chiede a una
-- persona di verificare. Peggio di una rata aperta ci sarebbe una rata chiusa
-- senza che nessuno abbia visto il soldo uscire.
--
-- QUI NON SI INDOVINA NIENTE, come in `scadenze_da_causale`: ogni testo si
-- guarda da solo, e si scarta se contiene un rinvio (`30 gg`, `fine mese`),
-- una data qualsiasi (le righe del dettaglio sono piene di date di DDT:
-- BARLOCCO D26/00029 scrive «Scadenza Bonifico» e non vuol dire niente), o una
-- negazione («non ancora pagata»). Se nessun testo passa, la rata resta senza
-- data: la quadratura dello scadenzario la mostrerà a una persona.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- pagamento_immediato_da_testo: la rata unica alla data della fattura, o [].
-- ----------------------------------------------------------------------------
-- `p_testi` sono i testi liberi dell'XML analizzato (Causale e descrizioni
-- delle righe), MAI l'XML grezzo: in `xml_raw` c'è il PDF allegato in base64 e
-- una ricerca testuale là dentro pesca qualunque cosa.
create or replace function public.pagamento_immediato_da_testo(
  p_testi        text[],
  p_data_fattura date,
  p_totale       numeric
) returns jsonb
language plpgsql
immutable
set search_path to ''
as $$
declare
  v_t          text;
  v_frase      text;
  v_gia_pagata boolean := false;
begin
  if p_testi is null or p_data_fattura is null or p_totale is null then
    return '[]'::jsonb;
  end if;

  foreach v_t in array p_testi loop
    v_t := lower(btrim(coalesce(v_t, '')));
    if v_t = '' then
      continue;
    end if;

    -- Scarti, prima di tutto: un rinvio, una data, una negazione.
    -- Un rinvio in giorni o a fine mese dice il contrario di «immediato».
    if v_t ~ '\d{1,3}\s*(?:gg|giorni)|fine\s*mese|\mdf\M|data\s+fattura\s*\+' then
      continue;
    end if;
    -- Una data qualsiasi: se nel testo c'è un giorno, non è questo il lettore
    -- giusto (ci pensa `scadenze_da_causale`, che gira prima).
    if v_t ~ '\d{1,2}[/\-\.]\d{1,2}(?:[/\-\.]\d{2,4})?' then
      continue;
    end if;
    -- «non pagata», «da pagare», «non ancora saldata»: il contrario.
    if v_t ~ 'non\s+(?:ancora\s+)?(?:pagat|saldat)|da\s+pagare|da\s+saldare' then
      continue;
    end if;

    -- Le frasi che dichiarano il pagamento contestuale.
    if v_t ~ 'pagament[oi]\s+(?:alla\s+ricezione|a\s+ricezione|alla\s+consegna|immediat|a\s+vista|contestual|in\s+contanti)'
       or v_t ~ 'rimessa\s+diretta'
       or v_t ~ 'pronta\s+cassa'
    then
      v_frase := v_t;
    end if;
    -- Le frasi che dichiarano il pagamento già avvenuto: stessa scadenza, più
    -- la segnalazione.
    if v_t ~ 'gi[aà]''?\s*pagat[ao]'
       or v_t ~ 'pagament[oi]\s+(?:gi[aà]''?\s*)?effettuat[oi]'
       or v_t ~ 'fattura\s+saldata'
    then
      v_frase      := v_t;
      v_gia_pagata := true;
    end if;

    exit when v_gia_pagata;              -- «già pagata» è la notizia più forte
  end loop;

  if v_frase is null then
    return '[]'::jsonb;
  end if;

  return jsonb_build_array(jsonb_build_object(
    'scadenza',   p_data_fattura,
    'importo',    p_totale,
    'gia_pagata', v_gia_pagata,
    'frase',      left(btrim(regexp_replace(v_frase, '\s+', ' ', 'g')), 120)
  ));
end
$$;

comment on function public.pagamento_immediato_da_testo(text[], date, numeric) is
  'La rata unica alla data della fattura quando il fornitore dichiara a parole il pagamento contestuale («Pagamento alla ricezione», «Rimessa Diretta», «FATTURA GIA'' PAGATA»), o []. Ogni testo si valuta da solo e si scarta se contiene un rinvio, una data o una negazione. «Già pagata» alza la bandiera gia_pagata: va verificato e registrato, non dato per fatto.';

revoke all on function public.pagamento_immediato_da_testo(text[], date, numeric) from public, anon;
grant execute on function public.pagamento_immediato_da_testo(text[], date, numeric) to authenticated, service_role;
