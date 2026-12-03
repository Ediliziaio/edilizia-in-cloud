-- Il controllo «fattura mai uscita» è una RPC per fatture. Dentro il trigger
-- definer non va chiamato per un DDT: il dispatcher rifiuta il cambio di ruolo
-- prima ancora di arrivare al controllo del tipo. Restano invariati campi
-- immutabili, audit e autorizzazioni delle fatture.
set local lock_timeout='5s';
do $patch$
declare d text;
 sorgente text := 'v_mai_uscita := public.documento_fattura_mai_uscita(OLD);';
 destinazione text := 'v_mai_uscita := case when OLD.tipo=''ddt'' then false else public.documento_fattura_mai_uscita(OLD) end;';
begin
 d:=pg_get_functiondef('public.documenti_fiscali_proteggi_emessi()'::regprocedure);
 -- Il medesimo intervento è già nel ledger con versione 20261203070717.
 -- Nel replay quel timestamp precede la dipendenza; qui si completa o verifica.
 if position(sorgente in d)>0 then execute replace(d,sorgente,destinazione);
 elsif position(destinazione in d)=0 then raise exception 'Protezione dei documenti emessi diversa dal previsto';end if;
end $patch$;
