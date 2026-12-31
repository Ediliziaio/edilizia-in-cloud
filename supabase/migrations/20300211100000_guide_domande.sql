-- Che cosa chiedono le aziende alle guide, per capire quali guide mancano o non si trovano.
-- Si salva la domanda con email, telefoni, codici fiscali, partite IVA e IBAN già coperti, l'azienda e che cosa è uscito.
-- Non si salva chi l'ha scritta. Le righe spariscono dopo dodici mesi.
create table if not exists public.guide_domande (
  id uuid primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  domanda text not null check (char_length(domanda) between 3 and 200),
  chiave text not null,
  esito text not null check (esito in ('trovata', 'scegli', 'generica', 'nessuna', 'chiarire', 'vietata')),
  guide text[] not null default '{}',
  aperta text,
  utile boolean,
  creata_il timestamptz not null default now()
);
create index if not exists guide_domande_creata_idx on public.guide_domande (creata_il desc);
create index if not exists guide_domande_azienda_idx on public.guide_domande (company_id, creata_il desc);

-- Le domande già sistemate: tornano da sole nell'elenco se qualcuno le rifà e non trova risposta.
create table if not exists public.guide_domande_sistemate (
  chiave text primary key,
  sistemata_il timestamptz not null default now(),
  sistemata_da uuid references auth.users(id) on delete set null
);

alter table public.guide_domande enable row level security;
alter table public.guide_domande_sistemate enable row level security;
-- Nessuna regola di proposito: si passa solo dalle funzioni qui sotto.
revoke all on public.guide_domande, public.guide_domande_sistemate from public, anon, authenticated;

create or replace function public.guida_domanda_registra(
  p_id uuid, p_domanda text, p_esito text, p_guide text[] default '{}', p_aperta text default null, p_utile boolean default null
) returns void
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_azienda uuid;
  v_testo text;
  v_chiave text;
begin
  -- Chi lavora per la piattaforma prova le guide: le sue domande non sono di un'azienda.
  if auth.uid() is null or p_id is null or public.is_super_admin(auth.uid()) or public.e_ruolo_piattaforma(auth.uid()) then return; end if;
  v_azienda := public.get_user_company_id(auth.uid());
  if v_azienda is null then return; end if;

  v_testo := left(btrim(regexp_replace(coalesce(p_domanda, ''), '\s+', ' ', 'g')), 200);
  v_testo := regexp_replace(v_testo, '\S+@\S+', '…', 'g');
  v_testo := regexp_replace(v_testo, '\y[A-Z]{2}\d{2} ?[A-Z] ?(\d ?){10}([A-Z0-9] ?){12}', '… ', 'gi');
  v_testo := regexp_replace(v_testo, '\y[A-Z]{6}\d{2}[A-Z]\d{2}[A-Z]\d{3}[A-Z]\y', '…', 'gi');
  v_testo := btrim(regexp_replace(v_testo, '\+?\d([[:space:]./-]?\d){6,}', '…', 'g'));
  v_chiave := btrim(regexp_replace(translate(lower(v_testo), 'àáèéìíòóùú', 'aaeeiioouu'), '[^a-z0-9]+', ' ', 'g'));
  if char_length(v_testo) < 3 or char_length(v_chiave) < 3 then return; end if;

  -- Un tetto per azienda: un programma impazzito non deve riempire la tabella.
  if not exists (select 1 from public.guide_domande where id = p_id)
     and (select count(*) from public.guide_domande where company_id = v_azienda and creata_il > now() - interval '1 hour') >= 300 then
    return;
  end if;

  insert into public.guide_domande as g (id, company_id, domanda, chiave, esito, guide, aperta, utile)
  values (p_id, v_azienda, v_testo, v_chiave, p_esito,
    coalesce((select array_agg(left(x, 80)) from unnest(p_guide[1:5]) x where x is not null), '{}'), left(p_aperta, 80), p_utile)
  on conflict (id) do update
    set domanda = excluded.domanda, chiave = excluded.chiave, esito = excluded.esito, guide = excluded.guide,
        aperta = coalesce(excluded.aperta, g.aperta), utile = coalesce(excluded.utile, g.utile)
    where g.company_id = excluded.company_id and g.creata_il > now() - interval '1 day';
end;
$function$;

create or replace function public.admin_guide_domande(p_giorni integer default 30, p_azienda uuid default null)
returns jsonb
language plpgsql stable security definer set search_path to 'public'
as $function$
begin
  if not public.admin_ha_uno_di(array['can_manage_tickets']) then
    raise insufficient_privilege using message = 'Non hai il permesso di vedere le domande delle aziende';
  end if;
  return (
    with righe as (
      select d.*, c.name as azienda,
        (d.esito in ('nessuna', 'chiarire') and d.aperta is null) as senza,
        (d.esito <> 'vietata' and (d.utile is false or (d.esito <> 'trovata' and d.aperta is null))) as irrisolta
      from public.guide_domande d
      join public.companies c on c.id = d.company_id
      where d.creata_il > now() - make_interval(days => least(greatest(coalesce(p_giorni, 30), 1), 366))
        and (p_azienda is null or d.company_id = p_azienda)
        and public.admin_azienda_consentita(d.company_id)
    ), gruppi as (
      select r.chiave,
        (array_agg(r.domanda order by r.creata_il desc))[1] as domanda,
        count(*) as volte,
        array_agg(distinct r.azienda) as aziende,
        max(r.creata_il) as ultima,
        (array_agg(r.esito order by r.creata_il desc))[1] as esito,
        (array_agg(to_jsonb(r.guide) order by r.creata_il desc))[1] as guide,
        (array_agg(r.aperta order by r.creata_il desc) filter (where r.aperta is not null))[1] as aperta,
        count(*) filter (where r.senza) as senza,
        count(*) filter (where r.utile) as utili,
        count(*) filter (where r.utile is false) as non_utili,
        coalesce(max(r.creata_il) filter (where r.irrisolta) > coalesce(max(s.sistemata_il), '-infinity'), false) as da_sistemare,
        max(s.sistemata_il) as sistemata_il
      from righe r left join public.guide_domande_sistemate s on s.chiave = r.chiave
      group by r.chiave
    )
    select jsonb_build_object(
      'totale', (select count(*) from righe),
      'senza', (select count(*) from righe where senza),
      'non_utili', (select count(*) from righe where utile is false),
      'da_sistemare', (select count(*) from gruppi where da_sistemare),
      'aziende', coalesce((select jsonb_agg(jsonb_build_object('id', company_id, 'nome', azienda, 'volte', n) order by n desc, azienda)
                             from (select company_id, azienda, count(*) n from righe group by 1, 2) a), '[]'),
      'domande', coalesce((select jsonb_agg(to_jsonb(g) order by g.da_sistemare desc, g.volte desc, g.ultima desc)
                             from (select * from gruppi order by da_sistemare desc, volte desc, ultima desc limit 500) g), '[]')
    )
  );
end;
$function$;

create or replace function public.admin_guida_domanda_sistemata(p_chiave text, p_sistemata boolean)
returns void
language plpgsql security definer set search_path to 'public'
as $function$
begin
  if not public.admin_ha_uno_di(array['can_manage_tickets']) then
    raise insufficient_privilege using message = 'Non hai il permesso di modificare le domande delle aziende';
  end if;
  if p_sistemata then
    insert into public.guide_domande_sistemate (chiave, sistemata_da)
    select p_chiave, auth.uid() where exists (select 1 from public.guide_domande where chiave = p_chiave)
    on conflict (chiave) do update set sistemata_il = now(), sistemata_da = excluded.sistemata_da;
  else
    delete from public.guide_domande_sistemate where chiave = p_chiave;
  end if;
end;
$function$;

revoke all on function public.guida_domanda_registra(uuid, text, text, text[], text, boolean) from public, anon;
revoke all on function public.admin_guide_domande(integer, uuid) from public, anon;
revoke all on function public.admin_guida_domanda_sistemata(text, boolean) from public, anon;
grant execute on function public.guida_domanda_registra(uuid, text, text, text[], text, boolean) to authenticated;
grant execute on function public.admin_guide_domande(integer, uuid) to authenticated;
grant execute on function public.admin_guida_domanda_sistemata(text, boolean) to authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('guide-domande-pulizia', '23 3 * * *',
      $c$delete from public.guide_domande where creata_il < now() - interval '12 months'$c$);
  end if;
end $$;
