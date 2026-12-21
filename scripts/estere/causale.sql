-- Solo testo locale. Mai usare un importo come identificativo.
create or replace function public.estere_leggi_causale(rif text, descr text, numeri text[])
returns text[] language plpgsql immutable set search_path='' as $$
declare
 testo text; token text; candidati text[]; trovato text; risultati text[]:='{}';
 etichetta boolean; extra boolean:=false; indizio boolean; i int:=0;
begin
 foreach testo in array array[rif,descr] loop
 i:=i+1;
 if nullif(trim(testo),'') is null then continue;end if;
 if length(testo)>2000 then raise exception 'Causale troppo lunga';end if;
 testo:=upper(testo);
 if testo ~ '\m(STORNO|RIMBORSO|RESO|REFUND|REVERSAL|NOTA DI CREDITO|ANNULLATO|ESCLUS[AO]|NON)\M' then raise exception 'Possibile storno o rettifica';end if;
 -- Mantiene zeri iniziali e confini. Ignora date complete solo nel testo descrittivo.
 if i=1 and testo ~ '^[0-9]+( *; *[0-9]+)+$' then
 testo:='FT '||replace(testo,';',' FT ');
 end if;
 if not upper(trim(testo))=any(numeri) then
 testo:=regexp_replace(testo,'\m(DEL|DATA|DATE|DATED)\s+[0-9]{1,2}[./-][0-9]{1,2}[./-][0-9]{4}\M',' ','g');
 testo:=regexp_replace(testo,'\m(FATTURE|FATTURA|FATT|FT|INVOICE|INV)\.?\s+(N|NR|NUMERO)\M\.?\s*','\1 ','g');
 testo:=regexp_replace(testo,'\m([A-Z]{1,4})\s*[-/]\s*([0-9])','\1-\2','g');
 end if;
 etichetta:=false;
 foreach token in array regexp_split_to_array(testo,'[^A-Z0-9/._-]+') loop
 token:=trim(both '.' from token);
 if token='' then continue; end if;
 if token in ('FATTURA','FATTURE','FATT','FT','INVOICE','INVOICES','INV','FATT.RA') then etichetta:=true;continue;end if;
 if token in ('N','NR','NUMERO') and etichetta then continue;end if;
 indizio:=etichetta or (i=1 and upper(trim(testo))=token) or token ~ '^[A-Z]+[-/]?[0-9]';
 etichetta:=false;
 if token !~ '[0-9]' then continue;end if;
 if token ~ '^(CRO|TRN|IBAN|EUR|SEPA|SWIFT)[0-9]' or token ~ '^[0-9]+[.][0-9]{2}$' then extra:=true;continue;end if;
 if token ~ '^[0-9]{1,2}[./-][0-9]{1,2}[./-][0-9]{4}$' or token ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
 if token=any(numeri) then raise exception 'Numero simile a una data';end if;
 continue;
 end if;
 select array_agg(n order by n) into candidati from unnest(numeri) n
 where regexp_replace(n,'[-/._ ]','','g')=regexp_replace(token,'[-/._ ]','','g');
 if cardinality(candidati)>1 then raise exception 'Numeri ambigui (%)',array_to_string(candidati[1:4],', ');end if;
 trovato:=candidati[1];
 if trovato is null or not indizio then extra:=true;continue;end if;
 if not trovato=any(risultati) then risultati:=array_append(risultati,trovato);end if;
 end loop;
 end loop;
 if cardinality(risultati)=0 then raise exception 'Nessuna fattura identificata per il fornitore';end if;
 if extra then raise exception 'Altri numeri da controllare (%)',array_to_string(risultati[1:4],', ');end if;
 return array(select unnest(risultati) order by 1);
end $$;
revoke all on function public.estere_leggi_causale(text,text,text[]) from public,anon,authenticated;
