-- Recuperata dal ledger di produzione: il timestamp precede la funzione
-- introdotta in 20290611100000. Nel replay completo si applica quindi la stessa
-- patch in 20290808092000; in un database che ha già la funzione resta verificata.
set local lock_timeout='5s';
do $patch$
declare d text;
 sorgente text := 'v_mai_uscita := public.documento_fattura_mai_uscita(OLD);';
 destinazione text := 'v_mai_uscita := case when OLD.tipo=''ddt'' then false else public.documento_fattura_mai_uscita(OLD) end;';
begin
 if to_regprocedure('public.documenti_fiscali_proteggi_emessi()') is null then return;end if;
 d:=pg_get_functiondef('public.documenti_fiscali_proteggi_emessi()'::regprocedure);
 if position(sorgente in d)>0 then execute replace(d,sorgente,destinazione);
 elsif position(destinazione in d)=0 then raise exception 'Protezione dei documenti emessi diversa dal previsto';end if;
end $patch$;
