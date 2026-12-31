-- Solo catalogo del laboratorio, le richieste storiche conservano i loro dati.
begin;
set local search_path=pg_catalog,eic_servizi;
lock table schede,varianti in share row exclusive mode;
delete from varianti where servizio='invii' and voce in ('Firma elettronica avanzata','Verifica formale IBAN');
update schede set dati=dati||'{"titolo":"PEC e raccomandate","descrizione":"Invia una raccomandata o gestisci la PEC della tua impresa.","faq":"La comunicazione viene inviata? | La prova resta nel gestionale."}' where id='invii';
update schede set dati=dati||'{"passi":"Scegli una verifica. Per il controllo IBAN usa i dati di esempio e consulta il risultato in Documenti."}' where id='rischio';
update schede set dati=jsonb_set(dati,'{pagine}',(dati->'pagine')||'["opportunita"]'::jsonb) where id='marketing' and dati->'pagine' ? 'marketing' and not (dati->'pagine' ? 'opportunita');
update public.eic_servizi_config set revisione=revisione+1 where unico;
commit;
