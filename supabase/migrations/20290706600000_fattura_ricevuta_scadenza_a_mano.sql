-- ============================================================================
-- La scadenza di una fattura ricevuta, messa a mano (30/11/2026)
-- ----------------------------------------------------------------------------
-- `20290706200000` legge le scadenze anche dal testo della fattura, ma a volte
-- nel documento non c'è proprio niente: l'XML non dichiara
-- `DataScadenzaPagamento`, la causale è vuota o parla d'altro. In quel caso la
-- rata nasce senza data — si vede, ma qualcuno la data la deve mettere.
--
-- Da «Fatture ricevute» si apre la fattura e si scrive la data: finisce nel
-- piano di pagamento e, se la fattura è già registrata a costo, sulla rata che
-- le corrisponde (o sul costo, quando rate non ce ne sono).
--
-- Il trigger `fattura_ricevuta_dati_pagamento` rilegge il piano dall'XML solo
-- quando l'XML cambia, quindi la data scritta a mano resta.
-- ============================================================================

create or replace function public.fattura_ricevuta_imposta_scadenza(
  p_fattura_id uuid,
  p_scadenza   date,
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
    raise exception 'Non hai il permesso di cambiare la scadenza di questa fattura.' using errcode = '42501';
  end if;
  if p_scadenza is null then
    raise exception 'Serve una data.';
  end if;
  if p_scadenza < date '2000-01-01' or p_scadenza > current_date + interval '10 years' then
    raise exception 'La data non è plausibile.';
  end if;

  v_piano := case when jsonb_typeof(f.piano_pagamento) = 'array' then f.piano_pagamento else '[]'::jsonb end;
  v_n := jsonb_array_length(v_piano);

  if v_n = 0 then
    v_piano := jsonb_build_array(jsonb_build_object(
      'scadenza', to_char(p_scadenza, 'YYYY-MM-DD'),
      'importo',  coalesce(f.netto_a_pagare, f.totale_documento),
      'modalita', null,
      'iban',     null));
    v_idx := 0;
  else
    if p_rata is null then
      if v_n > 1 then
        raise exception 'Questa fattura ha % rate: dimmi quale scadenza cambiare.', v_n;
      end if;
      v_idx := 0;
    else
      if p_rata < 1 or p_rata > v_n then
        raise exception 'La rata % non esiste: le rate sono %.', p_rata, v_n;
      end if;
      v_idx := p_rata - 1;
    end if;
    v_piano := jsonb_set(v_piano, array[v_idx::text, 'scadenza'],
                         to_jsonb(to_char(p_scadenza, 'YYYY-MM-DD')));
  end if;

  update public.fatture_ricevute
     set piano_pagamento = v_piano, updated_at = now()
   where id = p_fattura_id;

  if f.company_cost_id is not null then
    update public.rate_fornitori
       set scadenza = p_scadenza,
           nota = coalesce(nullif(nota, '') || ' · ', '') || 'Scadenza messa a mano',
           updated_at = now()
     where fattura_ricevuta_id = p_fattura_id
       and company_id = f.company_id
       and stato in ('da_pagare', 'avvisata', 'insoluta')
       and numero = coalesce(p_rata, numero);
    v_rate := coalesce((select count(*) from public.rate_fornitori
                         where fattura_ricevuta_id = p_fattura_id and scadenza = p_scadenza), 0);
    update public.company_costs c
       set due_date = p_scadenza, updated_at = now()
     where c.id = f.company_cost_id
       and not exists (select 1 from public.rate_fornitori r where r.company_cost_id = c.id and r.stato <> 'stornata');
  end if;

  return jsonb_build_object('esito', 'ok', 'rate_nel_piano', jsonb_array_length(v_piano), 'rate_aggiornate', v_rate);
end
$$;

revoke all on function public.fattura_ricevuta_imposta_scadenza(uuid, date, integer) from public, anon;
grant execute on function public.fattura_ricevuta_imposta_scadenza(uuid, date, integer) to authenticated, service_role;

comment on function public.fattura_ricevuta_imposta_scadenza(uuid, date, integer) is
  'Mette a mano la scadenza di una fattura ricevuta: la scrive nel piano di pagamento e, se la fattura è registrata a costo, sulla rata corrispondente (o sul costo, se rate non ce ne sono). Serve per le fatture il cui XML non dichiara la scadenza e il testo non la dice.';
