-- Allinea solo le diciture della precedente dimostrazione di Marketing nel laboratorio.
begin;
with modifiche as (
 update eic_servizi.schede set dati=dati #- '{popup,modulo}' #- '{popup,voci,Campagne pubblicitarie,invia}'
 where id='marketing' and dati#>>'{popup,modulo}'='Raccontaci il tuo obiettivo'
 and dati#>>'{popup,voci,Campagne pubblicitarie,invia}'='Richiedi un piano per la campagna' returning id
)
update public.eic_servizi_config set revisione=revisione+1 where unico and exists(select from modifiche);
commit;
