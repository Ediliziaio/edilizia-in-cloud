-- Solo laboratorio. Applicare dopo servizi-rapidi.sql.
begin;
set local search_path=pg_catalog,eic_servizi;
create table if not exists eic_servizi.regole_pulsanti(
 id uuid primary key default gen_random_uuid(),
 pagina text not null check(pagina in ('contratti','documenti','gestione','fornitori','committenti','preventivi','marketing','opportunita','scadenze','fisco','cantieri','tesoreria')),
 settore text not null check(settore in ('*','serramenti','infissi','bagni','tetti','fotovoltaico','pittura','ristrutturazioni','altro')),
 servizio text not null references schede(id) on delete cascade,
 voce text,
 titolo text not null check(length(btrim(titolo)) between 2 and 48),
 attiva boolean not null default true,
 versione int not null default 1,
 unique(pagina,settore)
);
revoke all on regole_pulsanti from public,anon,authenticated;
-- Importa le assegnazioni precedenti soltanto la prima volta.
do $$begin
 if exists(select from schede where dati ? 'pagine') then
 insert into regole_pulsanti(pagina,settore,servizio,voce,titolo)
 select distinct on (p,k) p,k,s.id,
 case when s.id='enea' and p='preventivi' then case k when 'fotovoltaico' then 'Fotovoltaico' else 'Serramenti e infissi' end else def.voce end,
 coalesce(def.titolo,left(s.dati->>'titolo',48))
 from schede s cross join lateral jsonb_array_elements_text(s.dati->'pagine') as a(p)
 cross join lateral unnest(case when s.id='enea' and p='preventivi' then array['serramenti','infissi','fotovoltaico'] else array['*'] end) as b(k)
 left join (values
 ('contratti','legale','Contratto di appalto','Stipula il contratto con un legale'),
 ('opportunita','marketing','Campagne pubblicitarie','Trova clienti con una campagna'),
 ('documenti','numeri','Margini e costi','Analizza i margini'),
 ('fornitori','visure','Visura camerale ordinaria','Richiedi una visura'),
 ('committenti','rischio','Report aziendale','Verifica il committente'),
 ('preventivi','enea',null,'Pratica Rapida · ENEA'),
 ('gestione','numeri',null,'Controllo di gestione'),
 ('marketing','marketing',null,'Marketing Edile'),
 ('scadenze','incassi',null,'Recupero crediti'),
 ('fisco','fisco',null,'Consulenza fiscale')
 ) def(pag,sid,voce,titolo) on def.pag=p and def.sid=s.id
 order by p,k,s.posizione,s.id on conflict do nothing;
 update schede set dati=dati-'pagine' where dati ? 'pagine';
 update public.eic_servizi_config set revisione=revisione+1 where unico;
 end if;
end $$;

create or replace function public.servizi_regole(azione text, regola jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,eic_servizi as $$
declare r regole_pulsanti;
begin
 if auth.uid() is null or not coalesce(public.is_super_admin(auth.uid()),false) then raise insufficient_privilege;end if;
 r:=jsonb_populate_record(null::regole_pulsanti,regola);
 if azione='elimina' then
   delete from regole_pulsanti where id=r.id and versione=r.versione;
   if not found then raise serialization_failure;end if;
 elsif azione='salva' then
   if r.voce is not null and not exists(select from varianti where servizio=r.servizio and voce=r.voce) then raise invalid_parameter_value;end if;
   if r.id is null then
     insert into regole_pulsanti(pagina,settore,servizio,voce,titolo,attiva) values(r.pagina,r.settore,r.servizio,r.voce,btrim(r.titolo),r.attiva);
   else
     update regole_pulsanti set pagina=r.pagina,settore=r.settore,servizio=r.servizio,voce=r.voce,titolo=btrim(r.titolo),attiva=r.attiva,versione=versione+1 where id=r.id and versione=r.versione;
     if not found then raise serialization_failure;end if;
   end if;
 elsif azione is distinct from 'lista' then raise invalid_parameter_value;
 end if;
 return coalesce((select jsonb_agg(a order by a.pagina,a.settore) from regole_pulsanti a),'[]');
end $$;

drop function if exists public.servizi_pulsante(uuid,text);
create function public.servizi_pulsante(impresa uuid,pagina text) returns jsonb
language sql stable security definer set search_path=pg_catalog,eic_servizi as $$
 select jsonb_build_object('servizio',s.id,'titolo',r.titolo,'voce',r.voce)
 from public.companies c join regole_pulsanti r on r.settore in ('*',c.sector::text)
 join schede s on s.id=r.servizio
 where c.id=$1 and auth.uid() is not null and
 (public.is_super_admin(auth.uid()) or (c.id=public.get_user_company_id(auth.uid()) and public.has_role(auth.uid(),'company_admin'::public.app_role)))
 and r.pagina=$2 and r.attiva and disponibile(s.dati,c)
 and (r.voce is null or exists(select from varianti v where v.servizio=s.id and v.voce=r.voce))
 order by (r.settore='*') limit 1
$$;
revoke all on function public.servizi_regole(text,jsonb), public.servizi_pulsante(uuid,text) from public,anon;
grant execute on function public.servizi_regole(text,jsonb), public.servizi_pulsante(uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
