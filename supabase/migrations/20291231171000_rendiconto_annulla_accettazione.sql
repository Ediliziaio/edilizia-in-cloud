-- Un rendiconto segnato «accettato» per sbaglio torna «mandato» (22/12/2026).
--
-- Vale solo per l'accettazione scritta a mano dall'ufficio: quella firmata dal committente è una prova
-- e non si tocca, e con una fattura collegata prima si stacca la fattura. Serve il motivo; chi aveva
-- accettato, quando e come resta nella traccia (appalto_sal_riaperture).
-- Il corpo è quello di 20290116200000 con il ramo dell'annullo in testa e, alla fatturazione, la chiusura
-- del link di firma rimasto aperto.
create or replace function public.appalto_sal_stato() returns trigger language plpgsql security definer set search_path to '' as $$
declare
  -- Acceso solo da appalto_sal_annulla_accettazione, e solo per questo rendiconto.
  v_motivo text := btrim(coalesce(current_setting('eic.sal_accettazione_motivo', true), ''));
  v_annulla boolean := old.stato = 'approvato' and new.stato = 'inviato' and length(v_motivo) >= 3
    and current_setting('eic.sal_accettazione_id', true) is not distinct from old.id::text;
  v_nome text;
begin
  if v_annulla then
    if old.accettato_come = 'firma_elettronica' or old.firma_richiesta_id is not null then
      raise exception 'Il committente l''ha firmato: l''accettazione non si annulla.' using errcode = '23514';
    end if;
    if old.documento_fiscale_id is not null then
      raise exception 'C''è una fattura collegata: staccala prima di annullare l''accettazione.' using errcode = '23514';
    end if;
    select coalesce(nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), nullif(btrim(p.business_name), ''))
      into v_nome from public.profiles p where p.id = auth.uid();
    insert into public.appalto_sal_riaperture
      (company_id, appalto_sal_id, committente_id, numero, evento, motivo, mandato_il, accettazione, riaperto_da, riaperto_da_nome)
    values (old.company_id, old.id, old.committente_id, old.numero, 'accettazione', v_motivo, old.inviato_at,
      jsonb_build_object('da', old.accettato_da_nome, 'il', old.accettato_il, 'come', old.accettato_come, 'nota', old.accettato_nota,
        'allegato', old.accettato_allegato_path, 'segnato_da', old.approvato_da, 'segnato_il', old.approvato_at),
      auth.uid(), v_nome);
    new.accettato_da_nome := null; new.accettato_il := null; new.accettato_come := null;
    new.accettato_nota := null; new.accettato_allegato_path := null;
    new.approvato_da := null; new.approvato_at := null;
    new.updated_at := now();
    return new;
  end if;
  new.updated_at := now();
  if old.stato <> 'bozza' and (new.totale is distinct from old.totale or new.netto is distinct from old.netto or new.ritenuta is distinct from old.ritenuta) then
    raise exception 'Gli importi si decidono in bozza: dopo l''invio il rendiconto non cambia' using errcode = '42501';
  end if;
  if old.stato in ('approvato', 'fatturato') and (new.accettato_da_nome is distinct from old.accettato_da_nome or new.accettato_il is distinct from old.accettato_il
      or new.accettato_come is distinct from old.accettato_come or new.firma_richiesta_id is distinct from old.firma_richiesta_id) then
    raise exception 'Chi ha accettato il rendiconto non si cambia: e'' la prova dell''accettazione' using errcode = '42501';
  end if;
  if new.stato is distinct from old.stato then
    if old.stato = 'bozza' and new.stato in ('approvato', 'fatturato') then
      raise exception 'Un rendiconto in bozza va prima mandato al committente' using errcode = '42501';
    end if;
    if old.stato = 'fatturato' then
      -- Unica uscita: la fattura e' stata annullata, il rendiconto torna da fatturare.
      if not (new.stato = 'approvato' and new.documento_fiscale_id is null and old.documento_fiscale_id is not null
              and exists (select 1 from public.documenti_fiscali d where d.id = old.documento_fiscale_id and d.stato = 'annullata')) then
        raise exception 'Un rendiconto fatturato non cambia piu'' stato' using errcode = '42501';
      end if;
      return new;
    end if;
    if old.stato = 'approvato' and new.stato in ('bozza', 'inviato') then
      raise exception 'Un rendiconto approvato non torna indietro: e'' la prova di quello che hai fatturato' using errcode = '42501';
    end if;
    if new.stato = 'fatturato' then
      -- Fatturato: un link di firma ancora aperto non porterebbe più a niente.
      update public.signature_requests set status = 'cancelled', updated_at = now()
       where appalto_sal_id = new.id and status in ('pending', 'otp_verified');
    end if;
    if new.stato = 'inviato' and new.inviato_at is null then
      new.inviato_at := now();
    end if;
    if new.stato = 'approvato' then
      if nullif(btrim(coalesce(new.accettato_da_nome, '')), '') is null or new.accettato_il is null or new.accettato_come is null then
        raise exception 'Scrivi chi ha accettato il rendiconto, quando e come' using errcode = '22023';
      end if;
      new.approvato_da := auth.uid();
      new.approvato_at := now();
      -- Accettato: un link di firma ancora aperto non serve piu'.
      update public.signature_requests set status = 'cancelled', updated_at = now()
       where appalto_sal_id = new.id and status in ('pending', 'otp_verified');
    end if;
  end if;
  return new;
end; $$;
revoke all on function public.appalto_sal_stato() from public, anon, authenticated;

create or replace function public.appalto_sal_annulla_accettazione(p_id uuid, p_motivo text) returns void
language plpgsql security invoker set search_path = '' as $$
declare v_stato text;
begin
  if length(btrim(coalesce(p_motivo, ''))) < 3 then
    raise exception 'Scrivi il motivo.' using errcode = '22023';
  end if;
  select s.stato into v_stato from public.appalto_sal s where s.id = p_id for update;
  if not found then
    raise exception 'Non hai il permesso o il rendiconto non c''è più.' using errcode = '42501';
  end if;
  if v_stato <> 'approvato' then
    raise exception 'Si annulla solo l''accettazione di un rendiconto non ancora fatturato.' using errcode = '23514';
  end if;
  perform set_config('eic.sal_accettazione_id', p_id::text, true);
  perform set_config('eic.sal_accettazione_motivo', left(btrim(p_motivo), 500), true);
  update public.appalto_sal set stato = 'inviato' where id = p_id;
  perform set_config('eic.sal_accettazione_id', '', true);
end $$;
revoke all on function public.appalto_sal_annulla_accettazione(uuid, text) from public, anon;
grant execute on function public.appalto_sal_annulla_accettazione(uuid, text) to authenticated;

notify pgrst, 'reload schema';
