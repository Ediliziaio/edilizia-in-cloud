-- Completa il replay della patch DDT arrivata con un timestamp anteriore
-- alla sua dipendenza. In produzione, dove è già applicata, è una verifica.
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
