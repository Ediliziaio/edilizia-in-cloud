-- Solo laboratorio locale. Importi al netto IVA, in centesimi.
begin;
create table if not exists eic_servizi.movimenti (
 id uuid primary key, pratica uuid not null references public.eic_servizi_richieste(id),
 giorno date not null, tipo text not null check(tipo in ('Incasso','Rimborso','Costo','Storno costo')),
 importo integer not null check(importo>0 or (tipo='Costo' and importo=0)),
 partner text not null, demo boolean not null default false, autore uuid not null, creato timestamptz not null default now()
);
create index if not exists movimenti_pratica on eic_servizi.movimenti(pratica,demo,giorno);
revoke all on eic_servizi.movimenti from public,anon,authenticated;
create or replace function public.servizi_margini(esempi boolean,azione jsonb default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,eic_servizi as $$
declare r public.eic_servizi_richieste; k uuid; t text; v integer; d date; p text; oggi date:=(now() at time zone 'Europe/Rome')::date;
begin
 if auth.uid() is null or not coalesce(public.is_super_admin(auth.uid()),false) then raise insufficient_privilege;end if;
 if azione is not null then
  k:=(azione->>'id')::uuid; t:=azione->>'tipo';v:=(azione->>'importo')::int;d:=(azione->>'giorno')::date;
  select * into strict r from public.eic_servizi_richieste where id=(azione->>'pratica')::uuid for update;
  if d>oggi or d<(r.creata at time zone 'Europe/Rome')::date then raise exception 'Data fuori intervallo';end if;
  select dati->>'nome' into p from partner where id=r.gestione->>'partnerId';
  p:=coalesce(p,nullif(r.dettagli->>'partner',''),'Servizio digitale');
  insert into movimenti(id,pratica,giorno,tipo,importo,partner,demo,autore) values(k,r.id,d,t,v,p,esempi,auth.uid()) on conflict(id) do nothing;
  if not found and not exists(select from movimenti m where m.id=k and m.pratica=r.id and m.tipo=t and m.giorno=d and m.importo=v and m.demo=esempi and m.autore=auth.uid()) then raise exception 'Identificativo già utilizzato';end if;
  if exists(select from (
    select sum(case tipo when 'Incasso' then importo when 'Rimborso' then -importo else 0 end) over w ricavi,
    sum(case tipo when 'Costo' then importo when 'Storno costo' then -importo else 0 end) over w costi
    from movimenti where pratica=r.id and demo=esempi window w as (order by giorno)
  ) b where ricavi<0 or costi<0) then raise exception 'Storno superiore al saldo';end if;
 end if;
 return jsonb_build_object('oggi',oggi,'righe',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'pratica',m.pratica,'giorno',m.giorno,'tipo',m.tipo,'importo',m.importo,'partner',m.partner,'servizio',q.dettagli->>'servizio','titolo',q.dettagli->>'titolo','voce',q.dettagli->>'voce') order by m.giorno desc,m.creato desc) from movimenti m join public.eic_servizi_richieste q on q.id=m.pratica where m.demo=esempi),'[]'::jsonb));
end $$;
revoke all on function public.servizi_margini(boolean,jsonb) from public,anon;
grant execute on function public.servizi_margini(boolean,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
