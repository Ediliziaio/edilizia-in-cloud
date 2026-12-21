-- Solo demo. Nessuna decisione fiscale a partire dal solo codice del fornitore.
create or replace function public.estere_indizi_xml(p_company uuid,p_ids uuid[])
returns uuid[] language plpgsql security invoker set search_path='' as $$
declare a record; testo text; codici xml[]; ids uuid[]:='{}';
begin
 if p_company is distinct from public.get_my_company_id() or cardinality(p_ids)>31 or not exists
 (select from public.estere_pilota where company_id=p_company and operatore=auth.uid()) then raise exception 'Pilota non abilitato';end if;
 for a in select l.ricevuta,l.contenuto from public.estere_allegati l join public.fatture_ricevute f on f.id=l.ricevuta and f.company_id=l.company_id
 where l.company_id=p_company and l.formato='xml' and l.ricevuta=any(p_ids) and f.cedente_paese='PL' and octet_length(l.contenuto)<=2000000 loop
 begin
 testo:=convert_from(a.contenuto,'UTF8');
 if testo ~* '<!(DOCTYPE|ENTITY)' then continue;end if;
 if not xpath_exists('/invoice/head/ISSUED_COMPANY[text()="DRU"]',testo::xml) then continue;end if;
 codici:=xpath('//VAT_CODE/text()',testo::xml);
 if cardinality(codici)>0 and not exists(select from unnest(codici) v where trim(v::text)<>'WDT0') then ids:=array_append(ids,a.ricevuta);end if;
 exception when data_exception then continue;
 end;
 end loop;
 return ids;
end $$;
revoke all on function public.estere_indizi_xml(uuid,uuid[]) from public,anon;
grant execute on function public.estere_indizi_xml(uuid,uuid[]) to authenticated;
notify pgrst,'reload schema';
