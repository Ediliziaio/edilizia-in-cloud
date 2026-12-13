-- SAL: il committente firma col sistema di firma elettronica avanzata (codice OTP), non con il solo nome.
-- Il verbale si congela in PDF (sal_records.firma_pdf_path) e la richiesta di firma lo punta (signature_requests.sal_id).
-- A firma avvenuta il SAL passa a «firmato» e nella tabella dei link resta la riga firmata, che SalTab e il verbale già leggono.
set local lock_timeout = '3s';

alter table public.sal_records add column if not exists firma_pdf_path text;

alter table public.signature_requests add column if not exists sal_id uuid references public.sal_records(id) on delete set null;
create index if not exists signature_requests_sal on public.signature_requests (sal_id) where sal_id is not null;
grant select (sal_id) on public.signature_requests to authenticated;

do $$
declare r record;
begin
  for r in select conname from pg_constraint where conrelid = 'public.signature_requests'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%tipo_documento%' loop
    execute format('alter table public.signature_requests drop constraint %I', r.conname);
  end loop;
end $$;
alter table public.signature_requests add constraint signature_requests_tipo_documento_check
  check (tipo_documento = any (array['order','quote','sessione','odv','fv','subappalto','rendiconto','sal'])) not valid;
alter table public.signature_requests validate constraint signature_requests_tipo_documento_check;

create or replace function public.sal_firmato_dalla_richiesta() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.sal_id is not null and new.status = 'signed' and old.status is distinct from 'signed' then
    update public.sal_records set stato = 'firmato' where id = new.sal_id and stato in ('emesso', 'approvato');
    -- La riga firmata nella tabella dei link: da lì la leggono la scheda SAL e il verbale.
    insert into public.sal_signature_tokens (sal_id, company_id, expires_at, signed_at, signed_by_name, signed_by_ip)
    values (new.sal_id, new.company_id, now(), coalesce(new.signed_at, now()), new.signer_name, new.firma_ip::text);
  end if;
  return new;
end; $$;
revoke all on function public.sal_firmato_dalla_richiesta() from public, anon, authenticated;
drop trigger if exists trg_sal_firmato_dalla_richiesta on public.signature_requests;
create trigger trg_sal_firmato_dalla_richiesta after update of status on public.signature_requests
  for each row execute function public.sal_firmato_dalla_richiesta();
