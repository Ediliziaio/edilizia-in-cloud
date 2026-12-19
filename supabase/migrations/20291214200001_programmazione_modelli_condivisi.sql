-- Dopo programmazione_operativa. Solo testi creati esplicitamente per la condivisione.
create table private.programmazione_modelli_condivisi (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null references public.companies(id) on delete cascade,
 nome text not null check(length(btrim(nome)) between 1 and 80),
 testo text not null check(length(btrim(testo)) between 1 and 16000)
);
create unique index programmazione_condivisi_nome on private.programmazione_modelli_condivisi(company_id,lower(nome));
alter table private.programmazione_modelli_condivisi enable row level security;
revoke all on private.programmazione_modelli_condivisi from public, anon, authenticated;

create function private.programmazione_modelli_condivisi(p_company_id uuid,p_nome text,p_testo text,p_elimina uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare modifica boolean := p_nome is not null or p_testo is not null or p_elimina is not null;
begin
 perform private.programmazione_incarichi_autorizza(p_company_id,true);
 if auth.uid() is null or not exists(select from private.programmazione_opzioni where company_id=p_company_id
   and attiva and disponibile and not (nascosti ? 'modelli')) then raise insufficient_privilege; end if;
 if modifica then
  if not coalesce(public.e_amministratore_di(p_company_id) and not public.utente_sola_lettura(p_company_id),false)
   then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_company_id::text,1412));
  if p_elimina is not null and p_nome is null and p_testo is null then
   delete from private.programmazione_modelli_condivisi where company_id=p_company_id and id=p_elimina;
  elsif p_elimina is null and p_nome is not null and p_testo is not null then
   if (select count(*) from private.programmazione_modelli_condivisi where company_id=p_company_id)>=50
    then raise exception 'Limite di 50 modelli aziendali raggiunto.' using errcode='22023'; end if;
   insert into private.programmazione_modelli_condivisi(company_id,nome,testo) values(p_company_id,btrim(p_nome),p_testo);
  else raise invalid_parameter_value;
  end if;
 end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'nome',nome,'testo',testo) order by nome),'[]'::jsonb)
   from private.programmazione_modelli_condivisi where company_id=p_company_id);
end $$;
create function public.programmazione_modelli_condivisi(p_company_id uuid,p_nome text default null,p_testo text default null,p_elimina uuid default null)
returns jsonb language sql security invoker set search_path='' as $$
 select private.programmazione_modelli_condivisi(p_company_id,p_nome,p_testo,p_elimina)
$$;
revoke all on function private.programmazione_modelli_condivisi(uuid,text,text,uuid),public.programmazione_modelli_condivisi(uuid,text,text,uuid) from public,anon;
grant execute on function private.programmazione_modelli_condivisi(uuid,text,text,uuid),public.programmazione_modelli_condivisi(uuid,text,text,uuid) to authenticated;
