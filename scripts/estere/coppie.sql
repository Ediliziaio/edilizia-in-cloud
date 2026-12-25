-- Solo replica pilota. Il chiamante passa le impronte, mai il contenuto dei file.
create or replace function public.estere_coppia(p_company uuid,p_pdf jsonb,p_xml jsonb,p_piva text,p_conferma boolean default false)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare
 n text:=upper(trim(p_xml->>'numero'));
 partita text:=regexp_replace(upper(trim(p_piva)),'^PL','','');
 giorno date:=(p_xml->>'data')::date;
 base numeric:=(p_xml->>'importo')::numeric;
 sede jsonb:=p_pdf->'cedente';
 f public.fatture_ricevute;
 quanti int:=0;
 esistente uuid;
begin
 if not exists(select from public.estere_pilota where company_id=p_company and operatore=auth.uid())
 or not exists(select from public.companies where id=p_company and billing_mode='native' and billing_mode_set_at is not null)
 or public.puo_gestire_documento_fiscale(p_company,'integrazione_beni_ue') is not true then raise exception 'Pilota non abilitato'; end if;
 if sede is not null and (sede->>'paese'='PL' and sede->>'partitaIva'=partita
 and length(trim(sede->>'indirizzo')) between 3 and 100 and length(trim(sede->>'comune')) between 2 and 60
 and sede->>'cap' ~ '^[0-9]{2}-[0-9]{3}$' and upper(sede->>'fornitore')='DRUTEX SPÓŁKA AKCYJNA') is not true then raise exception 'Intestazione discordante'; end if;
 if (partita ~ '^[0-9]{10}$' and n ~ '^F[WP][0-9]{8,}$' and n=p_pdf->>'numero'
 and p_pdf->>'gruppo'='Drutex' and p_xml->>'gruppo'='Drutex'
 and p_pdf->>'tipo'='pdf' and p_xml->>'tipo'='xml'
 and p_pdf->>'hash' ~ '^[a-f0-9]{64}$' and p_xml->>'hash' ~ '^[a-f0-9]{64}$'
 and p_pdf->>'hash'<>p_xml->>'hash'
 and giorno=(p_pdf->>'data')::date and giorno<=current_date and isfinite(giorno)
 and p_pdf->>'valuta'='EUR' and p_xml->>'valuta'='EUR'
 and base>0 and base<1000000000 and round(base,2)=base and base=(p_pdf->>'importo')::numeric
 and base=(p_xml->>'netto')::numeric and (p_xml->>'iva')::numeric=0) is not true then raise exception 'Controllare la coppia'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_company::text||n,0));
 for f in select * from public.fatture_ricevute where company_id=p_company and
 (upper(trim(numero_fattura))=n or xml_sha256=p_xml->>'hash' or position((p_pdf->>'hash') in note_interne)>0 or position((p_xml->>'hash') in note_interne)>0) loop
   quanti:=quanti+1;
   if coalesce(f.stato,'') not in ('annullata','scartata','rifiutata') and f.cedente_paese='PL' and regexp_replace(upper(trim(f.cedente_piva)),'^PL','','')=partita and upper(trim(f.numero_fattura))=n
    and f.data_fattura=giorno and f.totale_documento=base and f.imponibile_totale=base and f.iva_totale=0 and f.tipo_documento='TD01'
    and (f.note_interne is null or f.note_interne not like 'Pilota · SHA256 PDF %' or
      f.note_interne='Pilota · SHA256 PDF '||(p_pdf->>'hash')||' XML '||(p_xml->>'hash') or f.note_interne='Pilota · SHA256 PDF '||(p_pdf->>'hash'))
    and (f.xml_sha256 is null or f.xml_sha256=p_xml->>'hash') then esistente:=f.id; end if;
 end loop;
 if quanti>0 then
   if quanti=1 and esistente is not null then return jsonb_build_object('stato','Già registrata','id',esistente); end if;
   return jsonb_build_object('stato','Conflitto da verificare');
 end if;
 if p_conferma is not true then return jsonb_build_object('stato','Nuova'); end if;
 insert into public.fatture_ricevute(company_id,cedente_ragione_sociale,cedente_piva,cedente_paese,numero_fattura,data_fattura,imponibile_totale,iva_totale,totale_documento,tipo_documento,cedente_indirizzo,cedente_comune,cedente_cap,note_interne)
 values(p_company,coalesce(sede->>'fornitore','Drutex'),partita,'PL',n,giorno,base,0,base,'TD01',sede->>'indirizzo',sede->>'comune',sede->>'cap','Pilota · SHA256 PDF '||(p_pdf->>'hash')||' XML '||(p_xml->>'hash')) returning id into esistente;
 return jsonb_build_object('stato','Importata','id',esistente);
end $$;
revoke all on function public.estere_coppia(uuid,jsonb,jsonb,text,boolean) from public,anon;
grant execute on function public.estere_coppia(uuid,jsonb,jsonb,text,boolean) to authenticated;

-- Solo indizi per la revisione, mai un'associazione automatica per numero.
create or replace function public.estere_riscontri(p_company uuid,p_numeri text[])
returns table(numero text, occorrenze bigint) language sql stable security invoker set search_path=public,pg_temp as $$
 select upper(trim(f.numero_fattura)),count(*)
 from public.fatture_ricevute f
 where f.company_id=p_company and exists(select from public.estere_pilota e where e.company_id=p_company and e.operatore=auth.uid())
 and upper(trim(f.numero_fattura))=any(p_numeri)
 group by 1
$$;
revoke all on function public.estere_riscontri(uuid,text[]) from public,anon;
grant execute on function public.estere_riscontri(uuid,text[]) to authenticated;
notify pgrst,'reload schema';
