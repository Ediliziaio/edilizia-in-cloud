-- Protocollo di cantiere delle uscite senza fattura: lo assegna sempre il database al
-- salvataggio, ma adesso si può correggere a mano come sulle fatture ricevute (numero e
-- cartella). Il protocollo interno USF-<anno>-<numero> resta automatico e non si tocca.
-- Nessun numero esistente cambia.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- Vero quando la cartella è stata scelta a mano e non è quella della commessa del costo.
alter table public.uscite_protocolli add column if not exists cartella_manuale boolean not null default false;

-- Il trigger scatta a ogni salvataggio che nomina order_id o allocations, anche se il valore
-- non cambia: senza questo controllo la prima modifica del costo cancellerebbe la scelta fatta
-- a mano. La cartella si ricalcola solo se il costo passa davvero a un altro cantiere.
create or replace function private.uscita_numera_cartella() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 chiave text := private.uscita_cartella(new);
 n bigint;
begin
 if exists(select from public.uscite_protocolli u where u.company_id=new.company_id and u.costo=new.id and u.cartella is not distinct from chiave)
 then return new; end if;
 if tg_op='UPDATE' then
   if old.company_id=new.company_id and private.uscita_cartella(old) is not distinct from chiave
     and exists(select from public.uscite_protocolli u where u.company_id=new.company_id and u.costo=new.id and u.cartella_manuale)
   then return new; end if;
 end if;
 if chiave is not null then
   insert into private.uscite_cartelle as z values(new.company_id,chiave,1)
   on conflict(azienda,cartella) do update set ultimo=z.ultimo+1 returning ultimo into n;
 end if;
 update public.uscite_protocolli set cartella=chiave,numero_cartella=n,cartella_manuale=false
  where company_id=new.company_id and costo=new.id;
 return new;
end $$;
revoke all on function private.uscita_numera_cartella() from public,anon,authenticated;

-- p_cartella: id della commessa, 'SG' per le spese generali, NULL per restare dov'è.
-- p_numero: NULL per il prossimo della cartella.
create or replace function public.uscita_protocolla_cantiere(
 p_company uuid,p_costo uuid,p_cartella text default null,p_numero bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 c public.company_costs;
 u public.uscite_protocolli;
 chiave text;
 n bigint;
 massimo bigint;
 v_ultimo bigint;
 occupato text;
begin
 if auth.uid() is null or public.utente_bloccato() or public.contabilita_puo_scrivere(p_company) is not true then
   raise exception 'Non hai il permesso di cambiare questo protocollo' using errcode='42501';
 end if;
 if p_numero is not null and p_numero not between 1 and 999999999 then
   raise exception 'Il numero di protocollo parte da 1' using errcode='22023';
 end if;
 -- Prima il costo, poi le cartelle: lo stesso ordine del trigger.
 select * into c from public.company_costs
  where company_id=p_company and id=p_costo and senza_fattura and annullato_il is null for update;
 select * into u from public.uscite_protocolli where company_id=p_company and costo=p_costo;
 if c.id is null or u.costo is null then
   raise exception 'Uscita non trovata' using errcode='22023';
 end if;
 chiave := coalesce(nullif(btrim(p_cartella),''),u.cartella);
 if chiave is null then raise exception 'Scegli il cantiere' using errcode='22023'; end if;
 if chiave<>'SG' then
   if chiave !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
     raise exception 'Commessa non valida per questa azienda' using errcode='22023';
   end if;
   -- La cartella è quella della commessa generale, se c'è.
   select g.id::text into chiave from public.orders o
    join public.orders g on g.id=coalesce(o.commessa_generale_id,o.id) and g.company_id=p_company and g.deleted_at is null
    where o.id=chiave::uuid and o.company_id=p_company and o.deleted_at is null;
   if chiave is null then raise exception 'Commessa non valida per questa azienda' using errcode='22023'; end if;
 end if;
 if chiave is not distinct from u.cartella and (p_numero is null or p_numero=u.numero_cartella) then
   return jsonb_build_object('cartella',u.cartella,'numero',u.numero_cartella,'gia_presente',true);
 end if;
 -- Le due cartelle toccate, sempre nello stesso ordine: chi numera nel frattempo aspetta.
 insert into private.uscite_cartelle values(p_company,chiave,0) on conflict do nothing;
 perform 1 from private.uscite_cartelle z where z.azienda=p_company and z.cartella in (chiave,u.cartella)
  order by z.cartella for update;
 if p_numero is not null then
   select coalesce(k.name,'(eliminata)') into occupato from public.uscite_protocolli q
    left join public.company_costs k on k.id=q.costo and k.company_id=q.company_id
    where q.company_id=p_company and q.cartella=chiave and q.numero_cartella=p_numero and q.costo<>p_costo;
   if occupato is not null then
     raise exception 'Il numero % è già dell''uscita «%»',p_numero,occupato using errcode='23505';
   end if;
 end if;
 select z.ultimo into v_ultimo from private.uscite_cartelle z where z.azienda=p_company and z.cartella=chiave;
 n := coalesce(p_numero,v_ultimo+1);
 update public.uscite_protocolli set cartella=chiave,numero_cartella=n,
   cartella_manuale=chiave is distinct from private.uscita_cartella(c)
  where company_id=p_company and costo=p_costo;
 update private.uscite_cartelle z set ultimo=greatest(z.ultimo,n) where z.azienda=p_company and z.cartella=chiave;
 -- Se il numero lasciato era l'ultimo torna libero: un 500 scritto per sbaglio e corretto in 5
 -- non deve far ripartire la cartella da 501.
 if u.cartella is not null then
   select coalesce(max(q.numero_cartella),0) into massimo from public.uscite_protocolli q
    where q.company_id=p_company and q.cartella=u.cartella;
   update private.uscite_cartelle z set ultimo=massimo
    where z.azienda=p_company and z.cartella=u.cartella and z.ultimo=u.numero_cartella;
 end if;
 -- Resta nella cronologia e, come ogni modifica, riapre la verifica.
 insert into public.uscite_storico(company_id,costo,evento,versione,campi)
 values(p_company,p_costo,'modificata',c.updated_at,array['protocollo_cantiere']);
 return jsonb_build_object('cartella',chiave,'numero',n,'gia_presente',false);
end $$;
revoke all on function public.uscita_protocolla_cantiere(uuid,uuid,text,bigint) from public,anon;
grant execute on function public.uscita_protocolla_cantiere(uuid,uuid,text,bigint) to authenticated;
