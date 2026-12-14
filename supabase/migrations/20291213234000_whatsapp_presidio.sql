begin;
-- Only service-originated webhook rows enter this journal. No message bodies.
create table public.wa_care_block (
 company_id uuid references public.companies on delete cascade, destination text not null,
 received timestamptz not null default now(), primary key(company_id,destination)
);
create table public.wa_care_inbox (
 id uuid primary key references public.whatsapp_messages on delete cascade,
 due timestamptz not null default now()+interval '2 minutes', attempts int not null default 0,
 issue text, stop boolean not null
);
create index wa_care_due on public.wa_care_inbox(due);
alter table public.wa_care_block enable row level security;
alter table public.wa_care_inbox enable row level security;
revoke all on public.wa_care_block,public.wa_care_inbox from public,anon,authenticated;
grant select,insert,update,delete on public.wa_care_block,public.wa_care_inbox to service_role;
create function public.wa_care_key(c uuid,phone text) returns text language sql immutable strict set search_path='' as $$
 select md5(c::text||':'||case when d ~ '^0039' then substr(d,3) when d ~ '^3[0-9]{9}$' or d ~ '^0[1-9]' then '39'||d else d end)
 from (select regexp_replace(phone,'[^0-9]','','g') d) x
$$;
create function public.wa_care_consent(p_company uuid,p_phone text,p_stop boolean default false)
returns boolean language plpgsql security invoker set search_path='' as $$
declare k text:=public.wa_care_key(p_company,p_phone);
begin
 if k is null or p_phone !~ '[0-9]' then return false; end if;
 if p_stop then
   insert into public.wa_care_block values(p_company,k,now())
   on conflict(company_id,destination) do update set received=excluded.received;
   return false;
 end if;
 return not exists(select from public.wa_care_block where company_id=p_company and destination=k);
end $$;
revoke all on function public.wa_care_consent from public,anon,authenticated;
grant execute on function public.wa_care_consent to service_role;

create function public.wa_care_capture() returns trigger language plpgsql security definer set search_path='' as $$
declare settings jsonb; revoked boolean:=new.metadata->>'care_intake'='stop';
begin
 if auth.role() is distinct from 'service_role' or new.direction<>'inbound'
    or coalesce(new.metadata->>'care_intake','') not in ('stop','message') then return new; end if;
 select operational_settings into settings from public.ai_whatsapp_numbers
 where id=new.wa_number_id and company_id=new.company_id and purpose='assistenza' and deleted_at is null;
 if not found then return new; end if;
 if revoked then
   perform public.wa_care_consent(new.company_id,new.from_phone,true);
 elsif not coalesce(settings->>'care_mode'='review' or
    (settings->'bot_enabled'='true'::jsonb and coalesce(settings->>'care_mode','safe')='safe'),false)
    or not public.wa_care_consent(new.company_id,new.from_phone) then return new;
 end if;
 insert into public.wa_care_inbox(id,stop) values(new.id,revoked) on conflict do nothing;
 return new;
end $$;
revoke all on function public.wa_care_capture from public,anon,authenticated;
create trigger wa_care_capture after insert on public.whatsapp_messages for each row
 when (new.direction='inbound' and new.metadata->>'care_intake' is not null) execute function public.wa_care_capture();

-- Recovery is review-only. Never replay a model request, CRM automation or external send.
create function public.wa_care_recover() returns integer language plpgsql security invoker set search_path='' as $$
declare r record; n int:=0;
begin
 for r in select i.id,i.stop,m.company_id,m.contact_id,m.from_phone,m.metadata,m.wa_number_id
   from public.wa_care_inbox i join public.whatsapp_messages m on m.id=i.id
   where i.due<=now() order by i.due limit 100 for update of i skip locked
 loop
   begin
    if r.contact_id is null then
      -- Only repair an exact, unambiguous telephone match. Never infer identity from a name.
      select case when count(*)=1 then min(id::text)::uuid end into r.contact_id
       from public.marketing_contacts where company_id=r.company_id and deleted_at is null
       and public.wa_care_key(company_id,phone)=public.wa_care_key(company_id,r.from_phone);
      if r.contact_id is null then raise exception 'missing_contact'; end if;
      update public.whatsapp_messages set contact_id=r.contact_id where id=r.id and company_id=r.company_id and contact_id is null;
      if not found then raise exception 'missing_contact'; end if;
    end if;
    if r.stop then
      update public.marketing_contacts set opt_out=true,optout_whatsapp=true,opt_out_at=now()
      where id=r.contact_id and company_id=r.company_id and deleted_at is null
       and public.wa_care_key(company_id,phone)=public.wa_care_key(company_id,r.from_phone)
       and (opt_out is not true or optout_whatsapp is not true);
      if not exists(select from public.marketing_contacts where company_id=r.company_id and id=r.contact_id
          and public.wa_care_key(company_id,phone)=public.wa_care_key(company_id,r.from_phone)
          and deleted_at is null and opt_out and optout_whatsapp) then raise exception 'missing_contact'; end if;
    elsif not exists(select from public.wa_assistenza_turni where message_id=r.id)
        and public.wa_care_consent(r.company_id,r.from_phone) then
      if not exists(select from public.marketing_contacts where company_id=r.company_id and id=r.contact_id
          and deleted_at is null and public.wa_care_key(company_id,phone)=public.wa_care_key(company_id,r.from_phone))
        then raise exception 'missing_contact'; end if;
      if exists(select from public.marketing_contacts where id=r.contact_id and company_id=r.company_id
        and not coalesce(opt_out or optout_whatsapp or unsubscribed,false)) then
        perform public.wa_assistenza_registra(r.id,case when r.metadata->>'care_rule' in ('urgenza','reclamo','priorita')
          then r.metadata->>'care_rule' else 'verifica' end,false);
      end if;
    end if;
    delete from public.wa_care_inbox where id=r.id;
    n:=n+1;
   exception when others then
    update public.wa_care_inbox set attempts=attempts+1,due=now()+least(attempts+1,60)*interval '1 minute',
      issue=case when sqlerrm='missing_contact' then 'contact' else 'database' end where id=r.id;
    raise warning 'Assistenza WhatsApp, recupero da verificare (%)',sqlstate;
   end;
 end loop;
 return n;
end $$;
revoke all on function public.wa_care_recover from public,anon,authenticated;
grant execute on function public.wa_care_recover to service_role;
do $$begin
 if to_regnamespace('cron') is not null then
   perform cron.schedule('wa-care-recovery','* * * * *','select public.wa_care_recover()');
 end if;
end$$;
commit;
