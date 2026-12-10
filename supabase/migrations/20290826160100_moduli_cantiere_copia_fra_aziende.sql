-- Copiare il modulo di cantiere di un'azienda su un'altra, dall'area superadmin (08/12/2026, lotto 7).
-- Serve all'affiancamento: una nuova impresa parte dal modulo di una che lavora già nello stesso mestiere.
--
-- Tre regole:
--  • solo superadmin con «can_manage_companies», e solo sulle aziende che gli sono consentite
--    (admin_azienda_consentita, come le altre admin_*);
--  • niente sovrascrittura in silenzio: se l'azienda di destinazione ha già un modulo che questa copia
--    toccherebbe, la funzione si ferma con 23505 e dice quale. La pagina chiede, e si richiama con
--    p_sovrascrivi => true;
--  • traccia in admin_audit_log: chi, quando, da dove a dove.
--
-- Additiva: non tocca moduli_cantiere_salva né le assegnazioni. Non nomina la colonna `predefinito`
-- (che arriva dal lotto 1, su un altro ramo): se c'è, il modulo copiato diventa predefinito solo quando
-- l'azienda non ne ha ancora uno per quel tipo. Idempotente.

create or replace function public.modulo_cantiere_copia(
  p_sorgente uuid, p_a_company uuid, p_sovrascrivi boolean default false)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_da uuid; v_tipo text; v_nome text; v_schema jsonb;
  v_nome_da text; v_nome_a text;
  v_esistente uuid; v_esistente_nome text; v_quanti integer;
  v_id uuid; v_sovrascritto boolean := false;
begin
  if not public.admin_ha_uno_di(array['can_manage_companies']) then
    raise exception 'Permesso negato: la copia dei moduli è del superadmin' using errcode = '42501';
  end if;
  select m.company_id, m.tipo, m.nome, m.schema into v_da, v_tipo, v_nome, v_schema
    from public.moduli_cantiere m where m.id = p_sorgente and m.deleted_at is null;
  if v_da is null then raise exception 'Modulo di partenza non trovato.' using errcode = 'P0002'; end if;
  if v_da = p_a_company then raise exception 'È già il modulo di questa azienda.' using errcode = '22023'; end if;
  if not public.admin_azienda_consentita(v_da) or not public.admin_azienda_consentita(p_a_company) then
    raise exception 'Permesso negato su una delle due aziende' using errcode = '42501';
  end if;
  select name into v_nome_da from public.companies where id = v_da;
  select name into v_nome_a from public.companies where id = p_a_company and deleted_at is null;
  if v_nome_a is null then raise exception 'Azienda di destinazione non trovata.' using errcode = 'P0002'; end if;

  -- Che cosa verrebbe toccato: il modulo con lo stesso nome; per il rapportino, anche quello già
  -- presente quando ce n'è uno solo (il mondo «un modulo per azienda»).
  select m.id, m.nome into v_esistente, v_esistente_nome
    from public.moduli_cantiere m
   where m.company_id = p_a_company and m.tipo = v_tipo and m.deleted_at is null
     and lower(btrim(m.nome)) = lower(btrim(v_nome))
   limit 1;
  if v_esistente is null and v_tipo = 'rapportino' then
    select count(*) into v_quanti from public.moduli_cantiere m
     where m.company_id = p_a_company and m.tipo = 'rapportino' and m.deleted_at is null;
    if v_quanti = 1 then
      select m.id, m.nome into v_esistente, v_esistente_nome from public.moduli_cantiere m
       where m.company_id = p_a_company and m.tipo = 'rapportino' and m.deleted_at is null;
    end if;
  end if;

  if v_esistente is not null and not coalesce(p_sovrascrivi, false) then
    raise exception '%', format('«%s» ha già il modulo «%s»: confermi di sostituirlo?', v_nome_a, v_esistente_nome)
      using errcode = '23505';
  end if;

  if v_esistente is not null then
    update public.moduli_cantiere
       set nome = btrim(v_nome), schema = v_schema, aggiornato_il = now(), aggiornato_da = auth.uid()
     where id = v_esistente;
    v_id := v_esistente;
    v_sovrascritto := true;
  else
    insert into public.moduli_cantiere (company_id, tipo, nome, schema, attivo, aggiornato_da)
    values (p_a_company, v_tipo, btrim(v_nome), v_schema, true, auth.uid())
    returning id into v_id;
    if exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'moduli_cantiere' and column_name = 'predefinito') then
      execute 'update public.moduli_cantiere set predefinito = true where id = $1 and not exists ('
           || ' select 1 from public.moduli_cantiere x where x.company_id = $2 and x.tipo = $3'
           || ' and x.predefinito and x.deleted_at is null and x.id <> $1)'
        using v_id, p_a_company, v_tipo;
    end if;
  end if;

  insert into public.admin_audit_log (user_id, action, target_type, target_id, details)
  values (auth.uid(), 'modulo_cantiere_copia', 'moduli_cantiere', v_id::text,
          jsonb_build_object('da_azienda', v_nome_da, 'da_company_id', v_da, 'a_azienda', v_nome_a,
                             'a_company_id', p_a_company, 'tipo', v_tipo, 'nome', btrim(v_nome),
                             'sovrascritto', v_sovrascritto, 'campi', jsonb_array_length(coalesce(v_schema->'campi', '[]'::jsonb))));
  return jsonb_build_object('ok', true, 'id', v_id, 'tipo', v_tipo, 'nome', btrim(v_nome),
                            'sovrascritto', v_sovrascritto, 'da', v_nome_da, 'a', v_nome_a);
end $$;
revoke all on function public.modulo_cantiere_copia(uuid, uuid, boolean) from public, anon;
grant execute on function public.modulo_cantiere_copia(uuid, uuid, boolean) to authenticated;

-- I moduli esistenti sulla piattaforma, per scegliere da dove copiare. Solo superadmin: elenca aziende.
create or replace function public.admin_moduli_cantiere_elenco()
returns jsonb language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.admin_ha_uno_di(array['can_manage_companies']) then
    raise exception 'Permesso negato' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', m.id, 'company_id', m.company_id, 'azienda', c.name, 'settore', c.sector::text,
             'tipo', m.tipo, 'nome', m.nome, 'attivo', m.attivo,
             'campi', jsonb_array_length(coalesce(m.schema->'campi', '[]'::jsonb)),
             'aggiornato_il', m.aggiornato_il) order by c.name, m.tipo, m.nome), '[]'::jsonb)
      from public.moduli_cantiere m
      join public.companies c on c.id = m.company_id and c.deleted_at is null
     where m.deleted_at is null and public.admin_azienda_consentita(m.company_id));
end $$;
revoke all on function public.admin_moduli_cantiere_elenco() from public, anon;
grant execute on function public.admin_moduli_cantiere_elenco() to authenticated;
