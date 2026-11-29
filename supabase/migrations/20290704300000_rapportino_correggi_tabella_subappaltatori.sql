-- Correggere un rapportino tornava «relation "public.subcontractors" does not exist»
-- ─────────────────────────────────────────────────────────────────────────────────
-- 29/11/2026. `rapportino_correggi` controllava la ditta della riga di presenza su
-- `public.subcontractors`: una tabella che in questo database non è mai esistita (la nostra si
-- chiama `public.subappaltatori`). In plpgsql l'intera condizione di un IF è una sola query, che
-- viene analizzata per intero: bastava che il rapportino avesse delle presenze — cioè sempre —
-- perché la correzione fallisse, anche senza alcuna ditta nella riga. Nessuna correzione di
-- rapportino poteva quindi andare a buon fine dall'ufficio.
--
-- Il test di sicurezza non lo vedeva perché il suo database finto creava una tabella
-- `subcontractors` che assecondava l'errore: corretto anche quello.
-- Qui cambia solo il nome della tabella; il resto della funzione è identico.
-- Idempotente.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

create or replace function public.rapportino_correggi(
  p_id uuid, p_updated_at timestamptz, p_campi jsonb, p_motivo text
)
returns void
language plpgsql
security definer
set search_path = public
as $funzione$
declare
  r public.campo_rapportini;
  v_assegnato uuid;
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_era_approvato boolean;
  v_nuova_approvazione boolean;
  v_riga jsonb;
begin
  select * into r from public.campo_rapportini where id = p_id for update;
  if not found or auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() then
    raise exception 'Rapportino non disponibile.' using errcode = '42501';
  end if;
  perform public.assert_company_access(r.company_id);
  select assigned_to into v_assegnato from public.orders where id = r.order_id and deleted_at is null;
  if not found or public.has_permission_for_company(auth.uid(), 'can_edit_orders', r.company_id) is not true
     or public.check_staff_visibility(auth.uid(), v_assegnato) is not true
     or public.campo_e_ufficio(r.company_id) is not true
     or public.has_permission_for_company(auth.uid(), 'can_view_orders', r.company_id) is not true then
    raise exception 'Non puoi correggere questo rapportino.' using errcode = '42501';
  end if;
  if r.annullato_at is not null then raise exception 'Rapportino annullato: scrivine uno nuovo.' using errcode = '23514'; end if;
  if r.ufficio_employee_id is not null and r.stato = 'rifiutato' then
    raise exception 'Queste ore sono state annullate dall’ufficio. Reinseriscile da Ore e persone.' using errcode = '23514';
  end if;
  if r.updated_at is distinct from p_updated_at then
    raise exception 'Il rapportino è cambiato: riaprilo prima di correggerlo.' using errcode = 'PT409';
  end if;
  if jsonb_typeof(p_campi) is distinct from 'object' then raise exception 'Correzione non valida.' using errcode = '22023'; end if;
  if p_campi ? 'arrivo_cantiere' and jsonb_typeof(p_campi->'arrivo_cantiere') not in ('object','array','null') then
    raise exception 'Arrivo non valido.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_campi->'arrivo_cantiere') = 'array' then
    if jsonb_array_length(p_campi->'arrivo_cantiere') > 10
      or exists(select 1 from jsonb_array_elements(p_campi->'arrivo_cantiere') a where jsonb_typeof(a) <> 'object') then
      raise exception 'Arrivi non validi.' using errcode = '22023';
    end if;
  end if;
  if p_campi ? 'presenze' then
    if jsonb_typeof(p_campi->'presenze') is distinct from 'array' then raise exception 'Presenze non valide.' using errcode = '22023'; end if;
    for v_riga in select value from jsonb_array_elements(p_campi->'presenze') loop
      if nullif(v_riga->>'employee_id', '') is not null and not exists (select 1 from public.employees e where e.id = (v_riga->>'employee_id')::uuid and e.company_id = r.company_id) then
        raise exception 'Operaio estraneo all’azienda.' using errcode = '42501';
      end if;
      if nullif(v_riga->>'subappaltatore_id', '') is not null and not exists (select 1 from public.subappaltatori d where d.id = (v_riga->>'subappaltatore_id')::uuid and d.company_id = r.company_id) then
        raise exception 'Ditta estranea all’azienda.' using errcode = '42501';
      end if;
      if coalesce((v_riga->>'ore')::numeric, -1) not between 0 and 24 then raise exception 'Ore operaio non valide.' using errcode = '22023'; end if;
    end loop;
  end if;
  if p_campi ? 'mezzi_usati' then
    if jsonb_typeof(p_campi->'mezzi_usati') is distinct from 'array' then raise exception 'Mezzi non validi.' using errcode = '22023'; end if;
    for v_riga in select value from jsonb_array_elements(p_campi->'mezzi_usati') loop
      if nullif(v_riga->>'mezzo_id', '') is not null and not exists (select 1 from public.mezzi m where m.id = (v_riga->>'mezzo_id')::uuid and m.company_id = r.company_id) then
        raise exception 'Mezzo estraneo all’azienda.' using errcode = '42501';
      end if;
      if nullif(v_riga->>'ore', '') is not null and (v_riga->>'ore')::numeric not between 0 and 24 then raise exception 'Ore mezzo non valide.' using errcode = '22023'; end if;
    end loop;
  end if;
  if p_campi ? 'materiali_usati' then
    if jsonb_typeof(p_campi->'materiali_usati') is distinct from 'array' then raise exception 'Materiali non validi.' using errcode = '22023'; end if;
    for v_riga in select value from jsonb_array_elements(p_campi->'materiali_usati') loop
      if coalesce((v_riga->>'quantita')::numeric, -1) < 0 or (v_riga->>'quantita')::numeric::text in ('NaN', 'Infinity', '-Infinity') then
        raise exception 'Quantità materiale non valida.' using errcode = '22023';
      end if;
    end loop;
  end if;
  if p_campi ? 'ore_lavorate' and coalesce((p_campi->>'ore_lavorate')::numeric, -1) not between 0 and 24 then raise exception 'Ore non valide.' using errcode = '22023'; end if;
  if p_campi ? 'ore_straordinario' and coalesce((p_campi->>'ore_straordinario')::numeric, -1) not between 0 and 24 then raise exception 'Straordinario non valido.' using errcode = '22023'; end if;
  v_nuova_approvazione := coalesce(r.user_id = auth.uid(), false) and not coalesce(public.e_amministratore_di(r.company_id), false);
  v_era_approvato := coalesce(r.approvato, false);
  if v_era_approvato then
    if v_motivo is null then raise exception 'Scrivi il motivo della correzione.' using errcode = '22023'; end if;
  end if;
    if exists (select 1 from public.appalto_rendiconto_righe a
                where a.stato <> 'bozza'
                  and (a.rapportino_id = p_id or a.voce_libera_id in (select v.id from public.rapportino_voci_libere v where v.rapportino_id = p_id))) then
      raise exception 'Non si può correggere: è già in un rendiconto confermato.' using errcode = '23514';
    end if;
    if exists (select 1 from public.giornale_lavori g where g.order_id = r.order_id and g.stato = 'firmata' and p_id = any(g.source_rapportini_ids)) then
      raise exception 'Non si può correggere: è in una pagina firmata del giornale. Scrivi un''annotazione sul giornale.' using errcode = '23514';
    end if;
  perform set_config('app.motivo_modifica', coalesce(v_motivo, ''), true);

  if v_era_approvato then
    update public.campo_rapportini set stato = 'inviato', approvato = false, approvato_da = null, approvato_at = null where id = p_id;
    delete from public.avanzamento_dal_rapportino where rapportino_id = p_id;
  end if;

  update public.campo_rapportini set
    descrizione_lavori = case when p_campi ? 'descrizione_lavori' then p_campi->>'descrizione_lavori' else descrizione_lavori end,
    note = case when p_campi ? 'note' then p_campi->>'note' else note end,
    ore_lavorate = case when p_campi ? 'ore_lavorate' then (p_campi->>'ore_lavorate')::numeric else ore_lavorate end,
    ore_straordinario = case when p_campi ? 'ore_straordinario' then (p_campi->>'ore_straordinario')::numeric else ore_straordinario end,
    presenze = case when p_campi ? 'presenze' then p_campi->'presenze' else presenze end,
    fasi_lavorate = case when p_campi ? 'fasi_lavorate' then p_campi->'fasi_lavorate' else fasi_lavorate end,
    materiali_usati = case when p_campi ? 'materiali_usati' then p_campi->'materiali_usati' else materiali_usati end,
    mezzi_usati = case when p_campi ? 'mezzi_usati' then p_campi->'mezzi_usati' else mezzi_usati end,
    campi_extra = case when p_campi ? 'arrivo_cantiere' then
      coalesce((select jsonb_agg(campo) from jsonb_array_elements(campi_extra) campo
        where campo->>'chiave' is distinct from '__arrivo_cantiere_v1'),'[]')
      || coalesce((
        select jsonb_agg(arrivo || '{"chiave":"__arrivo_cantiere_v1"}'::jsonb order by n)
        from jsonb_array_elements(case jsonb_typeof(p_campi->'arrivo_cantiere')
          when 'array' then p_campi->'arrivo_cantiere'
          when 'object' then jsonb_build_array(p_campi->'arrivo_cantiere')
          else '[]'::jsonb end) with ordinality a(arrivo,n)
      ),'[]'::jsonb)
      else campi_extra end,
    stato = case when r.stato = 'rifiutato' then 'inviato' else stato end,
    motivo_rifiuto = case when r.stato = 'rifiutato' then null else motivo_rifiuto end,
    pdf_url = null, updated_at = clock_timestamp()
  where id = p_id;

  if v_era_approvato and not v_nuova_approvazione then
    update public.campo_rapportini
       set stato = 'approvato', approvato = true, approvato_da = r.approvato_da, approvato_at = r.approvato_at
     where id = p_id;
  end if;
  perform set_config('app.motivo_modifica', '', true);
end;
$funzione$;

revoke all on function public.rapportino_correggi(uuid, timestamptz, jsonb, text) from public, anon;
grant execute on function public.rapportino_correggi(uuid, timestamptz, jsonb, text) to authenticated;

-- Collaudo: la tabella che la funzione nomina esiste davvero.
do $collaudo$
begin
  if to_regclass('public.subappaltatori') is null then
    raise exception 'public.subappaltatori non esiste: la correzione del rapportino resterebbe rotta.';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'rapportino_correggi' and p.prosrc ilike '%subcontractors%'
  ) then
    raise exception 'rapportino_correggi nomina ancora subcontractors.';
  end if;
end
$collaudo$;
