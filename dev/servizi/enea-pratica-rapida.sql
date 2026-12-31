-- Solo laboratorio locale, dopo catalogo-locale.sql. Importi netti in centesimi.
begin;
set local search_path=pg_catalog,eic_servizi;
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
commit;
