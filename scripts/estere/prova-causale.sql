begin;
do $$
declare x record; r text[]; n int:=0;
begin
 for x in select * from (values
 ('F-300; F-700',null,'F-300,F-700'),
 ('123; 456',null,'123,456'),
 (null,'Acconto FT n. 123 del 10/04/2026','123'),
 ('F-300','Pagamento F300','F-300'),
 (null,'INVOICE nr. F / 300','F-300'),
 (null,'saldo fatture F-700 e F/300','F-300,F-700'),
 (null,'Saldato F-3000','!'),
 (null,'Storno F-300','!'),
 (null,'Pagamento F-300 e FT 999','!'),
 (null,'Pagamento 123','!'),
 (null,'Acconto F-0300','!'),
 (null,'Pagamento del 10/04/2026','!'),
 (null,'Fattura F800','!'),
 (null,'FT 12.30','!'),
 (null,'Rimborso F-300','!'),
 (null,'FT NR. 456','456'),
 (null,'FATT. N. F300','F-300'),
 (null,'TRN123','!')
 ) as t(rif,descr,previsto) loop
 begin
 r:=public.estere_leggi_causale(x.rif,x.descr,array['123','456','F-300','F-700','F-800','F800','TRN123','12.30']);
 exception when raise_exception then r:=array['!'];end;
 if array_to_string(r,',') is distinct from x.previsto then raise exception 'Caso % ottenuto %',x,r;end if;
 n:=n+1;
 end loop;
 raise notice '% casi superati',n;
end$$;
rollback;
