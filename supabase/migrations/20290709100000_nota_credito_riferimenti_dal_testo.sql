-- ============================================================================
-- La fattura che una nota di credito dice di stornare, scritta a parole (30/11/2026)
-- ----------------------------------------------------------------------------
-- Una nota di credito ricevuta quasi sempre dice in chiaro cosa storna, ma lo
-- dice nella descrizione delle righe o nella causale, e quel testo non lo
-- leggeva nessuno:
--
--   «STORNO TOTALE FATT. NR. 822 DEL 23/06/26 PER ERRATA FATTURAZIONE»
--   «NOTA DI ACCREDITO A storno totale ns. ft. n. 650 del 29.05.2026»
--   «NOTA DI CREDITO PER ERRATA FATTURAZIONE VEDI NOSTRA FT. I/100050 DEL 26/03/2026»
--   «Storno parziale fattura 248/A del 31/03/2026 per errato riferimento formulario»
--   «Rif. ns. ft.3310 del 31/07/26»
--
-- Finché la nota non è collegata, il debito verso quel fornitore resta più alto
-- del vero: su Impresa Vulcano, il 30/11/2026, 33 note mai collegate per
-- 71.581 €, di cui 30.979 € di storni TOTALI con la fattura ancora aperta per
-- l'intero. L'unico aiuto era `nota_credito_candidate`, che propone per
-- importo: l'indizio più debole che ci sia.
--
-- QUI NON SI INDOVINA NIENTE, come in `scadenze_da_causale`. Nel testo di una
-- nota di credito i numeri sono quasi tutti di altro:
--   · «Rif. ddt 3476 del 14/04/2026» (KLASSE) — una bolla, non una fattura;
--   · «Rata n. 16 del 01/10/2026 - Contratto n. 5415162» (De Lage Landen);
--   · «art.17 comma 6 lett. A TER DPR 633/72» (CANDIANI) — la norma;
--   · «BLOCCO POROTHERM 30X24X19 (60)», «34W/30L» (Amazon) — misure e taglie;
--   · «COMMESSA N.25000059» (CRIVELLI) — una commessa.
-- E una nota può nominare una bolla e una fattura nella stessa riga: KLASSE
-- 1063 scrive «Rif. ns. Ft 949 del 12/03/26» e «Rif. ns. ddt 1818 del
-- 02/03/2026». La bolla non deve entrare.
--
-- Quindi un numero si accetta solo se è ancorato a una parola che vuol dire
-- fattura (`fattura`, `fatt`, `ft`) e quella parola è a sua volta legata a uno
-- storno o a un riferimento (`storno`, `accredito`, `nota di credito`, `rif`,
-- `vedi`, `ns.`). Un numero nudo non vale niente. Chi decide se il numero
-- esiste davvero è chi chiama: la prova vera è che fra le fatture DI QUEL
-- FORNITORE ce ne sia una e una sola con quel numero (vedi
-- `nota_credito_proposta`). Senza prova non si propone: la nota resta da
-- collegare a mano, che è l'esito giusto.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- nota_credito_riferimenti_dal_testo: i riferimenti letti nel testo, o [].
-- ----------------------------------------------------------------------------
-- Ogni elemento: { numero, data, modo, frase }.
--   · `numero` com'è scritto nel documento (lo normalizza chi confronta);
--   · `data`   la data del documento citato, se c'è e se è una data valida;
--   · `modo`   'totale' | 'parziale' | 'generico', dalle parole intorno:
--              serve a chi decide se un collegamento si può proporre da sé;
--   · `frase`  il pezzo di testo che lo giustifica, da mostrare a chi conferma
--              («dalla frase: STORNO TOTALE FATT. NR. 822»). Una proposta senza
--              il suo perché non è controllabile, ed è il perché che permette a
--              una persona di correggerla.
--
-- Regole, tutte obbligatorie:
--  1. il numero è preceduto da una parola che vuol dire fattura, con il
--     confine di parola: «FATTURAZIONE» non è «FATTURA»;
--  2. quella parola è legata, entro 40 caratteri e SULLA STESSA RIGA, a una
--     parola di storno o di riferimento. Le righe del documento si passano
--     separate da un capo di riga proprio per questo: il «rif.» di una riga non
--     può agganciare la «fattura» di un'altra;
--  3. il numero deve contenere una cifra e non essere una data (il «31» di
--     «31/03/2026» non è un numero di fattura);
--  4. la data, se c'è, deve essere una data vera e non successiva alla nota:
--     una nota non storna una fattura che non esiste ancora;
--  5. un riferimento al numero della nota stessa si butta: i fornitori citano
--     sé stessi (Orsolini FV41-2602062 cita FV41-2602062);
--  6. al massimo 12 riferimenti, e mai due volte lo stesso numero.
create or replace function public.nota_credito_riferimenti_dal_testo(
  p_testo       text,
  p_numero_nota text,
  p_data_nota   date
) returns jsonb
language plpgsql
immutable
set search_path to ''
as $$
declare
  v_txt    text;
  v_m      text[];
  v_numero text;
  v_data   date;
  v_modo   text;
  v_prima  text;
  v_g      text[];
  v_y      int;
  v_visti  text[] := '{}';
  v_chiave text;
  v_out    jsonb := '[]'::jsonb;
begin
  if p_testo is null or btrim(p_testo) = '' then
    return v_out;
  end if;
  -- Spazi e tabulazioni di fila contano come uno: i fornitori scrivono
  -- «ACCREDITO  a storno totale», e due spazi non devono consumare la finestra
  -- dei 40 caratteri. I capi di riga restano: sono il confine fra le righe.
  v_txt := regexp_replace(p_testo, '[ \t]+', ' ', 'g');

  -- Il testo si legge nella sua grafia (flag «i»), così la frase che giustifica
  -- la proposta si può mostrare com'è scritta nel documento.
  for v_m in
    select m from regexp_matches(
      v_txt,
      -- (1) la parola che lega  (2) fino alla parola «fattura»  (3) il numero
      -- (4) quel che separa il numero dalla data  (5) la data
      '(stor\w*|accredit\w*|nota di credito|nota credito|riferiment\w*|relativ\w*|rif\.?|vedi|nostr\w*|ns\.?)' ||
      '([^\n]{0,40}?\m(?:fatture|fattura|fatt|ftt|ft)\M\.? ?(?:n(?:r|um|umero)? ?[.°:]? ?)?)' ||
      '([a-z0-9][a-z0-9/\-]{0,19})' ||
      '( ?(?:del ?)?)(\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4})?',
      'gi'
    ) as t(m)
  loop
    v_prima  := coalesce(v_m[1], '') || coalesce(v_m[2], '');
    v_numero := btrim(v_m[3]);
    v_chiave := upper(regexp_replace(v_numero, '\s', '', 'g'));

    -- (3) una cifra ci deve essere, e una data non è un numero di fattura.
    if v_numero !~ '[0-9]' then
      continue;
    end if;
    if v_numero ~ '^\d{1,2}[/.\-]\d{1,2}([/.\-]\d{2,4})?$' then
      continue;
    end if;
    -- (5) la nota non storna sé stessa.
    if p_numero_nota is not null and v_chiave = upper(regexp_replace(btrim(p_numero_nota), '\s', '', 'g')) then
      continue;
    end if;
    -- (6) lo stesso numero una volta sola: la prima citazione vince.
    if v_chiave = any(v_visti) then
      continue;
    end if;

    -- (4) la data, se c'è: deve esistere e non venire dopo la nota.
    v_data := null;
    if v_m[5] is not null then
      v_g := regexp_match(v_m[5], '^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})$');
      if v_g is not null then
        v_y := v_g[3]::int;
        if v_y < 100 then
          v_y := 2000 + v_y;
        end if;
        begin
          v_data := make_date(v_y, v_g[2]::int, v_g[1]::int);
        exception when others then
          v_data := null;
        end;
        if v_data is not null and p_data_nota is not null and v_data > p_data_nota then
          -- Una data che viene DOPO la nota non è la fattura stornata: si butta
          -- la data, non il riferimento. Il numero resta, e sarà il fornitore
          -- più la numerazione a dire se è quella giusta.
          v_data := null;
        end if;
      end if;
    end if;

    -- `modo`: le parole intorno dicono se lo storno è dell'intera fattura.
    v_modo := case
      when v_prima ~* 'total' then 'totale'
      when v_prima ~* 'parzial' then 'parziale'
      else 'generico'
    end;

    v_visti := v_visti || v_chiave;
    v_out := v_out || jsonb_build_object(
      'numero', v_numero,
      'data', v_data,
      'modo', v_modo,
      -- La frase si ricompone con le parole del documento, «del» compreso: è quella
      -- che una persona rilegge per dire se la proposta è giusta.
      'frase', btrim(v_prima || v_numero || case when v_m[5] is not null then coalesce(v_m[4], ' ') || v_m[5] else '' end)
    );
    if jsonb_array_length(v_out) >= 12 then                        -- (6)
      exit;
    end if;
  end loop;

  return v_out;
end
$$;

comment on function public.nota_credito_riferimenti_dal_testo(text, text, date) is
  'Le fatture che una nota di credito ricevuta dice di stornare nel suo testo, con la frase che lo giustifica, o []. Un numero si accetta solo se è ancorato a una parola che vuol dire fattura (mai ddt, contratto, rata, norma) e quella è legata a uno storno o a un riferimento sulla stessa riga. Chi chiama deve ancora provare che il numero esista fra le fatture di quel fornitore: senza quella prova non si propone niente.';

revoke all on function public.nota_credito_riferimenti_dal_testo(text, text, date) from public, anon;
grant execute on function public.nota_credito_riferimenti_dal_testo(text, text, date) to authenticated, service_role;
