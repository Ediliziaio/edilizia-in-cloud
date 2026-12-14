create table if not exists public.nomi_xml_importati (
  invoice_id uuid primary key references public.invoices(id) on delete cascade,
  company_id uuid not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  nome text not null check (nome ~* '^[a-z]{2}[a-z0-9]{2,28}_[a-z0-9]{1,5}[.]xml([.]p7m)?$'),
  unique(company_id, sha256)
);
alter table public.nomi_xml_importati enable row level security;
revoke all on public.nomi_xml_importati from public, anon, authenticated;
grant select on public.nomi_xml_importati to authenticated;
drop policy if exists nomi_xml_lettura on public.nomi_xml_importati;
create policy nomi_xml_lettura on public.nomi_xml_importati for select to authenticated
using (exists (select 1 from public.invoices i where i.id=nomi_xml_importati.invoice_id
  and i.company_id=nomi_xml_importati.company_id and i.deleted_at is null and i.external_xml_url is not null));
