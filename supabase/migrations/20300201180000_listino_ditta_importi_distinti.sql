-- Come 20291213110000. Solo per le nuove lavorazioni: la variante è il prezzo
-- concordato, mai una stima aziendale o un prezzo di vendita implicito.
-- Nessuna riscrittura delle tariffe precedenti o dei contratti.
create or replace function public.listino_ditta_salva(p_subappaltatore uuid, p_valido_dal date, p_righe jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_azienda uuid;
  v_nome text;
  v_squadra uuid;
  r jsonb;
  v_tariffa uuid;
  v_costo numeric;
  v_interno numeric(12,4);
  v_vendita numeric(12,4);
  v_gruppo text;
  v_att public.tariffa_costi_varianti%rowtype;
  v_trovato boolean;
  v_fine date;
  v_fasi uuid[];
  n_nuovi int := 0;
  n_corretti int := 0;
  n_chiusi int := 0;
  n_uguali int := 0;
begin
  if p_valido_dal is null then
    raise exception using errcode = '22023', message = 'Manca la data da cui valgono i prezzi.';
  end if;
  if p_righe is null or jsonb_typeof(p_righe) <> 'array' then
    raise exception using errcode = '22023', message = 'Le righe del listino non sono un elenco.';
  end if;

  select s.company_id, s.ragione_sociale into v_azienda, v_nome
    from public.subappaltatori s where s.id = p_subappaltatore;
  if v_azienda is null then
    raise exception using errcode = '42501', message = 'Subappaltatore non trovato.';
  end if;
  if (public.has_permission_for_company(auth.uid(), 'can_edit_settings_pricing', v_azienda)
          and public.puo_vedere_costi(auth.uid(), v_azienda)) is not true then
    raise exception using errcode = '42501',
      message = 'Per scrivere il listino di una ditta servono i permessi sul listino e sui costi.';
  end if;

  -- Anche il primo prezzo, quando non esiste ancora una riga da bloccare.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_subappaltatore::text, 127));
  if exists (select 1 from jsonb_array_elements(p_righe) x
             group by (x->>'tariffa_id')::uuid having count(*) > 1) then
    raise exception using errcode = '22023', message = 'Due prezzi per la stessa voce nel salvataggio.';
  end if;

  select e.id into v_squadra from public.external_teams e
   where e.subappaltatore_id = p_subappaltatore and e.company_id = v_azienda
   order by e.is_active desc nulls last, e.created_at
   limit 1;

  for r in select value from jsonb_array_elements(p_righe) loop
    v_tariffa := nullif(r->>'tariffa_id', '')::uuid;
    if not (r ? 'costo') or jsonb_typeof(r->'costo') not in ('number','null') then
      raise exception using errcode = '22023', message = 'Costo mancante o non numerico.';
    end if;
    v_costo := nullif(r->>'costo', '')::numeric;
    if v_tariffa is null then
      raise exception using errcode = '22023', message = 'Una riga del listino non dice a quale voce si riferisce.';
    end if;
    if v_costo is not null and (v_costo < 0 or v_costo >= 'Infinity'::numeric) then
      raise exception using errcode = '22023', message = 'Un prezzo della ditta non è valido.';
    end if;
    -- Le nuove voci e i relativi prezzi condividono transazione e RLS.
    if r ? 'nuova' then
      if v_costo is null or nullif(trim(r#>>'{nuova,nome}'), '') is null
          or nullif(r#>>'{nuova,unita}', '') is null or nullif(r#>>'{nuova,unita_fatturazione}', '') is null then
        raise exception using errcode = '22023', message = 'Nome, unità e costo obbligatori per una nuova voce.';
      end if;
      v_interno := (r#>>'{nuova,costo_aziendale}')::numeric;
      v_vendita := (r#>>'{nuova,prezzo_vendita}')::numeric;
      v_gruppo := nullif(trim(r#>>'{nuova,gruppo}'), '');
      if v_interno <= 0 or v_vendita <= 0 or v_interno = 'NaN'::numeric or v_vendita = 'NaN'::numeric
         or v_gruppo !~ '^[a-z_]{1,48}$' then
        raise exception using errcode = '22023', message = 'Controlla gruppo, costo e prezzo di vendita.';
      end if;
      insert into public.tariffe_aziendali
        (id, company_id, tipo, nome, codice, unita, unita_fatturazione, prezzo_costo, costo_interno, costo_default, subappaltatore_id, prezzo_vendita, custom_field_values)
      values (v_tariffa, v_azienda, 'manodopera', trim(r#>>'{nuova,nome}'), nullif(trim(r#>>'{nuova,codice}'), ''),
              r#>>'{nuova,unita}', r#>>'{nuova,unita_fatturazione}', v_interno, v_interno, v_interno, p_subappaltatore,
              v_vendita, jsonb_strip_nulls(jsonb_build_object('_gruppo_lavorazione', v_gruppo)));
    end if;
    if not exists (select 1 from public.tariffe_aziendali t where t.id = v_tariffa and t.company_id = v_azienda
      and (t.subappaltatore_id is null or t.subappaltatore_id = p_subappaltatore)
      and (t.external_team_id is null or exists (select 1 from public.external_teams et
        where et.id = t.external_team_id and et.company_id = v_azienda and et.subappaltatore_id = p_subappaltatore))) then
      raise exception using errcode = '22023', message = 'Una voce del listino non è di questa azienda.';
    end if;

    select v.* into v_att
      from public.tariffa_costi_varianti v
     where v.company_id = v_azienda and v.tariffa_id = v_tariffa
       and v.subappaltatore_id = p_subappaltatore
       and v.attivo
       and v.valid_from <= p_valido_dal
       and (v.valid_to is null or v.valid_to >= p_valido_dal)
     order by v.is_default desc, v.sort_order, v.created_at, v.id
     limit 1;
    v_trovato := found;
    if v_trovato then
      -- FOR UPDATE può nascondere una versione leggibile ma non modificabile.
      perform 1 from public.tariffa_costi_varianti v where v.id = v_att.id
        and v.costo = v_att.costo and v.attivo and v.valid_from = v_att.valid_from
        and v.valid_to is not distinct from v_att.valid_to for update;
      if not found then
        raise exception using errcode = 'PT409', message = 'Modifica del costo non autorizzata o versione superata.';
      end if;
    end if;
    if r ? 'atteso' and (v_att.id is distinct from (r#>>'{atteso,id}')::uuid
                       or v_att.costo is distinct from (r#>>'{atteso,costo}')::numeric) then
      raise exception using errcode = 'PT409', message = 'Il prezzo è cambiato. Annulla le modifiche, aggiorna il listino e verifica i nuovi prezzi.';
    end if;

    -- Il primo prezzo della ditta già fissato DOPO la data: il nuovo si ferma il giorno prima (2).
    select min(f.valid_from) - 1 into v_fine
      from public.tariffa_costi_varianti f
     where f.company_id = v_azienda and f.tariffa_id = v_tariffa and f.subappaltatore_id = p_subappaltatore
       and f.attivo and f.valid_from > p_valido_dal;

    if v_costo is null then
      if v_trovato then
        if v_att.valid_from >= p_valido_dal then
          -- Conserva anche le versioni ritirate nella stessa data.
          update public.tariffa_costi_varianti set attivo = false, is_default = false where id = v_att.id;
        else
          update public.tariffa_costi_varianti set valid_to = p_valido_dal - 1, is_default = false where id = v_att.id;
        end if;
        if not found then raise exception using errcode = '42501', message = 'Modifica del costo non autorizzata.'; end if;
        n_chiusi := n_chiusi + 1;
      end if;
    elsif v_trovato then
      if v_att.costo = v_costo then
        n_uguali := n_uguali + 1;
      elsif v_att.valid_from >= p_valido_dal then
        update public.tariffa_costi_varianti set costo = v_costo where id = v_att.id;
        if not found then raise exception using errcode = '42501', message = 'Modifica del costo non autorizzata.'; end if;
        n_corretti := n_corretti + 1;
      else
        update public.tariffa_costi_varianti set valid_to = p_valido_dal - 1, is_default = false where id = v_att.id;
        if not found then raise exception using errcode = '42501', message = 'Modifica del costo non autorizzata.'; end if;
        insert into public.tariffa_costi_varianti
          (company_id, tariffa_id, nome, descrizione, modalita_contabile, external_team_id, subappaltatore_id,
           costo, valid_from, valid_to, is_default, attivo, sort_order, created_at)
        values
          (v_att.company_id, v_att.tariffa_id, v_att.nome, v_att.descrizione, v_att.modalita_contabile, v_att.external_team_id,
           p_subappaltatore, v_costo, p_valido_dal,
           case when v_att.valid_to is null then v_fine when v_fine is null then v_att.valid_to else least(v_att.valid_to, v_fine) end,
           v_att.is_default, true, v_att.sort_order,
           v_att.created_at);  -- (1) resta il principale
        n_nuovi := n_nuovi + 1;
      end if;
    else
      insert into public.tariffa_costi_varianti
        (company_id, tariffa_id, nome, modalita_contabile, external_team_id, subappaltatore_id, costo, valid_from, valid_to, is_default)
      values
        (v_azienda, v_tariffa, coalesce(nullif(trim(v_nome), ''), 'Prezzo della ditta'), 'subappalto_fatturato', v_squadra,
         p_subappaltatore, v_costo, p_valido_dal, v_fine, false);
      n_nuovi := n_nuovi + 1;
    end if;
  end loop;

  -- (4) Il previsto delle ditte «dal preventivo» segue il listino nuovo, solo sulle commesse aperte.
  if n_nuovi + n_corretti + n_chiusi > 0 then
    select array_agg(distinct oet.phase_id) into v_fasi
      from public.order_external_teams oet
      join public.external_teams e on e.id = oet.external_team_id
      join public.orders o on o.id = oet.order_id
     where e.subappaltatore_id = p_subappaltatore
       and o.company_id = v_azienda
       and oet.phase_id is not null
       and oet.costo_origine = 'preventivo'
       and coalesce(o.status, '') not in ('completato', 'completed');
    if v_fasi is not null then
      perform public.listino_ditta_ricalcola_previsto(p_subappaltatore, v_fasi);
    end if;
  end if;

  return jsonb_build_object('nuovi', n_nuovi, 'corretti', n_corretti, 'chiusi', n_chiusi, 'uguali', n_uguali);
end;
$$;
revoke all on function public.listino_ditta_salva(uuid, date, jsonb) from public, anon;
grant execute on function public.listino_ditta_salva(uuid, date, jsonb) to authenticated, service_role;
