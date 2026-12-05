-- LIVE DDL snapshot2026-12-03. No email contents or tenant data.
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_554773(p_email_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_email record;
  v_codice text;
  v_rfq_id uuid;
  v_rs_id uuid;
  v_quante int;
  v_da text;
  v_conf numeric(3,2);
begin
  -- [audit sicurezza 2026-08-27] guardia anti cross-tenant
  IF current_setting('request.jwt.claims', true) IS NOT NULL
     AND (SELECT x.company_id FROM public.email_inbox x WHERE x.id = p_email_id) IS NOT NULL
     AND NOT public.user_can_access_company((SELECT x.company_id FROM public.email_inbox x WHERE x.id = p_email_id)) THEN
    RAISE EXCEPTION 'accesso negato: azienda non consentita' USING ERRCODE = '42501';
  END IF;
  select id, company_id, from_email, subject, raw_text, mailbox_folder, rfq_supplier_id
    into v_email
  from email_inbox where id = p_email_id;

  if v_email.id is null then
    return jsonb_build_object('ok', false, 'motivo', 'email inesistente');
  end if;
  -- La copia di cortesia di cio' che abbiamo mandato noi non e' una risposta.
  if coalesce(v_email.mailbox_folder, '') = 'sent' then
    return jsonb_build_object('ok', false, 'motivo', 'e'' una email in uscita');
  end if;
  if v_email.rfq_supplier_id is not null then
    return jsonb_build_object('ok', true, 'motivo', 'gia'' agganciata');
  end if;

  -- 1) Codice nell'oggetto (o nel corpo, se il fornitore riscrive da capo).
  v_codice := substring(
    coalesce(v_email.subject, '') || ' ' || left(coalesce(v_email.raw_text, ''), 4000)
    from 'RDO-[0-9]{4}-[0-9]{4}'
  );

  if v_codice is not null then
    select id into v_rfq_id
    from supplier_rfqs
    where company_id = v_email.company_id and rfq_number = v_codice;

    if v_rfq_id is not null then
      -- Dentro la richiesta giusta, il fornitore lo dice l'indirizzo. Se non
      -- combacia (ha risposto un collega da un'altra casella) si aggancia
      -- comunque la richiesta, lasciando scegliere la riga a mano.
      select rs.id into v_rs_id
      from supplier_rfq_suppliers rs
      join suppliers s on s.id = rs.supplier_id
      where rs.rfq_id = v_rfq_id
        and lower(coalesce(s.email, '')) = lower(coalesce(v_email.from_email, ''))
      limit 1;

      if v_rs_id is not null then
        v_da := 'codice';
        v_conf := 1.00;
      else
        select rs.id into v_rs_id
        from supplier_rfq_suppliers rs
        where rs.rfq_id = v_rfq_id
        order by rs.created_at
        limit 1;
        v_da := 'codice';
        v_conf := 0.60;   -- richiesta certa, fornitore no
      end if;
    end if;
  end if;

  -- 2) Nessun codice: chi scrive e' un fornitore invitato a una sola
  --    richiesta ancora aperta? Allora e' quasi certamente quella.
  if v_rs_id is null and coalesce(v_email.from_email, '') <> '' then
    -- Prima si conta, poi si prende: solo se la candidata e' UNA. Con due
    -- richieste aperte allo stesso fornitore indovinare vuol dire sbagliare
    -- una volta su due, e una risposta finita sulla gara sbagliata e' peggio
    -- di una risposta da smistare a mano.
    select count(*) into v_quante
    from supplier_rfq_suppliers rs
    join suppliers s on s.id = rs.supplier_id
    join supplier_rfqs r on r.id = rs.rfq_id
    where rs.company_id = v_email.company_id
      and lower(s.email) = lower(v_email.from_email)
      and r.status in ('inviata', 'in_valutazione')
      and rs.status in ('inviata', 'da_inviare');

    if v_quante = 1 then
      select rs.id into v_rs_id
      from supplier_rfq_suppliers rs
      join suppliers s on s.id = rs.supplier_id
      join supplier_rfqs r on r.id = rs.rfq_id
      where rs.company_id = v_email.company_id
        and lower(s.email) = lower(v_email.from_email)
        and r.status in ('inviata', 'in_valutazione')
        and rs.status in ('inviata', 'da_inviare')
      limit 1;
      v_da := 'mittente';
      v_conf := 0.70;
    end if;
  end if;

  if v_rs_id is null then
    return jsonb_build_object('ok', false, 'motivo', 'nessuna richiesta riconosciuta');
  end if;

  update supplier_rfq_suppliers
  set email_inbox_id = p_email_id,
      aggancio_da = v_da,
      aggancio_confidenza = v_conf,
      -- Solo l'aggancio pieno via codice si da' per buono senza rileggerlo.
      aggancio_da_confermare = (v_conf < 1.00),
      status = case when status in ('da_inviare', 'inviata') then 'risposta' else status end,
      risposta_at = coalesce(risposta_at, now())
  where id = v_rs_id;

  update email_inbox set rfq_supplier_id = v_rs_id where id = p_email_id;

  -- La richiesta entra in valutazione: e' arrivato qualcosa da guardare.
  update supplier_rfqs r
  set status = 'in_valutazione'
  from supplier_rfq_suppliers rs
  where rs.id = v_rs_id and r.id = rs.rfq_id and r.status = 'inviata';

  return jsonb_build_object(
    'ok', true, 'rfq_supplier_id', v_rs_id, 'da', v_da, 'confidenza', v_conf
  );
end $function$
;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_554773(p_email_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_email record;
  v_codice text;
  v_rfq_id uuid;
  v_rs_id uuid;
  v_quante int;
  v_da text;
  v_conf numeric(3,2);
begin
  -- [audit sicurezza 2026-08-27] guardia anti cross-tenant
  IF current_setting('request.jwt.claims', true) IS NOT NULL
     AND (SELECT x.company_id FROM public.email_inbox x WHERE x.id = p_email_id) IS NOT NULL
     AND NOT public.user_can_access_company((SELECT x.company_id FROM public.email_inbox x WHERE x.id = p_email_id)) THEN
    RAISE EXCEPTION 'accesso negato: azienda non consentita' USING ERRCODE = '42501';
  END IF;
  select id, company_id, from_email, subject, raw_text, mailbox_folder, rfq_supplier_id
    into v_email
  from email_inbox where id = p_email_id;

  if v_email.id is null then
    return jsonb_build_object('ok', false, 'motivo', 'email inesistente');
  end if;
  -- La copia di cortesia di cio' che abbiamo mandato noi non e' una risposta.
  if coalesce(v_email.mailbox_folder, '') = 'sent' then
    return jsonb_build_object('ok', false, 'motivo', 'e'' una email in uscita');
  end if;
  if v_email.rfq_supplier_id is not null then
    return jsonb_build_object('ok', true, 'motivo', 'gia'' agganciata');
  end if;

  -- 1) Codice nell'oggetto (o nel corpo, se il fornitore riscrive da capo).
  v_codice := substring(
    coalesce(v_email.subject, '') || ' ' || left(coalesce(v_email.raw_text, ''), 4000)
    from 'RDO-[0-9]{4}-[0-9]{4}'
  );

  if v_codice is not null then
    select id into v_rfq_id
    from supplier_rfqs
    where company_id = v_email.company_id and rfq_number = v_codice;

    if v_rfq_id is not null then
      -- Dentro la richiesta giusta, il fornitore lo dice l'indirizzo. Se non
      -- combacia (ha risposto un collega da un'altra casella) si aggancia
      -- comunque la richiesta, lasciando scegliere la riga a mano.
      select rs.id into v_rs_id
      from supplier_rfq_suppliers rs
      join suppliers s on s.id = rs.supplier_id
      where rs.rfq_id = v_rfq_id
        and lower(coalesce(s.email, '')) = lower(coalesce(v_email.from_email, ''))
      limit 1;

      if v_rs_id is not null then
        v_da := 'codice';
        v_conf := 1.00;
      else
        select rs.id into v_rs_id
        from supplier_rfq_suppliers rs
        where rs.rfq_id = v_rfq_id
        order by rs.created_at
        limit 1;
        v_da := 'codice';
        v_conf := 0.60;   -- richiesta certa, fornitore no
      end if;
    end if;
  end if;

  -- 2) Nessun codice: chi scrive e' un fornitore invitato a una sola
  --    richiesta ancora aperta? Allora e' quasi certamente quella.
  if v_rs_id is null and coalesce(v_email.from_email, '') <> '' then
    -- Prima si conta, poi si prende: solo se la candidata e' UNA. Con due
    -- richieste aperte allo stesso fornitore indovinare vuol dire sbagliare
    -- una volta su due, e una risposta finita sulla gara sbagliata e' peggio
    -- di una risposta da smistare a mano.
    select count(*) into v_quante
    from supplier_rfq_suppliers rs
    join suppliers s on s.id = rs.supplier_id
    join supplier_rfqs r on r.id = rs.rfq_id
    where rs.company_id = v_email.company_id
      and lower(s.email) = lower(v_email.from_email)
      and r.status in ('inviata', 'in_valutazione')
      and rs.status in ('inviata', 'da_inviare');

    if v_quante = 1 then
      select rs.id into v_rs_id
      from supplier_rfq_suppliers rs
      join suppliers s on s.id = rs.supplier_id
      join supplier_rfqs r on r.id = rs.rfq_id
      where rs.company_id = v_email.company_id
        and lower(s.email) = lower(v_email.from_email)
        and r.status in ('inviata', 'in_valutazione')
        and rs.status in ('inviata', 'da_inviare')
      limit 1;
      v_da := 'mittente';
      v_conf := 0.70;
    end if;
  end if;

  if v_rs_id is null then
    return jsonb_build_object('ok', false, 'motivo', 'nessuna richiesta riconosciuta');
  end if;

  update supplier_rfq_suppliers
  set email_inbox_id = p_email_id,
      aggancio_da = v_da,
      aggancio_confidenza = v_conf,
      -- Solo l'aggancio pieno via codice si da' per buono senza rileggerlo.
      aggancio_da_confermare = (v_conf < 1.00),
      status = case when status in ('da_inviare', 'inviata') then 'risposta' else status end,
      risposta_at = coalesce(risposta_at, now())
  where id = v_rs_id;

  update email_inbox set rfq_supplier_id = v_rs_id where id = p_email_id;

  -- La richiesta entra in valutazione: e' arrivato qualcosa da guardare.
  update supplier_rfqs r
  set status = 'in_valutazione'
  from supplier_rfq_suppliers rs
  where rs.id = v_rs_id and r.id = rs.rfq_id and r.status = 'inviata';

  return jsonb_build_object(
    'ok', true, 'rfq_supplier_id', v_rs_id, 'da', v_da, 'confidenza', v_conf
  );
end $function$
;
CREATE OR REPLACE FUNCTION public.aggancia_email_a_rdo(p_email_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN public.commercial_guard_rpc_554773($1); END IF;IF private.commercial_rpc_restricted(NULL::uuid,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN private.commercial_rls_rpc_554773($1); ELSE RETURN public.commercial_guard_rpc_554773($1); END IF;END $function$
;
CREATE OR REPLACE FUNCTION public.trg_aggancia_email_a_rdo()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if coalesce(new.mailbox_folder, '') <> 'sent' then
    perform public.aggancia_email_a_rdo(new.id);
  end if;
  return null;
end $function$
;

-- Canonical guard emitted by commercial_privileged_rpc_boundary249.
CREATE FUNCTION public.commercial_guard_rpc_554773(p_email_id uuid)RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$BEGIN PERFORM private.commercial_rpc_assert_legacy(NULL::uuid,ARRAY[$1]);RETURN private.commercial_raw_rpc_554773($1);END $$;
REVOKE ALL ON FUNCTION private.commercial_raw_rpc_554773(uuid),private.commercial_rls_rpc_554773(uuid),public.trg_aggancia_email_a_rdo()FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.commercial_rls_rpc_554773(uuid)TO authenticated,service_role;
REVOKE ALL ON FUNCTION public.aggancia_email_a_rdo(uuid),public.commercial_guard_rpc_554773(uuid)FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.aggancia_email_a_rdo(uuid),public.commercial_guard_rpc_554773(uuid)TO authenticated,service_role;
CREATE TRIGGER trg_email_inbox_aggancia_rdo AFTER INSERT ON public.email_inbox FOR EACH ROW EXECUTE FUNCTION public.trg_aggancia_email_a_rdo();
