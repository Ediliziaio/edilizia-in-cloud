-- Servizi azienda. Le richieste arrivano solo al Super Admin.
-- Nessuna utenza di laboratorio, chiamata esterna o addebito.
set local lock_timeout='3s';
create schema eic_servizi;
create table if not exists public.eic_servizi_config (
  unico boolean primary key default true check(unico),
  revisione integer not null default 1,
  catalogo jsonb not null
);
create table if not exists public.eic_servizi_richieste (
  id uuid primary key,
  impresa_id uuid not null,
  autore uuid not null,
  creata timestamptz not null default now(),
  stato text not null default 'Ricevuta' check(stato in ('Ricevuta','In lavorazione','In attesa','Completata','Annullata')),
  dettagli jsonb not null
);
create index if not exists eic_servizi_azienda on public.eic_servizi_richieste(impresa_id,creata desc);
alter table public.eic_servizi_config enable row level security;
alter table public.eic_servizi_richieste enable row level security;
revoke all on public.eic_servizi_config, public.eic_servizi_richieste from public, anon, authenticated;
insert into public.eic_servizi_config(catalogo) values ($seed${"schede":[{"id":"visure","area":"Documenti","titolo":"Visure e certificati","descrizione":"Recupera i documenti di un’impresa o di un immobile.","opzioni":["Visura camerale ordinaria","Visura camerale storica","Visura catastale","Estratto di mappa","Elaborato planimetrico","Bilancio aziendale","Ispezione ipotecaria","Certificato camerale"],"requisito":"Prepara gli identificativi dell’impresa o i riferimenti catastali dell’immobile.","partnerId":"","attivo":true,"centesimi":null,"mensile":false,"tempi":""},{"id":"enea","area":"Tecnica","titolo":"Pratiche ENEA","descrizione":"Organizza i dati dell’intervento da affidare al tecnico.","opzioni":["Serramenti e infissi","Isolamento termico","Impianti","Fotovoltaico","Altro intervento"],"requisito":"Prepara la data di fine lavori e le schede tecniche. Il tecnico verificherà la pratica.","partnerId":"p0","attivo":true,"centesimi":null,"mensile":false,"tempi":""},{"id":"rischio","area":"Finanza","titolo":"Affidabilità aziende","descrizione":"Valuta clienti, fornitori e subappaltatori prima di una commessa.","opzioni":["Report aziendale","Analisi bilanci","Monitoraggio variazioni","Rischio commerciale"],"requisito":"Prepara la partita IVA della società da verificare.","partnerId":"","attivo":true,"centesimi":null,"mensile":false,"tempi":""},{"id":"incassi","area":"Consulenza","titolo":"Recupero crediti","descrizione":"Organizza i documenti per un pagamento in ritardo.","opzioni":["Sollecito","Diffida","Recupero stragiudiziale","Decreto ingiuntivo"],"requisito":"Raccogli fatture, scadenze e comunicazioni per il professionista.","partnerId":"p1","attivo":true,"centesimi":null,"mensile":false,"tempi":""},{"id":"marketing","area":"Marketing","titolo":"Marketing e social","descrizione":"Pianifica campagne per acquisire nuovi clienti.","opzioni":["Campagne pubblicitarie","Gestione social","Strategia commerciale"],"requisito":"Definisci il territorio e le lavorazioni da promuovere.","partnerId":"p2","attivo":true,"centesimi":null,"mensile":false,"tempi":""},{"id":"noleggi","area":"Cantiere","titolo":"Noleggio mezzi","descrizione":"Trova mezzi e attrezzature da consegnare in cantiere.","opzioni":["Escavatore","Piattaforma aerea","Ponteggi","Gru","Bagni chimici","Container","Generatore","Furgone","Recinzioni"],"requisito":"Prepara luogo di consegna, data e durata del noleggio.","partnerId":"","attivo":true,"centesimi":null,"mensile":false,"tempi":""},{"id":"durc","area":"Documenti","titolo":"DURC","descrizione":"Prepara la verifica della regolarità contributiva di un’impresa.","opzioni":["Impresa propria","Fornitore","Subappaltatore"],"requisito":"Occorre verificare le abilitazioni e il canale di richiesta per l’impresa scelta.","partnerId":"","attivo":true,"centesimi":null,"mensile":false,"tempi":""},{"id":"tecnici","area":"Tecnica","titolo":"Servizi tecnici","descrizione":"Trova supporto per pratiche, rilievi e progettazione.","opzioni":["APE","CILA","SCIA","DOCFA","Accesso agli atti","Conformità urbanistica","Relazione energetica","Progettazione impianti","Calcoli strutturali","Drone","Laser scanner","Termografia","Computo metrico","Rendering"],"requisito":"Prepara i riferimenti dell’immobile e l’obiettivo dell’incarico.","partnerId":"","attivo":true,"centesimi":null,"mensile":false,"tempi":""},{"id":"numeri","area":"Finanza","titolo":"Controllo di gestione","descrizione":"Analizza margini di commessa, costi e liquidità.","opzioni":["Margini e costi","Flussi di cassa","Budget e utile aziendale"],"requisito":"Scegli il tema del primo incontro. Nessun bilancio viene condiviso.","partnerId":"p3","attivo":true,"centesimi":null,"mensile":false,"tempi":""},{"id":"legale","area":"Consulenza","titolo":"Consulenza legale","descrizione":"Parla con un avvocato specializzato in edilizia.","opzioni":["Contratto di appalto","Subappalto","Contenzioso","Revisione contratti"],"requisito":"Individua il contratto o la questione da sottoporre al professionista.","partnerId":"p1","attivo":true,"centesimi":null,"mensile":false,"tempi":""},{"id":"sito","area":"Marketing","titolo":"Sito web e presenza online","descrizione":"Presenta i tuoi cantieri sul sito e sui canali social.","opzioni":["Nuovo sito internet","Aggiornamento sito","Gestione social"],"requisito":"Prepara esempi dei lavori che vuoi mostrare.","partnerId":"p4","attivo":true,"centesimi":null,"mensile":false,"tempi":""},{"id":"corsi","area":"Cantiere","titolo":"Corsi e patentini","descrizione":"Organizza formazione e rinnovi per la squadra.","opzioni":["Sicurezza lavoratori","Preposto","Antincendio","Primo soccorso","Ponteggi","Escavatori","Piattaforme elevabili","Rinnovo attestati"],"requisito":"Verifica con l’ente date, sede e requisiti dei partecipanti.","partnerId":"","attivo":true,"centesimi":null,"mensile":false,"tempi":""},{"id":"invii","area":"Documenti","titolo":"Firme e comunicazioni","descrizione":"Organizza firme, PEC e spedizioni di documenti.","opzioni":["Firma elettronica avanzata","Raccomandata cartacea","Invio PEC","Attivazione PEC","Verifica formale IBAN"],"requisito":"Verifica i riferimenti del destinatario e i documenti necessari.","partnerId":"","attivo":true,"centesimi":null,"mensile":false,"tempi":""},{"id":"strumenti","area":"Tecnica","titolo":"Strumenti digitali","descrizione":"Prepara report meteo, simulazioni e analisi tecniche.","opzioni":["Storico meteo","Simulazione fotovoltaico","Superficie tetto","Analisi documenti AI","Rendering AI","Traduzione documenti"],"requisito":"Definisci l’area di interesse o il documento di partenza.","partnerId":"","attivo":true,"centesimi":null,"mensile":false,"tempi":""},{"id":"finanza","area":"Finanza","titolo":"Finanziamenti","descrizione":"Esplora esigenze di liquidità, leasing e anticipo fatture.","opzioni":["Anticipo fatture","Factoring","Acquisto mezzi","Leasing","Liquidità","Lavori cliente finale","Acquisto materiali","Ristrutturazione debito"],"requisito":"Un intermediario autorizzato dovrà valutare la richiesta.","partnerId":"","attivo":true,"centesimi":null,"mensile":false,"tempi":""},{"id":"fisco","area":"Consulenza","titolo":"Fiscalità e patrimonio","descrizione":"Confrontati con un commercialista sulla gestione fiscale.","opzioni":["Pianificazione fiscale","Tutela del patrimonio","Organizzazione societaria"],"requisito":"Definisci l’obiettivo del colloquio senza inserire dati fiscali.","partnerId":"p5","attivo":true,"centesimi":null,"mensile":false,"tempi":""},{"id":"rifiuti","area":"Cantiere","titolo":"Rifiuti e macerie","descrizione":"Pianifica ritiri e smaltimento con operatori specializzati.","opzioni":["Cassone scarrabile","Macerie e calcinacci","Cartongesso","Guaine e isolanti","Bonifica amianto","Analisi materiali","Trasporto","RENTRI e FIR"],"requisito":"Individua il materiale e la quantità stimata per il confronto con l’operatore.","partnerId":"","attivo":true,"centesimi":null,"mensile":false,"tempi":""},{"id":"polizze","area":"Finanza","titolo":"Assicurazioni","descrizione":"Prepara un confronto sulle coperture per impresa e cantiere.","opzioni":["CAR","Responsabilità civile","Decennale postuma","Fideiussione","Mezzi","Tutela legale","Crediti commerciali","Furti e attrezzature"],"requisito":"Prepara durata e valore dei lavori per l’intermediario autorizzato.","partnerId":"","attivo":true,"centesimi":null,"mensile":false,"tempi":""},{"id":"sicurezza","area":"Cantiere","titolo":"Sicurezza sul lavoro","descrizione":"Richiedi supporto per documenti e incarichi di sicurezza.","opzioni":["Revisione POS","Redazione DVR","RSPP esterno","Medico competente","Visite mediche","Patente a crediti"],"requisito":"Individua la sede e il tipo di attività. Non inserire dati sanitari.","partnerId":"","attivo":true,"centesimi":null,"mensile":false,"tempi":""},{"id":"materiali","area":"Cantiere","titolo":"Materiali e forniture","descrizione":"Prepara una richiesta di preventivo per i rivenditori.","opzioni":["Cemento e calcestruzzo","Ferro e acciaio","Cartongesso","Isolanti","Piastrelle","Serramenti","Elettrico","Idraulica","DPI e utensili"],"requisito":"Prepara quantità, specifiche e data di consegna.","partnerId":"","attivo":true,"centesimi":null,"mensile":false,"tempi":""}],"partner":[{"id":"p0","nome":"Tecnico ENEA","email":""},{"id":"p1","nome":"Edilizia Legale","email":""},{"id":"p2","nome":"Marketing Edile","email":""},{"id":"p3","nome":"Numeri in Edilizia","email":""},{"id":"p4","nome":"Clienti Edili","email":""},{"id":"p5","nome":"Fiscalità Edile","email":""}]}
$seed$::jsonb) on conflict do nothing;


revoke all on schema eic_servizi from public, anon, authenticated;
set local search_path=eic_servizi,pg_catalog;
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
do $$ begin
 if exists(select 1 from schede where id='enea' and not (dati ? 'campiConfigurati')) then
   insert into campi select h.id,i,f from schede h cross join jsonb_array_elements(
   '[{"nome":"Fine lavori","tipo":"Data","scelte":[],"obbligatorio":false},{"nome":"Scheda tecnica","tipo":"File","scelte":[],"obbligatorio":false}]') with ordinality t(f,i)
   where h.id='enea' and not exists(select 1 from campi where servizio=h.id);
   update schede set dati=dati||'{"campiConfigurati":true}' where id='enea';
 end if;
end $$;
insert into eventi(richiesta,autore,data,tipo,testo,mittente) select id,autore,creata,'Stato',stato,'Storico iniziale' from public.eic_servizi_richieste r where not exists(select 1 from eventi e where e.richiesta=r.id);
create or replace function eic_servizi.allega(ev bigint,f jsonb) returns void language plpgsql set search_path=pg_catalog,eic_servizi,pg_temp as $$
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
 select (s->>'attivo')::boolean and coalesce(s->>'modalita','') <> 'API' and s->>'pubblicazione'='Pubblicato'
 and (coalesce(s->>'azienda','')='' or s->>'azienda'=c.id::text)
 and (coalesce(s->>'piano','')='' or s->>'piano'=c.subscription_plan_id::text)
 and (coalesce(s->>'province','')='' or upper(c.legal_province)=any(string_to_array(replace(upper(s->>'province'),' ',''),',')))
 and (nullif(s->>'dal','') is null or current_date >= (s->>'dal')::date)
 and (nullif(s->>'al','') is null or current_date <= (s->>'al')::date)
$$;
create or replace function eic_servizi.importo(s jsonb,v int) returns int language sql immutable as $$
 select round(coalesce(v,(s->>'centesimi')::int)::numeric * (100-coalesce((s->>'sconto')::numeric,0))/100)::int
$$;
create or replace function eic_servizi.listino(s jsonb) returns void language plpgsql set search_path=pg_catalog,eic_servizi,pg_temp as $$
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
returns jsonb language plpgsql security definer set search_path=pg_catalog,eic_servizi,pg_temp as $$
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
   if octet_length(azione::text)>12000000 then raise exception 'Richiesta troppo grande'; end if;
   if tipo='richiesta' and (jsonb_typeof(a->'risposte') is distinct from 'object' or octet_length((a->'risposte')::text)>65536 or exists(select from jsonb_each(a->'risposte') t where jsonb_typeof(t.value)<>'string')) then raise exception 'Risposte non valide'; end if;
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
       where ap.partner_id=a->>'id' and au.raw_app_meta_data->>'eic_partner'=ap.partner_id and lower(au.email) is distinct from lower(trim(a->>'email'))) then raise exception 'Email di accesso non modificabile';end if;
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
 'account',exists(select 1 from accessi_partner ap join auth.users au on au.id=ap.utente where ap.partner_id=b.id and au.raw_app_meta_data->>'eic_partner'=b.id)) else b.dati-array['email','telefono','note','portale'] end order by b.dati->>'nome') from partner b where admin or exists(select 1 from schede h where h.partner_id=b.id and disponibile(h.dati,c))),'[]'),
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
revoke all on function public.servizi_v2(uuid,jsonb,integer) from public,anon;
grant execute on function public.servizi_v2(uuid,jsonb,integer) to authenticated;
set local search_path=eic_servizi,pg_catalog;
lock table schede in share row exclusive mode;
do $$ begin
 if (select count(*) from schede where id in ('marketing','sito','legale','incassi','numeri','fisco','enea','visure','rischio','invii')) <> 10 then raise exception 'Catalogo di partenza incompleto'; end if;
end $$;
update schede set dati=dati||'{"attivo":false,"pubblicazione":"Sospeso","evidenza":false}' where id in ('polizze','noleggi','tecnici','corsi','strumenti','finanza','rifiuti','sicurezza','materiali','durc');
update schede s set posizione=v.n, dati=s.dati||jsonb_build_object('attivo',true,'pubblicazione','Pubblicato','modalita',v.m,'evidenza',false,'descrizione',v.des,'passi',v.passi,'faq',v.faq,'pagine',to_jsonb(v.pagine),'fornitore',case when v.m='API' then 'Openapi' else '' end)
from (values
('visure',1,'API','Visure camerali, bilanci, certificati e documenti catastali.','Scegli il documento e indica i riferimenti di prova. Segui la richiesta in Le mie richieste.','Come individuo un immobile? | Indica comune, foglio, particella e subalterno se disponibile.',array['fornitori']),
('rischio',2,'API','Controlla i dati di clienti, fornitori e subappaltatori.','Seleziona la verifica e indica la partita IVA di esempio.','Quale verifica scelgo? | Per i dati di base scegli Verifica partita IVA. Per un quadro più ampio scegli Report aziendale.',array['committenti']),
('invii',3,'API','Firme elettroniche, PEC e raccomandate per la tua impresa.','Indica il tipo di operazione da simulare. In questa prova non partono comunicazioni.','Posso firmare un documento qui? | In locale puoi solo simulare la richiesta del servizio.',array[]::text[]),
('marketing',4,'Consulenza','Fai conoscere i tuoi cantieri e trova nuovi clienti nella tua zona.','Indica zona e obiettivo. Il team esamina la richiesta e propone i prossimi passi.','Posso promuovere un singolo lavoro? | Sì, specifica la lavorazione e la zona nel modulo.',array['marketing']),
('legale',5,'Consulenza','Richiedi un parere su contratti, subappalti e contestazioni.','Indica il tipo di contratto e il dubbio da chiarire. Il team verifica la richiesta prima del confronto con il legale.','Devo allegare subito il contratto? | Puoi iniziare descrivendo il problema e aggiungere i documenti nella pratica.',array['contratti']),
('numeri',6,'Consulenza','Scopri quali commesse rendono di più e dove si concentrano i costi.','Scegli cosa analizzare e indica il periodo. Concorda con il consulente quali dati approfondire.','Vengono condivise le fatture? | No, la richiesta non include automaticamente dati contabili.',array['documenti','gestione']),
('enea',7,'Pratica','Affida al tecnico la preparazione della pratica per il tuo intervento.','Scegli il tipo di intervento e compila i dati del cantiere. Il tecnico verifica i documenti e può chiedere integrazioni.','La richiesta equivale alla trasmissione ENEA? | No, questa è una richiesta di assistenza al tecnico.',array['preventivi']),
('sito',8,'Preventivo','Mostra le realizzazioni della tua impresa e facilita le richieste di preventivo.','Indica se vuoi creare un sito o aggiornarlo. Descrivi i lavori da mettere in evidenza.','Posso partire dal sito esistente? | Sì, scegli Aggiornamento sito e indica cosa vorresti cambiare.',array[]::text[]),
('fisco',9,'Consulenza','Confrontati con un professionista su pianificazione fiscale e tutela del patrimonio.','Scegli il tema e descrivi la situazione in termini generali. Concorda il primo confronto dalla pratica.','Occorre allegare il bilancio? | No, per il primo contatto basta una descrizione generale.',array['fisco']),
('incassi',10,'Consulenza','Valuta con il legale come gestire una fattura scaduta o contestata.','Indica da quanto tempo aspetti il pagamento e quali solleciti hai già inviato.','Parte subito una diffida? | No, il legale deve prima esaminare la situazione.',array['scadenze'])
) v(id,n,m,des,passi,faq,pagine) where s.id=v.id;
insert into varianti(servizio,posizione,voce,prezzo) values ('rischio',5,'Verifica partita IVA',null) on conflict do nothing;
update public.eic_servizi_config set revisione=revisione+1 where unico;

set local search_path=eic_servizi,pg_catalog;
do $$
declare pid text;
begin
 select partner_id into strict pid from schede where id='enea' for update;
 if not exists(select 1 from partner where id=pid and dati->>'nome' in ('Tecnico ENEA','Pratica Rapida'))
    or exists(select 1 from schede where partner_id=pid and id<>'enea')
 then raise exception 'Verificare il partner ENEA prima di procedere'; end if;
 update partner set dati=dati||jsonb_build_object(
   'nome','Pratica Rapida','logo','/servizi/pratica-rapida.png',
   'profilo','Assistenza agli installatori per la raccolta dei documenti, la compilazione e l’invio della pratica ENEA.'
 ) where id=pid;
 update schede set dati=dati||jsonb_build_object(
   'costo',6000,'centesimi',6000,
   'descrizione','Affida a Pratica Rapida la gestione della comunicazione ENEA per il tuo intervento.',
   'passi','Scegli l’intervento e indica i dati del cantiere. Pratica Rapida verifica i documenti e segnala eventuali integrazioni. Segui lo stato e ritrova la ricevuta nella pratica.',
   'faq','La richiesta equivale alla trasmissione ENEA? | No. L’invio è a cura del tecnico dopo la verifica della documentazione.'
 ) where id='enea';
 update schede set dati=dati||'{"attivo":false,"pubblicazione":"Sospeso","evidenza":false}' where id in ('noleggi','rifiuti');
 update public.eic_servizi_config set revisione=revisione+1 where unico;
end $$;

set local search_path=eic_servizi,pg_catalog;
lock table schede,varianti in share row exclusive mode;
update schede set dati=dati||'{"costo":6000,"centesimi":6000,"sconto":0,"commissione":0,"mensile":false}' where id='enea';
update varianti set prezzo=null where servizio='enea';
update varianti set prezzo=case voce
 when 'Visura camerale ordinaria' then 990
 when 'Visura camerale storica' then 1290
 when 'Bilancio aziendale' then 1090
 when 'Certificato camerale' then 2290
 when 'Ispezione ipotecaria' then 1990
 when 'Visura catastale' then 690
 when 'Estratto di mappa' then 990
 when 'Elaborato planimetrico' then 1090
 else prezzo end where servizio='visure';
insert into varianti(servizio,posizione,voce,prezzo)
select 'rischio',coalesce(max(posizione),0)+1,'Verifica IBAN e intestatario',190 from varianti where servizio='rischio'
having count(*) filter(where voce='Verifica IBAN e intestatario')=0;
update varianti set prezzo=190 where servizio='rischio' and voce='Verifica IBAN e intestatario';
do $$begin
 if (select count(*) from varianti where servizio='visure' and prezzo is not null and voce<>'Ispezione ipotecaria')<7 or
 not exists(select 1 from schede s join partner p on p.id=s.partner_id where s.id='enea' and p.dati->>'nome'='Pratica Rapida' and (s.dati->>'costo')::int=6000)
 then raise exception 'Verificare il catalogo locale';end if;
end $$;
update public.eic_servizi_config set revisione=revisione+1 where unico;

set local search_path=eic_servizi,pg_catalog;
lock table schede,varianti in share row exclusive mode;
delete from varianti where servizio='invii' and voce in ('Firma elettronica avanzata','Verifica formale IBAN');
update schede set dati=dati||'{"titolo":"PEC e raccomandate","descrizione":"Invia una raccomandata o gestisci la PEC della tua impresa.","faq":"La comunicazione viene inviata? | La prova resta nel gestionale."}' where id='invii';
update schede set dati=dati||'{"passi":"Scegli una verifica. Per il controllo IBAN usa i dati di esempio e consulta il risultato in Documenti."}' where id='rischio';
update schede set dati=jsonb_set(dati,'{pagine}',(dati->'pagine')||'["opportunita"]'::jsonb) where id='marketing' and dati->'pagine' ? 'marketing' and not (dati->'pagine' ? 'opportunita');
update public.eic_servizi_config set revisione=revisione+1 where unico;

set local search_path=eic_servizi,pg_catalog;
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
returns jsonb language plpgsql security definer set search_path=pg_catalog,eic_servizi,pg_temp as $$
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

create function public.servizi_pulsante(impresa uuid,pagina text) returns jsonb
language sql stable security definer set search_path=pg_catalog,eic_servizi,pg_temp as $$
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

update schede set dati=dati||'{"attivo":false,"pubblicazione":"Sospeso","evidenza":false}'::jsonb
where id not in ('legale','marketing','numeri','sito','incassi','fisco','enea');
update schede set dati=dati||'{"iva":22}'::jsonb where id='enea';
set local search_path=eic_servizi,pg_catalog;
alter table regole_pulsanti drop constraint if exists regole_pulsanti_pagina_check;
alter table regole_pulsanti add constraint regole_pulsanti_pagina_check check(pagina in
('contratti','documenti','gestione','fornitori','committenti','preventivi','marketing','opportunita','scadenze','fisco','cantieri','tesoreria',
'contatti','social','report','azienda','subappaltatori','acquisti','lavoro','fattura','bilancio','incassi','nuovo_lavoro',
'auto_credito','auto_margine','auto_campagna','auto_contratto','auto_enea','auto_fornitore','auto_iban','auto_visura'));
alter table regole_pulsanti add column if not exists soglia integer check(soglia between 1 and 3650);
insert into regole_pulsanti(pagina,settore,servizio,voce,titolo,soglia)
select p,k,s,v,t,n from (values
 ('cantieri','*','visure','Estratto di mappa','Richiedi estratto di mappa',null::int),
 ('nuovo_lavoro','*','visure','Visura catastale','Richiedi visura catastale',null),
 ('lavoro','*','visure','Ispezione ipotecaria','Verifica l’immobile',null),
 ('tesoreria','*','rischio','Verifica IBAN e intestatario','Verifica IBAN',null),
 ('contatti','*','rischio','Report aziendale','Verifica affidabilità',null),
 ('social','*','sito','Gestione social','Affida i tuoi social a un esperto',null),
 ('report','*','sito','Aggiornamento sito','Migliora il tuo sito',null),
 ('azienda','*','visure','Visura camerale ordinaria','Aggiorna visura aziendale',null),
 ('subappaltatori','*','legale','Subappalto','Fai revisionare il subappalto',null),
 ('acquisti','*','rischio','Report aziendale','Verifica il fornitore',null),
 ('fattura','*','numeri','Margini e costi','Analizza i margini',null),
 ('bilancio','*','fisco','Pianificazione fiscale','Analizza la situazione fiscale',null),
 ('incassi','*','numeri','Flussi di cassa','Analizza il flusso di cassa',null),
 ('auto_credito','*','incassi','Sollecito','Valuta il recupero',60),
 ('auto_margine','*','numeri','Margini e costi','Analizza la commessa',10),
 ('auto_campagna','*','marketing','Campagne pubblicitarie','Pianifica una campagna',30),
 ('auto_contratto','*','legale','Contratto di appalto','Prepara il contratto con un legale',null),
 ('auto_enea','serramenti','enea','Serramenti e infissi','Avvia pratica ENEA',null),
 ('auto_enea','infissi','enea','Serramenti e infissi','Avvia pratica ENEA',null),
 ('auto_enea','fotovoltaico','enea','Fotovoltaico','Avvia pratica ENEA',null),
 ('auto_fornitore','*','visure','Visura camerale ordinaria','Richiedi visura',7),
 ('auto_iban','*','rischio','Verifica IBAN e intestatario','Verifica il beneficiario',7),
 ('auto_visura','*','visure','Visura camerale ordinaria','Aggiorna la visura',6)
) x(p,k,s,v,t,n) join schede h on h.id=s on conflict do nothing;

create table if not exists eic_servizi.modifiche_iban(fornitore uuid primary key references public.suppliers(id) on delete cascade,modifica timestamptz not null);
revoke all on modifiche_iban from public,anon,authenticated;
create or replace function public.servizi_contesto(impresa uuid,evento text,riferimento uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,eic_servizi,pg_temp as $$
declare c public.companies; x record; b jsonb; n int; fonte uuid; motivo text; nota text; fine date; luogo text; zona text; iva text; fornitore text;
begin
 if auth.uid() is null or not coalesce(public.is_super_admin(auth.uid()) or (impresa=public.get_user_company_id(auth.uid()) and public.has_role(auth.uid(),'company_admin'::public.app_role)),false) then return null;end if;
 select * into strict c from public.companies where id=impresa;
 b:=public.servizi_pulsante(impresa,evento);
 if b is null then return null;end if;
 select soglia into n from regole_pulsanti where pagina=evento and settore in ('*',c.sector::text) and attiva and servizio=b->>'servizio' and voce is not distinct from b->>'voce' order by (settore='*') limit 1;
 zona:=coalesce(nullif(c.operational_city,''),c.legal_city);
 case evento
 when 'auto_credito' then
  select * into x from (
   select id,description descr,due_date scad,amount-coalesce(paid_amount,0) saldo from public.scadenze where company_id=impresa and tipo='incasso_cliente' and status in ('da_pagare','parziale') and not coalesce(is_previsionale,false)
   union all select id,'Fattura '||numero,data_scadenza,coalesce(totale_da_pagare,totale_documento)-coalesce(importo_pagato,0) from public.documenti_fiscali where company_id=impresa and deleted_at is null and tipo in ('fattura','fattura_pa','fattura_riepilogativa') and stato in ('emessa','consegnata','accettata','scaduta','parzialmente_pagata','inviata_sdi')
  ) q where (riferimento is null or id=riferimento) and saldo>0 and scad<current_date-coalesce(n,60) order by scad,id limit 1;
  if not found then return null;end if;
  fonte:=x.id;motivo:='Incasso scaduto da '||(current_date-x.scad::date)||' giorni';
  nota:=left(x.descr,100)||' · '||translate(to_char(x.saldo,'FM999,999,999,990.00'),',.','.,')||' € da incassare · Scadenza '||to_char(x.scad,'DD/MM/YYYY');
 when 'auto_margine' then
  select m.id,m.description,m.margine_perc into x from public.v_ordine_marginalita m join public.orders o on o.id=m.id where m.company_id=impresa and o.company_id=impresa and o.deleted_at is null and (riferimento is null or m.id=riferimento) and m.preventivo_totale>0 and m.consuntivo>0 and m.margine_perc<coalesce(n,10) order by m.margine_perc limit 1;
  if not found then return null;end if;
  fonte:=x.id;motivo:='Margine sotto il '||coalesce(n,10)||'%';nota:=left(x.description,100)||' · Margine '||round(x.margine_perc::numeric,1)||'%';
 when 'auto_campagna' then
  if c.created_at>now()-make_interval(days=>coalesce(n,30)) or exists(select from public.marketing_opportunities where company_id=impresa and deleted_at is null and created_at>=now()-make_interval(days=>coalesce(n,30))) then return null;end if;
  fonte:=impresa;motivo:='Nessuna nuova opportunità negli ultimi '||coalesce(n,30)||' giorni';nota:='Pianifica una campagna per acquisire nuove richieste di preventivo.';
 when 'auto_contratto' then
  select id,quote_number,client_name into x from public.quotes where company_id=impresa and deleted_at is null and status='accettata' and (riferimento is null or id=riferimento) order by updated_at desc limit 1;
  if not found then return null;end if;
  fonte:=x.id;motivo:='Preventivo accettato';nota:=concat_ws(' · ','Preventivo '||x.quote_number,x.client_name);
 when 'auto_enea' then
  select id,description,work_address,work_end_date into x from public.orders where company_id=impresa and deleted_at is null and (riferimento is null or id=riferimento) and fulfillment_status='completed' and work_end_date<=current_date and
  (case when b->>'voce'='Fotovoltaico' then description ~* 'fotovoltaic' else description ~* 'infiss|serrament|finestr' end) order by work_end_date desc limit 1;
  if not found then return null;end if;
  fonte:=x.id;fine:=x.work_end_date;luogo:=coalesce(nullif(x.work_address,''),x.description);motivo:='Lavori conclusi · Verifica se serve la pratica ENEA';nota:=left(x.description,100)||' · Fine lavori '||to_char(fine,'DD/MM/YYYY');
 when 'auto_fornitore','auto_iban' then
  select s.id,s.name,s.vat_number into x from public.suppliers s left join modifiche_iban m on m.fornitore=s.id where s.company_id=impresa and s.is_active is not false and (riferimento is null or s.id=riferimento) and (case when evento='auto_iban' then m.modifica else s.created_at end)>now()-make_interval(days=>coalesce(n,7)) order by m.modifica desc nulls last,s.created_at desc limit 1;
  if not found then return null;end if;
  fonte:=x.id;fornitore:=x.name;iva:=x.vat_number;motivo:=case when evento='auto_iban' then 'IBAN del fornitore modificato' else 'Nuovo fornitore' end;nota:=x.name||case when evento='auto_iban' then ' · Controlla il beneficiario prima di pagare.' else ' · Verifica i dati dell’impresa.' end;
 when 'auto_visura' then
  select q.id,q.creata into x from public.eic_servizi_richieste q where q.impresa_id=impresa and q.stato='Consegnata' and q.dettagli->>'voce'='Visura camerale ordinaria' and q.dettagli#>>'{risposte,Partita IVA}'=c.vat_number and q.dettagli#>>'{risposte,Ambiente}' is null order by q.creata desc limit 1;
  if not found or x.creata>=now()-make_interval(months=>coalesce(n,6)) then return null;end if;
  fonte:=x.id;iva:=c.vat_number;motivo:='Visura aziendale da aggiornare';nota:='Ultima richiesta del '||to_char(x.creata,'DD/MM/YYYY');
 else
  fonte:=impresa;
  if evento='azienda' then iva:=c.vat_number;fornitore:=c.name;end if;
  if evento='fornitori' and riferimento is not null then
   select id,name,vat_number into fonte,fornitore,iva from public.suppliers where id=riferimento and company_id=impresa and is_active is not false;
  elsif evento='lavoro' and riferimento is not null then
   select id,coalesce(work_address,description),description into fonte,luogo,nota from public.orders where id=riferimento and company_id=impresa and deleted_at is null;
  elsif evento='fattura' and riferimento is not null then
   select id,'Documento '||numero into fonte,nota from public.documenti_fiscali where id=riferimento and company_id=impresa and deleted_at is null;
  elsif evento='contatti' and riferimento is not null then
   select id,company_name,vat_number into fonte,fornitore,iva from public.marketing_contacts where company_id=impresa and id=riferimento and deleted_at is null;
  end if;
 end case;
 if fonte is null or (riferimento is not null and riferimento<>fonte) then return null;end if;
 return b||jsonb_strip_nulls(jsonb_build_object('fonte',fonte,'evento',evento,'motivo',motivo,'nota',nota,'fine',fine,'luogo',left(luogo,120),'zona',zona,'iva',iva,'fornitore',fornitore,'settore',c.sector));
end $$;
revoke all on function public.servizi_contesto(uuid,text,uuid) from public,anon;
grant execute on function public.servizi_contesto(uuid,text,uuid) to authenticated;
create or replace function public.servizi_regole(azione text, regola jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,eic_servizi,pg_temp as $$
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
     insert into regole_pulsanti(pagina,settore,servizio,voce,titolo,attiva,soglia) values(r.pagina,r.settore,r.servizio,r.voce,btrim(r.titolo),r.attiva,r.soglia);
   else
     update regole_pulsanti set soglia=r.soglia,pagina=r.pagina,settore=r.settore,servizio=r.servizio,voce=r.voce,titolo=btrim(r.titolo),attiva=r.attiva,versione=versione+1 where id=r.id and versione=r.versione;
     if not found then raise serialization_failure;end if;
   end if;
 elsif azione is distinct from 'lista' then raise invalid_parameter_value;
 end if;
 return coalesce((select jsonb_agg(a order by a.pagina,a.settore) from regole_pulsanti a),'[]');
end $$;

create table if not exists eic_servizi.aperture (
 id uuid primary key, impresa uuid not null references public.companies on delete cascade,
 origine text not null, servizio text not null, data timestamptz not null default now(),
 richiesta uuid unique references public.eic_servizi_richieste on delete set null
);
revoke all on eic_servizi.aperture from public,anon,authenticated;
alter table eic_servizi.aperture add column if not exists riferimento uuid;
create index if not exists servizi_aperture_data on eic_servizi.aperture(data);
create or replace function public.servizi_per_te(azienda uuid)
returns jsonb language sql stable security definer set search_path=pg_catalog,eic_servizi,pg_temp as $$
 select coalesce(jsonb_agg(x || coalesce(stato.info,'{}'::jsonb) order by n) filter(where x is not null),'[]')
 from unnest(array['auto_credito','auto_enea','auto_contratto','auto_iban','auto_fornitore','auto_margine','auto_campagna','auto_visura']) with ordinality as a(evento,n)
 cross join lateral (select public.servizi_contesto(azienda,evento,null) x offset 0) as c
 left join lateral (
  select jsonb_build_object('pratica',r.id,'stato',r.stato) info
  from aperture ap join public.eic_servizi_richieste r on ap.richiesta=r.id
  where ap.impresa=azienda and r.impresa_id=azienda and ap.origine=a.evento and ap.riferimento=(x->>'fonte')::uuid and ap.servizio=x->>'servizio'
  and r.stato not in ('Rifiutata','Annullata','Rimborsata','Completata','Consegnata')
  order by r.creata desc limit 1
 ) stato on true
$$;
create or replace function public.servizi_apertura(azienda uuid, origine text, fonte uuid, visita uuid, pratica uuid default null)
returns void language plpgsql security definer set search_path=pg_catalog,eic_servizi,pg_temp as $$
declare s text;
begin
 s:=public.servizi_contesto(azienda,origine,fonte)->>'servizio';
 if s is null then raise insufficient_privilege;end if;
 if pratica is not null and not exists(select from public.eic_servizi_richieste r where r.id=pratica and r.impresa_id=azienda and r.autore=auth.uid() and r.dettagli->>'servizio'=s and r.creata>=now()-interval '10 minutes') then raise insufficient_privilege;end if;
 insert into aperture as a(id,impresa,origine,servizio,richiesta,riferimento) values(visita,azienda,origine,s,pratica,case when pratica is not null then fonte end)
 on conflict(id) do update set richiesta=excluded.richiesta,riferimento=excluded.riferimento where a.impresa=excluded.impresa and a.servizio=excluded.servizio and a.origine=excluded.origine and a.richiesta is null and excluded.richiesta is not null;
end $$;
create or replace function public.servizi_risultati(giorni integer)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,eic_servizi,pg_temp as $$
begin
 if auth.uid() is null or not coalesce(public.is_super_admin(auth.uid()),false) then raise insufficient_privilege;end if;
 if giorni is null or giorni not in (7,30,90) then raise invalid_parameter_value;end if;
 return (select coalesce(jsonb_agg(t order by inviate desc,aperte desc,origine),'[]') from (
 select a.origine,a.servizio,count(*) aperte,count(a.richiesta) inviate,
 count(*) filter(where r.stato in ('Completata','Consegnata')) concluse
 from aperture a left join public.eic_servizi_richieste r on r.id=a.richiesta
 where a.data>=now()-make_interval(days=>giorni) group by a.origine,a.servizio
 ) t);
end $$;
revoke all on function public.servizi_per_te(uuid),public.servizi_apertura(uuid,text,uuid,uuid,uuid),public.servizi_risultati(integer) from public,anon;
grant execute on function public.servizi_per_te(uuid),public.servizi_apertura(uuid,text,uuid,uuid,uuid),public.servizi_risultati(integer) to authenticated;
create table if not exists eic_servizi.movimenti (
 id uuid primary key, pratica uuid not null references public.eic_servizi_richieste(id),
 giorno date not null, tipo text not null check(tipo in ('Incasso','Rimborso','Costo','Storno costo')),
 importo integer not null check(importo>0 or (tipo='Costo' and importo=0)),
 partner text not null, demo boolean not null default false, autore uuid not null, creato timestamptz not null default now()
);
create index if not exists movimenti_pratica on eic_servizi.movimenti(pratica,demo,giorno);
revoke all on eic_servizi.movimenti from public,anon,authenticated;
create or replace function public.servizi_margini(esempi boolean,azione jsonb default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,eic_servizi,pg_temp as $$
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

revoke all on all functions in schema eic_servizi from public,anon,authenticated;
revoke all on all tables in schema eic_servizi from public,anon,authenticated;
do $$ declare t text;
begin
 for t in select tablename from pg_tables where schemaname='eic_servizi' loop
  execute format('alter table eic_servizi.%I enable row level security',t);
 end loop;
 if (select count(*) from schede where dati->>'attivo'='true' and dati->>'pubblicazione'='Pubblicato')<>7 then raise exception 'Catalogo non valido';end if;
end $$;
notify pgrst,'reload schema';
