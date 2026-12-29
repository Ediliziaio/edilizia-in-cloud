-- NON APPLICATA. Sta qui apposta: in supabase/migrations/ andrebbe in produzione al primo push.
--
-- Note di credito EMESSE importate da XML: collegarle alla fattura che stornano.
--
-- Oggi l'import non legge DatiFattureCollegate: la nota entra, la fattura resta da incassare per intero e
-- la nota tiene una sua scadenza «in uscita». Qui:
--   · l'import collega da solo quando la corrispondenza è certa e unica (stessa azienda, stesso cliente, stesso
--     numero, stessa data, capienza sufficiente); negli altri casi salva il riferimento e propone;
--   · dalla scheda della nota una persona collega, cambia, scollega.
--
-- Il collegamento è invoices.credited_invoice_id, che scadenzario, cruscotto, incassi, commesse e contabilità
-- leggono già: nessuno di loro cambia.
--
-- NIENTE DOPPIO STORNO. Collegata la nota, la rata della fattura è già ridotta: la scadenza «Nota credito …» della
-- nota toglierebbe lo stesso importo una seconda volta, quindi si chiude. Se invece la fattura era già tutta
-- incassata non c'è credito da ridurre: quella scadenza è il rimborso al cliente e resta aperta.
--
-- SI TORNA INDIETRO. Ogni scadenza chiusa e ogni stato cambiato sono annotati: scollegando tornano com'erano.
--
-- NON tocca le note già in archivio e non riempie rif_fattura_numero: applica_note_di_credito (Fatture in Cloud)
-- lavora su tutta l'azienda e ricollegherebbe da sola una nota scollegata a mano.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

create table if not exists public.note_emesse_collegamenti (
  nota_id       uuid primary key references public.invoices(id) on delete cascade,
  company_id    uuid not null references public.companies(id) on delete cascade,
  -- [{"numero":"12/2026","data":"2026-05-04"}], come li scrive l'XML.
  riferimenti   jsonb not null default '[]'::jsonb,
  fattura_id    uuid references public.invoices(id) on delete set null,
  origine       text check (origine in ('xml', 'manuale')),
  -- {"stato":"issued","scadenze":[id…]}: la nota prima del collegamento.
  prima_nota    jsonb,
  -- {"stato":"issued","scadenze":[id…],"note":{"<id>":"<stato>"}}: solo sulla nota che ha chiuso la fattura.
  prima_fattura jsonb,
  collegata_da  uuid,
  collegata_il  timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists note_emesse_collegamenti_fattura_idx on public.note_emesse_collegamenti (fattura_id) where fattura_id is not null;
create index if not exists note_emesse_collegamenti_company_idx on public.note_emesse_collegamenti (company_id);
comment on table public.note_emesse_collegamenti is
  'Riferimenti letti dall''XML delle note emesse e stato precedente al collegamento. Si legge e si scrive solo dalle funzioni nota_emessa_*.';
alter table public.note_emesse_collegamenti enable row level security;
revoke all on public.note_emesse_collegamenti from public, anon, authenticated;
grant all on public.note_emesse_collegamenti to service_role;

-- ─── Pezzi comuni ──────────────────────────────────────────────────────────

create or replace function private.nota_emessa_numero(p text) returns text
language sql immutable set search_path to '' as $$
  select nullif(upper(regexp_replace(coalesce(p, ''), '\s+', '', 'g')), '');
$$;

create or replace function private.nota_emessa_tipo_fattura(p text) returns boolean
language sql immutable set search_path to '' as $$
  select coalesce(p, 'invoice') in ('invoice', 'fattura', 'fattura_accompagnatoria', 'parcella');
$$;

create or replace function private.nota_emessa_viva(p text) returns boolean
language sql immutable set search_path to '' as $$
  select coalesce(p, '') not in ('draft', 'cancelled', 'canceled', 'void', 'deleted', 'annullata', 'bozza');
$$;

/* Stesso cliente: partita IVA uguale, oppure codice fiscale uguale. Un dato mancante non prova niente. */
create or replace function private.nota_emessa_stesso_cliente(a public.invoices, b public.invoices) returns boolean
language sql stable set search_path to '' as $$
  select coalesce(
    (public.partner_tax_key(a.client_vat_number) <> ''
      and public.partner_tax_key(a.client_vat_number) = public.partner_tax_key(b.client_vat_number))
    or (public.partner_tax_key(a.client_fiscal_code) <> ''
      and public.partner_tax_key(a.client_fiscal_code) = public.partner_tax_key(b.client_fiscal_code)), false);
$$;

/* Quanto arriva dal cliente: in scissione dei pagamenti l'IVA la versa lui allo Stato. */
create or replace function private.nota_emessa_netto(i public.invoices) returns numeric
language sql stable set search_path to '' as $$
  select greatest(coalesce(i.total, 0) - public.iva_split_payment_imposta(i.external_tax_summary), 0);
$$;

/* Le altre note che stornano già questa fattura: importate, più quelle emesse dal gestionale. */
create or replace function private.nota_emessa_altri_storni(p_company uuid, p_fattura uuid, p_nota uuid, p_netto boolean)
returns numeric language sql stable security definer set search_path to '' as $$
  select coalesce((select sum(case when p_netto then private.nota_emessa_netto(n) else coalesce(n.total, 0) end)
                     from public.invoices n
                    where n.company_id = p_company and n.credited_invoice_id = p_fattura and n.id <> p_nota
                      and n.deleted_at is null and private.nota_emessa_viva(n.status)), 0)
       + coalesce((select sum(d.totale_da_pagare) from public.documenti_fiscali d
                    where d.company_id = p_company and d.fattura_esterna_origine_id = p_fattura and d.tipo = 'nota_credito'
                      and d.deleted_at is null and d.stato not in ('bozza', 'annullata', 'rifiutata')), 0);
$$;

create or replace function private.nota_emessa_capienza(f public.invoices, p_nota uuid) returns numeric
language sql stable security definer set search_path to '' as $$
  select greatest(0, round(coalesce(f.total, 0) - private.nota_emessa_altri_storni(f.company_id, f.id, p_nota, false), 2));
$$;

/* La nota, se chi chiede può vederla (o collegarla). Il permesso è quello delle regole di invoices. */
create or replace function private.nota_emessa_autorizza(p_nota uuid, p_scrive boolean) returns public.invoices
language plpgsql stable security definer set search_path to '' as $$
declare n public.invoices;
begin
  select * into n from public.invoices where id = p_nota;
  if auth.uid() is null or n.id is null
     or public.utente_bloccato() or public.utente_e_cliente_esterno()
     or public.user_can_access_company(n.company_id) is not true
     or public.commercial_document_access(n.company_id, 'invoices', n.id, case when p_scrive then 'edit' else 'view' end) is not true
     or not (coalesce(public.has_permission_for_company(auth.uid(), 'can_manage_payments', n.company_id), false)
             or (not p_scrive and coalesce(public.puo_gestire_documento_fiscale(n.company_id, 'fattura'), false))) then
    raise exception 'Nota di credito non disponibile con i tuoi permessi.' using errcode = '42501';
  end if;
  if p_scrive and public.utente_sola_lettura(n.company_id) then
    raise exception 'Il tuo accesso a questa azienda è in sola lettura.' using errcode = '42501';
  end if;
  if n.deleted_at is not null or n.document_type not in ('credit_note', 'nota_credito') or not private.nota_emessa_viva(n.status) then
    raise exception 'Questo documento non è una nota di credito attiva.' using errcode = '23514';
  end if;
  -- Le note di Fatture in Cloud le collega la sincronizzazione: a mano verrebbero riscritte al giro dopo.
  if n.external_provider is distinct from 'xml_import' then
    raise exception 'Qui si collegano solo le note di credito importate da XML.' using errcode = '23514';
  end if;
  return n;
end $$;

-- ─── Quale fattura? ────────────────────────────────────────────────────────

create or replace function private.nota_emessa_riferimenti_puliti(p jsonb) returns jsonb
language sql immutable set search_path to '' as $$
  select coalesce(jsonb_agg(distinct jsonb_build_object('numero', btrim(r->>'numero'),
           'data', case when r->>'data' ~ '^\d{4}-\d{2}-\d{2}$' then r->>'data' end)), '[]'::jsonb)
    from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) r
   where jsonb_typeof(r) = 'object' and private.nota_emessa_numero(r->>'numero') is not null and length(r->>'numero') <= 60;
$$;

/* certezza: 'certa' (si può collegare da sola), 'dubbia' (c'è una proposta o un riferimento da guardare), 'nessuna'. */
create or replace function private.nota_emessa_valuta(p_nota uuid, p_riferimenti jsonb) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  n public.invoices; f public.invoices; rif jsonb := private.nota_emessa_riferimenti_puliti(p_riferimenti);
  v_numero text; v_data date; per_numero uuid[]; per_data uuid[]; v_native integer; v_altri integer; v_importo uuid[];
begin
  select * into n from public.invoices where id = p_nota;

  if jsonb_array_length(rif) = 0 then
    -- Nessun riferimento: una sola fattura dello stesso cliente con lo stesso importo è un indizio, non una prova.
    select array_agg(i.id) into v_importo from public.invoices i
     where i.company_id = n.company_id and i.id <> n.id and i.deleted_at is null
       and private.nota_emessa_tipo_fattura(i.document_type) and private.nota_emessa_viva(i.status)
       and i.issue_date <= n.issue_date and abs(coalesce(i.total, 0) - n.total) <= 0.01
       and private.nota_emessa_stesso_cliente(i, n)
       and private.nota_emessa_capienza(i, n.id) >= n.total - 0.01;
    return jsonb_build_object('certezza', case when cardinality(v_importo) = 1 then 'dubbia' else 'nessuna' end,
      'motivo', 'senza_riferimento', 'fattura_id', case when cardinality(v_importo) = 1 then v_importo[1] end, 'riferimenti', rif);
  end if;
  if (select count(distinct private.nota_emessa_numero(r->>'numero') || '|' || coalesce(r->>'data', '')) from jsonb_array_elements(rif) r) > 1 then
    return jsonb_build_object('certezza', 'dubbia', 'motivo', 'piu_riferimenti', 'fattura_id', null, 'riferimenti', rif);
  end if;

  v_numero := private.nota_emessa_numero(rif->0->>'numero');
  begin v_data := (rif->0->>'data')::date; exception when others then v_data := null; end;

  select array_agg(i.id), array_agg(i.id) filter (where i.issue_date = v_data) into per_numero, per_data
    from public.invoices i
   where i.company_id = n.company_id and i.id <> n.id and i.deleted_at is null
     and private.nota_emessa_tipo_fattura(i.document_type) and private.nota_emessa_viva(i.status)
     and private.nota_emessa_numero(i.invoice_number) = v_numero
     and private.nota_emessa_stesso_cliente(i, n);
  -- Lo stesso numero emesso dal gestionale: non si sa di quale delle due parli la nota.
  select count(*) into v_native from public.documenti_fiscali d
   where d.company_id = n.company_id and d.deleted_at is null and d.tipo not in ('nota_credito', 'ddt', 'proforma', 'preventivo')
     and d.stato not in ('bozza', 'annullata', 'rifiutata') and private.nota_emessa_numero(d.numero) = v_numero
     and (v_data is null or d.data_emissione = v_data);

  if coalesce(cardinality(per_numero), 0) = 0 then
    select count(*) into v_altri from public.invoices i
     where i.company_id = n.company_id and i.id <> n.id and i.deleted_at is null
       and private.nota_emessa_tipo_fattura(i.document_type) and private.nota_emessa_viva(i.status)
       and private.nota_emessa_numero(i.invoice_number) = v_numero and (v_data is null or i.issue_date = v_data);
    return jsonb_build_object('certezza', 'dubbia', 'motivo', case when v_native > 0 then 'emessa_dal_gestionale'
      when v_altri > 0 then 'cliente_diverso' else 'non_trovata' end, 'fattura_id', null, 'riferimenti', rif);
  end if;
  if v_native > 0 then
    return jsonb_build_object('certezza', 'dubbia', 'motivo', 'piu_fatture', 'fattura_id', null, 'riferimenti', rif);
  end if;
  if v_data is null or coalesce(cardinality(per_data), 0) = 0 then
    return jsonb_build_object('certezza', 'dubbia', 'motivo', case when cardinality(per_numero) > 1 then 'piu_fatture'
      when v_data is null then 'senza_data' else 'data_diversa' end,
      'fattura_id', case when cardinality(per_numero) = 1 then per_numero[1] end, 'riferimenti', rif);
  end if;
  if cardinality(per_data) > 1 then
    return jsonb_build_object('certezza', 'dubbia', 'motivo', 'piu_fatture', 'fattura_id', null, 'riferimenti', rif);
  end if;
  select * into f from public.invoices where id = per_data[1];
  if f.issue_date > n.issue_date then
    return jsonb_build_object('certezza', 'dubbia', 'motivo', 'data_diversa', 'fattura_id', f.id, 'riferimenti', rif);
  end if;
  if coalesce(n.total, 0) <= 0 or n.total > private.nota_emessa_capienza(f, n.id) + 0.01 then
    return jsonb_build_object('certezza', 'dubbia', 'motivo', 'supera_fattura', 'fattura_id', null, 'riferimenti', rif);
  end if;
  return jsonb_build_object('certezza', 'certa', 'motivo', null, 'fattura_id', f.id, 'riferimenti', rif);
end $$;

-- ─── Collegare e scollegare ────────────────────────────────────────────────

create or replace function private.nota_emessa_togli_segno(p text) returns text
language sql immutable set search_path to '' as $$
  select nullif(btrim(replace(replace(coalesce(p, ''),
    'Chiusa: la nota di credito riduce già la fattura collegata.', ''),
    'Chiusa: fattura stornata con nota di credito.', ''), E'\n'), '');
$$;

create or replace function private.nota_emessa_blocca(p_company uuid, p_nota uuid, p_fattura uuid) returns void
language plpgsql security definer set search_path to '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('note-emesse:' || p_company::text, 0));
  perform 1 from public.invoices where id in (p_nota, p_fattura) order by id for update;
end $$;

create or replace function private.nota_emessa_scollega_interna(p_nota uuid) returns void
language plpgsql security definer set search_path to '' as $$
declare
  n public.invoices; f public.invoices; r public.note_emesse_collegamenti; s jsonb; v_collegate uuid[];
begin
  select * into n from public.invoices where id = p_nota;
  if n.credited_invoice_id is null then return; end if;
  perform private.nota_emessa_blocca(n.company_id, n.id, n.credited_invoice_id);
  select * into n from public.invoices where id = p_nota;
  if n.credited_invoice_id is null then return; end if;
  select * into f from public.invoices where id = n.credited_invoice_id;
  select * into r from public.note_emesse_collegamenti where nota_id = n.id;
  select array_agg(id) into v_collegate from public.invoices where credited_invoice_id = f.id and deleted_at is null;

  update public.invoices set credited_invoice_id = null, updated_at = now() where id = n.id;

  -- Senza questa nota lo storno non è più totale: la fattura torna com'era.
  if f.status = 'credited' and private.nota_emessa_altri_storni(f.company_id, f.id, n.id, false) < coalesce(f.total, 0) - 0.01 then
    select c.prima_fattura into s from public.note_emesse_collegamenti c
     where c.fattura_id = f.id and c.prima_fattura is not null limit 1;
    if s is not null then
      update public.invoices set status = s->>'stato', updated_at = now() where id = f.id;
      update public.invoices i set status = s->'note'->>(i.id::text), updated_at = now()
       where i.id = any (v_collegate) and i.status = 'credited' and s->'note' ? i.id::text;
      update public.scadenze sc set status = 'da_pagare', notes = private.nota_emessa_togli_segno(sc.notes), updated_at = now()
       where sc.status = 'annullata' and s->'scadenze' ? sc.id::text;
    else
      -- Chiusa dalla sincronizzazione, che non annota niente: si riapre quello che porta il suo segno.
      update public.invoices set status = 'issued', updated_at = now() where id = f.id;
      update public.invoices i set status = 'issued', updated_at = now() where i.id = any (v_collegate) and i.status = 'credited';
      update public.scadenze sc set status = 'da_pagare', notes = private.nota_emessa_togli_segno(sc.notes), updated_at = now()
       where sc.invoice_id in (f.id, n.id) and sc.status = 'annullata'
         and sc.notes like '%Chiusa: fattura stornata con nota di credito.%';
    end if;
    update public.note_emesse_collegamenti set prima_fattura = null where fattura_id = f.id and prima_fattura is not null;
  end if;

  update public.invoices set status = coalesce(r.prima_nota->>'stato', 'issued'), updated_at = now()
   where id = n.id and status = 'credited';
  update public.scadenze sc set status = 'da_pagare', notes = private.nota_emessa_togli_segno(sc.notes), updated_at = now()
   where sc.invoice_id = n.id and sc.status = 'annullata'
     and (r.prima_nota->'scadenze' ? sc.id::text
          -- Collegata e chiusa dalla sincronizzazione: nessuna annotazione, solo il suo segno.
          or (r.prima_nota is null and sc.notes like '%Chiusa: fattura stornata con nota di credito.%'));
  update public.note_emesse_collegamenti
     set fattura_id = null, origine = null, prima_nota = null, prima_fattura = null, collegata_da = null, collegata_il = null
   where nota_id = n.id;
end $$;

create or replace function private.nota_emessa_collega_interna(p_nota uuid, p_fattura uuid, p_origine text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  n public.invoices; f public.invoices; v_aperto numeric; v_assorbe boolean; v_ids jsonb; v_note jsonb; v_chiusa boolean := false;
begin
  select * into n from public.invoices where id = p_nota;
  perform private.nota_emessa_blocca(n.company_id, n.id, p_fattura);
  select * into n from public.invoices where id = p_nota;
  if n.credited_invoice_id = p_fattura then
    return jsonb_build_object('esito', 'gia_collegata', 'fattura_id', p_fattura);
  end if;
  if n.credited_invoice_id is not null then
    perform private.nota_emessa_scollega_interna(p_nota);
    select * into n from public.invoices where id = p_nota;
  end if;
  select * into f from public.invoices where id = p_fattura and company_id = n.company_id;
  if f.id is null or f.deleted_at is not null or not private.nota_emessa_tipo_fattura(f.document_type) or not private.nota_emessa_viva(f.status) then
    raise exception 'La fattura scelta non è disponibile.' using errcode = '23514';
  end if;
  if not private.nota_emessa_stesso_cliente(f, n) then
    raise exception 'La fattura scelta è di un altro cliente.' using errcode = '23514';
  end if;
  if f.issue_date > n.issue_date then
    raise exception 'La fattura scelta è più recente della nota di credito.' using errcode = '23514';
  end if;
  if coalesce(n.total, 0) <= 0 then
    raise exception 'L''importo della nota di credito va verificato prima di collegarla.' using errcode = '23514';
  end if;
  if n.total > private.nota_emessa_capienza(f, n.id) + 0.01 then
    raise exception 'La nota di credito supera quanto resta da stornare su questa fattura.' using errcode = '23514';
  end if;

  v_aperto := private.nota_emessa_netto(f) - coalesce(f.paid_amount, 0) - private.nota_emessa_altri_storni(f.company_id, f.id, n.id, true);
  v_assorbe := f.status is distinct from 'paid' and v_aperto > 0.005;

  select coalesce(jsonb_agg(sc.id), '[]'::jsonb) into v_ids from public.scadenze sc
   where v_assorbe and sc.invoice_id = n.id and sc.status = 'da_pagare' and coalesce(sc.paid_amount, 0) = 0;
  insert into public.note_emesse_collegamenti as c (nota_id, company_id, fattura_id, origine, prima_nota, collegata_da, collegata_il)
  values (n.id, n.company_id, f.id, p_origine, jsonb_build_object('stato', n.status, 'scadenze', v_ids), auth.uid(), now())
  on conflict (nota_id) do update set fattura_id = excluded.fattura_id, origine = excluded.origine, prima_nota = excluded.prima_nota,
    prima_fattura = null, collegata_da = excluded.collegata_da, collegata_il = excluded.collegata_il;

  update public.invoices set credited_invoice_id = f.id, updated_at = now() where id = n.id;
  update public.scadenze sc
     set status = 'annullata', updated_at = now(),
         notes = concat_ws(E'\n', nullif(sc.notes, ''), 'Chiusa: la nota di credito riduce già la fattura collegata.')
   where v_ids ? sc.id::text;

  -- Storno totale di una fattura mai incassata: stessa regola di applica_note_di_credito.
  if f.status not in ('paid', 'credited') and coalesce(f.paid_amount, 0) <= 0.01
     and private.nota_emessa_altri_storni(f.company_id, f.id, n.id, false) + n.total >= f.total - 0.01 then
    v_chiusa := true;
    select jsonb_object_agg(i.id, i.status) into v_note from public.invoices i
     where i.credited_invoice_id = f.id and i.deleted_at is null and private.nota_emessa_viva(i.status);
    select coalesce(jsonb_agg(sc.id), '[]'::jsonb) into v_ids from public.scadenze sc
     where (sc.invoice_id = f.id or v_note ? sc.invoice_id::text) and sc.status = 'da_pagare' and coalesce(sc.paid_amount, 0) = 0;
    update public.note_emesse_collegamenti
       set prima_fattura = jsonb_build_object('stato', f.status, 'scadenze', v_ids, 'note', v_note) where nota_id = n.id;
    update public.invoices i set status = 'credited', updated_at = now()
     where (i.id = f.id or v_note ? i.id::text) and i.status is distinct from 'credited';
    -- Dopo lo stato: su un documento senza scadenza il cambio di stato ne crea una, e va chiusa anche quella.
    update public.scadenze sc
       set status = 'annullata', updated_at = now(),
           notes = concat_ws(E'\n', nullif(sc.notes, ''), 'Chiusa: fattura stornata con nota di credito.')
     where (sc.invoice_id = f.id or v_note ? sc.invoice_id::text) and sc.status = 'da_pagare' and coalesce(sc.paid_amount, 0) = 0;
  end if;

  return jsonb_build_object('esito', 'collegata', 'fattura_id', f.id, 'fattura_numero', f.invoice_number, 'fattura_stornata', v_chiusa,
    -- Quanto la nota supera il credito ancora aperto: è da restituire al cliente (o da scalare altrove).
    'credito_cliente', greatest(0, round(private.nota_emessa_netto(n) - greatest(0, case when f.status = 'paid' then 0 else v_aperto end), 2)));
end $$;

-- ─── Quello che chiamano l'app e l'import ──────────────────────────────────

create or replace function public.nota_emessa_proposta(p_nota uuid, p_riferimenti jsonb default null) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare n public.invoices := private.nota_emessa_autorizza(p_nota, false); r public.note_emesse_collegamenti; v jsonb; v_candidate jsonb;
begin
  select * into r from public.note_emesse_collegamenti where nota_id = n.id;
  v := private.nota_emessa_valuta(n.id, case when r.nota_id is not null and jsonb_array_length(r.riferimenti) > 0 then r.riferimenti else p_riferimenti end);
  select coalesce(jsonb_agg(to_jsonb(x) order by x.data desc nulls last, x.numero), '[]'::jsonb) into v_candidate from (
    select i.id, i.invoice_number numero, i.issue_date data, i.total totale, i.status stato, coalesce(i.paid_amount, 0) incassato,
           private.nota_emessa_capienza(i, n.id) capienza
      from public.invoices i
     where i.company_id = n.company_id and i.id <> n.id and i.deleted_at is null
       and private.nota_emessa_tipo_fattura(i.document_type) and private.nota_emessa_viva(i.status)
       and i.issue_date <= n.issue_date and private.nota_emessa_stesso_cliente(i, n)
       and public.commercial_document_access(i.company_id, 'invoices', i.id, 'view')
     order by i.issue_date desc limit 300) x;
  return v || jsonb_build_object('collegata_a', n.credited_invoice_id, 'origine', r.origine,
    'riferimenti_salvati', r.nota_id is not null, 'candidate', v_candidate);
end $$;

create or replace function public.nota_emessa_collega(p_nota uuid, p_fattura uuid) returns jsonb
language plpgsql security definer set search_path to '' set lock_timeout to '3s' as $$
declare n public.invoices := private.nota_emessa_autorizza(p_nota, true);
begin
  perform public.authorization_payments_write_check(n.company_id, 'can_manage_payments.5');
  if public.commercial_document_access(n.company_id, 'invoices', p_fattura, 'edit') is not true then
    raise exception 'La fattura scelta non è disponibile.' using errcode = '42501';
  end if;
  return private.nota_emessa_collega_interna(n.id, p_fattura, 'manuale');
end $$;

create or replace function public.nota_emessa_scollega(p_nota uuid) returns jsonb
language plpgsql security definer set search_path to '' set lock_timeout to '3s' as $$
declare n public.invoices := private.nota_emessa_autorizza(p_nota, true);
begin
  perform public.authorization_payments_write_check(n.company_id, 'can_manage_payments.5');
  perform private.nota_emessa_scollega_interna(n.id);
  return jsonb_build_object('esito', 'scollegata');
end $$;

/* L'import: salva i riferimenti e collega solo il caso certo. Una nota già toccata da una persona non si tocca. */
create or replace function public.nota_emessa_da_xml(p_nota uuid, p_riferimenti jsonb) returns jsonb
language plpgsql security definer set search_path to '' set lock_timeout to '3s' as $$
declare n public.invoices := private.nota_emessa_autorizza(p_nota, true); v jsonb;
begin
  perform public.authorization_payments_write_check(n.company_id, 'can_manage_payments.5');
  if n.credited_invoice_id is not null then
    return jsonb_build_object('esito', 'gia_collegata', 'fattura_id', n.credited_invoice_id);
  end if;
  insert into public.note_emesse_collegamenti (nota_id, company_id, riferimenti)
  values (n.id, n.company_id, private.nota_emessa_riferimenti_puliti(p_riferimenti)) on conflict (nota_id) do nothing;
  if not found then return jsonb_build_object('esito', 'gia_letta'); end if;
  v := private.nota_emessa_valuta(n.id, p_riferimenti);
  if v->>'certezza' = 'certa' and public.commercial_document_access(n.company_id, 'invoices', (v->>'fattura_id')::uuid, 'edit') then
    return private.nota_emessa_collega_interna(n.id, (v->>'fattura_id')::uuid, 'xml');
  end if;
  return jsonb_build_object('esito', 'da_verificare', 'motivo', v->>'motivo');
end $$;

-- ─── Permessi ──────────────────────────────────────────────────────────────

do $$
declare f record;
begin
  for f in select p.oid::regprocedure firma, n.nspname schema from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'private') and p.proname like 'nota\_emessa\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.firma);
    if f.schema = 'public' then execute format('grant execute on function %s to authenticated', f.firma); end if;
  end loop;
end $$;
