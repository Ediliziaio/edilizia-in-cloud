-- «Riporta in bozza»: un rendiconto segnato mandato per sbaglio, o a cui manca una giornata, torna
-- correggibile finché il committente non l'ha accettato (22/12/2026).
--
-- Prima dall'app non si poteva. Dal browser invece bastava un UPDATE di stato, senza controlli né
-- traccia: ora il passaggio mandato → bozza è ammesso solo dalla funzione, che chiede il motivo.
-- Non si riapre se c'è una fattura agganciata, un link di firma aperto o una ritenuta già svincolata.

-- 1. La traccia: resta anche se poi la bozza viene annullata e il rendiconto non esiste più.
create table if not exists public.appalto_sal_riaperture (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  appalto_sal_id uuid references public.appalto_sal(id) on delete set null,
  committente_id uuid references public.profiles(id) on delete set null,
  numero integer not null,
  evento text not null default 'bozza' check (evento in ('bozza', 'accettazione')),
  motivo text not null,
  mandato_il timestamptz,
  -- Chi aveva accettato, quando e come: resta scritto anche se l'accettazione si annulla.
  accettazione jsonb,
  riaperto_da uuid,
  riaperto_da_nome text,
  riaperto_il timestamptz not null default now()
);
create index if not exists appalto_sal_riaperture_sal on public.appalto_sal_riaperture (appalto_sal_id);
create index if not exists appalto_sal_riaperture_azienda on public.appalto_sal_riaperture (company_id);
create index if not exists appalto_sal_riaperture_committente on public.appalto_sal_riaperture (committente_id);
alter table public.appalto_sal_riaperture enable row level security;
revoke all on public.appalto_sal_riaperture from public, anon, authenticated;
grant select on public.appalto_sal_riaperture to authenticated;
grant all on public.appalto_sal_riaperture to service_role;

-- Chi vede il rendiconto vede le sue riaperture; di quelli annullati, solo l'amministratore.
drop policy if exists appalto_sal_riaperture_lettura on public.appalto_sal_riaperture;
create policy appalto_sal_riaperture_lettura on public.appalto_sal_riaperture for select to authenticated
using (
  not (select public.utente_bloccato())
  and (exists (select 1 from public.appalto_sal s where s.id = appalto_sal_riaperture.appalto_sal_id)
       or public.e_amministratore_di(company_id))
);

-- 2. Una ritenuta annullata può restare senza rendiconto: il registro fiscale non si cancella.
alter table public.ritenute_garanzia drop constraint if exists ritenute_garanzia_riferimento_check;
alter table public.ritenute_garanzia add constraint ritenute_garanzia_riferimento_check check (
  (direzione = 'passiva' and (contratto_id is not null or order_id is not null))
  or (direzione = 'attiva' and (order_id is not null or appalto_sal_id is not null or stato = 'annullata'))
);

-- 3. I controlli stanno nel trigger, così valgono da qualunque strada arrivi la modifica.
create or replace function public.appalto_sal_riapri_controlli() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_motivo text := btrim(coalesce(current_setting('eic.sal_riapertura_motivo', true), ''));
  v_ritenuta record;
  v_nome text;
begin
  if current_setting('eic.sal_riapertura_id', true) is distinct from old.id::text or length(v_motivo) < 3 then
    raise exception 'Per riportare in bozza un rendiconto mandato serve il motivo.' using errcode = '42501';
  end if;
  if old.documento_fiscale_id is not null then
    raise exception 'C''è una fattura collegata: staccala prima di riportare in bozza il rendiconto.' using errcode = '23514';
  end if;
  if exists (select 1 from public.signature_requests q
              where q.appalto_sal_id = old.id and q.status in ('pending', 'otp_verified', 'signed')) then
    raise exception 'Il rendiconto è in firma: ritira prima il link.' using errcode = '23514';
  end if;

  for v_ritenuta in select r.id, r.stato, r.note from public.ritenute_garanzia r
                     where r.appalto_sal_id = old.id for update loop
    if v_ritenuta.stato in ('svincolata', 'persa') then
      raise exception 'La ritenuta di questo rendiconto è già chiusa nel registro: non si può riportare in bozza.' using errcode = '23514';
    end if;
    if v_ritenuta.stato = 'trattenuta' and public.e_amministratore_di(old.company_id) is distinct from true then
      raise exception 'La ritenuta è già nel registro: può riportarlo in bozza solo un amministratore.' using errcode = '42501';
    end if;
    -- Si sgancia, così al prossimo invio la ritenuta si registra di nuovo con l'importo giusto.
    update public.ritenute_garanzia
       set stato = 'annullata', appalto_sal_id = null,
           note = concat_ws(' · ', nullif(btrim(coalesce(v_ritenuta.note, '')), ''),
                            format('Annullata: rendiconto riportato in bozza (%s)', v_motivo))
     where id = v_ritenuta.id;
  end loop;

  select coalesce(nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), nullif(btrim(p.business_name), ''))
    into v_nome from public.profiles p where p.id = auth.uid();
  insert into public.appalto_sal_riaperture
    (company_id, appalto_sal_id, committente_id, numero, motivo, mandato_il, riaperto_da, riaperto_da_nome)
  values (old.company_id, old.id, old.committente_id, old.numero, v_motivo, old.inviato_at, auth.uid(), v_nome);

  -- Al prossimo «Mandato» vale la data nuova.
  new.inviato_at := null;
  return new;
end $$;
revoke all on function public.appalto_sal_riapri_controlli() from public, anon, authenticated;

drop trigger if exists trg_appalto_sal_riapri on public.appalto_sal;
create trigger trg_appalto_sal_riapri before update of stato on public.appalto_sal
  for each row when (old.stato = 'inviato' and new.stato = 'bozza')
  execute function public.appalto_sal_riapri_controlli();

-- 4. La funzione del pulsante. Invoker: chi può farlo lo decidono le regole di appalto_sal.
create or replace function public.appalto_sal_riporta_in_bozza(p_id uuid, p_motivo text) returns void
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
  if v_stato <> 'inviato' then
    raise exception 'Si riporta in bozza solo un rendiconto mandato e non ancora accettato.' using errcode = '23514';
  end if;
  perform set_config('eic.sal_riapertura_id', p_id::text, true);
  perform set_config('eic.sal_riapertura_motivo', left(btrim(p_motivo), 500), true);
  update public.appalto_sal set stato = 'bozza' where id = p_id;
  perform set_config('eic.sal_riapertura_id', '', true);
end $$;
revoke all on function public.appalto_sal_riporta_in_bozza(uuid, text) from public, anon;
grant execute on function public.appalto_sal_riporta_in_bozza(uuid, text) to authenticated;

notify pgrst, 'reload schema';
