-- Bolla eliminata: l'uscita (o il prelievo dal cantiere) torna senza bolla
-- ───────────────────────────────────────────────────────────────────────
-- Il difetto. Eliminata la bolla, l'uscita restava «Bolla creata» e puntava a un documento nel cestino:
-- «Crea bolla» restituiva quello, e la merce restava senza documento. Lo stesso per i prelievi.
--
-- La regola. Il legame segue il documento, da qualunque strada venga eliminato o ripristinato:
--   · eliminato → l'uscita torna «registrata» e ricorda la bolla in `documenti_precedenti`;
--   · ripristinato → si ricollega, oppure il ripristino si ferma se l'uscita è stata annullata o ha già
--     un'altra bolla attiva.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

alter table public.warehouse_uscite add column if not exists documenti_precedenti uuid[] not null default '{}';
alter table public.prelievi_campo add column if not exists documenti_precedenti uuid[] not null default '{}';
create index if not exists idx_warehouse_uscite_documento on public.warehouse_uscite(documento_id) where documento_id is not null;
create index if not exists idx_prelievi_campo_documento on public.prelievi_campo(documento_id) where documento_id is not null;

create or replace function private.bolla_segue_uscita() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  u public.warehouse_uscite; p public.prelievi_campo; v_altra text;
begin
  if tg_op = 'DELETE' or new.deleted_at is not null or new.stato = 'annullata' then
    with libere as (
      update public.warehouse_uscite set documento_id = null, stato = case when stato = 'ddt_creato' then 'registrata' else stato end,
             documenti_precedenti = array_append(array_remove(documenti_precedenti, old.id), old.id), updated_at = now()
       where documento_id = old.id returning id
    )
    update public.warehouse_movements m set notes = regexp_replace(m.notes, ' · DDT .*$', '')
      from libere where m.uscita_id = libere.id and m.notes ~ ' · DDT ';
    update public.prelievi_campo set documento_id = null, documento_numero = null,
           documenti_precedenti = array_append(array_remove(documenti_precedenti, old.id), old.id)
     where documento_id = old.id;
    if tg_op = 'DELETE' then return old; end if;
    return null;
  end if;

  for u in select * from public.warehouse_uscite where company_id = new.company_id and new.id = any(documenti_precedenti) order by id for update loop
    if u.stato = 'annullata' then
      raise exception 'La bolla % non si può ripristinare: l’uscita % è stata annullata e la merce è rientrata.', new.numero, u.numero using errcode = '22023';
    end if;
    select d.numero into v_altra from public.documenti_fiscali d
     where d.id = u.documento_id and d.id <> new.id and d.deleted_at is null and d.stato is distinct from 'annullata';
    if found then
      raise exception 'La bolla % non si può ripristinare: l’uscita % ha già la bolla %.', new.numero, u.numero, v_altra using errcode = '22023';
    end if;
    update public.warehouse_uscite set documento_id = new.id, stato = 'ddt_creato',
           documenti_precedenti = array_remove(documenti_precedenti, new.id), updated_at = now() where id = u.id;
    update public.warehouse_movements set notes = regexp_replace(coalesce(notes, 'Uscita ' || u.numero), ' · DDT .*$', '') || ' · DDT ' || new.numero
     where uscita_id = u.id and movement_type = 'scarico';
  end loop;
  for p in select * from public.prelievi_campo where company_id = new.company_id and new.id = any(documenti_precedenti) order by id for update loop
    select d.numero into v_altra from public.documenti_fiscali d
     where d.id = p.documento_id and d.id <> new.id and d.deleted_at is null and d.stato is distinct from 'annullata';
    if found then
      raise exception 'La bolla % non si può ripristinare: il prelievo ha già la bolla %.', new.numero, v_altra using errcode = '22023';
    end if;
    update public.prelievi_campo set documento_id = new.id, documento_numero = new.numero,
           documenti_precedenti = array_remove(documenti_precedenti, new.id) where id = p.id;
  end loop;
  return null;
end $$;
revoke all on function private.bolla_segue_uscita() from public, anon, authenticated;

drop trigger if exists zz_bolla_segue_uscita on public.documenti_fiscali;
create trigger zz_bolla_segue_uscita after update of stato, deleted_at on public.documenti_fiscali for each row
  when (new.tipo = 'ddt' and (old.deleted_at is null and old.stato is distinct from 'annullata')
        is distinct from (new.deleted_at is null and new.stato is distinct from 'annullata'))
  execute function private.bolla_segue_uscita();
drop trigger if exists zz_bolla_cancellata_libera_uscita on public.documenti_fiscali;
create trigger zz_bolla_cancellata_libera_uscita before delete on public.documenti_fiscali for each row
  when (old.tipo = 'ddt') execute function private.bolla_segue_uscita();

-- In produzione il corpo vero sta in due copie dietro l'involucro commerciale (commercial_raw_rpc_<oid>
-- e commercial_rls_rpc_<oid>): si correggono tutte e due. Si cambiano solo i pezzi indicati; se uno non
-- c'è esattamente una volta ci si ferma. Il segno, scritto dentro il corpo, permette di rilanciare.
create or replace function pg_temp.correggi(p_api text, p_argomenti text, p_segno text, p_pezzi text[][])
returns void language plpgsql as $correggi$
declare
  pubblica regprocedure := to_regprocedure(p_api || p_argomenti);
  suffisso text; firme regprocedure[]; firma regprocedure;
  vecchio text; nuovo text; lettore text; registrato text; i integer;
begin
  if pubblica is null then raise exception 'Funzione assente: %', p_api; end if;
  select substring(prosrc from 'commercial_(?:rls|raw|guard)_rpc_([0-9]+)') into suffisso from pg_proc where oid = pubblica;
  firme := case when suffisso is null then array[pubblica] else array[
    ('private.commercial_raw_rpc_' || suffisso || p_argomenti)::regprocedure,
    ('private.commercial_rls_rpc_' || suffisso || p_argomenti)::regprocedure] end;

  foreach firma in array firme loop
    select prosrc into strict vecchio from pg_proc where oid = firma;
    if position(p_segno in vecchio) > 0 then continue; end if;
    nuovo := vecchio;
    for i in 1 .. array_length(p_pezzi, 1) loop
      if length(nuovo) - length(replace(nuovo, p_pezzi[i][1], '')) <> length(p_pezzi[i][1]) then
        raise exception 'Versione inattesa di %: il punto % non c''è una volta sola', firma, i;
      end if;
      nuovo := replace(nuovo, p_pezzi[i][1], p_pezzi[i][2]);
    end loop;
    if position(p_segno in nuovo) = 0 then raise exception 'Manca il segno % in %', p_segno, firma; end if;
    execute replace(pg_get_functiondef(firma), vecchio, nuovo);
    if (select prosrc from pg_proc where oid = firma) is distinct from nuovo then
      raise exception 'Corpo non aggiornato per %', firma;
    end if;
    -- Chi legge gli importi delle commesse è registrato con l'impronta del corpo: si aggiorna solo
    -- se quella di prima è quella verificata. Qui non si legge nessun importo in più.
    if to_regclass('private.commessa_importi_lettori_verificati') is not null then
      select v.funzione, v.body_md5 into lettore, registrato
        from private.commessa_importi_lettori_verificati v
        join pg_proc p on p.oid = firma
        join pg_namespace n on n.oid = p.pronamespace
       where v.funzione = n.nspname || '.' || p.proname and v.body_md5 is not null;
      if found then
        if registrato <> md5(vecchio) then raise exception 'Il lettore % ha altre modifiche da verificare', lettore; end if;
        update private.commessa_importi_lettori_verificati
           set body_md5 = md5(nuovo), verificato_il = current_date,
               motivo = motivo || ' · ' || p_segno || ': nessuna nuova lettura di importi.'
         where funzione = lettore;
      end if;
    end if;
  end loop;

  -- Il testo da cui il controllo commerciale ricostruirebbe la funzione prende il corpo corretto.
  if suffisso is not null and to_regclass('private.commercial_rpc_versions') is not null then
    select prosrc into strict nuovo from pg_proc where oid = firme[1];
    update private.commercial_rpc_versions v
       set original_definition = left(v.original_definition, strpos(v.original_definition, 'AS $function$') + 12)
           || nuovo || E'$function$\n'
     where v.signature = replace(p_api, 'public.', '') || p_argomenti
       and strpos(v.original_definition, 'AS $function$') > 0;
  end if;
end $correggi$;

select pg_temp.correggi('public.create_ddt_from_uscita', '(uuid,jsonb)', '/* bolla_attiva */', array[
  [$a$  IF v_u.documento_id IS NOT NULL THEN$a$, $a$  IF v_u.stato = 'annullata' THEN
    RAISE EXCEPTION 'L’uscita % è annullata: non serve una bolla.', v_u.numero USING ERRCODE = '22023';
  END IF;
  IF /* bolla_attiva */ EXISTS (SELECT 1 FROM public.documenti_fiscali d WHERE d.id = v_u.documento_id
       AND d.deleted_at IS NULL AND d.stato IS DISTINCT FROM 'annullata') THEN$a$],
  [$a$UPDATE public.warehouse_uscite SET documento_id = v_documento_id, stato = 'ddt_creato', updated_at = now()$a$,
   $a$UPDATE public.warehouse_uscite SET documento_id = v_documento_id, stato = 'ddt_creato', updated_at = now(),
         documenti_precedenti = CASE WHEN v_u.documento_id IS NULL THEN documenti_precedenti
           ELSE array_append(array_remove(documenti_precedenti, v_u.documento_id), v_u.documento_id) END$a$],
  -- La nota del movimento porta anche la matricola: si aggiunge la bolla, non si riscrive.
  [$a$SET notes = 'Uscita ' || v_u.numero || ' · DDT ' || v_numero_ddt WHERE uscita_id = p_uscita_id;$a$,
   $a$SET notes = regexp_replace(COALESCE(notes, 'Uscita ' || v_u.numero), ' · DDT .*$', '') || ' · DDT ' || v_numero_ddt
   WHERE uscita_id = p_uscita_id AND movement_type = 'scarico';$a$]]);

select pg_temp.correggi('public.prelievo_campo_genera_ddt', '(uuid)', '/* bolla_attiva */', array[
  [$a$where id = p_prelievo_id and company_id = v_company;$a$, $a$where id = p_prelievo_id and company_id = v_company for update;$a$],
  [$a$if v_p.documento_id is not null then$a$, $a$if /* bolla_attiva */ exists (select 1 from public.documenti_fiscali d where d.id = v_p.documento_id
       and d.deleted_at is null and d.stato is distinct from 'annullata') then$a$],
  [$a$set documento_id = v_doc, documento_numero = v_numero where$a$, $a$set documento_id = v_doc, documento_numero = v_numero,
         documenti_precedenti = case when documento_id is null then documenti_precedenti
           else array_append(array_remove(documenti_precedenti, documento_id), documento_id) end where$a$]]);

-- Le uscite e i prelievi rimasti attaccati a una bolla già eliminata si liberano adesso.
update public.warehouse_uscite u set documento_id = null, stato = case when u.stato = 'ddt_creato' then 'registrata' else u.stato end,
       documenti_precedenti = array_append(array_remove(u.documenti_precedenti, u.documento_id), u.documento_id), updated_at = now()
 where u.documento_id is not null and not exists (select 1 from public.documenti_fiscali d
   where d.id = u.documento_id and d.deleted_at is null and d.stato is distinct from 'annullata');
update public.prelievi_campo p set documento_id = null, documento_numero = null,
       documenti_precedenti = array_append(array_remove(p.documenti_precedenti, p.documento_id), p.documento_id)
 where p.documento_id is not null and not exists (select 1 from public.documenti_fiscali d
   where d.id = p.documento_id and d.deleted_at is null and d.stato is distinct from 'annullata');
