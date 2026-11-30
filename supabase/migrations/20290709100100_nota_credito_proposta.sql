-- ============================================================================
-- Una nota di credito ricevuta trova da sé la fattura che storna (30/11/2026)
-- ----------------------------------------------------------------------------
-- Due strade, dalla più forte alla più debole, e il percorso si dice sempre:
--
--  1. `DatiFattureCollegate` dell'XML: il fornitore scrive il numero (e spesso
--     la data) della fattura rettificata in un campo fatto per quello. È la
--     prova migliore che esista. Si leggono SOLO gli `IdDocumento` dentro quel
--     blocco: fuori, lo stesso tag contiene numeri di contratto
--     (`DatiContratto`: 5415162 di De Lage Landen), ordini (`DatiOrdineAcquisto`:
--     405-7773865-0749153 di Amazon) e codici interni del fornitore
--     (0160040017259840001 di Ford Credit), che non sono fatture.
--  2. il testo della nota, con `nota_credito_riferimenti_dal_testo`.
--
-- In entrambi i casi il numero è solo un indizio: la PROVA è che fra le fatture
-- DI QUEL FORNITORE (`nota_credito_candidate`, che tiene il fornitore per
-- partita IVA, codice fiscale o anagrafica) ce ne sia una e una sola con quel
-- numero, e che la data, se c'è, coincida. Due candidate, nessuna, o un importo
-- più grande della fattura: non si decide, si chiede.
--
-- `certezza` dice che cosa può fare l'interfaccia:
--   · 'certa'    — un solo riferimento, una sola fattura, e l'importo della nota
--                  è quello della fattura al centesimo: è lo storno totale, si
--                  può proporre già pronto da confermare;
--   · 'proposta' — c'è un candidato ma non è una prova chiusa (storno parziale,
--                  più fatture, importi che non tornano): si mostra e si chiede;
--   · 'nessuna'  — niente da proporre, si scegli a mano come prima.
--
-- Collegare NON si fa qui: lo fa `nota_credito_collega(p_nota, p_quote)`, che
-- registra lo storno, riduce il costo, chiude le rate e avvisa; e
-- `nota_credito_scollega` è la via di ritorno. Qui si trova e si spiega, perché
-- una persona deve poter correggere ogni volta senza combattere col sistema.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- nota_credito_numero_chiave: due numeri di fattura sono lo stesso numero?
-- ----------------------------------------------------------------------------
-- Via la grafia che non distingue (spazi, maiuscole, le parole che certi
-- programmi infilano nel campo: «FATTURA nr. 20/2026»). Gli zeri davanti
-- restano: `0012` e `12` possono essere due fatture diverse. Stessa regola di
-- `numeroNormalizzato` in `src/lib/fatturazione/notaCreditoStorno.ts`.
create or replace function public.nota_credito_numero_chiave(p_numero text)
returns text
language sql
immutable
set search_path to ''
as $$
  select regexp_replace(
           regexp_replace(upper(coalesce(p_numero, '')),
             '^\s*(FATTURA|FATT\.?|FT\.?)?\s*(N(R|UM|UMERO)?\s*[.°:]?)?\s+(?=\S)', '', ''),
           '\s', '', 'g')
$$;

comment on function public.nota_credito_numero_chiave(text) is
  'Il numero di una fattura ridotto a quello che conta per confrontarlo: senza spazi, in maiuscolo, senza le parole «fattura»/«n.» davanti. Gli zeri iniziali restano: 0012 e 12 possono essere fatture diverse.';

revoke all on function public.nota_credito_numero_chiave(text) from public, anon;
grant execute on function public.nota_credito_numero_chiave(text) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- nota_credito_riferimenti_xml: gli IdDocumento dentro DatiFattureCollegate.
-- ----------------------------------------------------------------------------
-- Solo quel blocco, e solo i suoi tag: è questa l'unica differenza fra leggere
-- un riferimento e raccogliere qualunque numero passi nel file.
create or replace function public.nota_credito_riferimenti_xml(p_xml text)
returns jsonb
language sql
immutable
set search_path to ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'numero', (regexp_match(b.blocco, '<IdDocumento>([^<]+)</IdDocumento>'))[1],
           'data', nullif((regexp_match(b.blocco, '<Data>(\d{4}-\d{2}-\d{2})</Data>'))[1], '')
         )) filter (where (regexp_match(b.blocco, '<IdDocumento>([^<]+)</IdDocumento>'))[1] is not null), '[]'::jsonb)
    from (
      select m[1] as blocco
        from regexp_matches(coalesce(p_xml, ''), '<DatiFattureCollegate>(.*?)</DatiFattureCollegate>', 'g') m
       limit 24
    ) b;
$$;

comment on function public.nota_credito_riferimenti_xml(text) is
  'I numeri di fattura scritti in DatiFattureCollegate nell''XML di una nota di credito, con la loro data, o []. Solo dentro quel blocco: lo stesso tag IdDocumento, fuori, porta numeri di contratto, di ordine e codici interni del fornitore, che non sono fatture.';

revoke all on function public.nota_credito_riferimenti_xml(text) from public, anon;
grant execute on function public.nota_credito_riferimenti_xml(text) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- nota_credito_proposta: quale fattura storna questa nota, e perché.
-- ----------------------------------------------------------------------------
create or replace function public.nota_credito_proposta(p_nota uuid)
returns jsonb
language plpgsql
stable
set search_path to ''
as $$
declare
  v_nota       record;
  v_testo      text;
  v_candidate  jsonb;
  v_riferimenti jsonb := '[]'::jsonb;
  v_rif        jsonb;
  v_chiave     text;
  v_cifre      text;
  v_trovate    jsonb;
  v_proposte   jsonb := '[]'::jsonb;
  v_irrisolti  jsonb := '[]'::jsonb;
  v_viste      text[] := '{}';
  v_prese      text[] := '{}';
  v_importo    numeric;
  v_resto      numeric;
  v_capienza   numeric;
  v_quota      numeric;
  v_certezza   text := 'nessuna';
  v_motivo     text;
  v_collegata  boolean;
  v_f          jsonb;
begin
  select n.id, n.company_id, n.numero_fattura, n.data_fattura, n.xml_raw, n.righe,
         public.nota_credito_importo(n.totale_documento, n.imponibile_totale, n.iva_totale, n.ritenuta_importo) as importo
    into v_nota
    from public.fatture_ricevute n
   where n.id = p_nota;
  if not found then
    return jsonb_build_object('proposte', '[]'::jsonb, 'irrisolti', '[]'::jsonb,
                              'certezza', 'nessuna', 'importo_nota', 0, 'collegata', false);
  end if;

  v_importo := coalesce(v_nota.importo, 0);
  select exists (select 1 from public.note_credito_storni s where s.nota_id = p_nota) into v_collegata;
  v_candidate := public.nota_credito_candidate(p_nota);

  -- (1) il riferimento dell'XML, la prova più forte: entra per primo e vince
  --     sul testo quando parlano della stessa fattura.
  for v_rif in select x from jsonb_array_elements(public.nota_credito_riferimenti_xml(v_nota.xml_raw)) x loop
    -- Un fornitore che cita sé stesso (Orsolini FV41-2602062) non dice niente.
    if public.nota_credito_numero_chiave(v_rif->>'numero') <> public.nota_credito_numero_chiave(v_nota.numero_fattura) then
      v_riferimenti := v_riferimenti || jsonb_build_object(
        'numero', v_rif->>'numero', 'data', v_rif->>'data', 'modo', 'generico',
        'percorso', 'dal riferimento nel file della nota');
    end if;
  end loop;

  -- (2) il testo: le descrizioni delle righe e la causale. Le righe si uniscono
  --     con un capo di riga, non con uno spazio: così il «rif.» di una riga non
  --     può agganciare la «fattura» di un'altra (è una guardia del lettore).
  v_testo := coalesce((select string_agg(r->>'descrizione', E'\n' order by (r->>'numero_linea')::int nulls last)
                         from jsonb_array_elements(coalesce(v_nota.righe, '[]'::jsonb)) r
                        where coalesce(r->>'descrizione', '') <> ''), '');
  -- La causale si prende dal tag, non cercandola nel grezzo: `xml_raw` contiene
  -- anche il PDF allegato in base64, e una ricerca libera pesca dentro quello.
  v_testo := btrim(v_testo || E'\n' || coalesce(left((regexp_match(coalesce(v_nota.xml_raw, ''), '<Causale>([^<]+)</Causale>'))[1], 1000), ''));

  for v_rif in select x from jsonb_array_elements(
                 public.nota_credito_riferimenti_dal_testo(v_testo, v_nota.numero_fattura, v_nota.data_fattura)) x loop
    v_riferimenti := v_riferimenti || jsonb_build_object(
      'numero', v_rif->>'numero', 'data', v_rif->>'data', 'modo', v_rif->>'modo',
      'percorso', 'dalla frase: ' || (v_rif->>'frase'));
  end loop;

  -- Dai riferimenti alle fatture vere, nell'ordine: prima l'XML, poi il testo.
  v_resto := v_importo;
  for v_rif in select x from jsonb_array_elements(v_riferimenti) x loop
    v_chiave := public.nota_credito_numero_chiave(v_rif->>'numero');
    if v_chiave = '' or v_chiave = any(v_viste) then
      continue;                                   -- lo stesso numero una volta sola
    end if;
    v_viste := v_viste || v_chiave;

    -- Il numero com'è scritto. Se non basta, le sole cifre: i fornitori scrivono
    -- «ft. n. 650» per la fattura «FTV/00650» e «FT. I/100050» per la «100050».
    select coalesce(jsonb_agg(c), '[]'::jsonb) into v_trovate
      from jsonb_array_elements(v_candidate) c
     where public.nota_credito_numero_chiave(c->>'numero_fattura') = v_chiave;
    v_cifre := ltrim(regexp_replace(v_chiave, '\D', '', 'g'), '0');
    if jsonb_array_length(v_trovate) = 0 and length(v_cifre) >= 2 then
      select coalesce(jsonb_agg(c), '[]'::jsonb) into v_trovate
        from jsonb_array_elements(v_candidate) c
       where ltrim(regexp_replace(public.nota_credito_numero_chiave(c->>'numero_fattura'), '\D', '', 'g'), '0') = v_cifre;
    end if;

    -- La data, se il documento la dice, deve coincidere: la numerazione riparte
    -- ogni anno, e la «12» di un altro anno è un'altra fattura.
    if (v_rif->>'data') is not null and jsonb_array_length(v_trovate) > 1 then
      v_trovate := coalesce((select jsonb_agg(c) from jsonb_array_elements(v_trovate) c
                              where (c->>'data_fattura') = (v_rif->>'data')), v_trovate);
    end if;

    if jsonb_array_length(v_trovate) = 0 then
      v_irrisolti := v_irrisolti || (v_rif || jsonb_build_object('motivo', 'non_trovata'));
      continue;
    end if;
    if jsonb_array_length(v_trovate) > 1 then
      v_irrisolti := v_irrisolti || (v_rif || jsonb_build_object(
        'motivo', 'piu_fatture',
        'candidati', (select jsonb_agg(c->>'id') from jsonb_array_elements(v_trovate) c)));
      continue;
    end if;

    v_f := v_trovate->0;
    if (v_rif->>'data') is not null and (v_f->>'data_fattura') is not null
       and (v_f->>'data_fattura') <> (v_rif->>'data') then
      v_irrisolti := v_irrisolti || (v_rif || jsonb_build_object(
        'motivo', 'data_diversa', 'candidati', jsonb_build_array(v_f->>'id')));
      continue;
    end if;

    -- La stessa fattura trovata da due strade è lo STESSO riferimento, non un
    -- secondo: GALIMBERTI FTV/00681 scrive «FTV/00650» nel file e «ft. n. 650»
    -- nella frase. Prima questa seconda strada cercava fra le candidate non
    -- ancora prese, non trovava niente e spediva un «non trovata» finto, che
    -- impediva allo storno totale di proporsi da sé. Si tace e si va avanti.
    if (v_f->>'id') = any(v_prese) then
      continue;
    end if;

    -- Quanto può ancora ricevere questa fattura: il suo totale meno ciò che
    -- altre note le hanno già stornato.
    v_capienza := greatest(0, round(abs(coalesce((v_f->>'totale_documento')::numeric, 0))
                                    - abs(coalesce((v_f->>'stornato')::numeric, 0)), 2));
    -- Una fattura già stornata del tutto non si propone: non è un candidato,
    -- è una domanda («di quale fattura si tratta davvero?»).
    if v_capienza <= 0 then
      v_irrisolti := v_irrisolti || (v_rif || jsonb_build_object(
        'motivo', 'niente_da_stornare', 'candidati', jsonb_build_array(v_f->>'id')));
      continue;
    end if;
    v_quota := least(greatest(v_resto, 0), v_capienza);
    -- Una proposta da zero euro non è una proposta. Capita quando il fornitore
    -- elenca nel file più documenti del necessario (GALIMBERTI mette nello
    -- stesso XML la fattura stornata, l'altra nota e un'altra fattura ancora):
    -- la nota è già coperta, e `non_assegnato` a zero lo dice. Si tace: chi
    -- conferma ha davanti tutte le fatture del fornitore e può cambiare.
    if v_quota <= 0 then
      continue;
    end if;
    -- La nota vale più di quanto quella fattura possa ricevere: si propone
    -- quello che ci sta, e lo si dichiara. Nessun silenzio sulla differenza.
    v_motivo := case when round(v_importo, 2) > v_capienza then 'importo_maggiore' else null end;

    v_prese := v_prese || (v_f->>'id');
    v_resto := round(v_resto - v_quota, 2);
    v_proposte := v_proposte || jsonb_build_object(
      'fattura_id', v_f->>'id',
      'numero', v_f->>'numero_fattura',
      'data', v_f->>'data_fattura',
      'totale', (v_f->>'totale_documento')::numeric,
      'importo', v_quota,
      'modo', v_rif->>'modo',
      'percorso', v_rif->>'percorso',
      'motivo', v_motivo);
  end loop;

  -- Si propone da sé solo lo storno TOTALE provato: un riferimento, una
  -- fattura, e l'importo della nota è quello della fattura al centesimo.
  -- Tutto il resto si mostra e si chiede: quale parte di una fattura stornare
  -- lo decide una persona, e nessun indizio vale quanto il suo sguardo.
  if jsonb_array_length(v_proposte) = 1 and jsonb_array_length(v_irrisolti) = 0 and v_importo > 0 then
    v_f := v_proposte->0;
    v_certezza := case
      when (v_f->>'modo') <> 'parziale'
       and (v_f->>'motivo') is null
       and round(abs((v_f->>'totale')::numeric), 2) = round(v_importo, 2)
      then 'certa' else 'proposta' end;
  elsif jsonb_array_length(v_proposte) > 0 then
    v_certezza := 'proposta';
  end if;

  return jsonb_build_object(
    'importo_nota', round(v_importo, 2),
    'collegata', v_collegata,
    'certezza', v_certezza,
    'non_assegnato', greatest(0, round(v_resto, 2)),
    'proposte', v_proposte,
    'irrisolti', v_irrisolti);
end
$$;

comment on function public.nota_credito_proposta(uuid) is
  'Quale fattura storna una nota di credito ricevuta, con il percorso che lo giustifica (il riferimento nel file, o la frase del documento). Propone da sé solo lo storno totale provato: un riferimento, una sola fattura di quel fornitore, importo uguale al centesimo. Non collega niente: lo fa nota_credito_collega, e lo conferma sempre una persona.';

revoke all on function public.nota_credito_proposta(uuid) from public, anon;
grant execute on function public.nota_credito_proposta(uuid) to authenticated, service_role;
