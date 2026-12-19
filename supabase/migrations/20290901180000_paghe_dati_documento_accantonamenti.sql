-- La busta paga stampa, oltre agli importi, la quota di TFR del mese, i ratei (ferie, permessi, ROL…) e il
-- contributo al fondo di previdenza complementare. Il lettore ora li legge: questa RPC, già usata per la quota
-- Cassa Edile, li accetta e li aggiunge ai dati del documento. Un dato per volta, con la sua forma controllata:
-- il resto di `dati` non si tocca.
create or replace function public.paghe_registra_dati_documento(p_company uuid, p_file_path text, p_dati jsonb)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ok int;
  v_acc jsonb := p_dati->'accantonamenti';
begin
  if p_company is null or not (public.e_amministratore_di(p_company) or public.has_role(auth.uid(), 'super_admin'::public.app_role)) then
    raise exception 'Solo il titolare può registrare i dati di un documento' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_dati) is distinct from 'object' then
    raise exception 'Dati non validi' using errcode = 'P0001';
  end if;
  -- I dati ammessi: la quota Cassa Edile {ente, imponibile, contributo} e gli accantonamenti
  -- {tfrMese, ratei, fondo}.
  if p_dati ? 'cassaEdile' and (
       jsonb_typeof(p_dati->'cassaEdile') is distinct from 'object'
       or coalesce((p_dati->'cassaEdile'->>'contributo')::numeric, -1) < 0
       or coalesce((p_dati->'cassaEdile'->>'imponibile')::numeric, -1) < 0) then
    raise exception 'Quota Cassa Edile non valida' using errcode = 'P0001';
  end if;
  if p_dati ? 'accantonamenti' and v_acc is not null and jsonb_typeof(v_acc) <> 'null' then
    if jsonb_typeof(v_acc) <> 'object'
       or (v_acc ? 'tfrMese' and jsonb_typeof(v_acc->'tfrMese') <> 'null'
           and (jsonb_typeof(v_acc->'tfrMese') <> 'number' or (v_acc->>'tfrMese')::numeric <= 0 or (v_acc->>'tfrMese')::numeric >= 5000))
       or (v_acc ? 'ratei' and jsonb_typeof(v_acc->'ratei') <> 'object')
       or (v_acc ? 'fondo' and jsonb_typeof(v_acc->'fondo') not in ('object', 'null'))
       or (jsonb_typeof(v_acc->'fondo') = 'object'
           and (jsonb_typeof(v_acc->'fondo'->'importo') <> 'number' or (v_acc->'fondo'->>'importo')::numeric < 0)) then
      raise exception 'Accantonamenti non validi' using errcode = 'P0001';
    end if;
  end if;
  update public.hr_paghe_documenti
     set dati = coalesce(dati, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object(
           'cassaEdile', p_dati->'cassaEdile',
           'accantonamenti', case when jsonb_typeof(v_acc) = 'object' then v_acc end))
   where company_id = p_company and file_path = p_file_path and tipo = 'cedolino';
  get diagnostics v_ok = row_count;
  return v_ok > 0;
end;
$$;
revoke all on function public.paghe_registra_dati_documento(uuid, text, jsonb) from public, anon;
grant execute on function public.paghe_registra_dati_documento(uuid, text, jsonb) to authenticated, service_role;
