-- Cronologia minima delle revisioni. Nessun contenuto delle schede o degli appunti.
create table private.programmazione_storico_giorno (
 id bigint generated always as identity primary key,
 giornata_id uuid not null references public.programmazione_giornate(id) on delete cascade,
 autore uuid references public.profiles(id) on delete set null,
 istante timestamptz not null default clock_timestamp(),
 versione integer not null,
 pubblicazione boolean not null
);
create index programmazione_storico_giorno_ultime on private.programmazione_storico_giorno(giornata_id,id desc);
alter table private.programmazione_storico_giorno enable row level security;
revoke all on private.programmazione_storico_giorno from public,anon,authenticated;

create function private.programmazione_registra_revisione() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into private.programmazione_storico_giorno(giornata_id,autore,versione,pubblicazione)
 values(new.id,(select id from public.profiles where id=auth.uid() and company_id=new.company_id),
        new.versione,new.pubblicata_at is distinct from old.pubblicata_at and new.stato='pubblicata');
 return new;
end $$;
revoke all on function private.programmazione_registra_revisione() from public,anon,authenticated;
create trigger programmazione_registra_revisione after update of versione,pubblicata_at on public.programmazione_giornate
 for each row when(new.versione is distinct from old.versione or new.pubblicata_at is distinct from old.pubblicata_at)
 execute function private.programmazione_registra_revisione();

create function private.programmazione_storico(p_company_id uuid,p_giorno date,p_versione integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 -- Stessi controlli su permessi, revisione, magazzino e ambito commerciale delle variazioni.
 perform private.programmazione_variazioni(p_company_id,p_giorno,p_versione);
 return (select coalesce(jsonb_agg(jsonb_build_object(
   'autore',coalesce(nullif(trim(concat_ws(' ',p.first_name,p.last_name)),''),'Autore non disponibile'),
   'istante',s.istante,'versione',s.versione,'pubblicazione',s.pubblicazione) order by s.id desc),'[]'::jsonb)
   from (select h.* from private.programmazione_storico_giorno h
     join public.programmazione_giornate g on g.id=h.giornata_id
     where g.company_id=p_company_id and g.giorno=p_giorno order by h.id desc limit 30) s
   left join public.profiles p on p.id=s.autore and p.company_id=p_company_id);
end $$;
create function public.programmazione_storico(p_company_id uuid,p_giorno date,p_versione integer) returns jsonb
language sql stable security invoker set search_path='' as $$
 select private.programmazione_storico(p_company_id,p_giorno,p_versione)
$$;
revoke all on function private.programmazione_storico(uuid,date,integer),public.programmazione_storico(uuid,date,integer) from public,anon;
grant execute on function private.programmazione_storico(uuid,date,integer),public.programmazione_storico(uuid,date,integer) to authenticated;
