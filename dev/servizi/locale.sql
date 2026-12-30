-- Solo Supabase locale. Fuori dalle migrazioni di distribuzione.
begin;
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

create or replace function public.servizi_locali(impresa uuid, azione jsonb, versione integer)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  uid uuid := auth.uid();
  capo boolean := coalesce(public.is_super_admin(uid),false);
  c jsonb;
  rev integer;
  r jsonb := azione->'richiesta';
  s jsonb;
  fornitore text;
  costo text;
  nome_impresa text;
begin
  if uid is null or (not capo and (impresa is null
    or impresa is distinct from public.get_user_company_id(uid)
    or not coalesce(public.has_role(uid,'company_admin'::public.app_role),false))) then
    raise exception 'Accesso negato';
  end if;
  select catalogo,revisione into strict c,rev from public.eic_servizi_config where unico;
  if azione->>'tipo'='catalogo' and capo and impresa is null then
    c:=azione->'catalogo';
    if jsonb_typeof(c->'schede') is distinct from 'array' or jsonb_typeof(c->'partner') is distinct from 'array' then
      raise exception 'Catalogo non valido';
    end if;
    update public.eic_servizi_config set catalogo=c,revisione=revisione+1 where unico and revisione=versione returning revisione into rev;
    if not found then raise exception 'Catalogo modificato'; end if;
  elsif azione->>'tipo'='stato' and capo and impresa is null then
    update public.eic_servizi_richieste set stato=azione->>'stato' where id=(azione->>'id')::uuid;
    if not found then raise exception 'Richiesta mancante'; end if;
  elsif azione->>'tipo'='richiesta' and impresa is not null then
    if rev is distinct from versione then raise exception 'Catalogo modificato'; end if;
    select x into strict s from jsonb_array_elements(c->'schede') x
      where x->>'id'=r->>'servizio' and x->>'attivo'='true' and (x->'opzioni') ? (r->>'voce');
    select name into strict nome_impresa from public.companies where id=impresa;
    select x->>'nome' into fornitore from jsonb_array_elements(c->'partner') x where x->>'id'=s->>'partnerId';
    costo:=case when s->>'centesimi' is null then 'Su preventivo' when s->>'centesimi'='0' then 'Gratuito'
      else replace(to_char((s->>'centesimi')::numeric/100,'FM9999999990.00'),'.',',')||' €'||case when s->>'mensile'='true' then ' / mese' else '' end end;
    insert into public.eic_servizi_richieste(id,impresa_id,autore,dettagli)
      values ((r->>'id')::uuid,impresa,uid,jsonb_build_object('nome',nome_impresa,'servizio',s->>'id','titolo',s->>'titolo',
        'voce',r->>'voce','cantiere',left(r->>'cantiere',100),'prezzo',costo,'partner',coalesce(fornitore,'')));
  elsif azione is not null then raise exception 'Operazione non consentita';
  end if;
  if impresa is not null then
    c:=jsonb_build_object('schede',coalesce((select jsonb_agg(x) from jsonb_array_elements(c->'schede') x where x->>'attivo'='true'),'[]'),
      'partner',coalesce((select jsonb_agg(jsonb_build_object('id',p->>'id','nome',p->>'nome','email',''))
         from jsonb_array_elements(c->'partner') p where exists (select 1 from jsonb_array_elements(c->'schede') x where x->>'attivo'='true' and x->>'partnerId'=p->>'id')),'[]'));
  end if;
  return c||jsonb_build_object('revisione',rev,'richieste',coalesce((select jsonb_agg(dettagli||jsonb_build_object('id',id,
    'azienda',impresa_id,'data',creata,'stato',stato) order by creata desc)
    from public.eic_servizi_richieste where impresa is null or impresa_id=impresa),'[]'));
end $$;
revoke all on function public.servizi_locali(uuid,jsonb,integer) from public,anon;
grant execute on function public.servizi_locali(uuid,jsonb,integer) to authenticated;
commit;
