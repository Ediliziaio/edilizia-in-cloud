-- Cassa Edile: un versamento mensile a sé, con la sua scadenza.
--
-- Finora la Cassa Edile in questo sistema era solo un'etichetta del lettore dei documenti e una
-- percentuale (22 %) nel costo orario: nessun versamento, nessuna scadenza, nessun pagamento
-- tracciato. Il versamento vero non sta nel Libro Unico: la busta riporta solo la quota del
-- lavoratore («C. edile NA | imponibile | contributo»), mentre la parte del datore, gli
-- accantonamenti e l'importo da bonificare stanno nella denuncia mensile (MUT) che la Cassa
-- riceve dall'ufficio paghe. Quel numero non si può ricostruire dalle buste: lo registra il
-- titolare (o l'ufficio) dalla denuncia, e il sistema fa il resto.
--
--   cassa_edile_versamenti — mese, importo della denuncia, scadenza, riferimento, quota dei
--                            lavoratori letta dalle buste (controllo), scadenza collegata;
--   scadenze               — UNA scadenza «costo aziendale» in uscita per l'importo, che passa
--                            dallo Scadenzario e dall'abbinamento in banca come ogni altra.
--
-- Idempotente. Le tabelle si scrivono solo dalle funzioni.

create table if not exists public.cassa_edile_versamenti (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  anno int not null check (anno between 2000 and 2100),
  mese int not null check (mese between 1 and 12),
  cassa text not null default 'Cassa Edile',
  importo numeric(14,2) not null check (importo > 0 and importo <= 1000000000),
  data_scadenza date not null,
  riferimento text,
  note text,
  -- Quota dei lavoratori letta dalle buste del mese: serve a controllare, non a calcolare.
  quota_lavoratori numeric(14,2),
  buste_con_quota int,
  documento_id uuid references public.hr_paghe_documenti(id) on delete set null,
  scadenza_id uuid references public.scadenze(id) on delete set null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, anno, mese, cassa)
);
create index if not exists idx_cassa_edile_versamenti_company on public.cassa_edile_versamenti (company_id, anno desc, mese desc);
create index if not exists idx_cassa_edile_versamenti_scadenza on public.cassa_edile_versamenti (scadenza_id) where scadenza_id is not null;
create index if not exists idx_cassa_edile_versamenti_documento on public.cassa_edile_versamenti (documento_id) where documento_id is not null;

alter table public.cassa_edile_versamenti enable row level security;

drop policy if exists cassa_edile_versamenti_lettura on public.cassa_edile_versamenti;
create policy cassa_edile_versamenti_lettura on public.cassa_edile_versamenti for select to authenticated
  using ((select public.e_amministratore_di(company_id)) or (select public.puo_vedere_finanza(company_id))
         or (select public.has_role(auth.uid(), 'super_admin'::public.app_role)));

revoke all on public.cassa_edile_versamenti from anon, public;
revoke insert, update, delete, truncate, references, trigger on public.cassa_edile_versamenti from authenticated;
grant select on public.cassa_edile_versamenti to authenticated;
grant all on public.cassa_edile_versamenti to service_role;

-- ── Dati letti da un documento paghe (la quota Cassa Edile di ogni busta) ──
-- Solo chiavi ammesse, e solo il titolare: i dati di una busta non si riscrivono a piacere.
create or replace function public.paghe_registra_dati_documento(p_company uuid, p_file_path text, p_dati jsonb)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ok int;
begin
  if p_company is null or not (public.e_amministratore_di(p_company) or public.has_role(auth.uid(), 'super_admin'::public.app_role)) then
    raise exception 'Solo il titolare può registrare i dati di un documento' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_dati) is distinct from 'object' then
    raise exception 'Dati non validi' using errcode = 'P0001';
  end if;
  -- Il solo dato ammesso, per ora: la quota Cassa Edile {ente, imponibile, contributo}.
  if p_dati ? 'cassaEdile' and (
       jsonb_typeof(p_dati->'cassaEdile') is distinct from 'object'
       or coalesce((p_dati->'cassaEdile'->>'contributo')::numeric, -1) < 0
       or coalesce((p_dati->'cassaEdile'->>'imponibile')::numeric, -1) < 0) then
    raise exception 'Quota Cassa Edile non valida' using errcode = 'P0001';
  end if;
  update public.hr_paghe_documenti
     set dati = coalesce(dati, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object('cassaEdile', p_dati->'cassaEdile'))
   where company_id = p_company and file_path = p_file_path and tipo = 'cedolino';
  get diagnostics v_ok = row_count;
  return v_ok > 0;
end;
$$;
revoke all on function public.paghe_registra_dati_documento(uuid, text, jsonb) from public, anon;
grant execute on function public.paghe_registra_dati_documento(uuid, text, jsonb) to authenticated, service_role;

-- ── Quota Cassa Edile dei lavoratori nelle buste del mese (controllo) ──────
create or replace function public.cassa_edile_quota_buste(p_company uuid, p_anno int, p_mese int)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_quota numeric(14,2);
  v_n int;
begin
  if p_company is null or not (public.e_amministratore_di(p_company) or public.puo_vedere_finanza(p_company)
                               or public.has_role(auth.uid(), 'super_admin'::public.app_role)) then
    raise exception 'Non hai accesso a questi dati' using errcode = '42501';
  end if;
  select round(coalesce(sum((d.dati->'cassaEdile'->>'contributo')::numeric), 0), 2), count(*)::int
    into v_quota, v_n
    from public.hr_paghe_documenti d
   where d.company_id = p_company and d.tipo = 'cedolino' and d.anno = p_anno and d.mese = p_mese
     and d.sostituito_da is null and d.dati ? 'cassaEdile';
  return jsonb_build_object('quota_lavoratori', v_quota, 'buste', v_n);
end;
$$;
revoke all on function public.cassa_edile_quota_buste(uuid, int, int) from public, anon;
grant execute on function public.cassa_edile_quota_buste(uuid, int, int) to authenticated, service_role;

-- ── Registrazione del versamento di un mese ────────────────────────────────
create or replace function public.cassa_edile_registra(
  p_company uuid, p_anno int, p_mese int, p_importo numeric, p_data_scadenza date,
  p_cassa text default 'Cassa Edile', p_riferimento text default null, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cassa text := coalesce(nullif(btrim(p_cassa), ''), 'Cassa Edile');
  v_vers public.cassa_edile_versamenti;
  v_quota jsonb;
  v_scad uuid;
  v_status text;
  v_desc text;
  v_nomi_mese text[] := '{gennaio,febbraio,marzo,aprile,maggio,giugno,luglio,agosto,settembre,ottobre,novembre,dicembre}';
begin
  if p_company is null or not (public.e_amministratore_di(p_company) or public.has_role(auth.uid(), 'super_admin'::public.app_role)) then
    raise exception 'Solo il titolare può registrare il versamento alla Cassa Edile' using errcode = 'P0001';
  end if;
  if p_anno is null or p_anno not between 2000 and 2100 or p_mese is null or p_mese not between 1 and 12 then
    raise exception 'Mese non valido' using errcode = 'P0001';
  end if;
  if p_importo is null or p_importo <= 0 or p_importo > 1000000000 or p_importo <> round(p_importo, 2) then
    raise exception 'Importo non valido: serve un importo positivo, al centesimo' using errcode = 'P0001';
  end if;
  if p_data_scadenza is null or p_data_scadenza < make_date(p_anno, p_mese, 1) or p_data_scadenza > make_date(p_anno, p_mese, 1) + interval '4 months' then
    raise exception 'Scadenza fuori dal periodo: indica la data in cui va pagata' using errcode = 'P0001';
  end if;

  v_quota := public.cassa_edile_quota_buste(p_company, p_anno, p_mese);
  v_desc := format('%s %s %s', v_cassa, v_nomi_mese[p_mese], p_anno);

  select * into v_vers from public.cassa_edile_versamenti
   where company_id = p_company and anno = p_anno and mese = p_mese and cassa = v_cassa for update;

  if v_vers.id is not null then
    select status into v_status from public.scadenze where id = v_vers.scadenza_id;
    if v_status in ('pagata', 'parziale') then
      raise exception 'Questo versamento risulta già pagato: non si modifica' using errcode = 'P0001';
    end if;
    update public.cassa_edile_versamenti
       set importo = p_importo, data_scadenza = p_data_scadenza, riferimento = nullif(btrim(p_riferimento), ''),
           note = nullif(btrim(p_note), ''), quota_lavoratori = (v_quota->>'quota_lavoratori')::numeric,
           buste_con_quota = (v_quota->>'buste')::int, updated_at = now()
     where id = v_vers.id;
    if v_vers.scadenza_id is not null and coalesce(v_status, 'annullata') = 'da_pagare' then
      update public.scadenze set amount = p_importo, due_date = p_data_scadenza, description = v_desc,
             notes = coalesce(nullif(btrim(p_riferimento), ''), 'Denuncia mensile') || '. Versamento alla Cassa Edile.'
       where id = v_vers.scadenza_id;
      v_scad := v_vers.scadenza_id;
    end if;
  else
    insert into public.cassa_edile_versamenti (company_id, anno, mese, cassa, importo, data_scadenza, riferimento, note, quota_lavoratori, buste_con_quota)
    values (p_company, p_anno, p_mese, v_cassa, p_importo, p_data_scadenza, nullif(btrim(p_riferimento), ''), nullif(btrim(p_note), ''),
            (v_quota->>'quota_lavoratori')::numeric, (v_quota->>'buste')::int)
    returning * into v_vers;
  end if;

  if v_scad is null then
    insert into public.scadenze (company_id, tipo, description, amount, due_date, status, is_auto_generated, auto_source, notes)
    values (p_company, 'costo_aziendale', v_desc, p_importo, p_data_scadenza, 'da_pagare', true, 'cassa_edile',
            coalesce(nullif(btrim(p_riferimento), ''), 'Denuncia mensile') || '. Versamento alla Cassa Edile.')
    returning id into v_scad;
    update public.cassa_edile_versamenti set scadenza_id = v_scad where id = v_vers.id;
  end if;

  return jsonb_build_object('versamento_id', v_vers.id, 'scadenza_id', v_scad, 'importo', p_importo,
                            'quota_lavoratori', v_quota->'quota_lavoratori', 'buste', v_quota->'buste');
end;
$$;
comment on function public.cassa_edile_registra(uuid, int, int, numeric, date, text, text, text) is
  'Registra (o aggiorna) il versamento mensile alla Cassa Edile dalla denuncia: importo, scadenza, scadenza nello Scadenzario. Solo titolare; un versamento già pagato non si tocca.';
revoke all on function public.cassa_edile_registra(uuid, int, int, numeric, date, text, text, text) from public, anon;
grant execute on function public.cassa_edile_registra(uuid, int, int, numeric, date, text, text, text) to authenticated, service_role;

-- ── Annullo di un versamento non ancora pagato ─────────────────────────────
create or replace function public.cassa_edile_annulla(p_company uuid, p_versamento uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_vers public.cassa_edile_versamenti;
  v_status text;
begin
  if p_company is null or not (public.e_amministratore_di(p_company) or public.has_role(auth.uid(), 'super_admin'::public.app_role)) then
    raise exception 'Solo il titolare può annullare un versamento' using errcode = 'P0001';
  end if;
  select * into v_vers from public.cassa_edile_versamenti where id = p_versamento and company_id = p_company for update;
  if v_vers.id is null then return false; end if;
  select status into v_status from public.scadenze where id = v_vers.scadenza_id;
  if v_status in ('pagata', 'parziale') then
    raise exception 'Questo versamento risulta già pagato: non si annulla' using errcode = 'P0001';
  end if;
  update public.scadenze set status = 'annullata' where id = v_vers.scadenza_id and status = 'da_pagare';
  delete from public.cassa_edile_versamenti where id = v_vers.id;
  return true;
end;
$$;
revoke all on function public.cassa_edile_annulla(uuid, uuid) from public, anon;
grant execute on function public.cassa_edile_annulla(uuid, uuid) to authenticated, service_role;
