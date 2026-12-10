set local lock_timeout = '3s';
set local statement_timeout = '60s';

create schema if not exists private;
create table if not exists private.hr_registro_metadati (
  rapportino_id uuid primary key references public.campo_rapportini(id) on delete cascade,
  richiesta jsonb,
  autore uuid not null,
  squadra jsonb,
  tipologia_ore text check(tipologia_ore in ('notturno','festivo','trasferta','formazione','interno')),
  esito jsonb
);
revoke all on private.hr_registro_metadati from public, anon, authenticated;

create table if not exists private.hr_registro_rettifiche_esiti (
  richiesta_id uuid primary key,
  company_id uuid not null,
  autore uuid not null,
  commessa_origine uuid not null,
  richiesta jsonb not null,
  esito jsonb not null
);
revoke all on private.hr_registro_rettifiche_esiti from public, anon, authenticated;

create or replace function private.hr_registro_commessa(p_azienda uuid, p_commessa uuid, p_modifica boolean)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
    or p_azienda is null or p_azienda is distinct from public.get_effective_company_id()
    or public.campo_e_ufficio(p_azienda) is not true
    or public.has_permission_for_company(auth.uid(), 'can_view_orders', p_azienda) is not true
    or public.has_permission_for_company(auth.uid(), 'can_view_employees', p_azienda) is not true
    or public.has_permission_for_company(auth.uid(), 'can_view_giornale_lavori', p_azienda) is not true
    or (p_modifica and public.has_permission_for_company(auth.uid(), 'can_edit_orders', p_azienda) is not true)
    or (p_modifica and public.utente_sola_lettura(p_azienda))
    or (p_commessa is not null and not exists (
      select 1 from public.orders o where o.id = p_commessa and o.company_id = p_azienda
        and o.deleted_at is null and public.check_staff_visibility(auth.uid(), o.assigned_to)
    )) then
    raise exception 'Operazione non consentita per questa commessa.' using errcode = '42501';
  end if;
end $$;

create or replace function private.hr_registro_verifica_ore(p_data date, p_ordinarie numeric, p_straordinario numeric, p_attivita text, p_note text, p_tipologia text)
returns void language plpgsql stable set search_path = '' as $$
begin
  if nullif(btrim(p_tipologia),'') is not null and p_tipologia not in ('notturno','festivo','trasferta','formazione','interno') then
    raise exception 'Tipologia di ore non valida.' using errcode = '22023';
  end if;
  if p_data is null or p_data > (now() at time zone 'Europe/Rome')::date
    or p_ordinarie is null or p_straordinario is null
    or p_ordinarie::text in ('NaN','Infinity','-Infinity') or p_straordinario::text in ('NaN','Infinity','-Infinity')
    or p_ordinarie < 0 or p_straordinario < 0 or p_ordinarie + p_straordinario not between 0.01 and 24
    or scale(p_ordinarie) > 2 or scale(p_straordinario) > 2
    or length(coalesce(p_attivita,'')) > 500 or length(coalesce(p_note,'')) > 4000 then
    raise exception 'Controlla data, attività e ore ordinarie e straordinarie (insieme da 0,01 a 24).' using errcode = '22023';
  end if;
end $$;

create or replace function private.hr_registro_blocca_mesi(p_azienda uuid, p_date date[])
returns void language plpgsql security definer set search_path = '' as $$
declare v_mese date;
begin
  for v_mese in select distinct date_trunc('month', d)::date from unnest(p_date) d where d is not null order by 1
  loop
    perform pg_advisory_xact_lock(hashtextextended('hr-month:' || p_azienda::text || ':' || to_char(v_mese,'YYYY-MM'),0));
    if exists (select 1 from public.hr_chiusure_mensili c where c.company_id = p_azienda and c.mese = v_mese and c.stato = 'chiuso') then
      raise exception 'Mese HR % chiuso: serve una riapertura autorizzata con motivo.', to_char(v_mese,'YYYY-MM') using errcode = '23514';
    end if;
  end loop;
end $$;

-- I rendiconti storici collegano il rapportino dalla riga; quelli giornalieri
-- possono collegarlo tramite la provenienza della riga, la testata o il bridge.
create or replace function private.hr_registro_rapporto_in_rendiconto(r public.campo_rapportini)
returns boolean language sql security definer set search_path = '' as $$
  select exists (
    select 1 from public.appalto_rendiconto_righe a
    left join public.rendiconti_giornalieri g
      on g.id = a.rendiconto_giornaliero_id and g.company_id = a.company_id and g.order_id = a.order_id
    where a.company_id = r.company_id and a.order_id = r.order_id
      and (a.rendiconto_giornaliero_id is null or g.stato <> 'annullato')
      and (a.stato in ('confermata','in_sal','fatturata') or g.stato = 'confermato')
      and (a.rapportino_id = r.id or a.da_rapportino_id = r.id or exists (
        select 1 from public.rapportino_voci_libere v where v.id = a.voce_libera_id and v.rapportino_id = r.id))
  ) or exists (
    select 1 from public.rendiconti_giornalieri g
    where g.company_id = r.company_id and g.order_id = r.order_id and g.stato = 'confermato'
      and (g.rapportino_id = r.id or exists (
        select 1 from public.rendiconto_giornaliero_rapportini l
        where l.rendiconto_giornaliero_id = g.id and l.rapportino_id = r.id))
  )
$$;

create or replace function private.hr_registro_lock_rendiconto(p_order uuid)
returns void language plpgsql set search_path = '' as $$
begin
  -- Stessa chiave della creazione/salvataggio del rendiconto. Non aspettare con
  -- righe di rapportino o rendiconto già bloccate da un'altra operazione.
  if not pg_try_advisory_xact_lock(hashtextextended('rendiconto_giornaliero:' || p_order::text,0)) then
    raise exception 'Il rendiconto di questa commessa è in aggiornamento. Riprova.' using errcode = 'PT409';
  end if;
end $$;

create or replace function private.hr_registro_proteggi_rapportino(r public.campo_rapportini)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if r.annullato_at is not null or r.stato not in ('inviato','approvato') then
    raise exception 'Rapportino non rettificabile.' using errcode = '23514';
  end if;
  if r.firma_cliente_url is not null or r.firma_operaio_url is not null
    or private.hr_registro_rapporto_in_rendiconto(r)
    or exists (select 1 from public.giornale_lavori g where g.company_id = r.company_id
      and g.order_id = r.order_id and g.stato = 'firmata' and r.id = any(g.source_rapportini_ids)) then
    raise exception 'Il rapportino è firmato o collegato a un rendiconto confermato.' using errcode = '23514';
  end if;
end $$;

-- Protegge anche l'editor, l'annullamento, il rifiuto e le scritture native.
create or replace function private.hr_registro_guardia_scrittura_rendiconto()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_meta text[] := array[
  'stato','approvato','approvato_da','approvato_at','annullato_da','annullato_at',
  'costo_manodopera','costo_registrato_at','presenze_registrate','prezzi_registrati',
  'pdf_url','updated_at','motivo_rifiuto','invio_operazione_id','ticket_aperto_id'
];
begin
  if tg_op = 'UPDATE' then
    if (to_jsonb(old) - v_meta) = (to_jsonb(new) - v_meta)
      and old.annullato_at is not distinct from new.annullato_at
      and (old.stato = new.stato or (old.stato = 'inviato' and new.stato = 'approvato'))
      and not (old.approvato is true and new.approvato is not true) then
      return new;
    end if;
  end if;
  perform private.hr_registro_lock_rendiconto(old.order_id);
  if private.hr_registro_rapporto_in_rendiconto(old) then
    raise exception 'Il rapportino è collegato a un rendiconto confermato: riapri il rendiconto prima di correggerlo.' using errcode = '23514';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

drop trigger if exists aa_hr_guardia_rendiconto on public.campo_rapportini;
create trigger aa_hr_guardia_rendiconto before update or delete on public.campo_rapportini
for each row execute function private.hr_registro_guardia_scrittura_rendiconto();

-- Anche conferma/riapertura ed esportazione delle righe prendono lo stesso lock
-- prima di pubblicare uno stato protetto.
create or replace function private.hr_registro_guardia_stato_rendiconto()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_stati text[] := array['confermato','confermata','in_sal','fatturata'];
begin
  if tg_op <> 'INSERT' and old.stato = any(v_stati) then
    perform private.hr_registro_lock_rendiconto(old.order_id);
  end if;
  if tg_op <> 'DELETE' and new.stato = any(v_stati) then
    perform private.hr_registro_lock_rendiconto(new.order_id);
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

drop trigger if exists aa_hr_guardia_stato_rendiconto on public.rendiconti_giornalieri;
create trigger aa_hr_guardia_stato_rendiconto before insert or update of stato,company_id,order_id,rapportino_id or delete
on public.rendiconti_giornalieri for each row execute function private.hr_registro_guardia_stato_rendiconto();
drop trigger if exists aa_hr_guardia_stato_rendiconto on public.appalto_rendiconto_righe;
create trigger aa_hr_guardia_stato_rendiconto before insert or update of stato,company_id,order_id,rapportino_id,da_rapportino_id,voce_libera_id,rendiconto_giornaliero_id or delete
on public.appalto_rendiconto_righe for each row execute function private.hr_registro_guardia_stato_rendiconto();

create or replace function private.hr_registro_squadra_persona(p_azienda uuid, p_persona uuid, p_squadra uuid, p_data date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_team jsonb;
begin
  if p_squadra is null and p_data <> (now() at time zone 'Europe/Rome')::date then return null; end if;
  select jsonb_build_object('id', t.id, 'name', t.name) into v_team
  from public.squadre_componenti m
  join public.hr_profili h on h.id = m.hr_profilo_id and h.company_id = m.company_id
  join public.external_teams t on t.id = m.squadra_id and t.company_id = m.company_id
  where m.company_id = p_azienda and h.employee_id = p_persona and coalesce(h.attivo,true)
    and t.kind = 'interna' and t.is_active and (p_squadra is null or t.id = p_squadra)
  order by t.id limit 1;
  if p_squadra is not null and v_team is null then
    raise exception 'La persona non appartiene alla squadra selezionata.' using errcode = '22023';
  end if;
  return v_team;
end $$;

create or replace function public.hr_registro_squadre()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_azienda uuid := public.get_effective_company_id();
begin
  perform private.hr_registro_commessa(v_azienda, null, false);
  return jsonb_build_object('company_id', v_azienda, 'teams', coalesce((
    select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'employeeIds', coalesce((
      select jsonb_agg(distinct e.id)
      from public.squadre_componenti m
      join public.hr_profili h on h.id = m.hr_profilo_id and h.company_id = m.company_id and coalesce(h.attivo,true)
      join public.employees e on e.id = h.employee_id and e.company_id = m.company_id and e.is_active
      where m.squadra_id = t.id and m.company_id = v_azienda
    ), '[]'::jsonb)) order by t.name, t.id)
    from public.external_teams t where t.company_id = v_azienda and t.kind = 'interna' and t.is_active
  ), '[]'::jsonb));
end $$;

-- Come nel registro ufficio, anche le ore inviate in attesa bloccano duplicati e limiti giornalieri.
create or replace function private.hr_registro_verifica_conflitti(p_azienda uuid, p_commessa uuid, p_persona uuid, p_data date, p_ore numeric, p_id uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
declare v_totale numeric; v_stessa_commessa boolean;
begin
  select coalesce(sum((p->>'ore')::numeric),0), coalesce(bool_or(cr.order_id = p_commessa and (p->>'ore')::numeric > 0),false)
    into v_totale,v_stessa_commessa
  from public.campo_rapportini cr cross join lateral jsonb_array_elements(public.campo_presenze_effettive(cr)) p
  where cr.id <> p_id and cr.company_id = p_azienda and cr.data_lavoro = p_data and cr.stato in ('inviato','approvato')
    and p->>'employee_id' = p_persona::text;
  if v_stessa_commessa then
    raise exception 'Questa persona ha già ore su questa commessa per il giorno scelto.' using errcode = '23505';
  end if;
  if v_totale + p_ore > 24 then
    raise exception 'La giornata supera 24 ore sommando tutti i cantieri.' using errcode = '22023';
  end if;
end $$;

create or replace function public.hr_registro_salva_ore(
  p_richiesta uuid, p_commessa uuid, p_persona uuid, p_data date, p_ordinarie numeric,
  p_straordinario numeric, p_attivita text, p_note text, p_squadra uuid default null, p_tipologia text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_azienda uuid := public.get_effective_company_id();
  v_payload jsonb := jsonb_build_object('commessa',p_commessa,'persona',p_persona,'data',p_data,'ordinarie',p_ordinarie,
    'straordinario',p_straordinario,'attivita',nullif(btrim(p_attivita),''),'note',nullif(btrim(p_note),''),'squadra',p_squadra,
    'tipologia',nullif(btrim(p_tipologia),''));
  v_meta private.hr_registro_metadati;
  v_r public.campo_rapportini;
  v_team jsonb;
  v_esito jsonb;
  v_nome text;
  v_tariffa numeric;
begin
  perform private.hr_registro_commessa(v_azienda, p_commessa, true);
  perform private.hr_registro_verifica_ore(p_data,p_ordinarie,p_straordinario,p_attivita,p_note,p_tipologia);
  if p_richiesta is null or p_commessa is null or p_persona is null then raise exception 'Seleziona persona e commessa.' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('hr-registro-richiesta:' || p_richiesta::text,0));
  select * into v_meta from private.hr_registro_metadati where rapportino_id = p_richiesta;
  if found then
    select * into v_r from public.campo_rapportini where id = p_richiesta and company_id = v_azienda;
    if not found or v_meta.autore is distinct from auth.uid() or v_meta.richiesta is distinct from v_payload then
      raise exception 'Richiesta già utilizzata per un altro inserimento.' using errcode = '23505';
    end if;
    return v_meta.esito;
  end if;
  select * into v_r from public.campo_rapportini where id = p_richiesta;
  if found then
    -- Una consegna della vecchia API può essere stata confermata prima dell'aggiornamento.
    if v_r.company_id = v_azienda and v_r.ufficio_created_by = auth.uid() and v_r.order_id = p_commessa
      and v_r.ufficio_employee_id = p_persona and v_r.data_lavoro = p_data and v_r.ore_lavorate = p_ordinarie
      and coalesce(v_r.ore_straordinario,0) = 0 and p_straordinario = 0 and p_squadra is null
      and nullif(btrim(p_attivita),'') is null and nullif(btrim(p_tipologia),'') is null and v_r.note is not distinct from nullif(btrim(p_note),'')
      and v_r.stato in ('inviato','approvato') then
      return jsonb_build_object('id',p_richiesta,'stato',v_r.stato,'da_valorizzare',v_r.stato = 'inviato');
    end if;
    raise exception 'Richiesta già utilizzata.' using errcode = '23505';
  end if;
  perform private.hr_registro_blocca_mesi(v_azienda, array[p_data]);
  select btrim(concat_ws(' ',e.first_name,e.last_name)) into v_nome from public.employees e
    where e.id = p_persona and e.company_id = v_azienda and e.is_active for key share;
  if not found then raise exception 'Dipendente non disponibile.' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_azienda::text||p_persona::text||p_data::text,0));
  perform private.hr_registro_verifica_conflitti(v_azienda,p_commessa,p_persona,p_data,p_ordinarie+p_straordinario,p_richiesta);
  v_team := private.hr_registro_squadra_persona(v_azienda,p_persona,p_squadra,p_data);
  v_tariffa := private.costo_orario_dipendente_al(p_persona,p_data);
  insert into public.campo_rapportini(id,company_id,order_id,user_id,role_type,data_lavoro,ore_lavorate,ore_straordinario,
    descrizione_lavori,note,presenze,source,stato,ufficio_employee_id,ufficio_created_by)
  values(p_richiesta,v_azienda,p_commessa,null,'employee',p_data,p_ordinarie,p_straordinario,
    coalesce(nullif(btrim(p_attivita),''),'Ore registrate dall’ufficio'),nullif(btrim(p_note),''),
    jsonb_build_array(jsonb_build_object('employee_id',p_persona,'nome',v_nome,'ore',p_ordinarie+p_straordinario)),
    'manual','inviato',p_persona,auth.uid());
  if v_tariffa > 0 then
    update public.campo_rapportini set stato = 'approvato',approvato = true,approvato_da = auth.uid(),approvato_at = now()
      where id = p_richiesta;
  end if;
  v_esito := jsonb_build_object('id',p_richiesta,'stato',case when v_tariffa > 0 then 'approvato' else 'inviato' end,
    'da_valorizzare',coalesce(v_tariffa,0)<=0);
  insert into private.hr_registro_metadati(rapportino_id,richiesta,autore,squadra,esito,tipologia_ore)
    values(p_richiesta,v_payload,auth.uid(),v_team,v_esito,nullif(btrim(p_tipologia),''));
  return v_esito;
end $$;

-- Anche le versioni già aperte del registro passano dagli stessi controlli.
create or replace function public.ufficio_registra_ore(p_request_id uuid,p_order_id uuid,p_employee_id uuid,p_giorno date,p_ore numeric,p_note text default null)
returns jsonb language sql security definer set search_path = '' as $$
  select public.hr_registro_salva_ore(p_request_id,p_order_id,p_employee_id,p_giorno,p_ore,0,null,p_note,null)
$$;

create or replace function private.hr_registro_documenti(p_azienda uuid,p_commessa uuid,p_campi jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(distinct d.url),'[]'::jsonb)
  from jsonb_array_elements(case when jsonb_typeof(p_campi) = 'array' then p_campi else '[]'::jsonb end) c
  cross join lateral jsonb_array_elements_text(case when jsonb_typeof(c->'riferimenti') = 'array' then c->'riferimenti' else '[]'::jsonb end) d(url)
  where c->>'chiave' = '__hr_documenti_rapportino_v1'
    and d.url ~ ('^campo-rapportini/'||p_azienda::text||'/'||p_commessa::text||'/originale-[a-f0-9-]{36}[.](pdf|jpg|jpeg|png|webp|xlsx|xlsm|csv|txt)$')
$$;

-- I documenti e le quote anonime si conservano anche passando dall'editor generico.
create or replace function private.hr_registro_guardia_presenze()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_prima jsonb := '[]'::jsonb; v_dopo jsonb;
begin
  if tg_op = 'UPDATE' then
    select coalesce(jsonb_agg(p),'[]'::jsonb) into v_prima
    from jsonb_array_elements(case when jsonb_typeof(old.presenze) = 'array' then old.presenze else '[]'::jsonb end) p
    where p ? 'aggregato_id';
    if not (private.hr_registro_documenti(new.company_id,new.order_id,new.campi_extra) @> private.hr_registro_documenti(old.company_id,old.order_id,old.campi_extra)) then
      raise exception 'Il documento originale del rapportino deve restare collegato.' using errcode = '23514';
    end if;
  end if;
  if tg_op = 'UPDATE' and old.ufficio_employee_id is not null and exists (
    select 1 from private.hr_registro_metadati m where m.rapportino_id = new.id and m.richiesta is not null
  ) and (old.presenze,old.ore_lavorate,old.ore_straordinario,old.ufficio_employee_id)
    is distinct from (new.presenze,new.ore_lavorate,new.ore_straordinario,new.ufficio_employee_id)
    and (new.ufficio_employee_id is null or jsonb_typeof(new.presenze) is distinct from 'array' or jsonb_array_length(new.presenze) <> 1
      or new.presenze->0->>'employee_id' is distinct from new.ufficio_employee_id::text
      or (new.presenze->0->>'ore')::numeric is distinct from new.ore_lavorate+new.ore_straordinario) then
    raise exception 'Usa Rettifica ore in Personale per cambiare le ore o il dipendente.' using errcode = '23514';
  end if;
  select coalesce(jsonb_agg(p),'[]'::jsonb) into v_dopo
  from jsonb_array_elements(case when jsonb_typeof(new.presenze) = 'array' then new.presenze else '[]'::jsonb end) p
  where p ? 'aggregato_id';
  if tg_op = 'UPDATE' and v_prima <> '[]'::jsonb and v_prima is distinct from v_dopo
      and current_setting('app.hr_registro_attribuzione',true) is distinct from new.id::text then
    raise exception 'Usa Attribuisci ore nel registro HR per conservare le quote del rapporto.' using errcode = '23514';
  end if;
  if v_dopo <> '[]'::jsonb then
    if new.ufficio_employee_id is not null or jsonb_array_length(new.presenze) > 60
      or (private.hr_registro_documenti(new.company_id,new.order_id,new.campi_extra) = '[]'::jsonb and coalesce(cardinality(new.foto_urls),0) = 0)
      or exists (select 1 from jsonb_array_elements(v_dopo) p
        where coalesce(p->>'aggregato_id','') !~ '^[a-zA-Z0-9-]{1,100}$'
          or p->>'employee_id' is not null or p->>'subappaltatore_id' is not null
          or case when jsonb_typeof(p->'ore') = 'number' then (p->>'ore')::numeric not between 0.01 and 24
            or scale((p->>'ore')::numeric) > 2 else true end) then
      raise exception 'Quote senza nominativo o documento originale non validi.' using errcode = '22023';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists hr_registro_guardia_presenze on public.campo_rapportini;
create trigger hr_registro_guardia_presenze before insert or update of presenze,campi_extra,foto_urls,ore_lavorate,ore_straordinario,ufficio_employee_id on public.campo_rapportini
for each row execute function private.hr_registro_guardia_presenze();

create or replace function public.hr_registro_leggi_ore(p_order_id uuid, p_da date, p_a date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_azienda uuid := public.get_effective_company_id();
  v_base jsonb;
  v_records jsonb;
begin
  perform private.hr_registro_commessa(v_azienda,p_order_id,false);
  v_base := public.ufficio_leggi_ore(p_order_id,p_da,p_a,false);
  select coalesce(jsonb_agg(e.r || jsonb_build_object(
    'attivita',r.descrizione_lavori,'squadra',m.squadra,'tipologia_ore',m.tipologia_ore,
    'ripartizione_ufficio',m.richiesta is not null,'source',r.source,'role_type',r.role_type,
    'inserito_ufficio',r.ufficio_created_by is not null,
    'provenienza_documento',coalesce(cardinality(r.foto_urls),0) > 0,
    'documenti_origine',private.hr_registro_documenti(r.company_id,r.order_id,r.campi_extra)) order by e.n),'[]'::jsonb)
  into v_records
  from jsonb_array_elements(v_base->'records') with ordinality e(r,n)
  join public.campo_rapportini r on r.id = (e.r->>'id')::uuid and r.company_id = v_azienda
  left join private.hr_registro_metadati m on m.rapportino_id = r.id;
  return jsonb_set(v_base,'{records}',v_records);
end $$;

create or replace function public.hr_registro_rettifica_ore(
  p_id uuid, p_versione timestamptz, p_commessa uuid, p_persona uuid, p_data date,
  p_ordinarie numeric, p_straordinario numeric, p_attivita text, p_note text, p_motivo text, p_richiesta uuid, p_tipologia text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_azienda uuid := public.get_effective_company_id();
  r public.campo_rapportini;
  v_nome text;
  v_ore numeric := p_ordinarie + p_straordinario;
  v_versione timestamptz := clock_timestamp();
  v_approva boolean;
  v_key bigint;
  v_prima jsonb;
  v_dopo jsonb;
  v_attore text;
  v_tipo_prima text;
  v_tipologia text := nullif(btrim(p_tipologia),'');
  v_payload jsonb := jsonb_build_array(p_id,p_versione,p_commessa,p_persona,p_data,p_ordinarie,p_straordinario,
    nullif(btrim(p_attivita),''),nullif(btrim(p_note),''),btrim(p_motivo),v_tipologia);
  v_mem private.hr_registro_rettifiche_esiti;
  v_esito jsonb;
begin
  perform private.hr_registro_commessa(v_azienda,p_commessa,true);
  perform private.hr_registro_verifica_ore(p_data,p_ordinarie,p_straordinario,p_attivita,p_note,p_tipologia);
  if p_richiesta is null or p_commessa is null or p_persona is null or nullif(btrim(p_motivo),'') is null or length(p_motivo) > 2000 then
    raise exception 'Seleziona persona e commessa e scrivi il motivo della rettifica.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('hr-registro-rettifica:' || p_richiesta::text,0));
  select * into v_mem from private.hr_registro_rettifiche_esiti where richiesta_id = p_richiesta;
  if found then
    if v_mem.company_id <> v_azienda or v_mem.autore is distinct from auth.uid() or v_mem.richiesta is distinct from v_payload then
      raise exception 'Richiesta già utilizzata per un’altra rettifica.' using errcode = '23505';
    end if;
    perform private.hr_registro_commessa(v_azienda,v_mem.commessa_origine,true);
    return v_mem.esito;
  end if;
  select * into r from public.campo_rapportini where id = p_id and company_id = v_azienda for update;
  if not found or r.ufficio_employee_id is null or jsonb_typeof(r.presenze) is distinct from 'array'
    or jsonb_array_length(r.presenze) <> 1 or r.presenze->0->>'employee_id' is distinct from r.ufficio_employee_id::text then
    raise exception 'Questa rettifica richiede una registrazione individuale dell’ufficio.' using errcode = '22023';
  end if;
  perform private.hr_registro_commessa(v_azienda,r.order_id,true);
  perform private.hr_registro_proteggi_rapportino(r);
  if r.updated_at is distinct from p_versione then
    raise exception 'Registrazione cambiata: aggiornala prima di rettificare.' using errcode = 'PT409';
  end if;
  if r.order_id <> p_commessa and (coalesce(jsonb_array_length(r.fasi_lavorate),0) > 0
    or exists (select 1 from public.rapportino_voci_libere v where v.rapportino_id = r.id)) then
    raise exception 'Le fasi o le voci vanno rettificate nel rapportino prima di cambiare commessa.' using errcode = '23514';
  end if;
  select btrim(concat_ws(' ',e.first_name,e.last_name)) into v_nome from public.employees e
    where e.id = p_persona and e.company_id = v_azienda and (e.is_active or e.id = r.ufficio_employee_id) for key share;
  if not found then raise exception 'Dipendente non disponibile.' using errcode = '42501'; end if;
  perform private.hr_registro_blocca_mesi(v_azienda,array[r.data_lavoro,p_data]);
  for v_key in select distinct k from unnest(array[
    hashtextextended(v_azienda::text||r.ufficio_employee_id::text||r.data_lavoro::text,0),
    hashtextextended(v_azienda::text||p_persona::text||p_data::text,0)]) k order by k
  loop
    perform pg_advisory_xact_lock(v_key);
  end loop;
  perform private.hr_registro_verifica_conflitti(v_azienda,p_commessa,p_persona,p_data,v_ore,p_id);
  v_approva := r.stato = 'approvato' and coalesce(private.costo_orario_dipendente_al(p_persona,p_data),0) > 0;
  perform set_config('app.motivo_modifica',btrim(p_motivo),true);
  if r.stato = 'approvato' then
    update public.campo_rapportini set stato = 'inviato', approvato = false, approvato_da = null, approvato_at = null where id = p_id;
  end if;
  update public.campo_rapportini set order_id = p_commessa, data_lavoro = p_data, ufficio_employee_id = p_persona,
    ore_lavorate = p_ordinarie, ore_straordinario = p_straordinario, note = nullif(btrim(p_note),''),
    descrizione_lavori = coalesce(nullif(btrim(p_attivita),''),'Ore registrate dall’ufficio'),
    presenze = jsonb_build_array(jsonb_build_object('employee_id',p_persona,'nome',v_nome,'ore',v_ore)),
    pdf_url = null, updated_at = v_versione where id = p_id;
  if v_approva then
    update public.campo_rapportini set stato = 'approvato',approvato = true,approvato_da = auth.uid(),approvato_at = clock_timestamp()
      where id = p_id;
  end if;
  if p_persona <> r.ufficio_employee_id or p_data <> r.data_lavoro then
    update private.hr_registro_metadati set squadra = private.hr_registro_squadra_persona(v_azienda,p_persona,null,p_data) where rapportino_id = p_id;
  end if;
  select m.tipologia_ore into v_tipo_prima from private.hr_registro_metadati m where m.rapportino_id = p_id;
  if v_tipo_prima is distinct from v_tipologia then
    insert into private.hr_registro_metadati(rapportino_id,autore,tipologia_ore)
      values(p_id,auth.uid(),v_tipologia)
      on conflict (rapportino_id) do update set tipologia_ore = excluded.tipologia_ore;
  end if;
  -- La storia nativa rileva ore, data e presenze. Qui compaiono anche commessa e tipologia.
  if r.order_id <> p_commessa or v_tipo_prima is distinct from v_tipologia then
    select btrim(concat_ws(' ',first_name,last_name)) into v_attore from public.profiles where id = auth.uid();
    v_prima := jsonb_build_object('order_id',r.order_id);
    v_dopo := jsonb_build_object('order_id',p_commessa);
    if v_tipo_prima is distinct from v_tipologia then
      v_prima := v_prima || jsonb_build_object('tipologia_ore',v_tipo_prima);
      v_dopo := v_dopo || jsonb_build_object('tipologia_ore',v_tipologia);
    end if;
    insert into public.rapportino_modifiche(company_id,order_id,rapportino_id,fatta_da,fatta_da_nome,motivo,prima,dopo)
      values(v_azienda,p_commessa,p_id,auth.uid(),v_attore,btrim(p_motivo),v_prima,v_dopo);
  end if;
  perform set_config('app.motivo_modifica','',true);
  v_esito := jsonb_build_object('id',p_id,'stato',case when v_approva then 'approvato' else 'inviato' end,'da_valorizzare',not v_approva);
  insert into private.hr_registro_rettifiche_esiti(richiesta_id,company_id,autore,commessa_origine,richiesta,esito)
    values(p_richiesta,v_azienda,auth.uid(),r.order_id,v_payload,v_esito);
  return v_esito;
end $$;

-- Sostituisce solo il gruppo selezionato. Il rapporto e i suoi allegati restano gli stessi.
create or replace function public.hr_registro_attribuisci_ore(
  p_id uuid, p_versione timestamptz, p_gruppo text, p_persone uuid[], p_motivo text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_azienda uuid := public.get_effective_company_id();
  r public.campo_rapportini;
  v_p jsonb;
  v_presenze jsonb := '[]'::jsonb;
  v_count int := 0;
  v_pos bigint;
  v_distinte int;
  v_persona uuid;
  v_nome text;
  v_ore numeric;
  v_key bigint;
  v_versione timestamptz := clock_timestamp();
begin
  select * into r from public.campo_rapportini where id = p_id and company_id = v_azienda for update;
  if not found then raise exception 'Rapportino non disponibile.' using errcode = '42501'; end if;
  perform private.hr_registro_commessa(v_azienda,r.order_id,true);
  perform private.hr_registro_proteggi_rapportino(r);
  perform private.hr_registro_blocca_mesi(v_azienda,array[r.data_lavoro]);
  if r.updated_at is distinct from p_versione then
    raise exception 'Registrazione cambiata: aggiornala prima di attribuire le ore.' using errcode = 'PT409';
  end if;
  if r.ufficio_employee_id is not null or nullif(btrim(p_gruppo),'') is null
    or cardinality(p_persone) not between 1 and 60 or nullif(btrim(p_motivo),'') is null or length(p_motivo) > 2000
    or jsonb_typeof(r.presenze) is distinct from 'array' then
    raise exception 'Seleziona le persone e scrivi il motivo dell’attribuzione.' using errcode = '22023';
  end if;
  select count(distinct e) into v_distinte from unnest(p_persone) e;
  if v_distinte is distinct from cardinality(p_persone) then
    raise exception 'Indica una persona diversa per ogni presenza.' using errcode = '22023';
  end if;
  for v_key in select distinct hashtextextended(v_azienda::text||e::text||r.data_lavoro::text,0) from unnest(p_persone) e order by 1
  loop
    perform pg_advisory_xact_lock(v_key);
  end loop;
  for v_p, v_pos in select value, n from jsonb_array_elements(r.presenze) with ordinality p(value,n)
  loop
    if (v_p->>'aggregato_id' = p_gruppo
        or (v_p->>'aggregato_id' is null and nullif(btrim(v_p->>'nome'),'') is not null and p_gruppo = 'nome:' || v_pos::text))
        and v_p->>'employee_id' is null and v_p->>'subappaltatore_id' is null then
      v_count := v_count + 1;
      v_ore := (v_p->>'ore')::numeric;
      v_persona := p_persone[v_count];
      if v_persona is null or v_ore not between 0.01 and 24 then
        raise exception 'Assegna tutte le presenze mantenendo le ore originarie.' using errcode = '22023';
      end if;
      select btrim(concat_ws(' ',e.first_name,e.last_name)) into v_nome from public.employees e
        where e.id = v_persona and e.company_id = v_azienda and e.is_active for key share;
      if not found then raise exception 'Dipendente non disponibile.' using errcode = '42501'; end if;
      if r.presenze @> jsonb_build_array(jsonb_build_object('employee_id',v_persona)) then
        raise exception 'La persona è già presente sul rapportino.' using errcode = '23505';
      end if;
      perform private.hr_registro_verifica_conflitti(v_azienda,r.order_id,v_persona,r.data_lavoro,v_ore,p_id);
      v_p := (v_p - 'aggregato_id') || jsonb_build_object('employee_id',v_persona,'nome',v_nome,
        'squadra',private.hr_registro_squadra_persona(v_azienda,v_persona,null,r.data_lavoro));
    end if;
    v_presenze := v_presenze || jsonb_build_array(v_p);
  end loop;
  if v_count <> cardinality(p_persone) or v_count = 0 then
    raise exception 'Assegna tutte le presenze mantenendo le ore originarie.' using errcode = '22023';
  end if;
  perform set_config('app.motivo_modifica',btrim(p_motivo),true);
  perform set_config('app.hr_registro_attribuzione',p_id::text,true);
  if r.stato = 'approvato' then
    update public.campo_rapportini set stato = 'inviato',approvato = false,approvato_da = null,approvato_at = null where id = p_id;
  end if;
  update public.campo_rapportini set presenze = v_presenze,updated_at = v_versione,pdf_url = null where id = p_id;
  if r.stato = 'approvato' then
    update public.campo_rapportini set stato = 'approvato',approvato = true,approvato_da = auth.uid(),approvato_at = now()
      where id = p_id;
  end if;
  perform set_config('app.hr_registro_attribuzione','',true);
  perform set_config('app.motivo_modifica','',true);
  return jsonb_build_object('id',p_id,'stato',r.stato,'assegnate',v_count);
end $$;

create or replace function public.hr_registro_annulla_ore(p_id uuid,p_updated_at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_azienda uuid := public.get_effective_company_id();
  r public.campo_rapportini;
begin
  select * into r from public.campo_rapportini where id = p_id and company_id = v_azienda for update;
  if not found or r.ufficio_employee_id is null then raise exception 'Registrazione non disponibile.' using errcode = '42501'; end if;
  perform private.hr_registro_commessa(v_azienda,r.order_id,true);
  if r.stato = 'rifiutato' then return; end if;
  perform private.hr_registro_proteggi_rapportino(r);
  perform private.hr_registro_blocca_mesi(v_azienda,array[r.data_lavoro]);
  perform public.campo_rapportino_annulla(p_id,p_updated_at,'Annullato dall’ufficio');
end $$;

create or replace function public.ufficio_annulla_ore(p_id uuid,p_updated_at timestamptz)
returns void language sql security definer set search_path = '' as $$
  select public.hr_registro_annulla_ore(p_id,p_updated_at)
$$;

revoke all on function private.hr_registro_commessa(uuid,uuid,boolean),
  private.hr_registro_verifica_ore(date,numeric,numeric,text,text,text),
  private.hr_registro_blocca_mesi(uuid,date[]),
  private.hr_registro_proteggi_rapportino(public.campo_rapportini),
  private.hr_registro_rapporto_in_rendiconto(public.campo_rapportini),
  private.hr_registro_lock_rendiconto(uuid),
  private.hr_registro_guardia_scrittura_rendiconto(),
  private.hr_registro_guardia_stato_rendiconto(),
  private.hr_registro_squadra_persona(uuid,uuid,uuid,date),
  private.hr_registro_verifica_conflitti(uuid,uuid,uuid,date,numeric,uuid),
  private.hr_registro_guardia_presenze(),
  private.hr_registro_documenti(uuid,uuid,jsonb) from public, anon, authenticated;
revoke all on function public.hr_registro_squadre(), public.hr_registro_leggi_ore(uuid,date,date),
  public.hr_registro_salva_ore(uuid,uuid,uuid,date,numeric,numeric,text,text,uuid,text),
  public.hr_registro_rettifica_ore(uuid,timestamptz,uuid,uuid,date,numeric,numeric,text,text,text,uuid,text),
  public.hr_registro_annulla_ore(uuid,timestamptz),
  public.hr_registro_attribuisci_ore(uuid,timestamptz,text,uuid[],text) from public, anon;
grant execute on function public.hr_registro_squadre(), public.hr_registro_leggi_ore(uuid,date,date),
  public.hr_registro_salva_ore(uuid,uuid,uuid,date,numeric,numeric,text,text,uuid,text),
  public.hr_registro_rettifica_ore(uuid,timestamptz,uuid,uuid,date,numeric,numeric,text,text,text,uuid,text),
  public.hr_registro_annulla_ore(uuid,timestamptz),
  public.hr_registro_attribuisci_ore(uuid,timestamptz,text,uuid[],text) to authenticated;
