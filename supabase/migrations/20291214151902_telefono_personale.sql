-- Riempie solo la scheda HR. Non autorizza retroattivamente nuovi mittenti.
with fonti as (
 select h.id,h.company_id,coalesce(nullif(trim(p.phone),''),nullif(trim(e.phone),'')) tel
 from public.hr_profili h
 left join public.employees e on e.id=h.employee_id and e.company_id=h.company_id
 left join public.profiles p on p.id=coalesce(h.user_id,e.user_id) and p.company_id=h.company_id
 where nullif(trim(h.telefono),'') is null
 and (e.user_id is null or h.user_id is null or e.user_id=h.user_id)
 and (nullif(trim(e.phone),'') is null or nullif(trim(p.phone),'') is null or e.phone=p.phone)
)
update public.hr_profili h set telefono=f.tel,updated_at=now() from fonti f
 where f.id=h.id and f.company_id=h.company_id and f.tel is not null;

create function public.allinea_telefono_personale() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 c uuid:=new.company_id; u uuid; e uuid; h uuid; tel text;
begin
 if c is null or pg_trigger_depth()>1 then return new; end if;
 if tg_table_name='hr_profili' then
   h:=new.id; e:=new.employee_id; u:=new.user_id; tel:=nullif(trim(new.telefono),'');
   if tg_op='UPDATE' and new.telefono is not distinct from old.telefono
     and new.user_id is not distinct from old.user_id and new.employee_id is not distinct from old.employee_id then return new; end if;
 elsif tg_table_name='employees' then
   e:=new.id; u:=new.user_id; tel:=nullif(trim(new.phone),'');
   if tg_op='UPDATE' and new.phone is not distinct from old.phone and new.user_id is not distinct from old.user_id then return new; end if;
 else
   u:=new.id; tel:=nullif(trim(new.phone),'');
   if tg_op='UPDATE' and new.phone is not distinct from old.phone then return new; end if;
 end if;
 -- Chi modifica la propria anagrafica HR non può attribuirsi il telefono di un altro account.
 if not (coalesce(auth.role()='service_role',false) or coalesce(public.e_amministratore_di(c),false)
   or (tg_table_name='profiles' and auth.uid() is not null and auth.uid()=u)) then return new; end if;
 if e is not null then
   select coalesce(u,x.user_id) into u from public.employees x where x.id=e and x.company_id=c
    and (u is null or x.user_id is null or x.user_id=u);
   if not found then return new; end if;
 elsif u is not null then
   if (select count(*) from public.employees x where x.company_id=c and x.user_id=u)>1 then return new; end if;
   select x.id into e from public.employees x where x.company_id=c and x.user_id=u;
 end if;
 if u is null and e is null then return new; end if;
 if (select count(*) from public.hr_profili x where x.company_id=c and (x.user_id=u or x.employee_id=e))>1 then return new; end if;
 if exists(select from public.hr_profili x where x.company_id=c and (x.user_id=u or x.employee_id=e)
   and ((u is not null and x.user_id is not null and x.user_id<>u) or (e is not null and x.employee_id is not null and x.employee_id<>e))) then return new; end if;
 -- Al collegamento importa l'account esistente, senza sostituire numeri discordanti.
 if tg_op='INSERT' or (tg_table_name='hr_profili' and (to_jsonb(new)->>'user_id' is distinct from to_jsonb(old)->>'user_id'
   or to_jsonb(new)->>'employee_id' is distinct from to_jsonb(old)->>'employee_id'))
   or (tg_table_name='employees' and to_jsonb(new)->>'user_id' is distinct from to_jsonb(old)->>'user_id') then
   if u is not null then
     select nullif(trim(x.phone),'') into tel from public.profiles x where x.id=u and x.company_id=c;
   end if;
   if tel is null then return new; end if;
   update public.hr_profili x set telefono=tel,updated_at=now() where x.company_id=c and (x.user_id=u or x.employee_id=e) and nullif(trim(x.telefono),'') is null;
   update public.employees x set phone=tel where x.company_id=c and x.id=e and x.user_id=u and nullif(trim(x.phone),'') is null;
   return new;
 end if;
 if tg_table_name<>'profiles' then
   update public.profiles x set phone=tel where x.company_id=c and x.id=u and x.phone is distinct from tel;
 end if;
 if tg_table_name<>'employees' then
   update public.employees x set phone=tel where x.company_id=c and x.id=e and (x.user_id=u or x.user_id is null) and x.phone is distinct from tel;
 end if;
 if tg_table_name<>'hr_profili' then
   update public.hr_profili x set telefono=tel,updated_at=now() where x.company_id=c and (x.user_id=u or x.employee_id=e) and x.telefono is distinct from tel;
 end if;
 return new;
end $$;
revoke all on function public.allinea_telefono_personale() from public,anon,authenticated;
create trigger wa_allinea_telefono after insert or update of phone on public.profiles for each row execute function public.allinea_telefono_personale();
create trigger wa_allinea_telefono after insert or update of telefono,user_id,employee_id on public.hr_profili for each row execute function public.allinea_telefono_personale();
create trigger wa_allinea_telefono after insert or update of phone,user_id on public.employees for each row execute function public.allinea_telefono_personale();
