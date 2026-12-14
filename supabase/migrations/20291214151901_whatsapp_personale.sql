-- Amministrazione e invii solo attraverso la funzione autenticata.
create table public.wa_personale_accessi (
 company_id uuid not null references public.companies(id) on delete cascade,
 soggetto text not null,
 modo text not null check (modo in ('ruolo','lettura','sospeso')),
 autore uuid not null,
 aggiornato timestamptz not null default now(),
 primary key(company_id,soggetto)
);
create table public.wa_personale_avvisi (
 company_id uuid not null references public.companies(id) on delete cascade,
 linea uuid not null references public.ai_whatsapp_numbers(id) on delete cascade,
 soggetto text not null,
 telefono text not null,
 autore uuid not null,
 stato text not null default 'in_corso' check (stato in ('in_corso','accettato','incerto','rifiutato')),
 creato timestamptz not null default now(),
 primary key(company_id,linea,telefono)
);
alter table public.wa_personale_accessi enable row level security;
alter table public.wa_personale_avvisi enable row level security;
revoke all on public.wa_personale_accessi, public.wa_personale_avvisi from public, anon, authenticated;
grant select,insert,update on public.wa_personale_accessi, public.wa_personale_avvisi to service_role;

-- Solo la funzione di servizio legge questa rubrica. Nessun contatto CRM.
create function public.wa_personale_rubrica(azienda uuid)
returns table(chiave text, dip uuid, utente uuid, nome text, telefono text, profilo uuid)
language sql stable security invoker set search_path = public, pg_temp as $$
 select 'e:'||e.id,e.id,e.user_id,concat_ws(' ',e.first_name,e.last_name),
   coalesce(nullif(trim(e.phone_whatsapp),''),nullif(trim(e.phone),''),p.phone),
   (select h.id from hr_profili h where h.company_id=azienda and h.employee_id=e.id limit 1)
 from employees e left join profiles p on p.id=e.user_id and p.company_id=azienda
 where e.company_id=azienda
 union all
 select 'u:'||p.id,null::uuid,p.id,concat_ws(' ',p.first_name,p.last_name),p.phone,
   (select h.id from hr_profili h where h.company_id=azienda and h.user_id=p.id limit 1)
 from profiles p where p.company_id=azienda and not exists
 (select from employees e where e.company_id=azienda and e.user_id=p.id)
 and exists(select from user_roles r where r.user_id=p.id and r.role::text in
 ('company_admin','super_admin','company_staff','accountant','salesperson','call_center','employee','worker','subcontractor'));
$$;
revoke all on function public.wa_personale_rubrica(uuid) from public, anon, authenticated;
grant execute on function public.wa_personale_rubrica(uuid) to service_role;

-- Campo di solo transito. Eseguito dopo trg_dipendente_da_scheda, nello stesso inserimento.
alter table public.hr_profili add column wa_iniziale text;
create function public.hr_numero_operativo() returns trigger
language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 if new.wa_iniziale is null then return new; end if;
 if not coalesce(public.e_amministratore_di(new.company_id),false)
    or new.wa_iniziale !~ '^\+[1-9][0-9]{7,14}$' or new.lavora_in_cantiere is not true then
   raise exception 'Numero operativo o autorizzazione non validi';
 end if;
 update public.employees set phone_whatsapp=new.wa_iniziale
 where id=new.employee_id and company_id=new.company_id and user_id is null
 and nullif(trim(phone_whatsapp),'') is null;
 if not found then raise exception 'Verifica il numero sulla scheda dipendente esistente'; end if;
 new.wa_iniziale:=null;
 return new;
end $$;
create trigger trg_wa_numero_iniziale before insert on public.hr_profili
 for each row execute function public.hr_numero_operativo();
alter table public.hr_profili add constraint wa_solo_transito check (wa_iniziale is null);
