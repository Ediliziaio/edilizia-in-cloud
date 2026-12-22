-- «Contratti e condizioni»: campi del contratto, versione fissata, salvataggio sicuro (22/12/2026).
--
-- Dall'audit del 22/12/2026 (docs/audit-contratti-e-condizioni-20261222.md):
--   1. `contratto_valori` sui dieci preventivatori: il contratto dell'azienda ha dei punti che cambiano da
--      appartamento ad appartamento ({{contratto.data_inizio}}, {{contratto.penale}}…). Qui i loro valori.
--      Il preventivo classico li tiene già in quotes.custom_field_values._template_values.
--   2. La versione delle condizioni si fissa quando il documento parte. Prima non lo faceva nessuno: mandato
--      il preventivo, il PDF tornava al testo vecchio del modulo invece che a quello mandato.
--   3. Il salvataggio di un modello è una transazione sola, con la versione attesa: prima erano due scritture
--      (se falliva la seconda l'azienda restava senza predefinito) e tra due persone vinceva l'ultima.
--   4. Chi fa preventivi legge le condizioni che ci stampa, anche senza il permesso sull'archivio: prima il suo
--      PDF usciva con un altro testo.
--
-- Additiva e idempotente. Nessun documento esistente viene riscritto.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- ── 1. I valori dei campi del contratto ──────────────────────────────────────
do $$
declare p text;
begin
  foreach p in array array['bgn','clm','ele','fv','idr','pav','pis','rst','sr','tet'] loop
    execute format('alter table public.%I add column if not exists contratto_valori jsonb', p || '_progetti');
    execute format('comment on column public.%I.contratto_valori is %L', p || '_progetti',
      'Valori dei campi {{contratto.*}} delle condizioni, per questo documento: {"penale": "50", "data_inizio": "2027-01-10"}');
  end loop;
end $$;

-- ── 2. La versione fissata ───────────────────────────────────────────────────
alter table public.condizioni_modelli_versioni add column if not exists ambito text;

-- Il modello che stampa adesso un preventivo di quell'azienda: l'associato, poi il predefinito. Solo se attivo e
-- con del testo: la stessa regola di `condizioniDelPdf`.
create or replace function private.condizioni_origine_attuale(p_company uuid, p_associato uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('modello_id', m.id, 'modello_nome', m.nome, 'versione', m.versione, 'congelate_il', now())
    from public.condizioni_modelli m
   where m.company_id = p_company and m.attivo
     and (m.id = p_associato or (m.ambito = 'preventivo' and m.predefinito))
     and exists (select 1 from jsonb_array_elements(m.clausole) c
                  where btrim(regexp_replace(coalesce(c->>'testo','') || coalesce(c->>'titolo',''), '<[^>]*>|&nbsp;', '', 'g')) <> '')
   order by (m.id = p_associato) desc nulls last
   limit 1;
$$;
revoke all on function private.condizioni_origine_attuale(uuid, uuid) from public, anon, authenticated;

create or replace function private.condizioni_uuid(p text)
returns uuid language sql immutable set search_path = ''
as $$ select case when p ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p::uuid end $$;
revoke all on function private.condizioni_uuid(text) from public, anon, authenticated;

-- Un preventivo che esce dalla bozza prende la versione che sta stampando. TG_ARGV[0]: la tabella del suo modello.
-- Fissata una volta, non torna vuota: il wizard salva il modulo intero, e chi l'ha aperto prima dell'invio
-- riscriverebbe null.
create or replace function public.tg_condizioni_fissa_versione()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_associato uuid;
begin
  if new.condizioni_origine is null and old.condizioni_origine is not null then
    new.condizioni_origine := old.condizioni_origine;
  end if;
  if new.condizioni_origine is null
     and lower(coalesce(old.stato::text, 'bozza')) in ('', 'bozza', 'draft')
     and lower(coalesce(new.stato::text, 'bozza')) not in ('', 'bozza', 'draft')
     and btrim(regexp_replace(coalesce(new.condizioni_testo, ''), '<[^>]*>|&nbsp;', '', 'g')) = '' then
    begin
      if new.modello_snapshot is not null then
        v_associato := private.condizioni_uuid(new.modello_snapshot #>> '{template,condizioni_modello_id}');
      else
        execute format('select condizioni_modello_id from public.%I where company_id = $1', tg_argv[0])
          into v_associato using new.company_id;
      end if;
      new.condizioni_origine := private.condizioni_origine_attuale(new.company_id, v_associato);
    exception when others then
      -- Fissare la versione non deve mai impedire di mandare un preventivo.
      raise warning 'condizioni: versione non fissata su % %: %', tg_table_name, new.id, sqlerrm;
    end;
  end if;
  return new;
end;
$$;
revoke all on function public.tg_condizioni_fissa_versione() from public, anon, authenticated;

do $$
declare p text;
begin
  foreach p in array array['bgn','clm','ele','fv','idr','pav','pis','rst','sr','tet'] loop
    execute format('drop trigger if exists zz_condizioni_fissa_versione on public.%I', p || '_progetti');
    execute format('create trigger zz_condizioni_fissa_versione before update on public.%I for each row
      when (old.stato is distinct from new.stato or old.condizioni_origine is distinct from new.condizioni_origine)
      execute function public.tg_condizioni_fissa_versione(%L)', p || '_progetti', p || '_template_pdf');
  end loop;
end $$;

-- Il preventivo classico, e la riga di firma dei preventivatori (source «modulo:<chiave>:<id>»): lì il progetto
-- resta spesso in bozza anche dopo l'invio, quindi la versione si fissa sul progetto quando parte la firma.
create or replace function public.tg_condizioni_fissa_versione_quote()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_parti text[];
  v_prefisso text;
begin
  if new.condizioni_origine is null and old.condizioni_origine is not null then
    new.condizioni_origine := old.condizioni_origine;
  end if;
  if not (lower(coalesce(old.status::text, 'bozza')) in ('', 'bozza', 'draft')
          and lower(coalesce(new.status::text, 'bozza')) not in ('', 'bozza', 'draft')) then
    return new;
  end if;
  begin
    v_parti := regexp_match(coalesce(new.source, ''), '^modulo:([a-z]+):([0-9a-f-]{36})$');
    if v_parti is not null then
      v_prefisso := case v_parti[1] when 'bagni' then 'bgn' when 'tetti' then 'tet' else v_parti[1] end;
      if v_prefisso in ('bgn','clm','ele','fv','idr','pav','pis','rst','sr','tet') then
        execute format($q$
          update public.%1$I p set condizioni_origine = private.condizioni_origine_attuale(p.company_id,
            case when p.modello_snapshot is not null
              then private.condizioni_uuid(p.modello_snapshot #>> '{template,condizioni_modello_id}')
              else (select t.condizioni_modello_id from public.%2$I t where t.company_id = p.company_id) end)
          where p.id = $1 and p.company_id = $2 and p.condizioni_origine is null
            and btrim(regexp_replace(coalesce(p.condizioni_testo, ''), '<[^>]*>|&nbsp;', '', 'g')) = ''
        $q$, v_prefisso || '_progetti', v_prefisso || '_template_pdf') using v_parti[2]::uuid, new.company_id;
      end if;
    elsif new.condizioni_origine is null
      and btrim(regexp_replace(coalesce(new.condizioni_testo, ''), '<[^>]*>|&nbsp;', '', 'g')) = '' then
      new.condizioni_origine := private.condizioni_origine_attuale(new.company_id,
        (select t.condizioni_modello_id from public.quote_templates t where t.id = new.template_id and t.company_id = new.company_id));
    end if;
  exception when others then
    raise warning 'condizioni: versione non fissata sul preventivo %: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function public.tg_condizioni_fissa_versione_quote() from public, anon, authenticated;
drop trigger if exists zz_condizioni_fissa_versione on public.quotes;
create trigger zz_condizioni_fissa_versione before update on public.quotes for each row
  when (old.status is distinct from new.status or old.condizioni_origine is distinct from new.condizioni_origine)
  execute function public.tg_condizioni_fissa_versione_quote();

-- ── 3. Il salvataggio di un modello ──────────────────────────────────────────
-- Anche spostare un modello su un altro documento è una versione: prima non lasciava traccia.
create or replace function public.tg_condizioni_modello_versione()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (new.clausole is distinct from old.clausole or new.nome is distinct from old.nome
                           or new.ambito is distinct from old.ambito) then
    new.versione := old.versione + 1;
    new.updated_at := now();
    new.updated_by := coalesce((select auth.uid()), new.updated_by);
  end if;
  return new;
end;
$$;
revoke all on function public.tg_condizioni_modello_versione() from public, anon, authenticated;

create or replace function public.tg_condizioni_modello_fotografia()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.condizioni_modelli_versioni (modello_id, versione, nome, clausole, ambito)
  values (new.id, new.versione, new.nome, new.clausole, new.ambito)
  on conflict (modello_id, versione) do update
    set nome = excluded.nome, clausole = excluded.clausole, ambito = excluded.ambito;
  return null;
end;
$$;
revoke all on function public.tg_condizioni_modello_fotografia() from public, anon, authenticated;

-- INVOKER: chi può scrivere lo dicono le regole della tabella (can_manage_condizioni).
create or replace function public.condizioni_salva_modello(
  p_company uuid, p_id uuid, p_nome text, p_ambito text, p_clausole jsonb,
  p_predefinito boolean, p_note text default null, p_versione_attesa integer default null)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  v_attuale record;
  v_esito record;
begin
  if octet_length(p_clausole::text) > 400000 then
    raise exception 'Il testo è troppo lungo per un solo modello: dividilo in due modelli.' using errcode = 'EC413';
  end if;
  if p_id is not null then
    select m.id, m.versione into v_attuale from public.condizioni_modelli m
     where m.id = p_id and m.company_id = p_company for update;
    if not found then
      raise exception 'Questo modello non c''è più, o non hai il permesso di modificarlo.' using errcode = 'EC404';
    end if;
    if p_versione_attesa is not null and v_attuale.versione <> p_versione_attesa then
      raise exception 'Nel frattempo un collega ha salvato la versione %.', v_attuale.versione using errcode = 'EC409';
    end if;
  end if;
  if coalesce(p_predefinito, false) then
    update public.condizioni_modelli set predefinito = false
     where company_id = p_company and ambito = p_ambito and predefinito and id is distinct from p_id;
  end if;
  if p_id is not null then
    update public.condizioni_modelli m
       set nome = btrim(p_nome), ambito = p_ambito, clausole = p_clausole,
           predefinito = coalesce(p_predefinito, false), attivo = true, note = coalesce(p_note, m.note)
     where m.id = p_id
    returning m.id, m.nome, m.versione into v_esito;
  else
    insert into public.condizioni_modelli as m (company_id, nome, ambito, clausole, predefinito, note)
    values (p_company, btrim(p_nome), p_ambito, p_clausole, coalesce(p_predefinito, false), p_note)
    returning m.id, m.nome, m.versione into v_esito;
  end if;
  if v_esito.id is null then
    raise exception 'Non hai il permesso di modificare i modelli.' using errcode = '42501';
  end if;
  return jsonb_build_object('id', v_esito.id, 'nome', v_esito.nome, 'versione', v_esito.versione);
end;
$$;
revoke all on function public.condizioni_salva_modello(uuid, uuid, text, text, jsonb, boolean, text, integer) from public, anon;
grant execute on function public.condizioni_salva_modello(uuid, uuid, text, text, jsonb, boolean, text, integer) to authenticated;

-- ── 4. Le condizioni che stampa chi fa preventivi ────────────────────────────
-- Solo l'ambito «preventivo»: sono testi che vanno comunque al cliente. Gli altri ambiti (subappalti, contratti di
-- lavoro) restano di chi vede l'archivio.
create or replace function public.condizioni_per_preventivo(p_company uuid, p_modello uuid default null, p_versione integer default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare v_utente uuid := (select auth.uid());
begin
  if not coalesce(public.has_permission_for_company(v_utente, 'can_view_condizioni', p_company)
          or public.has_permission_for_company(v_utente, 'can_view_preventivi', p_company), false) then
    raise exception 'Non hai il permesso di vedere le condizioni di questa azienda.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'modelli', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'nome', m.nome, 'ambito', m.ambito,
        'predefinito', m.predefinito, 'attivo', m.attivo, 'versione', m.versione, 'clausole', m.clausole) order by m.nome)
      from public.condizioni_modelli m where m.company_id = p_company and m.ambito = 'preventivo' and m.attivo), '[]'::jsonb),
    'fissata', (select jsonb_build_object('modello_id', v.modello_id, 'versione', v.versione, 'nome', v.nome, 'clausole', v.clausole)
      from public.condizioni_modelli_versioni v join public.condizioni_modelli m on m.id = v.modello_id
      where m.company_id = p_company and v.modello_id = p_modello and v.versione = p_versione
        and coalesce(v.ambito, m.ambito) = 'preventivo'));
end;
$$;
revoke all on function public.condizioni_per_preventivo(uuid, uuid, integer) from public, anon;
grant execute on function public.condizioni_per_preventivo(uuid, uuid, integer) to authenticated;

-- Ordini, manutenzioni e contratti di lavoro: i modelli di quel documento li legge chi quel documento lo fa.
-- I modelli di lavoro sono testi senza nomi, ma restano a chi modifica il personale (o vede l'archivio).
create or replace function public.condizioni_per_documento(p_company uuid, p_ambito text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_utente uuid := (select auth.uid());
  v_permesso text := case p_ambito when 'acquisto' then 'can_view_orders' when 'manutenzione' then 'can_view_tickets'
    when 'lavoro' then 'can_edit_persone' end;
begin
  if v_permesso is null or not coalesce(public.has_permission_for_company(v_utente, 'can_view_condizioni', p_company)
          or public.has_permission_for_company(v_utente, v_permesso, p_company), false) then
    raise exception 'Non hai il permesso di vedere le condizioni di questo documento.' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'nome', m.nome, 'ambito', m.ambito,
      'predefinito', m.predefinito, 'attivo', m.attivo, 'versione', m.versione, 'clausole', m.clausole) order by m.predefinito desc, m.nome)
    from public.condizioni_modelli m where m.company_id = p_company and m.ambito = p_ambito and m.attivo), '[]'::jsonb);
end;
$$;
revoke all on function public.condizioni_per_documento(uuid, text) from public, anon;
grant execute on function public.condizioni_per_documento(uuid, text) to authenticated;

-- ── 5. Dove è usato un modello ───────────────────────────────────────────────
create or replace function public.condizioni_usi(p_company uuid)
returns table (modello_id uuid, dove text, documenti bigint)
language plpgsql stable security definer set search_path = ''
as $$
declare p text;
begin
  if not coalesce(public.has_permission_for_company((select auth.uid()), 'can_view_condizioni', p_company), false) then
    raise exception 'Non hai il permesso di vedere le condizioni di questa azienda.' using errcode = '42501';
  end if;
  foreach p in array array['bgn','clm','ele','fv','idr','pav','pis','rst','sr','tet'] loop
    -- `documenti` null: è associato al modello di quel preventivatore; altrimenti quanti documenti ci sono fissati.
    return query execute format(
      'select t.condizioni_modello_id, %L::text, null::bigint from public.%I t where t.company_id = $1 and t.condizioni_modello_id is not null',
      p, p || '_template_pdf') using p_company;
    return query execute format(
      'select private.condizioni_uuid(x.condizioni_origine->>''modello_id''), %L::text, count(*) from public.%I x
        where x.company_id = $1 and x.condizioni_origine is not null group by 1',
      p, p || '_progetti') using p_company;
  end loop;
  return query select t.condizioni_modello_id, 'quotes'::text, null::bigint from public.quote_templates t
    where t.company_id = p_company and t.condizioni_modello_id is not null group by 1;
  return query select private.condizioni_uuid(q.condizioni_origine->>'modello_id'), 'quotes'::text, count(*) from public.quotes q
    where q.company_id = p_company and q.condizioni_origine is not null group by 1;
  return query select private.condizioni_uuid(c.condizioni_origine->>'modello_id'), 'contratti'::text, count(*) from public.contratti_documents c
    where c.company_id = p_company and c.condizioni_origine is not null group by 1;
end;
$$;
revoke all on function public.condizioni_usi(uuid) from public, anon;
grant execute on function public.condizioni_usi(uuid) to authenticated;
