-- Ripristino dal registro Supabase. Non riapplicare alle basi che hanno già questa versione.
create or replace function public.documento_fattura_da_ddt_multi(
  p_company_id uuid, p_ddt_ids uuid[], p_dati jsonb
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_ddt public.documenti_fiscali%rowtype;
  v_cliente uuid;
  v_fattura_esistente uuid;
  v_fattura uuid;
  v_riferimenti jsonb := '[]'::jsonb;
  v_trovati int;
  v_creato jsonb;
begin
  if public.user_can_access_company(p_company_id) is not true
     or public.puo_gestire_documento_fiscale(p_company_id, 'fattura') is not true then
    raise exception 'Non hai il permesso di creare fatture.' using errcode = '42501';
  end if;

  if p_ddt_ids is null or cardinality(p_ddt_ids) < 2 then
    raise exception 'Servono almeno due DDT per la fattura raggruppata.' using errcode = '22023';
  end if;

  for v_ddt in
    select * from public.documenti_fiscali
     where id = any(p_ddt_ids) and company_id = p_company_id and tipo = 'ddt'
       and deleted_at is null and stato is distinct from 'annullata'
     order by numero
     for update
  loop
    if v_cliente is null then
      v_cliente := v_ddt.anagrafica_id;
    elsif v_cliente is distinct from v_ddt.anagrafica_id then
      raise exception 'I DDT selezionati non sono tutti dello stesso cliente.' using errcode = 'P0001';
    end if;
    v_riferimenti := v_riferimenti || jsonb_build_object('numero', v_ddt.numero, 'data', v_ddt.data_emissione);
    if v_ddt.ddt_fattura_id is not null then
      if v_fattura_esistente is null then
        v_fattura_esistente := v_ddt.ddt_fattura_id;
      elsif v_fattura_esistente is distinct from v_ddt.ddt_fattura_id then
        raise exception 'I DDT selezionati risultano già collegati a fatture diverse.' using errcode = 'P0001';
      end if;
    end if;
  end loop;

  select count(*) into v_trovati from public.documenti_fiscali
   where id = any(p_ddt_ids) and company_id = p_company_id and tipo = 'ddt'
     and deleted_at is null and stato is distinct from 'annullata';
  if v_trovati is distinct from cardinality(p_ddt_ids) then
    raise exception 'Uno o più DDT non sono disponibili.' using errcode = 'P0002';
  end if;

  if v_fattura_esistente is not null then
    select count(*) into v_trovati from public.documenti_fiscali
     where id = any(p_ddt_ids) and company_id = p_company_id and ddt_fattura_id = v_fattura_esistente;
    if v_trovati is distinct from cardinality(p_ddt_ids) then
      raise exception 'Alcuni DDT selezionati sono già fatturati singolarmente: rimuovili dalla selezione.' using errcode = 'P0001';
    end if;
    select id into v_fattura from public.documenti_fiscali
     where id = v_fattura_esistente and company_id = p_company_id and deleted_at is null and stato <> 'annullata';
    if found then
      return jsonb_build_object('id', v_fattura, 'riutilizzata', true);
    end if;
  end if;

  if jsonb_typeof(p_dati) is distinct from 'object' then
    raise exception 'Dati della fattura mancanti.' using errcode = '22023';
  end if;
  v_creato := public.documento_crea(p_company_id,
    (p_dati - 'ddt_fattura_id' - 'ddt_fatturato') || jsonb_build_object('tipo', 'fattura', 'riferimenti_ddt', v_riferimenti));
  v_fattura := (v_creato->>'id')::uuid;

  update public.documenti_fiscali set ddt_fattura_id = v_fattura, updated_at = now()
   where id = any(p_ddt_ids) and company_id = p_company_id;
  if not found then
    raise exception 'Collegamento ai DDT non confermato.';
  end if;
  return v_creato;
end;
$$;
revoke all on function public.documento_fattura_da_ddt_multi(uuid, uuid[], jsonb) from public, anon;
grant execute on function public.documento_fattura_da_ddt_multi(uuid, uuid[], jsonb) to authenticated;
notify pgrst, 'reload schema';
