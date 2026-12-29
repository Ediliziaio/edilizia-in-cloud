-- PROPOSTA, NON APPLICATA. Ordine della scheda contatto chiesto da Solaria Edilizia il 29/12/2026
-- (Scheda_contatto_CRM_unificata.docx). Tocca solo posizione e sezione di 27 campi di quell'azienda: nessun valore,
-- nessun nome. Va applicata DOPO il codice che legge `anagrafica.sezione` e `anagrafica.mostraSe`.
-- Le copie di Provincia e Regione restano dove sono: la scheda le nasconde da sé quando ripetono il campo vero.
set local lock_timeout = '3s';

with ordine(nome, sezione, posto) as (values
  ('Email aggiuntive','contatto',0),
  ('Telefoni aggiuntivi','contatto',1),
  ('Data acquisizione','contatto',2),
  ('Ultimi due bilanci/modelli unici sono stati depositati?','contatto',3),
  ('L''immobile è di proprietà o affitto?','contatto',4),
  ('Se in affitto ha autorizzazione dal proprietario?','contatto',5),
  ('Hai Già ricevuto offerte da altre aziende del fotovoltaico?','contatto',6),
  ('Cosa non ti ha convinto delle offerte precedenti?','contatto',7),
  ('Puoi decide in autonomia o hai bisogno di altri soci?','contatto',8),
  ('entro quando vorresti che servizio sia attivo?','contatto',9),
  ('Sei interessato a noleggiare l''impianto?','contatto',10),
  ('Bolletta','generali',11),
  ('Prezzo bolletta','generali',12),
  ('MQ2','generali',13),
  ('Numero dipendenti','generali',14),
  ('fatturato','generali',15),
  ('Apertura azienda','generali',16),
  ('Ultime Note Aggiunte','aggiuntive',17),
  ('Note','aggiuntive',18),
  ('Risposte Fb Form','aggiuntive',19),
  ('ID contatto GHL','aggiuntive',20),
  ('Ultimo appuntamento','aggiuntive',21),
  ('Storico note Squadd','aggiuntive',22),
  ('Fonte originale Squadd','aggiuntive',23),
  ('Chiamate','aggiuntive',24),
  ('Sollecito','aggiuntive',25),
  ('Chatbot AI','aggiuntive',26)
), campi as (
  select f.id, f.name, f.anagrafica from public.marketing_custom_fields f
   where f.company_id = '3f52a5ed-0b4f-4f8f-8b92-a13f3361e474' and f.object_type = 'contact' and f.deleted_at is null
)
update public.marketing_custom_fields f
   set position = o.posto,
       anagrafica = c.anagrafica || jsonb_build_object('sezione', o.sezione)
         -- Le due domande che dipendono da un'altra risposta. Chi ha già un valore le vede comunque.
         || coalesce(case o.posto
              when 5 then (select jsonb_build_object('mostraSe', jsonb_build_object('campo', p.id, 'contiene', 'affitto'))
                             from campi p where p.name = 'L''immobile è di proprietà o affitto?')
              when 7 then (select jsonb_build_object('mostraSe', jsonb_build_object('campo', p.id, 'contiene', 'si'))
                             from campi p where p.name = 'Hai Già ricevuto offerte da altre aziende del fotovoltaico?')
            end, '{}'::jsonb)
  from campi c join ordine o on o.nome = c.name
 where f.id = c.id;
