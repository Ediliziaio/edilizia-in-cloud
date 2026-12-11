-- 11/12/2026 — regola: senza scadenza nel documento, vale la data della fattura.
--
-- Deciso col titolare: quando una fattura ricevuta non dichiara nessuna scadenza
-- (né l'XML, né il piano di pagamento, né un accordo col fornitore), la rata non
-- nasce più senza data — nasce con la data della fattura stessa. Resta sempre
-- modificabile a mano (`fattura_ricevuta_imposta_scadenza`, già esistente ma mai
-- collegata all'interfaccia: la colleghiamo in questa stessa modifica).
--
-- Stessa cosa per il metodo di pagamento: prima non c'era modo di correggerlo a
-- mano da una rata. Nuova funzione gemella, `fattura_ricevuta_imposta_metodo`.

create or replace function public.crea_rate_fornitore(p_cost uuid, p_fattura uuid)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  c        public.company_costs%rowtype;
  f        public.fatture_ricevute%rowtype;
  v_rate   jsonb := '[]'::jsonb;
  v_r      record;
  v_creati integer := 0;
  v_pagata boolean;
  v_metodo_accordo text;
begin
  select * into c from public.company_costs where id = p_cost;
  if not found then return 0; end if;
  if p_fattura is not null then
    select * into f from public.fatture_ricevute where id = p_fattura;
    if not found then return 0; end if;
    if public.e_nota_credito_ricevuta(f.tipo_documento) or public.e_autofattura_ricevuta(f.tipo_documento) then
      return 0;
    end if;
  end if;

  if exists (
    select 1 from public.rate_fornitori r
     where r.company_cost_id = p_cost
       and r.fattura_ricevuta_id is not distinct from p_fattura
  ) then
    return 0;
  end if;

  v_pagata := coalesce(c.is_paid, false);
  -- Il metodo dell'accordo, solo se è uno di quelli che le rate conoscono.
  select case when s.payment_method in ('bonifico', 'contanti', 'carta', 'riba', 'rid', 'assegno', 'altro')
              then s.payment_method end
    into v_metodo_accordo
    from public.suppliers s where s.id = c.supplier_id;

  if p_fattura is not null then
    if f.xml_raw is not null then
      v_rate := public.rate_pagamento_da_xml(f.xml_raw, f.indice_corpo);
    end if;
    if jsonb_array_length(v_rate) = 0 and jsonb_typeof(f.piano_pagamento) = 'array' then
      v_rate := f.piano_pagamento;
    end if;
  end if;

  if jsonb_array_length(v_rate) > 0 then
    for v_r in
      select e, ordinale::int as n
        from jsonb_array_elements(v_rate) with ordinality as x(e, ordinale)
    loop
      insert into public.rate_fornitori
        (company_id, company_cost_id, fattura_ricevuta_id, numero, scadenza, importo,
         metodo, iban, stato, pagata_il, origine, nota)
      values
        (c.company_id, p_cost, p_fattura, v_r.n,
         coalesce((v_r.e->>'scadenza')::date,
                  -- Stessa forma di piano_pagamento, stessa posizione: la scadenza che il
                  -- lettore XML non ha trovato può già esserci da lì.
                  case when jsonb_typeof(f.piano_pagamento) = 'array'
                        and jsonb_array_length(f.piano_pagamento) = jsonb_array_length(v_rate)
                       then (f.piano_pagamento -> (v_r.n - 1) ->> 'scadenza')::date end,
                  case when jsonb_array_length(v_rate) = 1
                       then public.scadenza_accordo_fornitore(c.supplier_id, f.data_fattura) end,
                  -- Regola 11/12/2026: il documento non dice niente, resta la sua data.
                  f.data_fattura),
         coalesce((v_r.e->>'importo')::numeric,
                  case when jsonb_array_length(v_rate) = 1 then coalesce(f.netto_a_pagare, f.totale_documento) end),
         coalesce(public.metodo_da_codice_mp(v_r.e->>'modalita'), c.payment_method, v_metodo_accordo),
         v_r.e->>'iban',
         case when v_pagata then 'pagata' else 'da_pagare' end,
         case when v_pagata then c.paid_date end,
         case when f.xml_raw is not null then 'xml' else 'fattura' end,
         -- Il perché della scadenza, quando il lettore lo sa dire: è l'unico
         -- posto dove una persona lo vedrà.
         nullif(v_r.e->>'nota', ''));
      v_creati := v_creati + 1;
    end loop;
  else
    insert into public.rate_fornitori
      (company_id, company_cost_id, fattura_ricevuta_id, numero, scadenza, importo,
       metodo, stato, pagata_il, origine)
    values
      (c.company_id, p_cost, p_fattura, 1,
       coalesce(nullif(c.due_date, date '9999-12-31'),
                case when p_fattura is not null
                     then public.scadenza_accordo_fornitore(c.supplier_id, f.data_fattura) end,
                case when p_fattura is not null then f.data_fattura end),
       coalesce(case when p_fattura is not null then coalesce(f.netto_a_pagare, f.totale_documento) end,
                round(c.amount * (1 + coalesce(c.vat_rate, 0) / 100.0), 2)),
       coalesce(c.payment_method, v_metodo_accordo),
       case when v_pagata then 'pagata' else 'da_pagare' end,
       case when v_pagata then c.paid_date end,
       case when p_fattura is not null then 'fattura' else 'costo' end);
    v_creati := 1;
  end if;

  return v_creati;
end
$$;

-- Correzione una tantum: le rate ancora aperte senza scadenza, quando il documento non
-- dichiara nessuna data da nessuna parte (verificato caso per caso l'11/12/2026: in ogni
-- riga controllata l'XML stesso non conteneva DataScadenza). Si usa la data della fattura.
update public.rate_fornitori r
   set scadenza = f.data_fattura
  from public.fatture_ricevute f
 where f.id = r.fattura_ricevuta_id
   and r.scadenza is null
   and r.stato not in ('pagata', 'stornata')
   and f.data_fattura is not null;

-- Gemella di fattura_ricevuta_imposta_scadenza: mette a mano il metodo di pagamento.
create or replace function public.fattura_ricevuta_imposta_metodo(
  p_fattura_id uuid,
  p_metodo     text,
  p_rata       integer default null
) returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  f        record;
  v_piano  jsonb;
  v_n      integer;
  v_idx    integer;
  v_rate   integer := 0;
begin
  select * into f from public.fatture_ricevute where id = p_fattura_id;
  if not found then
    raise exception 'Fattura non trovata';
  end if;
  perform public.assert_company_access(f.company_id);
  if not (public.ai_is_service_role()
          or public.has_role(auth.uid(), 'super_admin'::public.app_role)
          or public.e_amministratore_di(f.company_id)
          or public.puo_gestire_documento_fiscale(f.company_id, 'fattura')
          or public.puo_vedere_costi(f.company_id)) then
    raise exception 'Non hai il permesso di cambiare il metodo di pagamento di questa fattura.' using errcode = '42501';
  end if;
  if p_metodo is null or p_metodo not in ('bonifico', 'contanti', 'carta', 'riba', 'rid', 'assegno', 'altro') then
    raise exception 'Metodo non valido.';
  end if;

  v_piano := case when jsonb_typeof(f.piano_pagamento) = 'array' then f.piano_pagamento else '[]'::jsonb end;
  v_n := jsonb_array_length(v_piano);

  if v_n = 0 then
    v_piano := jsonb_build_array(jsonb_build_object(
      'scadenza', null,
      'importo',  coalesce(f.netto_a_pagare, f.totale_documento),
      'modalita', p_metodo,
      'iban',     null));
    v_idx := 0;
  else
    if p_rata is null then
      if v_n > 1 then
        raise exception 'Questa fattura ha % rate: dimmi quale metodo cambiare.', v_n;
      end if;
      v_idx := 0;
    else
      if p_rata < 1 or p_rata > v_n then
        raise exception 'La rata % non esiste: le rate sono %.', p_rata, v_n;
      end if;
      v_idx := p_rata - 1;
    end if;
    v_piano := jsonb_set(v_piano, array[v_idx::text, 'modalita'], to_jsonb(p_metodo));
  end if;

  update public.fatture_ricevute
     set piano_pagamento = v_piano, updated_at = now()
   where id = p_fattura_id;

  if f.company_cost_id is not null then
    update public.rate_fornitori
       set metodo = p_metodo,
           nota = coalesce(nullif(nota, '') || ' · ', '') || 'Metodo messo a mano',
           updated_at = now()
     where fattura_ricevuta_id = p_fattura_id
       and company_id = f.company_id
       and stato in ('da_pagare', 'avvisata', 'insoluta')
       and numero = coalesce(p_rata, numero);
    v_rate := coalesce((select count(*) from public.rate_fornitori
                         where fattura_ricevuta_id = p_fattura_id and metodo = p_metodo), 0);
  end if;

  return jsonb_build_object('esito', 'ok', 'rate_nel_piano', jsonb_array_length(v_piano), 'rate_aggiornate', v_rate);
end
$$;

revoke all on function public.fattura_ricevuta_imposta_metodo(uuid, text, integer) from public, anon;
grant execute on function public.fattura_ricevuta_imposta_metodo(uuid, text, integer) to authenticated, service_role;

comment on function public.fattura_ricevuta_imposta_metodo(uuid, text, integer) is
  'Mette a mano il metodo di pagamento di una fattura ricevuta: lo scrive nel piano di pagamento e, se la fattura è registrata a costo, sulla rata corrispondente. Gemella di fattura_ricevuta_imposta_scadenza.';
