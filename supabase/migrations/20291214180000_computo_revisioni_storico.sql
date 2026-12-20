-- Storico delle bozze del computo: finché non c'è, una perdita non si recupera.
--
-- 14/12/2026. In un'azienda un preventivo da computo è tornato indietro di cinque
-- lavorazioni. Il contenuto nel gestionale era quello dell'ultimo salvataggio
-- riuscito: corretto, e irrecuperabile, perché `computo_preventivo_drafts` tiene
-- UNA riga per bozza e ogni salvataggio sostituisce il precedente. L'unico
-- appiglio era il browser di chi aveva scritto.
--
-- Qui la bozza lascia una traccia. Non a ogni salvataggio: il computo si salva
-- anche ogni pochi secondi (oltre 250 volte in un'ora su una sola bozza), e
-- tenere tutto vorrebbe dire moltiplicare per mille un payload che arriva a 6 MB.
-- Una copia ogni 5 minuti, al massimo 10 per bozza, niente oltre 30 giorni:
-- abbastanza da riprendere la mattinata di lavoro che si è persa.
--
-- Lo storico è in sola lettura da fuori: nessuna policy di INSERT, UPDATE o
-- DELETE per chi usa l'app. A scriverlo è `computo_preventivo_revisione_registra`,
-- che accetta solo una copia IDENTICA alla riga viva (stessa revisione, stesso
-- payload): chiamarla a mano non permette di inventarsi una storia diversa.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create table if not exists public.computo_preventivo_revisioni (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  draft_id uuid not null,
  revision integer not null,
  payload jsonb not null,
  total numeric,
  created_by uuid,
  created_at timestamptz not null default now(),
  constraint computo_preventivo_revisioni_unica unique (company_id, draft_id, revision),
  -- La chiave della bozza è (company_id, id): la copia segue la bozza, e sparisce con lei
  -- (quindi anche con la purga dell'azienda, che passa dalla madre).
  constraint computo_preventivo_revisioni_bozza_fk foreign key (company_id, draft_id)
    references public.computo_preventivo_drafts (company_id, id) on delete cascade
);
comment on table public.computo_preventivo_revisioni is
  'Copie di sicurezza delle bozze del computo (una ogni 5 minuti, ultime 10 per bozza, 30 giorni). Append-only: la scrive solo computo_preventivo_revisione_registra.';

create index if not exists computo_preventivo_revisioni_bozza
  on public.computo_preventivo_revisioni (company_id, draft_id, revision desc);
create index if not exists computo_preventivo_revisioni_eta
  on public.computo_preventivo_revisioni (created_at);

alter table public.computo_preventivo_revisioni enable row level security;

-- Chi vede i preventivi dell'azienda vede le copie, con le stesse regole della bozza.
drop policy if exists computo_revisioni_lettura on public.computo_preventivo_revisioni;
create policy computo_revisioni_lettura on public.computo_preventivo_revisioni
  for select to authenticated
  using (
    not (select public.utente_bloccato())
    and (
      (select public.has_role(auth.uid(), 'super_admin'::public.app_role))
      or (company_id in (select unnest(public.aziende_con_permesso('can_view_preventivi')))
          and public.check_staff_visibility(auth.uid(), created_by))
    )
  );

grant select on public.computo_preventivo_revisioni to authenticated;
revoke insert, update, delete on public.computo_preventivo_revisioni from authenticated;

/**
 * Registra una copia della bozza appena salvata.
 *
 * Definer, ma non si fida di chi la chiama: scrive solo se la riga viva ha
 * davvero quella revisione e quel payload. Esce subito, prima di confrontare
 * qualunque payload, se l'ultima copia è più recente della cadenza: la chiama
 * ogni salvataggio, cioè anche ogni secondo e mezzo.
 */
create or replace function public.computo_preventivo_revisione_registra(
  p_company_id uuid, p_draft_id uuid, p_revision integer, p_payload jsonb, p_total numeric
) returns void
language plpgsql security definer set search_path = '' as $$
declare v_cadenza constant interval := interval '5 minutes';
        v_tetto constant integer := 10;
        v_ultima timestamptz;
begin
  if auth.uid() is null or not public.user_can_access_company(p_company_id) then return; end if;
  select max(created_at) into v_ultima
    from public.computo_preventivo_revisioni
   where company_id = p_company_id and draft_id = p_draft_id;
  if v_ultima is not null and v_ultima > now() - v_cadenza then return; end if;
  -- Solo la copia fedele alla riga viva: così una chiamata a mano non scrive storia falsa.
  if not exists (
    select 1 from public.computo_preventivo_drafts d
     where d.id = p_draft_id and d.company_id = p_company_id
       and d.revision = p_revision and d.payload = p_payload
  ) then return; end if;
  insert into public.computo_preventivo_revisioni (company_id, draft_id, revision, payload, total, created_by)
  values (p_company_id, p_draft_id, p_revision, p_payload, p_total, auth.uid())
  on conflict (company_id, draft_id, revision) do nothing;
  delete from public.computo_preventivo_revisioni r
   where r.company_id = p_company_id and r.draft_id = p_draft_id
     and (r.created_at < now() - interval '30 days'
          or r.id not in (
            select id from public.computo_preventivo_revisioni
             where company_id = p_company_id and draft_id = p_draft_id
             order by revision desc limit v_tetto));
end $$;
revoke all on function public.computo_preventivo_revisione_registra(uuid,uuid,integer,jsonb,numeric) from public, anon;
grant execute on function public.computo_preventivo_revisione_registra(uuid,uuid,integer,jsonb,numeric) to authenticated, service_role;

/** L'elenco delle copie senza i payload: una bozza grande non si scarica per fare una lista. */
create or replace function public.computo_preventivo_revisioni_elenco(p_company_id uuid, p_draft_id uuid)
returns table (revision integer, created_at timestamptz, created_by uuid, voci integer, totale numeric)
language sql stable security invoker set search_path = '' as $$
  select r.revision, r.created_at, r.created_by,
         coalesce(jsonb_array_length(r.payload->'voci'), 0)::integer, r.total
    from public.computo_preventivo_revisioni r
   where r.company_id = p_company_id and r.draft_id = p_draft_id
   order by r.revision desc;
$$;
revoke all on function public.computo_preventivo_revisioni_elenco(uuid,uuid) from public, anon;
grant execute on function public.computo_preventivo_revisioni_elenco(uuid,uuid) to authenticated, service_role;

-- Il salvataggio lascia la traccia. Si riscrive la definizione VIVA: una
-- `CREATE OR REPLACE` con un corpo copiato da un file vecchio rimetterebbe in
-- silenzio i difetti corretti nel frattempo.
do $patch$
declare d text;
begin
  d := pg_get_functiondef('public.computo_preventivo_salva_progressivo(uuid,uuid,integer,jsonb,numeric,jsonb)'::regprocedure);
  if strpos(d, 'computo_preventivo_revisione_registra') = 0 then
    if strpos(d, $a$ return jsonb_build_object('id',p_id,'revision',new_revision,'updated_at',changed);$a$) = 0 then
      raise exception 'computo_preventivo_salva_progressivo: contratto diverso da quello atteso, traccia non aggiunta';
    end if;
    d := replace(d,
      $a$ return jsonb_build_object('id',p_id,'revision',new_revision,'updated_at',changed);$a$,
      $a$ perform public.computo_preventivo_revisione_registra(p_company_id,p_id,new_revision,p_payload,p_total);
 return jsonb_build_object('id',p_id,'revision',new_revision,'updated_at',changed);$a$);
    execute d;
  end if;
end $patch$;

-- Le copie di sicurezza non entrano nel backup settimanale: la bozza viva c'è
-- già, e moltiplicare per dieci il peso del file non aiuta un ripristino.
-- (Senza questa riga `admin_backup_tabelle_scoperte()` non sarebbe più vuota.)
do $patch$
declare d text;
begin
  d := pg_get_functiondef('public.admin_backup_esclusioni()'::regprocedure);
  if strpos(d, 'computo_preventivo_revisioni') = 0 then
    if strpos(d, ') AS v(tabella, motivo)') = 0 then
      raise exception 'admin_backup_esclusioni: elenco diverso da quello atteso, esclusione non aggiunta';
    end if;
    d := replace(d, ') AS v(tabella, motivo)',
      E',\n    (''computo_preventivo_revisioni'', ''copie di sicurezza della stessa bozza'')\n  ) AS v(tabella, motivo)');
    execute d;
  end if;
end $patch$;