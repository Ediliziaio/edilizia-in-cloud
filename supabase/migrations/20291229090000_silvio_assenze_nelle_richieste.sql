-- Le assenze dettate a Silvio diventano richieste «in attesa» (hr_richieste), come quelle fatte dall'app:
-- compaiono in Personale > Richieste, avvisano chi approva e, una volta approvate, aggiornano saldo e Presenze.
-- Prima finivano in hr_assenze, che nessuna pagina legge (0 righe al 22/12/2026: niente da spostare).
CREATE OR REPLACE FUNCTION public.silvio_tool_registra_assenza(
  p_company_id uuid, p_user_id uuid, p_employee_id uuid, p_data_inizio date, p_data_fine date,
  p_tipo_assenza text, p_ore_giorno numeric DEFAULT 8, p_note text DEFAULT NULL, p_giustificativo_path text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_id uuid; v_quanti integer; p public.hr_profili%rowtype; v_tipo text; v_nome text; v_ore numeric; v_motivo text;
begin
  if p_data_inizio is null or p_data_fine is null or p_data_fine < p_data_inizio then
    return jsonb_build_object('success', false, 'error', 'Il periodo non è valido: controlla le date.');
  end if;

  -- Si accetta sia la scheda del personale sia il dipendente a cui è collegata, sempre nella stessa azienda.
  select * into p from public.hr_profili where company_id = p_company_id and id = p_employee_id;
  if p.id is null then
    select count(*) into v_quanti from public.hr_profili where company_id = p_company_id and employee_id = p_employee_id and attivo;
    if v_quanti = 1 then
      select * into p from public.hr_profili where company_id = p_company_id and employee_id = p_employee_id and attivo;
    end if;
  end if;
  if p.id is null then
    return jsonb_build_object('success', false, 'error', 'Non trovo una scheda del personale per questa persona.');
  end if;

  v_tipo := case p_tipo_assenza
    when 'permesso_retribuito' then 'permesso'
    when 'ferie' then 'ferie' when 'malattia' then 'malattia' when 'infortunio' then 'infortunio'
    when 'maternita' then 'maternita' when 'rol' then 'rol'
    else 'altro' end;
  -- Legge 104, studio e sciopero non scalano ferie o permessi: restano «Altro» con il nome scritto nel motivo.
  v_nome := case p_tipo_assenza
    when 'permesso_legge_104' then 'Permesso legge 104' when 'congedo_studio' then 'Congedo per studio'
    when 'sciopero' then 'Sciopero' end;
  v_motivo := nullif(concat_ws(' · ', v_nome, nullif(btrim(p_note), '')), '');

  if p_ore_giorno > 0 and p_ore_giorno < coalesce(p.ore_giornaliere, 8) then
    if p_data_inizio <> p_data_fine then
      return jsonb_build_object('success', false, 'error', 'Per poche ore serve una richiesta per ogni giorno.');
    end if;
    v_ore := p_ore_giorno;
  end if;

  if v_tipo <> 'altro' and exists (
    select 1 from public.hr_richieste r where r.company_id = p_company_id and r.profilo_id = p.id
      and r.stato in ('in_attesa', 'approvata') and r.data_inizio <= p_data_fine and r.data_fine >= p_data_inizio
      and r.tipo in ('ferie', 'permesso', 'malattia', 'rol', 'infortunio', 'maternita', 'paternita', 'lutto', 'smart_working', 'trasferta')
  ) then
    return jsonb_build_object('success', false, 'error', 'In quei giorni c''è già una richiesta per questa persona.');
  end if;

  insert into public.hr_richieste (company_id, profilo_id, tipo, data_inizio, data_fine, ore_richieste, motivo, allegato_url, stato)
  values (p_company_id, p.id, v_tipo, p_data_inizio, p_data_fine, v_ore, v_motivo, p_giustificativo_path, 'in_attesa')
  returning id into v_id;

  return jsonb_build_object(
    'success', true, 'assenza_id', v_id, 'tipo', p_tipo_assenza, 'data_inizio', p_data_inizio, 'data_fine', p_data_fine,
    'message', format('Richiesta per %s dal %s al %s inserita: è in attesa di approvazione in Personale, Richieste.',
      btrim(concat_ws(' ', p.nome, p.cognome)), to_char(p_data_inizio, 'DD/MM/YYYY'), to_char(p_data_fine, 'DD/MM/YYYY')));
end $function$;

REVOKE ALL ON FUNCTION public.silvio_tool_registra_assenza(uuid, uuid, uuid, date, date, text, numeric, text, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.silvio_tool_registra_assenza(uuid, uuid, uuid, date, date, text, numeric, text, text) TO service_role;
