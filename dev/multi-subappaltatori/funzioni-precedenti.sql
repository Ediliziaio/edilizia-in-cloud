CREATE OR REPLACE FUNCTION public.contratto_aggancia_affidamenti()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_anagrafica uuid;
  v_righe jsonb;
  r record;
  v_a public.subappalto_affidamenti%rowtype;
  v_tot numeric;
  v_altri numeric;
  v_desc text;
  v_presi uuid[] := '{}';
  v_base boolean;
begin
  if new.firmato_il is not null then return null; end if;
  if tg_op = 'UPDATE'
     and new.elenco_lavori is not distinct from old.elenco_lavori
     and new.order_id is not distinct from old.order_id
     and new.subappaltatore_id is not distinct from old.subappaltatore_id
     and new.company_id is not distinct from old.company_id then
    return null;
  end if;

  select s.campo_subappaltatore_id into v_anagrafica
    from public.subappaltatori_sicurezza s where s.id = new.subappaltatore_id;
  v_anagrafica := coalesce(v_anagrafica, new.subappaltatore_id);

  if tg_op = 'UPDATE' and (new.order_id is distinct from old.order_id or new.company_id is distinct from old.company_id
       or new.subappaltatore_id is distinct from old.subappaltatore_id)
     and exists (select 1 from public.subappalto_affidamenti a where a.contratto_id = new.id
                 and (a.order_id is distinct from new.order_id or a.company_id is distinct from new.company_id or a.subappaltatore_id is distinct from v_anagrafica)) then
    raise exception using errcode = '23514',
      message = 'Il contratto ha voci affidate da questa commessa e a questa ditta: per spostarlo togli prima quelle righe da «Lavori e prezzi».';
  end if;

  v_base := exists (select 1 from public.subappalto_quadri_lavori ql where ql.contratto_id = new.id)
    and (exists (select 1 from public.subappalto_misure m where m.contratto_id = new.id and m.stato <> 'annullata')
         or exists (select 1 from public.sal_subappaltatori s where s.contratto_id = new.id and s.stato <> 'contestato' and s.importo_lordo > 0));

  v_righe := case when jsonb_typeof(new.elenco_lavori) = 'array' then new.elenco_lavori else '[]'::jsonb end;

  for r in
    select nullif(e->>'affidamento_id', '')::uuid as id,
           coalesce(nullif(e->>'quantita', '')::numeric, 0) as quantita,
           coalesce(nullif(e->>'prezzo', '')::numeric, 0) as prezzo
      from jsonb_array_elements(v_righe) e
     where nullif(e->>'affidamento_id', '') is not null
  loop
    if r.id = any(v_presi) then
      raise exception using errcode = '23514', message = 'Lo stesso lavoro affidato compare due volte nell''elenco del contratto.';
    end if;
    select * into v_a from public.subappalto_affidamenti a where a.id = r.id for update;
    if not found or v_a.order_id is distinct from new.order_id or v_a.company_id is distinct from new.company_id then
      raise exception using errcode = '23514', message = 'Una riga del contratto viene da un affidamento che non è di questa commessa.';
    end if;
    if v_a.subappaltatore_id is distinct from v_anagrafica then
      raise exception using errcode = '23514', message = 'Una riga del contratto è affidata a un''altra ditta.';
    end if;
    if v_a.contratto_id is not null and v_a.contratto_id <> new.id then
      raise exception using errcode = '23514', message = 'Una riga del contratto è già in un altro contratto della ditta.';
    end if;
    select v.quantita, v.descrizione into v_tot, v_desc
      from public.order_work_phase_voci v where v.id = v_a.voce_id for update;
    if r.prezzo < 0 or r.prezzo <> round(r.prezzo, 2) then
      raise exception using errcode = '22023',
        message = format('«%s»: il prezzo nel contratto va al centesimo (es. 12,35, non 12,345).', left(coalesce(v_desc, ''), 80));
    end if;
    if v_base and (v_a.contratto_id is distinct from new.id or v_a.quantita <> r.quantita or v_a.prezzo_unitario is distinct from r.prezzo) then
      raise exception using errcode = '23514',
        message = format('«%s»: il contratto ha già misure o SAL, le voci affidate si cambiano con una variante.', left(coalesce(v_desc, ''), 80));
    end if;
    select coalesce(sum(a.quantita), 0) into v_altri
      from public.subappalto_affidamenti a where a.voce_id = v_a.voce_id and a.id <> v_a.id;
    if r.quantita <= 0 or r.quantita > coalesce(v_tot, 0) - v_altri + 0.0005 then
      raise exception using errcode = '23514',
        message = format('«%s»: nel contratto %s, ma della voce restano %s (il resto è affidato ad altre ditte).',
                         left(coalesce(v_desc, ''), 80), public.quantita_testo(r.quantita),
                         public.quantita_testo(greatest(coalesce(v_tot, 0) - v_altri, 0)));
    end if;

    update public.subappalto_affidamenti a set
      contratto_id = new.id,
      stato = 'a_contratto',
      quantita = r.quantita,
      prezzo_unitario = r.prezzo,
      origine_prezzo = case when a.prezzo_unitario is not distinct from r.prezzo then a.origine_prezzo else 'manuale' end,
      variante_id = case when a.prezzo_unitario is not distinct from r.prezzo then a.variante_id else null end,
      aggiornato_il = now()
     where a.id = r.id;
    v_presi := v_presi || r.id;
  end loop;

  if v_base and exists (select 1 from public.subappalto_affidamenti a where a.contratto_id = new.id and not (a.id = any(v_presi))) then
    raise exception using errcode = '23514',
      message = 'Il contratto ha già misure o SAL: le voci affidate non si tolgono dall''elenco, si cambiano con una variante.';
  end if;
  update public.subappalto_affidamenti a set contratto_id = null, aggiornato_il = now()
   where a.contratto_id = new.id and not (a.id = any(v_presi));

  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1162835(p_order uuid, p_subappaltatore uuid, p_voci jsonb, p_comprende text DEFAULT 'posa'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_azienda uuid;
  r jsonb;
  v_voce record;
  v_gia numeric;
  v_quantita numeric;
  v_prezzo record;
  n_affidate int := 0;
  n_piene int := 0;
begin
  select o.company_id into v_azienda from public.orders o where o.id = p_order;
  if v_azienda is null
     or not (public.has_permission_for_company(auth.uid(), 'can_edit_orders', v_azienda)
             and public.puo_vedere_costi(auth.uid(), v_azienda)) then
    raise exception using errcode = '42501', message = 'Per affidare le voci servono i permessi sulle commesse e sui costi.';
  end if;
  if not exists (select 1 from public.subappaltatori s where s.id = p_subappaltatore and s.company_id = v_azienda) then
    raise exception using errcode = '22023', message = 'La ditta non è di questa azienda.';
  end if;
  if p_comprende not in ('posa', 'fornitura_e_posa') then
    raise exception using errcode = '22023', message = 'Il prezzo comprende «posa» o «fornitura e posa».';
  end if;
  if p_voci is null or jsonb_typeof(p_voci) <> 'array' then
    raise exception using errcode = '22023', message = 'Le voci non sono un elenco.';
  end if;

  for r in select value from jsonb_array_elements(p_voci) loop
    select v.id, v.quantita, v.descrizione into v_voce
      from public.order_work_phase_voci v
     where v.id = nullif(r->>'voce_id', '')::uuid and v.order_id = p_order
     for update;
    if not found then
      raise exception using errcode = '22023', message = 'Una voce non è di questa commessa.';
    end if;
    select coalesce(sum(a.quantita), 0) into v_gia from public.subappalto_affidamenti a where a.voce_id = v_voce.id;
    v_quantita := coalesce(nullif(r->>'quantita', '')::numeric, coalesce(v_voce.quantita, 0) - v_gia);
    if v_quantita <= 0 then
      n_piene := n_piene + 1;
      continue;
    end if;
    if v_quantita > coalesce(v_voce.quantita, 0) - v_gia + 0.0005 then
      raise exception using errcode = '23514',
        message = format('«%s»: restano %s da affidare, non %s.', left(v_voce.descrizione, 80),
                         public.quantita_testo(coalesce(v_voce.quantita, 0) - v_gia), public.quantita_testo(v_quantita));
    end if;
    select * into v_prezzo from public.affidamento_prezzo_proposto(v_voce.id, p_subappaltatore);
    update public.subappalto_affidamenti a set quantita = a.quantita + v_quantita, aggiornato_il = now()
     where a.voce_id = v_voce.id and a.subappaltatore_id = p_subappaltatore and a.stato = 'bozza';
    if not found then
      insert into public.subappalto_affidamenti (company_id, order_id, voce_id, subappaltatore_id, quantita, prezzo_unitario, origine_prezzo, variante_id, comprende)
      values (v_azienda, p_order, v_voce.id, p_subappaltatore, v_quantita, v_prezzo.prezzo, v_prezzo.origine, v_prezzo.variante, p_comprende);
    end if;
    n_affidate := n_affidate + 1;
  end loop;

  return jsonb_build_object('affidate', n_affidate, 'gia_piene', n_piene);
end;
$function$;

CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_1162835(p_order uuid, p_subappaltatore uuid, p_voci jsonb, p_comprende text DEFAULT 'posa'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_azienda uuid;
  r jsonb;
  v_voce record;
  v_gia numeric;
  v_quantita numeric;
  v_prezzo record;
  n_affidate int := 0;
  n_piene int := 0;
begin
  select o.company_id into v_azienda from public.orders o where o.id = p_order;
  if v_azienda is null
     or not (public.has_permission_for_company(auth.uid(), 'can_edit_orders', v_azienda)
             and public.puo_vedere_costi(auth.uid(), v_azienda)) then
    raise exception using errcode = '42501', message = 'Per affidare le voci servono i permessi sulle commesse e sui costi.';
  end if;
  if not exists (select 1 from public.subappaltatori s where s.id = p_subappaltatore and s.company_id = v_azienda) then
    raise exception using errcode = '22023', message = 'La ditta non è di questa azienda.';
  end if;
  if p_comprende not in ('posa', 'fornitura_e_posa') then
    raise exception using errcode = '22023', message = 'Il prezzo comprende «posa» o «fornitura e posa».';
  end if;
  if p_voci is null or jsonb_typeof(p_voci) <> 'array' then
    raise exception using errcode = '22023', message = 'Le voci non sono un elenco.';
  end if;

  for r in select value from jsonb_array_elements(p_voci) loop
    select v.id, v.quantita, v.descrizione into v_voce
      from public.order_work_phase_voci v
     where v.id = nullif(r->>'voce_id', '')::uuid and v.order_id = p_order
     for update;
    if not found then
      raise exception using errcode = '22023', message = 'Una voce non è di questa commessa.';
    end if;
    select coalesce(sum(a.quantita), 0) into v_gia from public.subappalto_affidamenti a where a.voce_id = v_voce.id;
    v_quantita := coalesce(nullif(r->>'quantita', '')::numeric, coalesce(v_voce.quantita, 0) - v_gia);
    if v_quantita <= 0 then
      n_piene := n_piene + 1;
      continue;
    end if;
    if v_quantita > coalesce(v_voce.quantita, 0) - v_gia + 0.0005 then
      raise exception using errcode = '23514',
        message = format('«%s»: restano %s da affidare, non %s.', left(v_voce.descrizione, 80),
                         public.quantita_testo(coalesce(v_voce.quantita, 0) - v_gia), public.quantita_testo(v_quantita));
    end if;
    select * into v_prezzo from private.affidamento_prezzo_proposto(v_voce.id, p_subappaltatore);
    update public.subappalto_affidamenti a set quantita = a.quantita + v_quantita, aggiornato_il = now()
     where a.voce_id = v_voce.id and a.subappaltatore_id = p_subappaltatore and a.stato = 'bozza';
    if not found then
      insert into public.subappalto_affidamenti (company_id, order_id, voce_id, subappaltatore_id, quantita, prezzo_unitario, origine_prezzo, variante_id, comprende)
      values (v_azienda, p_order, v_voce.id, p_subappaltatore, v_quantita, v_prezzo.prezzo, v_prezzo.origine, v_prezzo.variante, p_comprende);
    end if;
    n_affidate := n_affidate + 1;
  end loop;

  return jsonb_build_object('affidate', n_affidate, 'gia_piene', n_piene);
end;
$function$;

CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1162836(p_id uuid, p_quantita numeric DEFAULT NULL::numeric, p_prezzo numeric DEFAULT NULL::numeric, p_comprende text DEFAULT NULL::text, p_togli_prezzo boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_a public.subappalto_affidamenti%rowtype;
  v_tot numeric;
  v_altri numeric;
begin
  select * into v_a from public.subappalto_affidamenti where id = p_id for update;
  if not found then
    raise exception using errcode = '22023', message = 'Affidamento non trovato.';
  end if;
  if not (public.has_permission_for_company(auth.uid(), 'can_edit_orders', v_a.company_id)
          and public.puo_vedere_costi(auth.uid(), v_a.company_id)) then
    raise exception using errcode = '42501', message = 'Per cambiare un affidamento servono i permessi sulle commesse e sui costi.';
  end if;
  if v_a.stato <> 'bozza' then
    raise exception using errcode = '23514', message = 'L''affidamento è in un contratto: si cambia con una variante del contratto.';
  end if;
  if p_quantita is not null then
    select quantita into v_tot from public.order_work_phase_voci where id = v_a.voce_id for update;
    select coalesce(sum(quantita), 0) into v_altri from public.subappalto_affidamenti where voce_id = v_a.voce_id and id <> p_id;
    if p_quantita <= 0 or p_quantita > coalesce(v_tot, 0) - v_altri + 0.0005 then
      raise exception using errcode = '23514',
        message = format('La quantità va da 0 a %s (il resto della voce).', public.quantita_testo(coalesce(v_tot, 0) - v_altri));
    end if;
  end if;
  if p_prezzo is not null and p_prezzo < 0 then
    raise exception using errcode = '22023', message = 'Il prezzo non può essere negativo.';
  end if;
  if p_comprende is not null and p_comprende not in ('posa', 'fornitura_e_posa') then
    raise exception using errcode = '22023', message = 'Il prezzo comprende «posa» o «fornitura e posa».';
  end if;
  update public.subappalto_affidamenti set
    quantita = coalesce(p_quantita, quantita),
    prezzo_unitario = case when p_togli_prezzo then null when p_prezzo is not null then p_prezzo else prezzo_unitario end,
    origine_prezzo = case when p_prezzo is not null or p_togli_prezzo then 'manuale' else origine_prezzo end,
    variante_id = case when p_prezzo is not null or p_togli_prezzo then null else variante_id end,
    comprende = coalesce(p_comprende, comprende),
    aggiornato_il = now()
   where id = p_id;
end;
$function$;

CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_1162836(p_id uuid, p_quantita numeric DEFAULT NULL::numeric, p_prezzo numeric DEFAULT NULL::numeric, p_comprende text DEFAULT NULL::text, p_togli_prezzo boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_a public.subappalto_affidamenti%rowtype;
  v_tot numeric;
  v_altri numeric;
begin
  select * into v_a from public.subappalto_affidamenti where id = p_id for update;
  if not found then
    raise exception using errcode = '22023', message = 'Affidamento non trovato.';
  end if;
  if not (public.has_permission_for_company(auth.uid(), 'can_edit_orders', v_a.company_id)
          and public.puo_vedere_costi(auth.uid(), v_a.company_id)) then
    raise exception using errcode = '42501', message = 'Per cambiare un affidamento servono i permessi sulle commesse e sui costi.';
  end if;
  if v_a.stato <> 'bozza' then
    raise exception using errcode = '23514', message = 'L''affidamento è in un contratto: si cambia con una variante del contratto.';
  end if;
  if p_quantita is not null then
    select quantita into v_tot from public.order_work_phase_voci where id = v_a.voce_id for update;
    select coalesce(sum(quantita), 0) into v_altri from public.subappalto_affidamenti where voce_id = v_a.voce_id and id <> p_id;
    if p_quantita <= 0 or p_quantita > coalesce(v_tot, 0) - v_altri + 0.0005 then
      raise exception using errcode = '23514',
        message = format('La quantità va da 0 a %s (il resto della voce).', public.quantita_testo(coalesce(v_tot, 0) - v_altri));
    end if;
  end if;
  if p_prezzo is not null and p_prezzo < 0 then
    raise exception using errcode = '22023', message = 'Il prezzo non può essere negativo.';
  end if;
  if p_comprende is not null and p_comprende not in ('posa', 'fornitura_e_posa') then
    raise exception using errcode = '22023', message = 'Il prezzo comprende «posa» o «fornitura e posa».';
  end if;
  update public.subappalto_affidamenti set
    quantita = coalesce(p_quantita, quantita),
    prezzo_unitario = case when p_togli_prezzo then null when p_prezzo is not null then p_prezzo else prezzo_unitario end,
    origine_prezzo = case when p_prezzo is not null or p_togli_prezzo then 'manuale' else origine_prezzo end,
    variante_id = case when p_prezzo is not null or p_togli_prezzo then null else variante_id end,
    comprende = coalesce(p_comprende, comprende),
    aggiornato_il = now()
   where id = p_id;
end;
$function$;

CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1163764(p_company uuid, p_contratto uuid, p_righe jsonb, p_motivo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c public.contratti_subappalto;
  q public.subappalto_quadri_lavori;
  a public.subappalto_affidamenti%rowtype;
  r jsonb;
  v_anag uuid;
  v_voci jsonb;
  v_idx int;
  v_qv jsonb;
  v_q numeric;
  v_p numeric;
  v_vecchio numeric;
  v_nuovo numeric;
  v_delta numeric := 0;
  v_ric numeric;
  v_tot numeric;
  v_altri numeric;
  v_desc text;
  v_unita text;
  v_fase uuid;
  v_base text;
  v_importo numeric;
  v_sal numeric;
  v_somma numeric;
  v_ids uuid[] := '{}';
  v_id uuid := gen_random_uuid();
begin
  perform public.subappalto_lavori_autorizza(p_company);
  if length(btrim(coalesce(p_motivo, ''))) not between 5 and 2000
     or p_righe is null or jsonb_typeof(p_righe) <> 'array' or jsonb_array_length(p_righe) not between 1 and 500 then
    raise exception using errcode = '22023', message = 'Scegli le voci da variare e scrivi il motivo della variante.';
  end if;
  select * into c from public.contratti_subappalto where id = p_contratto and company_id = p_company for update;
  if c.id is null or not exists (select 1 from public.orders o where o.id = c.order_id and o.company_id = p_company and o.deleted_at is null) then
    raise exception using errcode = '42501', message = 'Contratto non disponibile.';
  end if;
  if c.firmato_il is null then
    raise exception using errcode = '23514', message = 'Il contratto non è ancora firmato: lavori e prezzi si cambiano da «Lavori e prezzi».';
  end if;
  select s.campo_subappaltatore_id into v_anag from public.subappaltatori_sicurezza s where s.id = c.subappaltatore_id;
  v_anag := coalesce(v_anag, c.subappaltatore_id);
  select * into q from public.subappalto_quadri_lavori where contratto_id = c.id order by revisione desc limit 1;
  if q.id is null then
    raise exception using errcode = '23514', message = 'Prima imposta l''elenco lavori del contratto (misure e SAL), poi la variante sulle voci.';
  end if;
  v_voci := q.voci;

  for r in select value from jsonb_array_elements(p_righe) loop
    select * into a from public.subappalto_affidamenti x where x.id = nullif(r->>'affidamento_id', '')::uuid for update;
    if a.id is null or a.order_id <> c.order_id or a.company_id <> p_company or a.subappaltatore_id is distinct from v_anag then
      raise exception using errcode = '23514', message = 'Una voce della variante non è affidata a questa ditta su questa commessa.';
    end if;
    if a.contratto_id is not null and a.contratto_id <> c.id then
      raise exception using errcode = '23514', message = 'Una voce della variante è in un altro contratto della ditta.';
    end if;
    if a.id = any(v_ids) then
      raise exception using errcode = '23514', message = 'La stessa voce compare due volte nella variante.';
    end if;
    v_ids := v_ids || a.id;
    v_q := nullif(r->>'quantita', '')::numeric;
    v_p := coalesce(nullif(r->>'prezzo', '')::numeric, a.prezzo_unitario);
    if v_q is null or v_q < 0 or v_q > 999999999 or v_q <> round(v_q, 4)
       or v_p is null or v_p < 0 or v_p > 999999999 or v_p <> round(v_p, 2) then
      raise exception using errcode = '22023', message = 'Quantità e prezzo della variante: numeri non negativi, il prezzo al centesimo.';
    end if;
    select v.quantita, v.descrizione, v.unita, v.phase_id into v_tot, v_desc, v_unita, v_fase
      from public.order_work_phase_voci v where v.id = a.voce_id for update;
    select coalesce(sum(x.quantita), 0) into v_altri from public.subappalto_affidamenti x where x.voce_id = a.voce_id and x.id <> a.id;
    if v_q > coalesce(v_tot, 0) - v_altri + 0.0005 then
      raise exception using errcode = '23514',
        message = format('«%s»: della voce restano %s, non %s (il resto è affidato ad altre ditte).',
                         left(coalesce(v_desc, ''), 80), public.quantita_testo(greatest(coalesce(v_tot, 0) - v_altri, 0)), public.quantita_testo(v_q));
    end if;

    v_idx := null;
    select (e.o - 1)::int into v_idx from jsonb_array_elements(v_voci) with ordinality e(x, o) where e.x->>'affidamento_id' = a.id::text limit 1;

    if a.contratto_id = c.id then
      if v_idx is null then
        raise exception using errcode = '23514',
          message = format('«%s» non è nel quadro lavori del contratto: rifai l''elenco lavori dal contratto.', left(coalesce(v_desc, ''), 80));
      end if;
      v_qv := v_voci->v_idx;
      v_vecchio := coalesce((v_qv->>'importo')::numeric, round((v_qv->>'quantita')::numeric * (v_qv->>'prezzo')::numeric, 2));
      select coalesce(sum(m.quantita_riconosciuta), 0) into v_ric from public.subappalto_misure m
       where m.contratto_id = c.id and m.voce_id = (v_qv->>'id')::uuid and m.stato = 'riconosciuta';
      if v_p is distinct from a.prezzo_unitario and exists (
           select 1 from public.subappalto_misure m where m.contratto_id = c.id and m.voce_id = (v_qv->>'id')::uuid and m.stato <> 'annullata') then
        raise exception using errcode = '23514',
          message = format('«%s» ha già misure: il prezzo non cambia, si varia solo la quantità.', left(coalesce(v_desc, ''), 80));
      end if;
      if v_q = 0 then
        if exists (select 1 from public.subappalto_misure m where m.contratto_id = c.id and m.voce_id = (v_qv->>'id')::uuid and m.stato <> 'annullata') then
          raise exception using errcode = '23514',
            message = format('«%s» ha già misure: non esce dal contratto.', left(coalesce(v_desc, ''), 80));
        end if;
        v_nuovo := 0;
        v_voci := v_voci - v_idx;
        update public.subappalto_affidamenti x set contratto_id = null, aggiornato_il = now() where x.id = a.id;
      else
        v_nuovo := round(v_q * v_p, 2);
        if v_qv->>'base' = 'corpo' then
          if v_ric > 0 and v_nuovo <> v_vecchio then
            raise exception using errcode = '23514',
              message = format('«%s» è a corpo e ha già misure: non si varia.', left(coalesce(v_desc, ''), 80));
          end if;
          v_voci := jsonb_set(v_voci, array[v_idx::text], v_qv || jsonb_build_object('prezzo', v_nuovo, 'importo', v_nuovo));
        else
          if v_q < v_ric - 0.0005 then
            raise exception using errcode = '23514',
              message = format('«%s»: già riconosciuti %s nelle misure, la quantità non scende sotto.', left(coalesce(v_desc, ''), 80), public.quantita_testo(v_ric));
          end if;
          v_voci := jsonb_set(v_voci, array[v_idx::text], v_qv || jsonb_build_object('quantita', v_q, 'prezzo', v_p, 'importo', v_nuovo));
        end if;
        update public.subappalto_affidamenti x set
          quantita = v_q, prezzo_unitario = v_p,
          origine_prezzo = case when x.prezzo_unitario is not distinct from v_p then x.origine_prezzo else 'manuale' end,
          variante_id = case when x.prezzo_unitario is not distinct from v_p then x.variante_id else null end,
          aggiornato_il = now()
         where x.id = a.id;
      end if;
    else
      if v_q = 0 then continue; end if;
      v_vecchio := 0;
      v_nuovo := round(v_q * v_p, 2);
      v_base := case when coalesce(v_unita, '') ~* 'corpo' then 'corpo' when lower(btrim(coalesce(v_unita, ''))) in ('h', 'ore', 'ora') then 'ore' else 'misura' end;
      v_voci := v_voci || jsonb_build_array(jsonb_build_object(
        'id', gen_random_uuid(), 'fase_id', v_fase, 'descrizione', left(coalesce(nullif(btrim(v_desc), ''), 'Voce'), 2000), 'base', v_base,
        'unita', case v_base when 'corpo' then 'quota' when 'ore' then 'h' else left(coalesce(nullif(btrim(v_unita), ''), 'cad'), 15) end,
        'quantita', case when v_base = 'corpo' then 1 else v_q end,
        'prezzo', case when v_base = 'corpo' then v_nuovo else v_p end,
        'importo', v_nuovo, 'voce_commessa_id', a.voce_id, 'affidamento_id', a.id));
      update public.subappalto_affidamenti x set
        contratto_id = c.id, stato = 'a_contratto', quantita = v_q, prezzo_unitario = v_p,
        origine_prezzo = case when x.prezzo_unitario is not distinct from v_p then x.origine_prezzo else 'manuale' end,
        aggiornato_il = now()
       where x.id = a.id;
    end if;
    v_delta := v_delta + v_nuovo - v_vecchio;
  end loop;

  if v_voci = q.voci then
    raise exception using errcode = '22023', message = 'Niente da variare: quantità e prezzi sono quelli del contratto.';
  end if;
  if jsonb_array_length(v_voci) = 0 then
    raise exception using errcode = '23514', message = 'La variante toglierebbe tutte le voci: per chiudere il contratto segnalo come «Risolto».';
  end if;
  v_importo := round(c.importo_contrattuale + v_delta, 2);
  select coalesce(sum((e->>'importo')::numeric), 0) into v_somma from jsonb_array_elements(v_voci) e;
  if v_somma <> v_importo then
    raise exception using errcode = '23514',
      message = format('Il quadro lavori (%s) non torna con l''importo del contratto (%s): rifai l''elenco lavori prima della variante.', v_somma, v_importo);
  end if;
  select coalesce(sum(s.importo_lordo - coalesce(s.oneri_quota, 0)), 0) into v_sal
    from public.sal_subappaltatori s where s.contratto_id = c.id and s.stato <> 'contestato';
  if v_importo < v_sal then
    raise exception using errcode = '23514', message = format('Il nuovo importo (%s) è sotto i SAL già registrati (%s).', v_importo, v_sal);
  end if;

  perform set_config('app.subappalto_variante', '1', true);
  update public.contratti_subappalto set importo_contrattuale = v_importo where id = c.id;
  perform set_config('app.subappalto_variante', '', true);

  insert into public.subappalto_quadri_lavori (id, company_id, contratto_id, revisione, voci, maturazione, giorni_pagamento, importo_lavori, contratto_snapshot, motivo, richiesta, created_by)
  values (v_id, p_company, c.id, q.revisione + 1, v_voci, q.maturazione, q.giorni_pagamento, v_importo,
          jsonb_build_object('numero', c.numero_contratto, 'descrizione', c.descrizione_lavori, 'importo_lavori', v_importo, 'oneri_sicurezza', c.oneri_sicurezza,
                             'modalita_pagamento', c.modalita_pagamento, 'firmato_il', c.firmato_il),
          'Variante: ' || btrim(p_motivo), jsonb_build_object('variante_voci', true, 'id', v_id, 'righe', p_righe), auth.uid());
  insert into public.subappalto_varianti_contratto (company_id, contratto_id, importo_prima, importo_dopo, oneri_prima, oneri_dopo, motivo, created_by)
  values (p_company, c.id, c.importo_contrattuale, v_importo, c.oneri_sicurezza, c.oneri_sicurezza, btrim(p_motivo), auth.uid());

  return jsonb_build_object('importo_prima', c.importo_contrattuale, 'importo', v_importo, 'differenza', round(v_delta, 2), 'revisione', q.revisione + 1);
end;
$function$;

CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_1163764(p_company uuid, p_contratto uuid, p_righe jsonb, p_motivo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  c public.contratti_subappalto;
  q public.subappalto_quadri_lavori;
  a public.subappalto_affidamenti%rowtype;
  r jsonb;
  v_anag uuid;
  v_voci jsonb;
  v_idx int;
  v_qv jsonb;
  v_q numeric;
  v_p numeric;
  v_vecchio numeric;
  v_nuovo numeric;
  v_delta numeric := 0;
  v_ric numeric;
  v_tot numeric;
  v_altri numeric;
  v_desc text;
  v_unita text;
  v_fase uuid;
  v_base text;
  v_importo numeric;
  v_sal numeric;
  v_somma numeric;
  v_ids uuid[] := '{}';
  v_id uuid := gen_random_uuid();
begin
  perform public.subappalto_lavori_autorizza(p_company);
  if length(btrim(coalesce(p_motivo, ''))) not between 5 and 2000
     or p_righe is null or jsonb_typeof(p_righe) <> 'array' or jsonb_array_length(p_righe) not between 1 and 500 then
    raise exception using errcode = '22023', message = 'Scegli le voci da variare e scrivi il motivo della variante.';
  end if;
  select * into c from public.contratti_subappalto where id = p_contratto and company_id = p_company for update;
  if c.id is null or not exists (select 1 from public.orders o where o.id = c.order_id and o.company_id = p_company and o.deleted_at is null) then
    raise exception using errcode = '42501', message = 'Contratto non disponibile.';
  end if;
  if c.firmato_il is null then
    raise exception using errcode = '23514', message = 'Il contratto non è ancora firmato: lavori e prezzi si cambiano da «Lavori e prezzi».';
  end if;
  select s.campo_subappaltatore_id into v_anag from public.subappaltatori_sicurezza s where s.id = c.subappaltatore_id;
  v_anag := coalesce(v_anag, c.subappaltatore_id);
  select * into q from public.subappalto_quadri_lavori where contratto_id = c.id order by revisione desc limit 1;
  if q.id is null then
    raise exception using errcode = '23514', message = 'Prima imposta l''elenco lavori del contratto (misure e SAL), poi la variante sulle voci.';
  end if;
  v_voci := q.voci;

  for r in select value from jsonb_array_elements(p_righe) loop
    select * into a from public.subappalto_affidamenti x where x.id = nullif(r->>'affidamento_id', '')::uuid for update;
    if a.id is null or a.order_id <> c.order_id or a.company_id <> p_company or a.subappaltatore_id is distinct from v_anag then
      raise exception using errcode = '23514', message = 'Una voce della variante non è affidata a questa ditta su questa commessa.';
    end if;
    if a.contratto_id is not null and a.contratto_id <> c.id then
      raise exception using errcode = '23514', message = 'Una voce della variante è in un altro contratto della ditta.';
    end if;
    if a.id = any(v_ids) then
      raise exception using errcode = '23514', message = 'La stessa voce compare due volte nella variante.';
    end if;
    v_ids := v_ids || a.id;
    v_q := nullif(r->>'quantita', '')::numeric;
    v_p := coalesce(nullif(r->>'prezzo', '')::numeric, a.prezzo_unitario);
    if v_q is null or v_q < 0 or v_q > 999999999 or v_q <> round(v_q, 4)
       or v_p is null or v_p < 0 or v_p > 999999999 or v_p <> round(v_p, 2) then
      raise exception using errcode = '22023', message = 'Quantità e prezzo della variante: numeri non negativi, il prezzo al centesimo.';
    end if;
    select v.quantita, v.descrizione, v.unita, v.phase_id into v_tot, v_desc, v_unita, v_fase
      from public.order_work_phase_voci v where v.id = a.voce_id for update;
    select coalesce(sum(x.quantita), 0) into v_altri from public.subappalto_affidamenti x where x.voce_id = a.voce_id and x.id <> a.id;
    if v_q > coalesce(v_tot, 0) - v_altri + 0.0005 then
      raise exception using errcode = '23514',
        message = format('«%s»: della voce restano %s, non %s (il resto è affidato ad altre ditte).',
                         left(coalesce(v_desc, ''), 80), public.quantita_testo(greatest(coalesce(v_tot, 0) - v_altri, 0)), public.quantita_testo(v_q));
    end if;

    v_idx := null;
    select (e.o - 1)::int into v_idx from jsonb_array_elements(v_voci) with ordinality e(x, o) where e.x->>'affidamento_id' = a.id::text limit 1;

    if a.contratto_id = c.id then
      if v_idx is null then
        raise exception using errcode = '23514',
          message = format('«%s» non è nel quadro lavori del contratto: rifai l''elenco lavori dal contratto.', left(coalesce(v_desc, ''), 80));
      end if;
      v_qv := v_voci->v_idx;
      v_vecchio := coalesce((v_qv->>'importo')::numeric, round((v_qv->>'quantita')::numeric * (v_qv->>'prezzo')::numeric, 2));
      select coalesce(sum(m.quantita_riconosciuta), 0) into v_ric from public.subappalto_misure m
       where m.contratto_id = c.id and m.voce_id = (v_qv->>'id')::uuid and m.stato = 'riconosciuta';
      if v_p is distinct from a.prezzo_unitario and exists (
           select 1 from public.subappalto_misure m where m.contratto_id = c.id and m.voce_id = (v_qv->>'id')::uuid and m.stato <> 'annullata') then
        raise exception using errcode = '23514',
          message = format('«%s» ha già misure: il prezzo non cambia, si varia solo la quantità.', left(coalesce(v_desc, ''), 80));
      end if;
      if v_q = 0 then
        if exists (select 1 from public.subappalto_misure m where m.contratto_id = c.id and m.voce_id = (v_qv->>'id')::uuid and m.stato <> 'annullata') then
          raise exception using errcode = '23514',
            message = format('«%s» ha già misure: non esce dal contratto.', left(coalesce(v_desc, ''), 80));
        end if;
        v_nuovo := 0;
        v_voci := v_voci - v_idx;
        update public.subappalto_affidamenti x set contratto_id = null, aggiornato_il = now() where x.id = a.id;
      else
        v_nuovo := round(v_q * v_p, 2);
        if v_qv->>'base' = 'corpo' then
          if v_ric > 0 and v_nuovo <> v_vecchio then
            raise exception using errcode = '23514',
              message = format('«%s» è a corpo e ha già misure: non si varia.', left(coalesce(v_desc, ''), 80));
          end if;
          v_voci := jsonb_set(v_voci, array[v_idx::text], v_qv || jsonb_build_object('prezzo', v_nuovo, 'importo', v_nuovo));
        else
          if v_q < v_ric - 0.0005 then
            raise exception using errcode = '23514',
              message = format('«%s»: già riconosciuti %s nelle misure, la quantità non scende sotto.', left(coalesce(v_desc, ''), 80), public.quantita_testo(v_ric));
          end if;
          v_voci := jsonb_set(v_voci, array[v_idx::text], v_qv || jsonb_build_object('quantita', v_q, 'prezzo', v_p, 'importo', v_nuovo));
        end if;
        update public.subappalto_affidamenti x set
          quantita = v_q, prezzo_unitario = v_p,
          origine_prezzo = case when x.prezzo_unitario is not distinct from v_p then x.origine_prezzo else 'manuale' end,
          variante_id = case when x.prezzo_unitario is not distinct from v_p then x.variante_id else null end,
          aggiornato_il = now()
         where x.id = a.id;
      end if;
    else
      if v_q = 0 then continue; end if;
      v_vecchio := 0;
      v_nuovo := round(v_q * v_p, 2);
      v_base := case when coalesce(v_unita, '') ~* 'corpo' then 'corpo' when lower(btrim(coalesce(v_unita, ''))) in ('h', 'ore', 'ora') then 'ore' else 'misura' end;
      v_voci := v_voci || jsonb_build_array(jsonb_build_object(
        'id', gen_random_uuid(), 'fase_id', v_fase, 'descrizione', left(coalesce(nullif(btrim(v_desc), ''), 'Voce'), 2000), 'base', v_base,
        'unita', case v_base when 'corpo' then 'quota' when 'ore' then 'h' else left(coalesce(nullif(btrim(v_unita), ''), 'cad'), 15) end,
        'quantita', case when v_base = 'corpo' then 1 else v_q end,
        'prezzo', case when v_base = 'corpo' then v_nuovo else v_p end,
        'importo', v_nuovo, 'voce_commessa_id', a.voce_id, 'affidamento_id', a.id));
      update public.subappalto_affidamenti x set
        contratto_id = c.id, stato = 'a_contratto', quantita = v_q, prezzo_unitario = v_p,
        origine_prezzo = case when x.prezzo_unitario is not distinct from v_p then x.origine_prezzo else 'manuale' end,
        aggiornato_il = now()
       where x.id = a.id;
    end if;
    v_delta := v_delta + v_nuovo - v_vecchio;
  end loop;

  if v_voci = q.voci then
    raise exception using errcode = '22023', message = 'Niente da variare: quantità e prezzi sono quelli del contratto.';
  end if;
  if jsonb_array_length(v_voci) = 0 then
    raise exception using errcode = '23514', message = 'La variante toglierebbe tutte le voci: per chiudere il contratto segnalo come «Risolto».';
  end if;
  v_importo := round(c.importo_contrattuale + v_delta, 2);
  select coalesce(sum((e->>'importo')::numeric), 0) into v_somma from jsonb_array_elements(v_voci) e;
  if v_somma <> v_importo then
    raise exception using errcode = '23514',
      message = format('Il quadro lavori (%s) non torna con l''importo del contratto (%s): rifai l''elenco lavori prima della variante.', v_somma, v_importo);
  end if;
  select coalesce(sum(s.importo_lordo - coalesce(s.oneri_quota, 0)), 0) into v_sal
    from public.sal_subappaltatori s where s.contratto_id = c.id and s.stato <> 'contestato';
  if v_importo < v_sal then
    raise exception using errcode = '23514', message = format('Il nuovo importo (%s) è sotto i SAL già registrati (%s).', v_importo, v_sal);
  end if;

  perform set_config('app.subappalto_variante', '1', true);
  update public.contratti_subappalto set importo_contrattuale = v_importo where id = c.id;
  perform set_config('app.subappalto_variante', '', true);

  insert into public.subappalto_quadri_lavori (id, company_id, contratto_id, revisione, voci, maturazione, giorni_pagamento, importo_lavori, contratto_snapshot, motivo, richiesta, created_by)
  values (v_id, p_company, c.id, q.revisione + 1, v_voci, q.maturazione, q.giorni_pagamento, v_importo,
          jsonb_build_object('numero', c.numero_contratto, 'descrizione', c.descrizione_lavori, 'importo_lavori', v_importo, 'oneri_sicurezza', c.oneri_sicurezza,
                             'modalita_pagamento', c.modalita_pagamento, 'firmato_il', c.firmato_il),
          'Variante: ' || btrim(p_motivo), jsonb_build_object('variante_voci', true, 'id', v_id, 'righe', p_righe), auth.uid());
  insert into public.subappalto_varianti_contratto (company_id, contratto_id, importo_prima, importo_dopo, oneri_prima, oneri_dopo, motivo, created_by)
  values (p_company, c.id, c.importo_contrattuale, v_importo, c.oneri_sicurezza, c.oneri_sicurezza, btrim(p_motivo), auth.uid());

  return jsonb_build_object('importo_prima', c.importo_contrattuale, 'importo', v_importo, 'differenza', round(v_delta, 2), 'revisione', q.revisione + 1);
end;
$function$;
