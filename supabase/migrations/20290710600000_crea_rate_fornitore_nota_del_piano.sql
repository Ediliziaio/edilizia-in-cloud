-- ============================================================================
-- La nota del piano arriva anche sulle rate nuove (30/11/2026)
-- ----------------------------------------------------------------------------
-- `rate_pagamento_da_xml` ora può dire anche PERCHÉ una scadenza è quella:
-- «il fornitore dichiara il pagamento contestuale», oppure — e questa conta —
-- «il fornitore dichiara la fattura già pagata: il pagamento va verificato e
-- registrato».
--
-- Quella frase serve a una persona, e `crea_rate_fornitore` la buttava via:
-- la rata nasceva con la data giusta e senza il motivo. Su questo progetto un
-- pagamento vale solo se registrato, quindi «già pagata» non chiude niente:
-- resta una rata aperta con scritto sopra cosa controllare.
--
-- Cambia una colonna sola nell'insert (`nota`). Il resto della funzione è
-- identico: la riscrivo per intero perché `create or replace` vuole il corpo.
-- ============================================================================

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
                  case when jsonb_array_length(v_rate) = 1
                       then public.scadenza_accordo_fornitore(c.supplier_id, f.data_fattura) end),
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
                     then public.scadenza_accordo_fornitore(c.supplier_id, f.data_fattura) end),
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
