-- Solo per il laboratorio locale. Configurazione iniziale, non eseguire a ogni avvio.
begin;
set local search_path=pg_catalog,eic_servizi;
lock table schede in share row exclusive mode;
do $$ begin
 if (select count(*) from schede where id in ('marketing','sito','legale','incassi','numeri','fisco','enea','visure','rischio','invii')) <> 10 then raise exception 'Catalogo di partenza incompleto'; end if;
end $$;
create table if not exists eic_servizi.prima_selezione as select * from schede;
revoke all on prima_selezione from public,anon,authenticated;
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
commit;
