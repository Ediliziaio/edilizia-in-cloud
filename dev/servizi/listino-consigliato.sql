-- Solo laboratorio locale, una volta dopo enea-pratica-rapida.sql. Importi netti in centesimi.
begin;
set local search_path=pg_catalog,eic_servizi;
lock table schede,varianti in share row exclusive mode;
update schede set dati=dati||'{"costo":6000,"centesimi":6000,"sconto":0,"commissione":0,"mensile":false}' where id='enea';
-- Ogni intervento eredita il prezzo unico, compresi quelli aggiunti in futuro.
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
select v.voce,importo(s.dati,v.prezzo) as prezzo_netto_cent from varianti v join schede s on s.id=v.servizio where s.id in ('visure','enea') or v.voce='Verifica IBAN e intestatario' order by 1;
commit;
