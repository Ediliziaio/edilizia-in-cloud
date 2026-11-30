-- Traccia il periodo effettivamente fatturato: non crea incassi o movimenti.
create table if not exists public.manutenzione_fatture_canone (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  contratto_id uuid not null references public.contratti_manutenzione(id),
  documento_id uuid not null references public.documenti_fiscali(id),
  periodo_dal date not null,
  periodo_al date not null,
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid(),
  check (periodo_dal <= periodo_al),
  unique (contratto_id, periodo_dal, periodo_al),
  unique (documento_id)
);
create index if not exists manutenzione_fatture_canone_contratto_idx on public.manutenzione_fatture_canone(company_id,contratto_id,periodo_dal);
alter table public.manutenzione_fatture_canone enable row level security;
revoke all on public.manutenzione_fatture_canone from public, anon;
grant select, insert on public.manutenzione_fatture_canone to authenticated;
drop policy if exists manutenzione_fatture_canone_leggi on public.manutenzione_fatture_canone;
create policy manutenzione_fatture_canone_leggi on public.manutenzione_fatture_canone for select to authenticated using (
 company_id = (select public.get_my_company_id()) and (select public.has_permission(auth.uid(),'can_view_billing'))
 and exists (select 1 from public.contratti_manutenzione c where c.id=manutenzione_fatture_canone.contratto_id and c.company_id=manutenzione_fatture_canone.company_id)
 and exists (select 1 from public.documenti_fiscali d where d.id=manutenzione_fatture_canone.documento_id and d.company_id=manutenzione_fatture_canone.company_id)
);
drop policy if exists manutenzione_fatture_canone_inserisci on public.manutenzione_fatture_canone;
create policy manutenzione_fatture_canone_inserisci on public.manutenzione_fatture_canone for insert to authenticated with check (
 company_id = (select public.get_my_company_id()) and (select public.has_permission(auth.uid(),'can_view_billing')) and public.puo_gestire_documento_fiscale(company_id,'fattura')
 and not public.utente_sola_lettura(company_id) and created_by=auth.uid()
 and exists (select 1 from public.contratti_manutenzione c where c.id=manutenzione_fatture_canone.contratto_id and c.company_id=manutenzione_fatture_canone.company_id)
 and exists (select 1 from public.documenti_fiscali d where d.id=manutenzione_fatture_canone.documento_id and d.company_id=manutenzione_fatture_canone.company_id and d.deleted_at is null)
);
drop policy if exists manutenzione_fatture_canone_blocco on public.manutenzione_fatture_canone;
create policy manutenzione_fatture_canone_blocco on public.manutenzione_fatture_canone as restrictive for all to authenticated using (not (select public.utente_bloccato())) with check (not (select public.utente_bloccato()));

-- Anche un inserimento diretto deve rispettare la stessa esclusione dei periodi.
create or replace function public.manutenzione_canone_verifica_periodo() returns trigger language plpgsql security invoker set search_path='' as $$
declare v_inizio date;
begin
 select data_inizio into v_inizio from public.contratti_manutenzione where id=new.contratto_id and company_id=new.company_id for update;
 if not found then raise exception 'Contratto non disponibile' using errcode='42501'; end if;
 if new.periodo_dal < v_inizio then raise exception 'Il periodo precede l’inizio del contratto'; end if;
 if exists(select 1 from public.manutenzione_fatture_canone where company_id=new.company_id and contratto_id=new.contratto_id and periodo_dal <= new.periodo_al and periodo_al >= new.periodo_dal) then raise exception 'Il periodo si sovrappone a un canone già fatturato'; end if;
 return new;
end $$;
revoke all on function public.manutenzione_canone_verifica_periodo() from public,anon;
drop trigger if exists manutenzione_canone_periodo on public.manutenzione_fatture_canone;
create trigger manutenzione_canone_periodo before insert on public.manutenzione_fatture_canone for each row execute function public.manutenzione_canone_verifica_periodo();

create or replace function public.manutenzione_crea_fattura_canone(p_contratto uuid,p_dal date,p_al date,p_dati jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_contratto public.contratti_manutenzione%rowtype; v_esistente public.manutenzione_fatture_canone%rowtype; v_doc jsonb; v_id uuid;
begin
 if auth.uid() is null then raise exception 'Accesso richiesto' using errcode='42501'; end if;
 if p_dal is null or p_al is null or p_dal > p_al then raise exception 'Indica un periodo valido'; end if;
 select * into v_contratto from public.contratti_manutenzione where id=p_contratto for update;
 if not found or v_contratto.company_id is distinct from public.get_my_company_id() or public.has_permission(auth.uid(),'can_view_billing') is not true or public.puo_gestire_documento_fiscale(v_contratto.company_id,'fattura') is not true or public.utente_sola_lettura(v_contratto.company_id) is not false or public.utente_bloccato() is not false then raise exception 'Contratto non disponibile' using errcode='42501'; end if;
 if p_dal < v_contratto.data_inizio then raise exception 'Il periodo precede l’inizio del contratto'; end if;
 select * into v_esistente from public.manutenzione_fatture_canone where company_id=v_contratto.company_id and contratto_id=p_contratto and periodo_dal=p_dal and periodo_al=p_al;
 if found then
   if not exists(select 1 from public.documenti_fiscali d where d.id=v_esistente.documento_id and d.company_id=v_contratto.company_id and d.deleted_at is null) then raise exception 'La fattura collegata non è disponibile: verifica prima di riprovare'; end if;
   return jsonb_build_object('id',v_esistente.documento_id,'riutilizzata',true);
 end if;
 if exists(select 1 from public.manutenzione_fatture_canone where company_id=v_contratto.company_id and contratto_id=p_contratto and periodo_dal <= p_al and periodo_al >= p_dal) then raise exception 'Il periodo si sovrappone a un canone già fatturato'; end if;
 if p_dati is null or p_dati->>'tipo' is distinct from 'fattura' or jsonb_typeof(p_dati->'righe') is distinct from 'array' or jsonb_array_length(p_dati->'righe') = 0 then raise exception 'La fattura deve contenere almeno una prestazione'; end if;
 v_doc := public.documento_crea(v_contratto.company_id,p_dati); v_id := (v_doc->>'id')::uuid;
 if coalesce((v_doc->>'riutilizzata')::boolean,false) then raise exception 'Esiste già una bozza non collegata: verifica prima di creare la fattura'; end if;
 if v_id is null or not exists(select 1 from public.documenti_fiscali d where d.id=v_id and d.company_id=v_contratto.company_id and d.deleted_at is null) then raise exception 'Fattura non disponibile dopo la creazione'; end if;
 insert into public.manutenzione_fatture_canone(company_id,contratto_id,documento_id,periodo_dal,periodo_al) values(v_contratto.company_id,p_contratto,v_id,p_dal,p_al);
 return v_doc;
end $$;
revoke all on function public.manutenzione_crea_fattura_canone(uuid,date,date,jsonb) from public,anon;
grant execute on function public.manutenzione_crea_fattura_canone(uuid,date,date,jsonb) to authenticated;
notify pgrst, 'reload schema';
