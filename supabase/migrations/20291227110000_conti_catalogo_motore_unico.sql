-- Piano dei conti: un solo motore per aggiungere conti dal catalogo (Lotto 2 di docs/piano-correzione-paghe.md).
--
-- Prima c'erano due copie dello stesso codice: paghe_crea_conti_standard (cinque conti scritti a mano)
-- e contabilita_integra_costi (il catalogo). Avevano tre vicoli ciechi:
--   - un conto equivalente con un nome appena diverso («Compenso amministratore» invece di «Compensi
--     amministratori») non veniva riconosciuto, oppure con lo stesso nome fermava tutto («Conto
--     equivalente già presente»);
--   - un conto equivalente DISATTIVATO contava come presente: non si poteva né crearlo né usarlo;
--   - un codice occupato da un altro conto fermava la creazione senza proporre alternative.
-- Ora: l'equivalente attivo si usa, quello disattivato si riattiva su richiesta, il codice occupato
-- lascia il posto al primo codice libero del mastro (su richiesta). Le due funzioni restano, con le
-- stesse firme, come involucri. Solo definizioni: nessuna riga di dati modificata.

-- Nome normalizzato: minuscole, senza accenti né punteggiatura, «v/» = «verso», senza articoli e
-- preposizioni, singolare = plurale (si toglie la vocale finale alle parole lunghe), «CdA» =
-- amministratori. Stessa regola in src/lib/contabilita/nomeConto.ts (il test le confronta).
create or replace function private.conto_nome_normale(t text)
returns text language sql immutable parallel safe set search_path = '' as $$
  select coalesce(string_agg(
           case when w = 'cda' then 'amministrator'
                when length(w) > 4 and w ~ '[aeiou]$' then left(w, -1)
                else w end, ' ' order by n), '')
    from regexp_split_to_table(
           regexp_replace(
             replace(replace(translate(lower(coalesce(t, '')), 'àáèéìíòóùú', 'aaeeiioouu'), 'v/', ' verso '), 'c/', ' conto '),
             '[^a-z0-9]+', ' ', 'g'),
           ' ') with ordinality x(w, n)
   where w <> '' and w not in ('di','del','dei','della','delle','degli','dello','da','e','ed','per','a','al','ai',
     'alla','alle','in','su','verso','v','il','lo','la','i','gli','le','un','una');
$$;
revoke all on function private.conto_nome_normale(text) from public, anon, authenticated;

-- Le voci del catalogo che si possono aggiungere da qui: i costi, il debito Cassa Edile e gli
-- arrotondamenti attivi (le stesse di prima).
create or replace function private.catalogo_aggiungibile()
returns table(codice text, nome text, natura text, sezione text, voce text, mastro text)
language sql stable set search_path = '' as $$
  select codice, descrizione, natura, sezione, voce, mastro
    from public.contabilita_catalogo_standard()
   where mastro is not null and (natura = 'costo' or codice in ('13.21', '20.06'));
$$;
revoke all on function private.catalogo_aggiungibile() from public, anon, authenticated;

drop function if exists private.conto_codice_libero(uuid, text);
-- p_presi: codici già proposti ad altre voci nello stesso elenco, da non riproporre.
create or replace function private.conto_codice_libero(p_company uuid, p_codice text, p_presi text[] default '{}')
returns text language sql stable set search_path = '' as $$
  -- Come codiceNuovoConto nel browser: dopo 30.99 viene 30.100. Il mastro 30 del catalogo è pieno.
  select x.m || '.' || case when i < 100 then lpad(i::text, 2, '0') else i::text end
    from (select split_part(p_codice, '.', 1) m, split_part(p_codice, '.', 2)::int s) x,
         generate_series(1, 9999) i
   where i > x.s
     and x.m || '.' || case when i < 100 then lpad(i::text, 2, '0') else i::text end <> all(p_presi)
     and not exists (select from public.contabilita_conti c where c.company_id = p_company
                      and c.codice = x.m || '.' || case when i < 100 then lpad(i::text, 2, '0') else i::text end)
     and not exists (select from public.contabilita_catalogo_standard() k
                      where k.codice = x.m || '.' || case when i < 100 then lpad(i::text, 2, '0') else i::text end)
   order by i limit 1;
$$;
revoke all on function private.conto_codice_libero(uuid, text, text[]) from public, anon, authenticated;

-- Che cosa succederebbe aggiungendo ogni voce del catalogo. Sola lettura.
--   stato: in_piano | equivalente | disattivato | codice_occupato | mastro | aggiungibile
create or replace function public.contabilita_catalogo_stato(p_company uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r record; c record; d record; o record; padre boolean; esito jsonb := '[]'; stato text; extra jsonb; libero text; presi text[] := '{}';
begin
  if auth.uid() is null or public.utente_bloccato() is not false or public.contabilita_puo_leggere(p_company) is not true then
    raise exception 'Accesso negato' using errcode = '42501';
  end if;
  for r in select * from private.catalogo_aggiungibile() order by codice loop
    extra := '{}';
    padre := exists(select from public.contabilita_conti where company_id = p_company and attivo and not movimentabile
                     and codice = r.mastro and natura = r.natura and sezione_cee = r.sezione);
    select id, codice, descrizione into c from public.contabilita_conti
     where company_id = p_company and attivo and movimentabile and natura = r.natura
       and (codice_standard = r.codice or private.conto_nome_normale(descrizione) = private.conto_nome_normale(r.nome))
     order by (coalesce(codice_standard, codice) = r.codice) desc, codice limit 1;
    select id, codice, descrizione into d from public.contabilita_conti
     where company_id = p_company and not attivo and natura = r.natura
       and (codice_standard = r.codice or private.conto_nome_normale(descrizione) = private.conto_nome_normale(r.nome))
     order by codice limit 1;
    select id, descrizione into o from public.contabilita_conti where company_id = p_company and codice = r.codice limit 1;
    if c.id is not null then
      stato := case when coalesce(c.codice, '') = r.codice then 'in_piano' else 'equivalente' end;
      extra := jsonb_build_object('conto', c.id, 'codice_conto', c.codice, 'descrizione_conto', c.descrizione);
    elsif d.id is not null then
      stato := 'disattivato';
      extra := jsonb_build_object('conto', d.id, 'codice_conto', d.codice, 'descrizione_conto', d.descrizione);
    elsif not padre then
      stato := 'mastro';
    elsif o.id is not null then
      stato := 'codice_occupato';
      libero := private.conto_codice_libero(p_company, r.codice, presi);
      if libero is not null then presi := presi || libero; end if;
      extra := jsonb_build_object('descrizione_conto', o.descrizione, 'codice_libero', libero);
    else
      stato := 'aggiungibile';
    end if;
    esito := esito || jsonb_build_array(jsonb_build_object('codice', r.codice, 'descrizione', r.nome, 'natura', r.natura,
      'sezione', r.sezione, 'voce', r.voce, 'mastro', r.mastro, 'stato', stato) || extra);
    c := null; d := null; o := null;
  end loop;
  return esito;
end $$;
revoke all on function public.contabilita_catalogo_stato(uuid) from public, anon;
grant execute on function public.contabilita_catalogo_stato(uuid) to authenticated;

-- Il motore. p_scelte: {"30.15":"riattiva"} riattiva l'equivalente disattivato;
-- {"30.15":"30.61"} crea la voce con un altro codice quando il suo è occupato.
-- Restituisce {codice del catalogo: id del conto da usare}.
create or replace function public.contabilita_conti_da_catalogo(p_company uuid, p_codici text[], p_scelte jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; padre uuid; conto uuid; dis record; occ record; alt text; scelta text; esito jsonb := '{}';
begin
  if auth.uid() is null or public.utente_bloccato() is not false
    or public.e_amministratore_di(p_company) is not true
    or public.contabilita_puo_scrivere(p_company) is not true then
    raise exception 'Accesso negato' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_codici), 0) not between 1 and 150
    or cardinality(p_codici) <> (select count(distinct x) from unnest(p_codici) x)
    or jsonb_typeof(coalesce(p_scelte, '{}')) <> 'object'
    then raise exception 'Selezione dei conti non valida'; end if;
  perform pg_advisory_xact_lock(hashtextextended('paghe-conti:' || p_company::text, 0));
  for r in select * from private.catalogo_aggiungibile() where codice = any(p_codici) order by codice loop
    conto := null; dis := null; occ := null;
    scelta := p_scelte ->> r.codice;
    select id into padre from public.contabilita_conti
     where company_id = p_company and attivo and not movimentabile
       and codice = r.mastro and natura = r.natura and sezione_cee = r.sezione for share;
    if padre is null then raise exception 'Mastro % mancante o incompatibile per %', r.mastro, r.codice; end if;
    -- 1. Il conto c'è già, con questo codice o con un nome equivalente: si usa quello.
    select id into conto from public.contabilita_conti
     where company_id = p_company and attivo and movimentabile and natura = r.natura
       and (codice_standard = r.codice or private.conto_nome_normale(descrizione) = private.conto_nome_normale(r.nome))
     order by (coalesce(codice_standard, codice) = r.codice) desc, codice limit 1 for share;
    if conto is null then
      -- 2. C'è, ma disattivato: si riattiva solo se richiesto.
      select id, codice, descrizione into dis from public.contabilita_conti
       where company_id = p_company and not attivo and natura = r.natura
         and (codice_standard = r.codice or private.conto_nome_normale(descrizione) = private.conto_nome_normale(r.nome))
       order by codice limit 1 for update;
      if dis.id is not null then
        if scelta is distinct from 'riattiva' then
          raise exception 'Il conto % «%» è disattivato: riattivalo dal Catalogo costi del piano dei conti', dis.codice, dis.descrizione;
        end if;
        update public.contabilita_conti set attivo = true where id = dis.id;
        conto := dis.id;
      end if;
    end if;
    if conto is null then
      -- 3. Il codice è di un altro conto: serve un codice libero dello stesso mastro.
      select id, descrizione into occ from public.contabilita_conti where company_id = p_company and codice = r.codice limit 1;
      alt := r.codice;
      if occ.id is not null then
        if scelta is null or scelta !~ '^[0-9]{2}\.[0-9]{2,4}$' or split_part(scelta, '.', 1) <> r.mastro then
          raise exception 'Codice % già usato da «%». Codice libero proposto: % (Catalogo costi del piano dei conti)', r.codice, occ.descrizione,
            coalesce(private.conto_codice_libero(p_company, r.codice), 'nessuno');
        end if;
        if exists(select from public.contabilita_conti where company_id = p_company and codice = scelta)
          or exists(select from public.contabilita_catalogo_standard() k where k.codice = scelta) then
          raise exception 'Il codice % non è libero', scelta;
        end if;
        alt := scelta;
      end if;
      conto := public.contabilita_crea_conto(p_company, alt, r.nome, r.natura, r.sezione, r.voce, padre);
      -- Il ruolo resta quello del catalogo anche con un altro codice.
      if alt <> r.codice then update public.contabilita_conti set codice_standard = r.codice where id = conto; end if;
    end if;
    esito := esito || jsonb_build_object(r.codice, conto);
  end loop;
  if (select count(*) from jsonb_object_keys(esito)) <> cardinality(p_codici)
    then raise exception 'Conto fuori modello'; end if;
  return esito;
end $$;
revoke all on function public.contabilita_conti_da_catalogo(uuid, text[], jsonb) from public, anon;
grant execute on function public.contabilita_conti_da_catalogo(uuid, text[], jsonb) to authenticated;

-- Gli involucri, con le firme di prima.
create or replace function public.contabilita_integra_costi(p_company uuid, p_codici text[])
returns jsonb language sql security definer set search_path = '' as $$
  select public.contabilita_conti_da_catalogo(p_company, p_codici, '{}');
$$;

create or replace function public.paghe_crea_conti_standard(p_company uuid, p_codici text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(cardinality(p_codici), 0) not between 1 and 5
    or exists(select from unnest(p_codici) x where x not in ('30.15','30.14','13.21','20.06','30.41'))
    then raise exception 'Selezione dei conti non valida'; end if;
  return public.contabilita_conti_da_catalogo(p_company, p_codici, '{}');
end $$;
