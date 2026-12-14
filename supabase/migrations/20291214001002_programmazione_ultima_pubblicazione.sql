-- Conserva solo l'ultima impronta per campo, senza una seconda copia di note o indirizzi.
create table private.programmazione_ultima_pubblicazione (
 giornata_id uuid primary key references public.programmazione_giornate(id) on delete cascade,
 pubblicata_at timestamptz not null,
 impronte jsonb not null
);
alter table private.programmazione_ultima_pubblicazione enable row level security;
revoke all on private.programmazione_ultima_pubblicazione from public, anon, authenticated;

create function private.programmazione_impronte(p_giornata uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_object_agg(i.id,jsonb_build_object(
   'Orari',md5(jsonb_build_array(i.inizio,i.fine,i.momento)::text),
   'Squadra',md5(jsonb_build_array(i.capo_hr_profilo_id,i.servono,i.richiede,
      (select jsonb_agg(p.hr_profilo_id order by p.hr_profilo_id) from public.programmazione_persone p where p.intervento_id=i.id),
      (select jsonb_agg(e.external_team_id order by e.external_team_id) from public.programmazione_esterni e where e.intervento_id=i.id))::text),
   'Mezzi',md5(coalesce((select jsonb_agg(m.mezzo_id order by m.mezzo_id)::text from public.programmazione_mezzi m where m.intervento_id=i.id),'[]')),
   'Lavoro',md5(jsonb_build_array(i.tipo,i.titolo,i.codice,i.order_id,i.fonte_id,i.fase_id,i.fase_assistenza_id,i.fase_manutenzione_id,i.posizione)::text),
   'Indirizzo',md5(jsonb_build_array(i.indirizzo,i.lat,i.lng)::text),
   'Istruzioni',md5(coalesce(i.note,''))
 )), '{}'::jsonb) from public.programmazione_interventi i where i.giornata_id=p_giornata
$$;
revoke all on function private.programmazione_impronte(uuid) from public,anon,authenticated;

create function private.programmazione_memorizza_pubblicazione()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into private.programmazione_ultima_pubblicazione values(new.id,new.pubblicata_at,private.programmazione_impronte(new.id))
 on conflict (giornata_id) do update set pubblicata_at=excluded.pubblicata_at,impronte=excluded.impronte;
 return new;
end $$;
revoke all on function private.programmazione_memorizza_pubblicazione() from public,anon,authenticated;
create trigger programmazione_memorizza_pubblicazione after update of pubblicata_at on public.programmazione_giornate
 for each row when(new.stato='pubblicata' and new.pubblicata_at is not null and not new.modificata_dopo)
 execute function private.programmazione_memorizza_pubblicazione();

create function private.programmazione_variazioni(p_company_id uuid,p_giorno date,p_versione integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare g public.programmazione_giornate; prima jsonb; ora jsonb;
begin
 perform private.programmazione_incarichi_autorizza(p_company_id,true);
 select * into g from public.programmazione_giornate where company_id=p_company_id and giorno=p_giorno;
 if g.id is null or g.versione is distinct from p_versione then raise exception 'Ricarica la giornata' using errcode='PT409'; end if;
 if exists(select from public.programmazione_interventi i left join public.orders o on o.id=i.order_id and o.company_id=p_company_id
   where i.giornata_id=g.id and (public.commercial_ancestor_access(p_company_id,to_jsonb(i),'view') is not true or
    (i.order_id is not null and (o.id is null or (public.can_see_order(o.id,o.assigned_to,o.destination_warehouse_id)
    and private.programmazione_scope_cantiere(p_company_id,o.id)) is not true)))) then raise insufficient_privilege; end if;
 select impronte into prima from private.programmazione_ultima_pubblicazione where giornata_id=g.id and pubblicata_at=g.pubblicata_at;
 if prima is null then return null; end if;
 ora:=private.programmazione_impronte(g.id);
 return jsonb_build_object(
  'rimosse',(select count(*) from jsonb_object_keys(prima) k where not ora ? k),
  'schede',coalesce((select jsonb_agg(jsonb_build_object('id',r.key,'nuova',not prima ? r.key,
    'campi',coalesce((select jsonb_agg(f.key order by f.key) from jsonb_each(r.value) f where f.value is distinct from prima->r.key->f.key),'[]'::jsonb)))
    from jsonb_each(ora) r where r.value is distinct from prima->r.key),'[]'::jsonb));
end $$;
create function public.programmazione_variazioni(p_company_id uuid,p_giorno date,p_versione integer)
returns jsonb language sql security invoker set search_path='' as $$
 select private.programmazione_variazioni(p_company_id,p_giorno,p_versione)
$$;
revoke all on function private.programmazione_variazioni(uuid,date,integer),public.programmazione_variazioni(uuid,date,integer) from public,anon;
grant execute on function private.programmazione_variazioni(uuid,date,integer),public.programmazione_variazioni(uuid,date,integer) to authenticated;
