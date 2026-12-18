-- Il listino lavorazioni dei moduli diventa lo specchio di «Manodopera e servizi».
--
-- Il 18/12/2026, dopo la prima versione (20291221163742, voci portate e poi seguite), il
-- titolare: «non ha senso quella pagina delle ristrutturazioni: c'è soltanto Manodopera e
-- servizi, ci sono tutte le cose, e dentro la divido per i moduli». Le pagine
-- /azienda/<modulo>/listino spariscono; i preventivatori però cercano ancora le voci in
-- <modulo>_listino_voci. Quindi quelle tabelle si riempiono da sole:
--
-- * una voce di «Manodopera e servizi» con l'area di un modulo (Ristrutturazione, Bagni,
--   Tetti, Climatizzazione, Elettrico, Termoidraulico, Pavimenti, Piscine) — creata, o
--   spostata in quell'area — riceve la marcatura `_listino_modulo` e compare nel listino
--   del modulo, nel suo capitolo (creato se manca; «Altre lavorazioni» se non indicato);
-- * cambia area → la voce passa al listino del nuovo modulo; area non di modulo → esce;
-- * archiviata o cancellata → esce dal listino del modulo. I preventivi già fatti non
--   cambiano: il computo copia la voce quando la sceglie.
--
-- Le voci già esistenti con l'area di un modulo ma senza marcatura NON si toccano: alcune
-- hanno una voce di listino collegata col vecchio «riempi da tariffa», magari corretta a
-- mano. Entrano solo con `listino_modulo_porta_in_manodopera` (ora anche loro) o se se ne
-- cambia l'area.
--
-- Nessun dato toccato da questa migrazione: solo funzioni e trigger.

-- Il modulo di un'area di lavoro (vertical_associato), con i sinonimi di areeStandard.ts.
create or replace function private.modulo_listino_di_area(p_area text)
returns text
language sql
immutable
set search_path = pg_catalog
as $$
  select case lower(btrim(coalesce(p_area, '')))
    when 'ristrutturazione' then 'rst' when 'ristrutturazioni' then 'rst'
    when 'bagno' then 'bgn' when 'bagni' then 'bgn'
    when 'tetti' then 'tet' when 'tetto' then 'tet'
    when 'climatizzazione' then 'clm' when 'clima' then 'clm'
    when 'elettrico' then 'ele' when 'domotica' then 'ele'
    when 'termoidraulico' then 'idr' when 'termoidraulica' then 'idr' when 'caldaie' then 'idr' when 'pompe_calore' then 'idr'
    when 'pavimenti' then 'pav'
    when 'piscine' then 'pis' when 'piscina' then 'pis'
  end
$$;

revoke all on function private.modulo_listino_di_area(text) from public, anon;
grant execute on function private.modulo_listino_di_area(text) to authenticated, service_role;

-- ─── La marcatura segue l'area ─────────────────────────────────────────────────────────────

create or replace function private.listino_modulo_marca_area()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_modulo text;
  v_marca jsonb;
begin
  -- Su UPDATE solo se l'area cambia davvero: il salvataggio della scheda rimanda tutte le
  -- colonne, e una voce vecchia non marcata non deve entrare nel listino solo perché salvata.
  if tg_op = 'UPDATE' and new.vertical_associato is not distinct from old.vertical_associato then
    return new;
  end if;

  v_modulo := private.modulo_listino_di_area(new.vertical_associato);
  v_marca := coalesce(new.custom_field_values, '{}'::jsonb) -> '_listino_modulo';

  if v_modulo is null then
    if v_marca is not null then
      new.custom_field_values := new.custom_field_values - '_listino_modulo';
    end if;
  elsif v_marca is null or v_marca ->> 'modulo' is distinct from v_modulo then
    new.custom_field_values := coalesce(new.custom_field_values, '{}'::jsonb)
      || jsonb_build_object('_listino_modulo', jsonb_build_object(
           'modulo', v_modulo,
           'capitolo', v_marca -> 'capitolo',
           'unita', case when v_marca is null then null else v_marca -> 'unita' end));
  end if;
  return new;
end;
$$;

revoke all on function private.listino_modulo_marca_area() from public, anon;

drop trigger if exists listino_modulo_marca_area on public.tariffe_aziendali;
create trigger listino_modulo_marca_area
  before insert or update of vertical_associato on public.tariffe_aziendali
  for each row execute function private.listino_modulo_marca_area();

-- ─── Il capitolo per nome, creato se manca ────────────────────────────────────────────────

create or replace function private.listino_modulo_capitolo(p_modulo text, p_company_id uuid, p_nome text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_nome text := coalesce(nullif(btrim(p_nome), ''), 'Altre lavorazioni');
  v_id uuid;
begin
  if p_modulo not in ('rst','bgn','tet','clm','ele','idr','pav','pis') then
    raise exception 'Listino sconosciuto: %', p_modulo;
  end if;
  execute format('select id from public.%I where company_id = $1 and lower(btrim(nome)) = lower($2) order by ordine, created_at limit 1',
                 p_modulo || '_listino_capitoli')
    into v_id using p_company_id, v_nome;
  if v_id is null then
    execute format('insert into public.%I (company_id, nome, ordine)
                    select $1, $2, coalesce(max(ordine) + 1, 0) from public.%I where company_id = $1
                    returning id', p_modulo || '_listino_capitoli', p_modulo || '_listino_capitoli')
      into v_id using p_company_id, v_nome;
  end if;
  return v_id;
end;
$$;

revoke all on function private.listino_modulo_capitolo(text, uuid, text) from public, anon;

-- ─── Lo specchio: la voce del listino del modulo segue la tariffa ─────────────────────────

create or replace function private.listino_moduli_segue_tariffa()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tab text;
  v_costo numeric;
  v_prezzo numeric;
  v_unita text;
  v_modulo text;
  v_old_modulo text;
  v_capitolo uuid;
  v_aggiornate integer;
  v_marca jsonb;
begin
  v_old_modulo := case when tg_op <> 'INSERT' then old.custom_field_values -> '_listino_modulo' ->> 'modulo' end;

  if tg_op = 'DELETE' then
    foreach v_tab in array array['rst','bgn','tet','clm','ele','idr','pav','pis'] loop
      if v_old_modulo is not null then
        -- Voce dello specchio: esce dal listino.
        execute format('delete from public.%I where tariffa_id = $1 and company_id = $2', v_tab || '_listino_voci')
          using old.id, old.company_id;
      else
        -- Voce collegata col vecchio «riempi da tariffa»: resta, scollegata.
        execute format('update public.%I set tariffa_id = null where tariffa_id = $1 and company_id = $2', v_tab || '_listino_voci')
          using old.id, old.company_id;
      end if;
    end loop;
    return old;
  end if;

  v_marca := coalesce(new.custom_field_values, '{}'::jsonb) -> '_listino_modulo';
  v_modulo := v_marca ->> 'modulo';
  if v_modulo not in ('rst','bgn','tet','clm','ele','idr','pav','pis') then
    v_modulo := null;
  end if;

  if v_modulo is null and v_old_modulo is null then
    return new;
  end if;

  -- Niente che lo specchio mostri è cambiato (gruppo, squadra, note…): niente da fare.
  if tg_op = 'UPDATE'
     and (new.nome, new.codice, new.unita, new.unita_fatturazione, new.costo_interno, new.prezzo_costo,
          new.costo_default, new.prezzo_vendita, new.attivo, new.custom_field_values -> '_listino_modulo')
         is not distinct from
         (old.nome, old.codice, old.unita, old.unita_fatturazione, old.costo_interno, old.prezzo_costo,
          old.costo_default, old.prezzo_vendita, old.attivo, old.custom_field_values -> '_listino_modulo')
  then
    return new;
  end if;

  -- Fuori dagli altri listini (cambio d'area, o tolta la marcatura).
  foreach v_tab in array array['rst','bgn','tet','clm','ele','idr','pav','pis'] loop
    if v_tab is distinct from v_modulo then
      execute format('delete from public.%I where tariffa_id = $1 and company_id = $2', v_tab || '_listino_voci')
        using new.id, new.company_id;
    end if;
  end loop;

  if v_modulo is null then
    return new;
  end if;

  -- Archiviata: esce anche dal suo.
  if new.attivo is false then
    execute format('delete from public.%I where tariffa_id = $1 and company_id = $2', v_modulo || '_listino_voci')
      using new.id, new.company_id;
    return new;
  end if;

  v_costo := private.costo_della_tariffa(new.costo_interno, new.prezzo_costo, new.costo_default);
  v_prezzo := greatest(coalesce(new.prezzo_vendita, 0), 0);
  v_unita := private.unita_della_tariffa(new.unita_fatturazione, new.unita);
  v_capitolo := private.listino_modulo_capitolo(v_modulo, new.company_id, v_marca ->> 'capitolo');

  -- Il costo della tariffa è uno; sulla voce è diviso in materiali e manodopera. I materiali
  -- restano quelli della voce (fino al costo nuovo), la manodopera prende il resto. Il
  -- ricarico è quello che, sul costo, dà esattamente il prezzo della tariffa. L'unità si
  -- riscrive solo se è cambiata davvero: «m²» e «mq» sono la stessa.
  execute format($u$
    update public.%I v set
      capitolo_id = $8,
      descrizione = coalesce(nullif(btrim($2), ''), v.descrizione),
      codice = nullif(btrim($3), ''),
      unita_misura = case
        when private.unita_tariffa_da_listino(v.unita_misura) = $4 then v.unita_misura
        else private.unita_listino_da_tariffa($4) end,
      costo_materiali = case
        when coalesce($5, 0) <= 0 then null
        when coalesce(v.costo_materiali, 0) > 0 then least(v.costo_materiali, $5)
        else v.costo_materiali end,
      costo_manodopera = case
        when coalesce($5, 0) <= 0 then null
        else $5 - case when coalesce(v.costo_materiali, 0) > 0 then least(v.costo_materiali, $5) else 0 end end,
      ricarico_pct = case
        when coalesce($5, 0) > 0 then greatest(round(($6 / $5 - 1) * 100, 4), 0)
        else 0 end,
      prezzo_unitario = $6
    where v.tariffa_id = $1 and v.company_id = $7$u$, v_modulo || '_listino_voci')
  using new.id, new.nome, new.codice, v_unita, v_costo, v_prezzo, new.company_id, v_capitolo;
  get diagnostics v_aggiornate = row_count;

  if v_aggiornate = 0 then
    execute format($i$
      insert into public.%I (company_id, capitolo_id, codice, descrizione, unita_misura,
                             costo_materiali, costo_manodopera, ricarico_pct, prezzo_unitario,
                             tariffa_id, ordine, fonte)
      values ($7, $8, nullif(btrim($3), ''), coalesce(nullif(btrim($2), ''), 'Voce senza descrizione'),
              coalesce($9, private.unita_listino_da_tariffa($4)),
              null, case when coalesce($5, 0) > 0 then $5 end,
              case when coalesce($5, 0) > 0 then greatest(round(($6 / $5 - 1) * 100, 4), 0) else 0 end,
              $6, $1, 0, coalesce(nullif(btrim($10), ''), 'Manodopera e servizi'))$i$, v_modulo || '_listino_voci')
    using new.id, new.nome, new.codice, v_unita, v_costo, v_prezzo, new.company_id, v_capitolo,
          nullif(btrim(v_marca ->> 'unita'), ''), new.fonte;
  end if;

  return new;
end;
$$;

revoke all on function private.listino_moduli_segue_tariffa() from public, anon;

drop trigger if exists listino_moduli_segue_tariffa on public.tariffe_aziendali;
create trigger listino_moduli_segue_tariffa
  after insert or update or delete on public.tariffe_aziendali
  for each row execute function private.listino_moduli_segue_tariffa();

-- ─── Portare: anche le voci di «Manodopera e servizi» già nell'area del modulo ────────────

-- Come prima per le voci del listino del modulo; in più le voci di «Manodopera e servizi»
-- con l'area del modulo, attive, non marcate e non collegate ad alcuna voce di quel listino
-- ricevono la marcatura, e il trigger qui sopra le mette nel listino.
create or replace function public.listino_modulo_porta_in_manodopera(p_modulo text, p_company_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
set lock_timeout = '3s'
set statement_timeout = '60s'
as $$
declare
  v_verticale text;
  v_voci text;
  v_capitoli text;
  v_gia integer := 0;
  v_portate integer := 0;
  v_dalla_manodopera integer := 0;
  v_costo numeric;
  v_unita text;
  v_id uuid;
  r record;
begin
  v_verticale := case p_modulo
    when 'rst' then 'ristrutturazione' when 'bgn' then 'bagno' when 'tet' then 'tetti'
    when 'clm' then 'climatizzazione' when 'ele' then 'elettrico' when 'idr' then 'termoidraulico'
    when 'pav' then 'pavimenti' when 'pis' then 'piscine'
  end;
  if v_verticale is null then
    raise exception using errcode = '22023', message = format('Listino lavorazioni sconosciuto: %s', p_modulo);
  end if;
  if p_company_id is null then
    raise exception using errcode = '22023', message = 'Azienda mancante.';
  end if;
  if not (
    p_company_id = any (coalesce(public.aziende_con_permesso('can_edit_settings_pricing'), '{}'::uuid[]))
    or public.has_role(auth.uid(), 'super_admin'::app_role)
  ) then
    raise exception using errcode = '42501', message = 'Per portare il listino in «Manodopera e servizi» serve il permesso di modificare il listino prezzi.';
  end if;

  v_voci := p_modulo || '_listino_voci';
  v_capitoli := p_modulo || '_listino_capitoli';

  execute format('select count(*) from public.%I where company_id = $1 and tariffa_id is not null', v_voci)
    into v_gia using p_company_id;

  for r in execute format(
    $q$select v.id, v.codice, v.descrizione, v.unita_misura, v.costo_materiali, v.costo_manodopera,
              v.prezzo_unitario, v.fonte, c.nome as capitolo
         from public.%I v
         left join public.%I c on c.id = v.capitolo_id
        where v.company_id = $1 and v.tariffa_id is null
        order by c.ordine nulls last, c.nome, v.ordine, v.created_at, v.id
        for update of v$q$, v_voci, v_capitoli)
    using p_company_id
  loop
    v_costo := greatest(coalesce(r.costo_materiali, 0), 0) + greatest(coalesce(r.costo_manodopera, 0), 0);
    v_unita := private.unita_tariffa_da_listino(r.unita_misura);

    -- Collegata subito: il trigger trova la voce per tariffa_id solo dopo, quindi la
    -- tariffa nasce già marcata e la voce viene agganciata prima del primo aggiornamento.
    v_id := gen_random_uuid();
    execute format('update public.%I set tariffa_id = $1 where id = $2', v_voci) using v_id, r.id;

    insert into public.tariffe_aziendali (
      id, company_id, tipo, nome, codice, unita, unita_fatturazione,
      costo_interno, prezzo_costo, costo_default, prezzo_vendita, prezzo_modo, ricarico_pct,
      vertical_associato, fonte, attivo, attiva, custom_field_values
    ) values (
      v_id, p_company_id, 'altro', coalesce(nullif(btrim(r.descrizione), ''), 'Voce senza descrizione'),
      nullif(btrim(r.codice), ''), private.unita_legacy_tariffa(v_unita), v_unita,
      case when v_costo > 0 then v_costo end,
      case when v_costo > 0 then v_costo end,
      case when v_costo > 0 then v_costo end,
      greatest(coalesce(r.prezzo_unitario, 0), 0), 'libero', null,
      v_verticale, coalesce(nullif(btrim(r.fonte), ''), 'Listino lavorazioni'), true, true,
      jsonb_build_object('_listino_modulo', jsonb_build_object(
        'modulo', p_modulo, 'capitolo', r.capitolo, 'unita', r.unita_misura))
    );
    v_portate := v_portate + 1;
  end loop;

  -- Le voci di «Manodopera e servizi» già nell'area del modulo, mai entrate nel listino.
  execute format($m$
    update public.tariffe_aziendali t
       set custom_field_values = coalesce(t.custom_field_values, '{}'::jsonb)
         || jsonb_build_object('_listino_modulo', jsonb_build_object('modulo', $2::text, 'capitolo', null, 'unita', null))
     where t.company_id = $1
       and private.modulo_listino_di_area(t.vertical_associato) = $2
       and t.attivo is not false
       and not (coalesce(t.custom_field_values, '{}'::jsonb) ? '_listino_modulo')
       and not exists (select 1 from public.%I v where v.tariffa_id = t.id)$m$, v_voci)
    using p_company_id, p_modulo;
  get diagnostics v_dalla_manodopera = row_count;

  return jsonb_build_object('portate', v_portate, 'gia_collegate', v_gia, 'dalla_manodopera', v_dalla_manodopera);
end;
$$;

revoke all on function public.listino_modulo_porta_in_manodopera(text, uuid) from public, anon;
grant execute on function public.listino_modulo_porta_in_manodopera(text, uuid) to authenticated, service_role;

-- Quante voci di un listino modulo non sono ancora in «Manodopera e servizi», per l'avviso
-- della pagina. Con le regole di chi chiama.
create or replace function public.listini_moduli_da_portare(p_company_id uuid)
returns table (modulo text, da_portare integer)
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  v_tab text;
  v_n integer;
begin
  foreach v_tab in array array['rst','bgn','tet','clm','ele','idr','pav','pis'] loop
    execute format('select count(*) from public.%I where company_id = $1 and tariffa_id is null', v_tab || '_listino_voci')
      into v_n using p_company_id;
    if v_n > 0 then
      modulo := v_tab;
      da_portare := v_n;
      return next;
    end if;
  end loop;
end;
$$;

revoke all on function public.listini_moduli_da_portare(uuid) from public, anon;
grant execute on function public.listini_moduli_da_portare(uuid) to authenticated, service_role;
