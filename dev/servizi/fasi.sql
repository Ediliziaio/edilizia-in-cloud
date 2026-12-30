-- Solo sul laboratorio Supabase dopo locale.sql. La configurazione v1 rimane come snapshot.
begin;
create schema if not exists eic_servizi;
revoke all on schema eic_servizi from public, anon, authenticated;
set local search_path=eic_servizi,public;
create table if not exists categorie(nome text primary key, posizione int not null);
create table if not exists partner(id text primary key, dati jsonb not null);
create table if not exists schede(id text primary key, categoria text references categorie, partner_id text references partner, posizione int, dati jsonb not null);
create table if not exists campi(servizio text references schede on delete cascade, posizione int, dati jsonb not null, primary key(servizio,posizione));
create table if not exists varianti(servizio text references schede on delete cascade, posizione int, voce text not null, prezzo int check(prezzo>=0), primary key(servizio,voce));
create table if not exists preferiti(impresa uuid, utente uuid, servizio text references schede, primary key(impresa,utente,servizio));
create table if not exists eventi(id bigint generated always as identity primary key, richiesta uuid not null references public.eic_servizi_richieste, autore uuid, data timestamptz not null default now(), tipo text not null, testo text not null, interno boolean not null default false, mittente text not null);
create index if not exists eventi_pratica on eventi(richiesta,id);
create table if not exists documenti(id uuid primary key default gen_random_uuid(), evento bigint unique references eventi, nome text not null, contenuto bytea not null check(octet_length(contenuto) between 1 and 2097152));
create table if not exists operazioni(id uuid primary key, autore uuid not null, data timestamptz default now(), tipo text not null);
alter table public.eic_servizi_richieste add column if not exists versione int not null default 1;
alter table public.eic_servizi_richieste add column if not exists gestione jsonb not null default '{}';
alter table public.eic_servizi_richieste drop constraint if exists eic_servizi_richieste_stato_check;
alter table public.eic_servizi_richieste add constraint eic_servizi_richieste_stato_check check(stato in
('Ricevuta','In valutazione','Preventivo inviato','Accettata','In attesa di pagamento','In lavorazione','In attesa','Sospesa','Completata','Consegnata','Annullata','Rifiutata','Rimborsata'));
do $$ declare t text; begin
 foreach t in array array['categorie','partner','schede','campi','varianti','preferiti','eventi','documenti','operazioni'] loop
 execute format('alter table eic_servizi.%I enable row level security',t);
 end loop;
end $$;
revoke all on all tables in schema eic_servizi from public,anon,authenticated;
create table if not exists accessi_partner(
 utente uuid primary key references auth.users(id) on delete cascade,
 partner_id text not null references partner(id)
);
alter table accessi_partner add column if not exists attivo boolean not null default true;
alter table accessi_partner enable row level security;
revoke all on accessi_partner from public,anon,authenticated;
insert into categorie select x,i from unnest(array['Documenti','Tecnica','Finanza','Consulenza','Marketing','Cantiere']) with ordinality t(x,i) on conflict do nothing;
insert into partner select p->>'id',p from public.eic_servizi_config, lateral jsonb_array_elements(catalogo->'partner') p on conflict do nothing;
insert into schede select x->>'id',x->>'area',nullif(x->>'partnerId',''),i,x-'opzioni'||jsonb_build_object('foto',i-1,'pubblicazione','Pubblicato','evidenza',i<=3,'modalita',case when i=2 then 'Pratica' else 'Richiesta' end)
 from public.eic_servizi_config, lateral jsonb_array_elements(catalogo->'schede') with ordinality t(x,i) on conflict do nothing;
insert into varianti select x->>'id',i,v,null from public.eic_servizi_config, lateral jsonb_array_elements(catalogo->'schede') x,lateral jsonb_array_elements_text(x->'opzioni') with ordinality t(v,i)
 where not exists(select 1 from varianti where servizio=x->>'id') on conflict do nothing;
-- Esempio locale modificabile una sola volta, senza sovrascrivere il modulo configurato.
do $$ begin
 if exists(select 1 from schede where id='enea' and not (dati ? 'campiConfigurati')) then
   insert into campi select h.id,i,f from schede h cross join jsonb_array_elements(
   '[{"nome":"Fine lavori","tipo":"Data","scelte":[],"obbligatorio":false},{"nome":"Scheda tecnica","tipo":"File","scelte":[],"obbligatorio":false}]') with ordinality t(f,i)
   where h.id='enea' and not exists(select 1 from campi where servizio=h.id);
   update schede set dati=dati||'{"campiConfigurati":true}' where id='enea';
 end if;
end $$;
insert into eventi(richiesta,autore,data,tipo,testo,mittente) select id,autore,creata,'Stato',stato,'Storico iniziale' from public.eic_servizi_richieste r where not exists(select 1 from eventi e where e.richiesta=r.id);
create or replace function eic_servizi.allega(ev bigint,f jsonb) returns void language plpgsql set search_path=pg_catalog,eic_servizi as $$
declare b bytea;
begin
 if f is null or f='null' then return;end if;
 if length(f->>'base64')>2796204 then raise exception 'File troppo grande'; end if;
 b:=decode(f->>'base64','base64');
 if not ((lower(f->>'nome') like '%.pdf' and substring(b,1,5)=decode('255044462d','hex')) or
 (lower(f->>'nome') like '%.png' and substring(b,1,8)=decode('89504e470d0a1a0a','hex')) or
 (lower(f->>'nome') ~ '\.jpe?g$' and substring(b,1,3)=decode('ffd8ff','hex'))) then raise exception 'Formato non valido';end if;
 insert into documenti(evento,nome,contenuto) values(ev,left(f->>'nome',150),b);
end $$;
create or replace function eic_servizi.disponibile(s jsonb,c public.companies) returns boolean language sql stable set search_path=pg_catalog as $$
 select (s->>'attivo')::boolean and s->>'pubblicazione'='Pubblicato'
 and (coalesce(s->>'azienda','')='' or s->>'azienda'=c.id::text)
 and (coalesce(s->>'piano','')='' or s->>'piano'=c.subscription_plan_id::text)
 and (coalesce(s->>'province','')='' or upper(c.legal_province)=any(string_to_array(replace(upper(s->>'province'),' ',''),',')))
 and (nullif(s->>'dal','') is null or current_date >= (s->>'dal')::date)
 and (nullif(s->>'al','') is null or current_date <= (s->>'al')::date)
$$;
create or replace function eic_servizi.importo(s jsonb,v int) returns int language sql immutable as $$
 select round(coalesce(v,(s->>'centesimi')::int)::numeric * (100-coalesce((s->>'sconto')::numeric,0))/100)::int
$$;
create or replace function eic_servizi.listino(s jsonb) returns void language plpgsql set search_path=pg_catalog,eic_servizi as $$
declare k text:=s->>'id'; f jsonb;
begin
 if length(trim(coalesce(s->>'titolo','')))=0 or length(trim(coalesce(s->>'descrizione','')))=0 or
 coalesce(jsonb_array_length(s->'opzioni'),0)=0 or (s->>'centesimi')::int<0 or (s->>'costo')::int<0 or
 (s->>'sconto')::numeric not between 0 and 100 or (s->>'iva')::numeric not between 0 and 100 or
 (s->>'commissione')::numeric<0 or pg_column_size(s)>1600000 or
 exists(select 1 from schede where id<>k and lower(dati->>'titolo')=lower(s->>'titolo')) then raise exception 'Scheda non valida o duplicata'; end if;
 insert into schede values(k,s->>'area',nullif(s->>'partnerId',''),coalesce((s->>'ordine')::int,100),(s-array['opzioni','campi','prezzi'])||'{"campiConfigurati":true}'::jsonb)
 on conflict(id) do update set categoria=excluded.categoria,partner_id=excluded.partner_id,posizione=excluded.posizione,dati=excluded.dati;
 delete from varianti where servizio=k;
 insert into varianti select k,i,v,nullif(s->'prezzi'->>v,'')::int from jsonb_array_elements_text(s->'opzioni') with ordinality t(v,i);
 delete from campi where servizio=k;
 insert into campi select k,i,x from jsonb_array_elements(s->'campi') with ordinality t(x,i);
 if exists(select 1 from campi where servizio=k group by dati->>'nome' having count(*)>1) then raise exception 'Campi ripetuti'; end if;
end $$;
create or replace function public.servizi_v2(impresa uuid,azione jsonb,versione integer)
returns jsonb language plpgsql security definer set search_path=pg_catalog,eic_servizi as $$
declare
 u uuid:=auth.uid(); admin boolean:=impresa is null and coalesce(public.is_super_admin(u),false);
 tipo text:=azione->>'tipo'; a jsonb:=azione->'dati'; rev int; c public.companies; s jsonb; f jsonb; val text;
 r public.eic_servizi_richieste; rid uuid; ev bigint; p int; nomep text; nuovo text; interno boolean:=false;
begin
 if u is null or (not admin and (impresa is null or
   (not coalesce(public.is_super_admin(u),false) and (impresa is distinct from public.get_user_company_id(u) or not coalesce(public.has_role(u,'company_admin'::public.app_role),false))))) then raise exception 'Accesso negato'; end if;
 if not admin then select * into strict c from public.companies where id=impresa; end if;
 if tipo='scarica' then
   return (select jsonb_build_object('nome',d.nome,'base64',encode(d.contenuto,'base64')) from documenti d join eventi e on e.id=d.evento join public.eic_servizi_richieste q on q.id=e.richiesta
    where d.id=(a->>'id')::uuid and (admin or (not e.interno and q.impresa_id=impresa)));
 end if;
 if tipo is not null then
   insert into operazioni(id,autore,tipo) values((azione->>'op')::uuid,u,tipo) on conflict do nothing;
   if not found then tipo:=null; end if;
 end if;
 if tipo in ('scheda','partner','categoria') and admin then
   update public.eic_servizi_config set revisione=revisione+1 where unico and revisione=versione;
   if not found then raise exception 'Catalogo modificato da un altro utente'; end if;
   if tipo='scheda' then perform listino(a);
   elsif tipo='partner' then
     if length(trim(coalesce(a->>'nome','')))=0 or exists(select 1 from partner where id<>a->>'id' and lower(dati->>'nome')=lower(a->>'nome')) then raise exception 'Partner non valido';end if;
     if exists(select from accessi_partner ap join auth.users au on au.id=ap.utente
       where ap.partner_id=a->>'id' and au.raw_app_meta_data->>'eic_partner_locale'=ap.partner_id and lower(au.email) is distinct from lower(trim(a->>'email'))) then raise exception 'Email di accesso non modificabile';end if;
     insert into partner values(a->>'id',a-array['portale','servizi','account','abilitato']) on conflict(id) do update set dati=excluded.dati;
     if a ? 'servizi' then
       if jsonb_typeof(a->'servizi')<>'array' or exists(select from jsonb_array_elements_text(a->'servizi') as t(k) where not exists(select from schede where id=k)) then raise exception 'Servizio non valido';end if;
       update schede h set partner_id=null,dati=h.dati||jsonb_build_object('partnerId','')
        where h.partner_id=a->>'id' and not ((a->'servizi') ? h.id);
       update schede h set partner_id=a->>'id',dati=h.dati||jsonb_build_object('partnerId',a->>'id')
        where (a->'servizi') ? h.id;
     end if;
     if a ? 'abilitato' then update accessi_partner set attivo=(a->>'abilitato')::boolean where partner_id=a->>'id';end if;
   else
     if length(trim(a->>'nome'))<2 or a->>'nome' in ('Tutti','Preferiti') then raise exception 'Categoria non valida';end if;
     insert into categorie values(a->>'nome',(a->>'ordine')::int) on conflict(nome) do update set posizione=excluded.posizione;
   end if;
 elsif tipo='preferito' and not admin then
   if (a->>'attivo')::boolean then insert into preferiti values(impresa,u,a->>'id') on conflict do nothing;
   else delete from preferiti where utente=u and preferiti.impresa=servizi_v2.impresa and servizio=a->>'id';end if;
 elsif tipo='richiesta' and not admin then
   perform 1 from public.eic_servizi_config where unico and revisione=versione for share;
   if not found then raise exception 'Listino aggiornato. Riapri la scheda';end if;
   select h.dati,importo(h.dati,v.prezzo),coalesce(b.dati->>'nome','') into strict s,p,nomep
   from schede h join varianti v on v.servizio=h.id left join partner b on b.id=h.partner_id
   where h.id=a->>'servizio' and v.voce=a->>'voce' and disponibile(h.dati,c);
   for f in select dati from campi where servizio=a->>'servizio' loop
     val:=trim(coalesce(a->'risposte'->>(f->>'nome'),''));
     if (f->>'obbligatorio')::boolean and val='' then raise exception 'Campo obbligatorio';end if;
     if val<>'' then
       case f->>'tipo'
       when 'Scelta' then if not ((f->'scelte') ? val) then raise exception 'Scelta non valida';end if;
       when 'Conferma' then if val<>'Sì' then raise exception 'Conferma mancante';end if;
       when 'Data' then perform val::date;
       when 'Importo','Numero' then perform val::numeric;
       when 'File' then if a->'file'->(f->>'nome') is null then raise exception 'File mancante';end if;
       else if length(val)>3000 then raise exception 'Risposta troppo lunga';end if;
       end case;
     end if;
   end loop;
   rid:=(a->>'id')::uuid;
   insert into public.eic_servizi_richieste(id,impresa_id,autore,dettagli,gestione)
    values(rid,impresa,u,jsonb_build_object('nome',c.name,'servizio',s->>'id','titolo',s->>'titolo','voce',a->>'voce','partner',nomep,
    'risposte',a->'risposte','cantiere',left(a->>'cantiere',120),'iva',s->'iva','centesimi',p,
    'prezzo',case when p is null then 'Su preventivo' when p=0 then 'Gratuito' else replace(to_char(p::numeric/100,'FM9999999990.00'),'.',',')||' €'||case when (s->>'mensile')::boolean then ' / mese' else '' end end),
    jsonb_build_object('costo',s->'costo','partnerId',s->'partnerId','commissione',s->'commissione'));
   insert into eventi(richiesta,autore,tipo,testo,mittente) values(rid,u,'Stato','Ricevuta',c.name);
   for val,f in select * from jsonb_each(a->'file') loop
     insert into eventi(richiesta,autore,tipo,testo,mittente) values(rid,u,'Documento',val,c.name) returning id into ev;
     perform allega(ev,f);
   end loop;
 elsif tipo in ('stato','messaggio','gestione','consegna') then
   rid:=(a->>'id')::uuid;
   select * into strict r from public.eic_servizi_richieste q where q.id=rid and (admin or q.impresa_id=impresa) for update;
   if tipo<>'messaggio' and r.versione is distinct from (a->>'versione')::int then raise exception 'Richiesta aggiornata da un altro utente';end if;
   if tipo in ('stato','consegna') then
     nuovo:=case when tipo='consegna' then 'Consegnata' else a->>'stato' end;
     if not admin and not (r.stato='Preventivo inviato' and nuovo in ('Accettata','Rifiutata')) then raise exception 'Operazione non consentita';end if;
     if tipo='consegna' and a->'file'->>'base64' is null then raise exception 'Documento mancante'; end if;
     if nuovo='Consegnata' and tipo<>'consegna' then raise exception 'Allega il documento';end if;
     if admin and nuovo not in ('Ricevuta','Consegnata') and exists(
       select 1 from schede h where h.id=r.dettagli->>'servizio' and jsonb_array_length(h.dati->'flusso')>0
       and not ((h.dati->'flusso') ? nuovo)
     ) then raise exception 'Stato non previsto per questo servizio';end if;
     val:=nuovo||case when nuovo='Preventivo inviato' then ' · '||replace(to_char((a->>'preventivo')::numeric/100,'FM9999999990.00'),'.',',')||' €' else '' end||coalesce(' · '||nullif(a->>'testo',''),'');
     update public.eic_servizi_richieste set stato=nuovo,versione=r.versione+1,
       dettagli=case when nuovo='Preventivo inviato' then dettagli||jsonb_build_object('preventivo',(a->>'preventivo')::int) else dettagli end where id=rid;
     if nuovo='Preventivo inviato' and coalesce((a->>'preventivo')::int,-1)<0 then raise exception 'Prezzo necessario';end if;
   elsif tipo='gestione' and admin then
     update public.eic_servizi_richieste set gestione=a->'gestione',versione=r.versione+1 where id=rid;
     interno:=true; val:='Assegnazione aggiornata · '||coalesce(a->'gestione'->>'responsabile','')||' · '||coalesce(a->'gestione'->>'scadenza','');
   elsif tipo='messaggio' then
     interno:=admin and coalesce((a->>'interno')::boolean,false);
     val:=trim(coalesce(a->>'testo',''));
     if val='' and a->'file'->>'base64' is null then raise exception 'Messaggio vuoto';end if;
   else raise exception 'Operazione non consentita';end if;
   insert into eventi(richiesta,autore,tipo,testo,interno,mittente) values(rid,u,tipo,left(val,4000),interno,case when admin then 'Super Admin' else c.name end) returning id into ev;
   perform allega(ev,a->'file');
 elsif tipo is not null then raise exception 'Operazione non consentita';end if;
 select revisione into rev from public.eic_servizi_config where unico;
 return jsonb_build_object('revisione',rev,'categorie',(select jsonb_agg(nome order by posizione,nome) from categorie),
 'aziende',case when admin then (select jsonb_agg(jsonb_build_object('id',id,'nome',name)) from public.companies) else '[]' end,
 'piani',case when admin then (select jsonb_agg(jsonb_build_object('id',id,'nome',name)) from public.subscription_plans) else '[]' end,
 'preferiti',coalesce((select jsonb_agg(servizio) from preferiti pr where pr.impresa=servizi_v2.impresa and pr.utente=u),'[]'),
 'partner',coalesce((select jsonb_agg(case when admin then b.dati||jsonb_build_object('portale',exists(select 1 from accessi_partner ap where ap.partner_id=b.id and ap.attivo),
 'account',exists(select 1 from accessi_partner ap join auth.users au on au.id=ap.utente where ap.partner_id=b.id and au.raw_app_meta_data->>'eic_partner_locale'=b.id)) else b.dati-array['email','telefono','note','portale'] end order by b.dati->>'nome') from partner b where admin or exists(select 1 from schede h where h.partner_id=b.id and disponibile(h.dati,c))),'[]'),
 'schede',coalesce((select jsonb_agg((case when admin then h.dati else h.dati-array['costo','commissione','azienda','piano','province','note'] end)||
 jsonb_build_object('ordine',h.posizione,'opzioni',(select jsonb_agg(voce order by posizione) from varianti where servizio=h.id),
 'prezzi',(select jsonb_object_agg(voce,prezzo) from varianti where servizio=h.id),
 'campi',coalesce((select jsonb_agg(dati order by posizione) from campi where servizio=h.id),'[]')) order by h.posizione,h.id)
 from schede h where admin or disponibile(h.dati,c)),'[]'),
 'richieste',coalesce((select jsonb_agg(q.dettagli||jsonb_build_object('id',q.id,'azienda',q.impresa_id,'data',q.creata,'stato',q.stato,'versione',q.versione,
 'referente',case when admin then (select concat_ws(' ',pr.first_name,pr.last_name,pr.email) from public.profiles pr where pr.id=q.autore and pr.company_id=q.impresa_id) end,
 'gestione',case when admin then q.gestione else '{}' end,
 'eventi',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'data',e.data,'mittente',e.mittente,'testo',e.testo,'tipo',e.tipo,'interno',e.interno,'documento',d.id,'file',d.nome) order by e.id)
 from eventi e left join documenti d on d.evento=e.id where e.richiesta=q.id and (admin or not e.interno)),'[]')) order by q.creata desc)
 from public.eic_servizi_richieste q where admin or q.impresa_id=impresa),'[]'));
end $$;
revoke all on function public.servizi_locali(uuid,jsonb,integer) from authenticated;
revoke all on function public.servizi_v2(uuid,jsonb,integer) from public,anon;
grant execute on function public.servizi_v2(uuid,jsonb,integer) to authenticated;
notify pgrst,'reload schema';
commit;
