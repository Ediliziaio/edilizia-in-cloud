-- Dopo regole-pulsanti.sql, solo laboratorio locale.
begin;
set local search_path=pg_catalog,eic_servizi;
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

-- Si registra esclusivamente quando cambia l’IBAN, mai il numero del conto.
create table if not exists eic_servizi.modifiche_iban(fornitore uuid primary key references public.suppliers(id) on delete cascade,modifica timestamptz not null);
revoke all on modifiche_iban from public,anon,authenticated;
create or replace function eic_servizi.segnala_iban() returns trigger language plpgsql security definer set search_path=pg_catalog,eic_servizi as $$
begin
 if upper(regexp_replace(coalesce(new.iban,''),'\s','','g'))<>upper(regexp_replace(coalesce(old.iban,''),'\s','','g')) then
  delete from modifiche_iban where fornitore=new.id;
  if nullif(trim(new.iban),'') is not null then insert into modifiche_iban values(new.id,now());end if;
 end if;
 return new;
end $$;
drop trigger if exists eic_servizi_iban on public.suppliers;
create trigger eic_servizi_iban after update of iban on public.suppliers for each row execute function eic_servizi.segnala_iban();

create or replace function public.servizi_contesto(impresa uuid,evento text,riferimento uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,eic_servizi as $$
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
     insert into regole_pulsanti(pagina,settore,servizio,voce,titolo,attiva,soglia) values(r.pagina,r.settore,r.servizio,r.voce,btrim(r.titolo),r.attiva,r.soglia);
   else
     update regole_pulsanti set soglia=r.soglia,pagina=r.pagina,settore=r.settore,servizio=r.servizio,voce=r.voce,titolo=btrim(r.titolo),attiva=r.attiva,versione=versione+1 where id=r.id and versione=r.versione;
     if not found then raise serialization_failure;end if;
   end if;
 elsif azione is distinct from 'lista' then raise invalid_parameter_value;
 end if;
 return coalesce((select jsonb_agg(a order by a.pagina,a.settore) from regole_pulsanti a),'[]');
end $$;

notify pgrst,'reload schema';
commit;
