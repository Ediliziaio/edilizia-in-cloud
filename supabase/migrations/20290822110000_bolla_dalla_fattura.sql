-- L4b (07/12/2026): la fattura crea la bolla che non c'è (piano F12, regole FR1-FR3, difetto B16).
--
-- Misura del 07/12: delle fatture che la coda dei prezzi ha scartato, 308 citano un DDT mai
-- caricato e 363 (senza XML, lette da PDF) citano i DDT solo nel testo delle righe
-- («DDT num. 5414 del 17/11/2026»): nessuno dei loro DDT esiste in casa. Il prezzo non può
-- andare da nessuna parte, perché la merce non è mai entrata.
--
-- `fattura_crea_bolle(fattura)` è un GESTO (mai automatico): crea in `ddt_ricezione` la bolla
-- che la fattura cita (source='fattura'), con le sole righe di merce e il prezzo della fattura,
-- la collega e la valorizza. La merce NON entra: la bolla resta da confermare, e la conferma
-- passa per la stessa `ddt_conferma_consegna` di ogni altra bolla (FR2: una strada sola).
-- Regole contro l'errore:
-- - una bolla che esiste già (stesso fornitore, numero e data vicina) si collega, non si ricrea;
--   l'indice unico `ddt_ricezione_una_bolla_per_fornitore_anno` resta la garanzia (FR3);
-- - più DDT citati e voci che non si sa a quale appartengono: si rifiuta e si chiede (X7);
-- - trasporto, sconti, spese, cauzioni, bancali, canoni e posa non diventano merce (FR6);
-- - righe senza quantità o senza importo non diventano merce;
-- - fatture legate a un ordine al fornitore, note di credito, autofatture: escluse.
-- Fattura accompagnatoria (nessun DDT citato, e non è una differita TD24): la bolla prende numero e data della fattura
-- (decisione §10.8 del piano, la proposta).

alter table public.ddt_ricezione drop constraint if exists ddt_ricezione_source_check;
alter table public.ddt_ricezione add constraint ddt_ricezione_source_check
  check (source = any (array['manual','whatsapp','campo','api','fattura']));

create or replace function private.fattura_data_rif(p text)
returns date
language plpgsql
immutable
set search_path to ''
as $$
declare m text[] := regexp_match(coalesce(p, ''), '^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2}|\d{4})$');
        iso text[] := regexp_match(coalesce(p, ''), '^(\d{4})-(\d{2})-(\d{2})$');
begin
  if m is not null then
    return make_date(case when length(m[3]) = 2 then 2000 + m[3]::int else m[3]::int end, m[2]::int, m[1]::int);
  elsif iso is not null then
    return make_date(iso[1]::int, iso[2]::int, iso[3]::int);
  end if;
  return null;
exception when others then
  return null;   -- 31/02 e simili: il riferimento conta come illeggibile
end $$;
revoke all on function private.fattura_data_rif(text) from public, anon, authenticated;

create or replace function public.fattura_crea_bolle(p_fattura uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  f public.fatture_ricevute%rowtype;
  corpo xml;
  x record;
  m text[];
  numero text;
  data_rif date;
  voci jsonb := '[]';          -- voci di merce: {n, descrizione, codice, um, quantita, imponibile, iva, rif}
  refs jsonb := '[]';          -- DDT citati: {numero, data, linee}
  testo jsonb;                 -- DDT letti nel testo delle righe, prima di sentire l'XML
  corrente integer;            -- indice in refs del DDT che precede le voci (fatture da PDF)
  dubbi integer := 0;          -- righe che sembrano un DDT ma non si leggono
  i integer;
  rif jsonb;
  righe_rif jsonb;
  candidati uuid[];
  id_ddt uuid;
  pos integer;
  da_valorizzare jsonb;
  creati jsonb := '[]';
  collegati jsonb := '[]';
  esclusa text := '(trasport|spedizion|spese|contribut|imball|bancal|pallet|cauzion|sconto|abbuono|incasso|bollo|commission|noleggio|canone|manodopera|posa in opera|arrotondament|acconto|smaltiment|rifiut|cassone)';
  sembra_ddt text := '(d\.?\s?d\.?\s?t|doc(umento)?\.?\s*(di\s*)?trasp|\mbolla\M|\mdoc\.|rif(erimento)?\.?\s*(ns\.?\s*)?doc)';
  legge_ddt text := '\m(?:n(?:um(?:ero)?)?\.?|nr\.?|n°|d\.?\s?d\.?\s?t\.?|doc\.?|bolla|trasporto)[\s:\-]*([A-Za-z0-9][A-Za-z0-9/\-\.]*)\s*(?:del|dd\.?|data|-|,)?[\s:\-]*(\d{1,2}[/.\-]\d{1,2}[/.\-](?:\d{4}|\d{2})|\d{4}-\d{2}-\d{2})';
begin
  select * into f from public.fatture_ricevute where id = p_fattura for update;
  if not found or auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
     or public.utente_sola_lettura(f.company_id) or not coalesce(public.user_can_access_company(f.company_id), false)
     or not coalesce(public.has_permission_for_company(auth.uid(), 'can_manage_purchasing', f.company_id)
                     or public.e_super_admin_dentro(f.company_id), false) then
    raise exception 'Le bolle dalla fattura le crea chi gestisce gli acquisti' using errcode = '42501';
  end if;
  if public.e_nota_credito_ricevuta(f.tipo_documento) or public.e_autofattura_ricevuta(f.tipo_documento)
     or coalesce(f.stato, '') in ('rifiutata', 'scartata', 'annullata', 'eliminata') then
    raise exception 'Note di credito, autofatture e fatture annullate non portano merce' using errcode = '22023';
  end if;
  if f.fornitore_id is null then
    raise exception 'Indica prima il fornitore della fattura' using errcode = '22023';
  end if;
  if f.purchase_order_id is not null then
    raise exception 'La fattura è legata a un ordine al fornitore: la merce si riceve dall''ordine' using errcode = '22023';
  end if;

  -- 1. Le voci della fattura, nell'ordine in cui sono scritte.
  for x in
    select o::integer o, e
      from jsonb_array_elements(case when jsonb_typeof(f.righe) = 'array' then f.righe else '[]'::jsonb end) with ordinality t(e, o)
  loop
    declare
      d text := btrim(coalesce(x.e->>'descrizione', ''));
      q numeric := public.fattura_numero(x.e->>'quantita');
      imp numeric := public.fattura_numero(coalesce(x.e->>'imponibile', x.e->>'prezzo_totale', x.e->>'totale_riga'));
      n integer := coalesce(case when (x.e->>'numero_linea') ~ '^\d{1,8}$' then (x.e->>'numero_linea')::integer end, x.o);
      rif_riga integer;   -- DDT scritto dentro la riga stessa («… BOLLA 2026002632 DATA 04/03/26»)
    begin
      if coalesce(imp, 0) = 0 and lower(d) ~ sembra_ddt then
        m := regexp_match(d, legge_ddt, 'i');
        data_rif := private.fattura_data_rif(m[2]);
        if m is null or data_rif is null then
          dubbi := dubbi + 1;
        else
          numero := regexp_replace(upper(btrim(m[1], ' .-/')), '^(NUM\.?|NR\.?|N°|N\.)\s*(?=[0-9])', '');
          i := (select min(o - 1) from jsonb_array_elements(refs) with ordinality t(e, o)
                 where e->>'numero' = numero and (e->>'data')::date = data_rif);
          if i is null then
            refs := refs || jsonb_build_object('numero', numero, 'data', data_rif, 'origine', 'descrizione');
            i := jsonb_array_length(refs) - 1;
          end if;
          corrente := i;
        end if;
        continue;
      end if;
      -- Un DDT citato dentro una riga con importo (merce o trasporto) conta: se si legge, la riga è
      -- sua; se non si legge («Costi Trasporto Spedizione Nr. DDT25-007767», senza data) la fattura
      -- non è un'accompagnatoria e non si inventa niente.
      if lower(d) ~ sembra_ddt then
        m := regexp_match(d, legge_ddt, 'i');
        data_rif := private.fattura_data_rif(m[2]);
        if m is null or data_rif is null then
          dubbi := dubbi + 1;
        else
          numero := regexp_replace(upper(btrim(m[1], ' .-/')), '^(NUM\.?|NR\.?|N°|N\.)\s*(?=[0-9])', '');
          rif_riga := (select min(o - 1) from jsonb_array_elements(refs) with ordinality t(e, o)
                        where e->>'numero' = numero and (e->>'data')::date = data_rif);
          if rif_riga is null then
            refs := refs || jsonb_build_object('numero', numero, 'data', data_rif, 'origine', 'descrizione');
            rif_riga := jsonb_array_length(refs) - 1;
          end if;
        end if;
      end if;
      if q is null or q <= 0 or imp is null or imp <= 0
         or coalesce((x.e->>'quantita_assente')::boolean, false)
         or coalesce(x.e->>'tipo_riga', 'merce') not in ('merce', 'merce_probabile')
         or lower(d) ~ esclusa or length(public.fattura_identita(d)) < 3 then
        continue;
      end if;
      voci := voci || jsonb_build_object(
        'n', n, 'descrizione', left(d, 500),
        'codice', nullif(btrim(coalesce(x.e->>'codice_articolo', '')), ''),
        'um', nullif(btrim(coalesce(x.e->>'unita_misura', x.e->>'um', '')), ''),
        'quantita', q, 'imponibile', imp,
        'iva', case when public.fattura_numero(coalesce(x.e->>'aliquota_iva', x.e->>'iva_pct')) between 0 and 100
                    then public.fattura_numero(coalesce(x.e->>'aliquota_iva', x.e->>'iva_pct')) end,
        'rif', coalesce(rif_riga, corrente));
    end;
  end loop;
  if jsonb_array_length(voci) = 0 then
    raise exception 'La fattura non ha voci di merce con quantità e importo' using errcode = '22023';
  end if;

  -- 2. Con l'XML i DDT e le loro voci li dice il file (DatiDDT / RiferimentoNumeroLinea).
  if nullif(f.xml_raw, '') is not null then
    begin
      corpo := (xpath('(//*[local-name()="FatturaElettronicaBody"])[' || (coalesce(f.indice_corpo, 0) + 1) || ']',
                      xmlparse(document f.xml_raw)))[1];
    exception when others then corpo := null;
    end;
    if corpo is not null and xpath_exists('/*/*[local-name()="DatiGenerali"]/*[local-name()="DatiDDT"]', corpo) then
      testo := refs;
      refs := '[]';
      for x in
        select t.numero, t.data, t.rif
          from xmltable('/*/*[local-name()="DatiGenerali"]/*[local-name()="DatiDDT"]' passing corpo
                 columns numero text path 'normalize-space(*[local-name()="NumeroDDT"])',
                         data text path 'normalize-space(*[local-name()="DataDDT"])', rif xml path '.') t
      loop
        data_rif := public.acquisti_data_italiana(x.data);
        if nullif(x.numero, '') is null or data_rif is null then
          raise exception 'Un DDT citato nella fattura non ha numero o data leggibili: collegalo a mano' using errcode = '22023';
        end if;
        refs := refs || jsonb_build_object('numero', upper(btrim(x.numero)), 'data', data_rif, 'origine', 'xml',
          'linee', (select coalesce(jsonb_agg(btrim(l::text)::integer), '[]')
                      from unnest(xpath('/*/*[local-name()="RiferimentoNumeroLinea"]/text()', x.rif)) l
                     where btrim(l::text) ~ '^\d{1,8}$'));
      end loop;
      if not exists (select 1 from jsonb_array_elements(refs) e where jsonb_array_length(e->'linee') > 0)
         and jsonb_array_length(testo) > 0
         and not exists (select 1 from jsonb_array_elements(testo) t
                          where not exists (select 1 from jsonb_array_elements(refs) e
                                             where e->>'numero' = t->>'numero' and e->>'data' = t->>'data')) then
        -- L'XML elenca i DDT senza dire a quali righe si riferiscono, ma il testo delle righe sì
        -- («Riferimento: DDT Nr. 004548 del 09/03/26» prima delle sue voci), e ogni DDT letto
        -- nel testo è nell'XML: vale l'attribuzione del testo.
        refs := (select jsonb_agg(t || '{"origine": "xml"}'::jsonb order by o) from jsonb_array_elements(testo) with ordinality z(t, o));
      else
        -- Ogni voce va al DDT che la cita.
        voci := (select jsonb_agg(v || jsonb_build_object('rif',
                   (select min(o - 1) from jsonb_array_elements(refs) with ordinality t(e, o)
                     where e->'linee' @> to_jsonb((v->>'n')::integer))) order by o)
                   from jsonb_array_elements(voci) with ordinality t(v, o));
      end if;
      dubbi := 0;
    end if;
  end if;

  -- 3. Nessun DDT citato: fattura accompagnatoria, la bolla prende numero e data della fattura.
  if jsonb_array_length(refs) = 0 then
    if dubbi > 0 then
      raise exception 'La fattura cita un DDT che non riesco a leggere (numero o data): collegalo o caricalo a mano' using errcode = '22023';
    end if;
    if f.tipo_documento = 'TD24' then
      -- La fattura differita nasce da DDT per definizione: se non ne leggo nessuno, non è un'accompagnatoria.
      raise exception 'Fattura differita senza un DDT leggibile: collega o carica la bolla a mano' using errcode = '22023';
    end if;
    refs := jsonb_build_array(jsonb_build_object('numero', upper(btrim(f.numero_fattura)), 'data', f.data_fattura,
                                                 'origine', 'manuale', 'accompagnatoria', true));
  end if;
  if jsonb_array_length(refs) = 1 then
    voci := (select jsonb_agg(v || '{"rif": 0}'::jsonb order by o) from jsonb_array_elements(voci) with ordinality t(v, o));
  elsif exists (select 1 from jsonb_array_elements(voci) v where v->'rif' is null or v->'rif' = 'null'::jsonb) then
    raise exception 'La fattura cita più DDT senza dire a quale appartiene ogni voce: caricali o collegali a mano' using errcode = '22023';
  end if;

  -- 4. Una bolla per DDT: collegata se c'è già, creata se manca.
  for i in 0 .. jsonb_array_length(refs) - 1 loop
    rif := refs->i;
    da_valorizzare := '[]';
    righe_rif := (select coalesce(jsonb_agg(v order by (v->>'n')::integer), '[]') from jsonb_array_elements(voci) v where (v->>'rif')::integer = i);
    if (rif->>'data') is null then
      raise exception 'Manca la data della fattura per creare la bolla' using errcode = '22023';
    end if;
    select array_agg(c.ddt_id) into candidati
      from public.acquisti_ddt_candidati(f.company_id, f.fornitore_id, rif->>'numero', (rif->>'data')::date) c;
    if cardinality(candidati) > 1 then
      raise exception 'Il DDT % corrisponde a più bolle già caricate: collegalo a mano', rif->>'numero' using errcode = '22023';
    elsif cardinality(candidati) = 1 then
      id_ddt := candidati[1];
      collegati := collegati || jsonb_build_object('id', id_ddt, 'numero', rif->>'numero');
    elsif jsonb_array_length(righe_rif) = 0 then
      continue;   -- il DDT porta solo servizi o spese: niente bolla di merce
    else
      insert into public.ddt_ricezione(company_id, supplier_id, numero_ddt, data_ricezione, source, destinazione, note, created_by)
      values (f.company_id, f.fornitore_id, rif->>'numero', (rif->>'data')::date, 'fattura', 'magazzino',
              case when (rif->>'accompagnatoria')::boolean
                   then format('Creata dalla fattura accompagnatoria %s: controlla le righe e conferma la consegna.', f.numero_fattura)
                   else format('Creata dalla fattura %s, che cita questo DDT: controlla le righe e conferma la consegna.', f.numero_fattura) end,
              auth.uid())
      returning id into id_ddt;
      -- Tutte le righe in un solo INSERT: i trigger per istruzione (indice di ricerca) girano una volta.
      with ins as (
        insert into public.ddt_righe(company_id, ddt_ricezione_id, posizione, codice_articolo, descrizione, unita_misura,
                                     quantita, prezzo_unitario, importo, iva_percentuale, origine, created_by, note)
        select f.company_id, id_ddt, t.o, t.v->>'codice', t.v->>'descrizione', t.v->>'um',
               (t.v->>'quantita')::numeric, round((t.v->>'imponibile')::numeric / (t.v->>'quantita')::numeric, 4),
               (t.v->>'imponibile')::numeric, (t.v->>'iva')::numeric, 'manuale', auth.uid(),
               format('Dalla fattura %s, riga %s', f.numero_fattura, t.v->>'n')
          from jsonb_array_elements(righe_rif) with ordinality t(v, o)
        returning id, posizione, quantita, prezzo_unitario)
      select count(*)::integer,
             coalesce(jsonb_agg(jsonb_build_object('riga_id', ins.id, 'quantita', ins.quantita,
                                                   'prezzo_unitario', ins.prezzo_unitario) order by ins.posizione), '[]')
        into pos, da_valorizzare
        from ins;
      creati := creati || jsonb_build_object('id', id_ddt, 'numero', rif->>'numero', 'righe', pos);
    end if;

    -- Il collegamento: quello che la fattura già cita, completato; altrimenti uno nuovo.
    update public.fattura_ddt l set ddt_ricezione_id = id_ddt
     where l.fattura_ricevuta_id = f.id and l.company_id = f.company_id and l.ddt_ricezione_id is null
       and upper(btrim(l.numero_ddt)) = rif->>'numero';
    if not exists (select 1 from public.fattura_ddt l where l.fattura_ricevuta_id = f.id and l.company_id = f.company_id
                    and l.ddt_ricezione_id = id_ddt) then
      insert into public.fattura_ddt(company_id, fattura_ricevuta_id, numero_ddt, data_ddt, ddt_ricezione_id, origine, created_by)
      values (f.company_id, f.id, rif->>'numero', (rif->>'data')::date, id_ddt, rif->>'origine', auth.uid());
    end if;

    -- Il prezzo della fattura sulle righe appena create, registrato come una conferma a mano
    -- (chi ha fatto il gesto ne è l'autore). Su una bolla nuova `ddt_valorizza_applica` non
    -- avrebbe altro da fare (nessuna consegna, nessun ordine, prezzo già quello della fattura),
    -- e riga per riga costa 40 ms: con 100 righe si supera il limite di 8 secondi del browser.
    -- Le guardie (quantità, ricezione autonoma) sono trigger sulla tabella e restano attive.
    if not (id_ddt = any(coalesce(candidati, '{}'))) and jsonb_array_length(da_valorizzare) > 0 then
      insert into public.ddt_valorizzazioni(company_id, ddt_id, riga_id, fattura_id, quantita, prezzo_unitario, created_by, origine)
      select f.company_id, id_ddt, (e->>'riga_id')::uuid, f.id, (e->>'quantita')::numeric, (e->>'prezzo_unitario')::numeric,
             auth.uid(), 'manuale'
        from jsonb_array_elements(da_valorizzare) e;
    end if;
  end loop;

  if jsonb_array_length(creati) = 0 and jsonb_array_length(collegati) = 0 then
    raise exception 'Nessuna bolla da creare: i DDT citati portano solo servizi o spese' using errcode = '22023';
  end if;
  return jsonb_build_object('creati', creati, 'collegati', collegati);
end $$;
revoke all on function public.fattura_crea_bolle(uuid) from public, anon;
grant execute on function public.fattura_crea_bolle(uuid) to authenticated, service_role;
comment on function public.fattura_crea_bolle(uuid) is
  'L4b: crea dalla fattura le bolle che cita e che non sono in casa (o la collega a quelle che ci sono). La merce entra solo con la conferma della bolla.';

-- 5. Il piano dei prezzi senza XML: non «serve l'XML» se la bolla manca o se i prezzi ci sono già.
do $$
declare
  f regprocedure := 'private.ddt_piano_prezzi_riferimento(uuid,integer)'::regprocedure;
  src text := pg_get_functiondef(f);
  a text := $a$if nullif(f.xml_raw,'') is null then return private.ddt_prezzi_esito('xml'); end if;$a$;
  b text := $b$if nullif(f.xml_raw,'') is null then
    -- 07/12/2026 (L4b): senza XML il motivo vero è la bolla mancante, o niente se i prezzi ci sono.
    if not exists (select 1 from public.fattura_ddt l where l.fattura_ricevuta_id=f.id and l.company_id=f.company_id
                    and l.ddt_ricezione_id is not null) then
      return private.ddt_prezzi_esito('ddt_mancante');
    end if;
    if exists (select 1 from public.ddt_valorizzazioni v where v.fattura_id=f.id and v.company_id=f.company_id) then
      return jsonb_build_object('stato','confermata','aggiornate',0,'confermate',
        (select count(*) from public.ddt_valorizzazioni v where v.fattura_id=f.id and v.company_id=f.company_id));
    end if;
    return private.ddt_prezzi_esito('xml');
  end if;$b$;
begin
  if position('07/12/2026 (L4b)' in src) > 0 then return; end if;
  if position(a in src) = 0 then raise exception 'ddt_piano_prezzi_riferimento: controllo XML non riconosciuto'; end if;
  execute replace(src, a, b);
end $$;
