-- Solo Supabase locale. L'identità viene creata da GoTrue tramite il gateway.
begin;
set local search_path=eic_servizi,public;
alter table accessi_partner add column if not exists attivo boolean not null default true;
create unique index if not exists unico_account_partner on accessi_partner(partner_id);

create or replace function public.accesso_servizi_partner(chiave text, collega uuid default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,eic_servizi as $$
declare indirizzo text; identificativo uuid; esistente uuid;
begin
 if auth.uid() is null or not coalesce(public.is_super_admin(auth.uid()),false) then raise exception 'Accesso negato'; end if;
 select lower(trim(p.dati->>'email')) into strict indirizzo from partner p where p.id=chiave for update;
 if coalesce(indirizzo,'')='' then raise exception 'Email mancante'; end if;
 select utente into identificativo from accessi_partner where partner_id=chiave;
 select id into esistente from auth.users where lower(email)=indirizzo;
 if esistente is not null and not exists(
   select 1 from auth.users u where u.id=esistente and u.raw_app_meta_data->>'eic_partner_locale'=chiave
   and not exists (select 1 from public.user_roles r where r.user_id=u.id)
 ) then raise exception 'Email occupata';end if;
 if identificativo is not null and identificativo is distinct from esistente then raise exception 'Account non corrispondente';end if;
 if collega is not null then
   if collega is distinct from esistente then raise exception 'Account non corrispondente';end if;
   insert into accessi_partner(utente,partner_id) values(collega,chiave) on conflict(partner_id) do nothing;
 end if;
 return jsonb_build_object('email',indirizzo,'id',esistente);
end $$;
revoke all on function public.accesso_servizi_partner(text,uuid) from public,anon;
grant execute on function public.accesso_servizi_partner(text,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
