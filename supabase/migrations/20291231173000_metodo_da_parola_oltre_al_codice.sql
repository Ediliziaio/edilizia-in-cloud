-- La modalità messa a mano su una fattura non ancora registrata (22/12/2026).
--
-- fattura_ricevuta_imposta_metodo scrive nel piano della fattura la parola («riba»), mentre lo
-- scadenzario e la registrazione a costo leggono il piano con metodo_da_codice_mp, che conosceva
-- solo i codici dell'XML («MP12») e rispondeva vuoto: la scelta veniva salvata ma non si vedeva.
-- Ora le sette parole valide passano così come sono; i codici danno lo stesso risultato di prima.
--
-- Registrando la fattura, crea_rate_fornitore rileggeva la modalità dall'XML e la scelta a mano si
-- perdeva: ora vince quella del piano. Il resto della funzione è identico a 20290901658100.
-- Non tocca righe già scritte né permessi.
create or replace function public.metodo_da_codice_mp(p_mp text)
returns text
language sql
immutable
set search_path to ''
as $$
  select case
           when p_mp in ('bonifico', 'contanti', 'carta', 'riba', 'rid', 'assegno', 'altro') then p_mp
           when p_mp in ('MP01', 'MP04')                                 then 'contanti'
           when p_mp in ('MP02', 'MP03')                                 then 'assegno'
           when p_mp = 'MP05'                                            then 'bonifico'
           when p_mp = 'MP08'                                            then 'carta'
           when p_mp = 'MP12'                                            then 'riba'
           when p_mp in ('MP09', 'MP10', 'MP11', 'MP16', 'MP17',
                         'MP19', 'MP20', 'MP21')                         then 'rid'
           else null
         end
$$;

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
                  case when jsonb_typeof(f.piano_pagamento) = 'array'
                        and jsonb_array_length(f.piano_pagamento) = jsonb_array_length(v_rate)
                       then (f.piano_pagamento -> (v_r.n - 1) ->> 'scadenza')::date end,
                  case when jsonb_array_length(v_rate) = 1
                       then public.scadenza_accordo_fornitore(c.supplier_id, f.data_fattura) end,
                  f.data_fattura),
         coalesce((v_r.e->>'importo')::numeric,
                  case when jsonb_array_length(v_rate) = 1 then coalesce(f.netto_a_pagare, f.totale_documento) end),
         coalesce(
                  -- Una parola nel piano («riba») l'ha scelta una persona: vince sull'XML,
                  -- dove la modalità è sempre un codice MP.
                  case when jsonb_typeof(f.piano_pagamento) = 'array'
                        and jsonb_array_length(f.piano_pagamento) = jsonb_array_length(v_rate)
                        and f.piano_pagamento -> (v_r.n - 1) ->> 'modalita'
                            in ('bonifico', 'contanti', 'carta', 'riba', 'rid', 'assegno', 'altro')
                       then f.piano_pagamento -> (v_r.n - 1) ->> 'modalita' end,
                  public.metodo_da_codice_mp(v_r.e->>'modalita'), c.payment_method, v_metodo_accordo),
         v_r.e->>'iban',
         case when v_pagata then 'pagata' else 'da_pagare' end,
         case when v_pagata then c.paid_date end,
         case when f.xml_raw is not null then 'xml' else 'fattura' end,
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
