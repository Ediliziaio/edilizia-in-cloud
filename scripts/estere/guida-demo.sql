-- Solo sul clone locale, dopo pdf-servizi.sql e pilota.sql.
begin;
-- ID estero separato dalla partita IVA italiana, senza alterarne i controlli.
alter table public.suppliers add column if not exists foreign_tax_id text;
create unique index if not exists suppliers_foreign_tax_id_demo on public.suppliers(company_id,upper(trim(country)),public.partner_tax_key(foreign_tax_id)) where foreign_tax_id is not null;

create or replace function public.estere_conferma_pdf(p_company uuid,p_pdf text,p_hash text,p_dati jsonb,p_scelta jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare
 n text:=upper(trim(p_dati->>'numero_fattura'));
 giorno date:=(p_dati->>'data_fattura')::date;
 paese text:=p_dati->>'cedente_paese';
 base numeric:=(p_dati->>'totale_documento')::numeric;
 originale bytea;
 allegato bytea;
 nota text:='Pilota · SHA256 PDF '||p_hash;
 ricevuta_id uuid;
 f public.fatture_ricevute;
 risultato jsonb;
 scad date:=(p_scelta->>'scadenza')::date;
 contabilizza boolean:=coalesce(p_scelta->'contabilizza'='true'::jsonb,false);
 cantiere uuid:=(p_scelta->>'cantiere')::uuid;
 costo uuid;
 quote jsonb:=p_scelta->'quote';
 nuovo boolean:=false;
 fornitore uuid;
 crea boolean:=coalesce(p_scelta->'creaFornitore'='true'::jsonb,false);
 chiave text:=public.partner_tax_key(p_dati->>'cedente_piva');
begin
 if p_company is distinct from 'd3000000-0000-4000-a000-000000000001'::uuid
 or not exists(select from public.estere_pilota where company_id=p_company and operatore=auth.uid())
 or not exists(select from public.companies where id=p_company and billing_mode='native' and billing_mode_set_at is not null)
 or public.puo_gestire_documento_fiscale(p_company,'integrazione_servizi_estero') is not true
 or public.puo_gestire_documento_fiscale(p_company,'integrazione_beni_ue') is not true then raise exception 'Pilota non abilitato';end if;
 if (n ~ '^[^[:cntrl:]]{1,60}$' and p_scelta->'originale'='true'::jsonb
 and p_scelta->'ordinaria'='true'::jsonb and p_scelta->>'operazione' in ('spediti','italia','servizi')
 and p_dati->>'tipo_documento'='TD01' and (p_dati->>'iva_totale')::numeric=0
 and (p_dati->>'imponibile_totale')::numeric=base and p_hash ~ '^[0-9a-f]{64}$' and paese ~ '^[A-Z]{2}$' and paese not in ('IT','XX','ZZ')
 and isfinite(giorno) and giorno<=current_date and base>0 and base<1000000000 and round(base,2)=base
 and trim(p_dati->>'cedente_piva')<>'' and trim(p_dati->>'cedente_ragione_sociale')<>''
 and trim(p_dati->>'cedente_indirizzo')<>'' and trim(p_dati->>'cedente_comune')<>''
 and length(p_pdf) between 8 and 42666668) is not true then raise exception 'Verifica i dati del PDF'; end if;
 if (scad is not null and (not isfinite(scad) or scad<giorno)) or
 (contabilizza and (scad is null or public.puo_registrare_costi(p_company) is not true))
 or (cantiere is not null and not contabilizza) then raise exception 'Controlla costo e scadenza'; end if;
 if quote is not null then
   if not contabilizza or cantiere is not null or jsonb_typeof(quote)<>'array' then raise exception 'Destinazione non valida';end if;
   if jsonb_array_length(quote) not between 2 and 100
     or (select count(distinct q.order_id) from jsonb_to_recordset(quote) q(order_id uuid))<>jsonb_array_length(quote)
     or (select sum(q.importo) from jsonb_to_recordset(quote) q(importo numeric)) is distinct from base
     or exists(select from jsonb_to_recordset(quote) q(order_id uuid,importo numeric)
       where q.importo is null or q.importo<=0 or round(q.importo,2)<>q.importo or not exists(select from public.orders o where o.company_id=p_company and o.id=q.order_id and o.deleted_at is null))
     then raise exception 'Quote non coerenti';end if;
 end if;
 originale:=decode(p_pdf,'base64');
 if substring(originale from 1 for 5) is distinct from convert_to('%PDF-','UTF8') or encode(sha256(originale),'hex') is distinct from p_hash then raise exception 'Originale incoerente'; end if;
 if p_scelta ? 'ubl' then
   if (p_scelta#>'{ubl,verificato}'='true'::jsonb and length(p_scelta#>>'{ubl,base64}') between 8 and 42666668) is not true then raise exception 'XML non confermato';end if;
   allegato:=decode(p_scelta#>>'{ubl,base64}','base64');
   if encode(sha256(allegato),'hex') is distinct from (p_scelta#>>'{ubl,hash}') or convert_from(allegato,'UTF8') ~* '<!DOCTYPE' or position('urn:oasis:names:specification:ubl:schema:xsd:Invoice-2' in convert_from(allegato,'UTF8'))=0 then raise exception 'XML non coerente';end if;
   nota:=nota||' XML '||encode(sha256(allegato),'hex');
 end if;
 perform pg_advisory_xact_lock(hashtextextended(p_company::text||n,0));
 perform pg_advisory_xact_lock(hashtextextended(p_company::text||p_hash,1));
 select fr.* into f from public.estere_allegati a join public.fatture_ricevute fr
 on fr.company_id=a.company_id and fr.id=a.ricevuta
 where a.company_id=p_company and a.impronta=p_hash and a.formato='pdf' for update of fr;
 if found then
   if (f.numero_fattura=n and f.data_fattura=giorno and f.cedente_paese=paese and f.totale_documento=base
    and f.cedente_piva=p_dati->>'cedente_piva' and f.cedente_ragione_sociale=p_dati->>'cedente_ragione_sociale'
    and f.cedente_indirizzo=p_dati->>'cedente_indirizzo' and f.cedente_comune=p_dati->>'cedente_comune'
    and f.cedente_cap is not distinct from (p_dati->>'cedente_cap')
    and f.note_interne=nota
    and exists(select from public.documenti_fiscali where company_id=p_company and fattura_ricevuta_id=f.id and stato='bozza' and deleted_at is null)) is not true
    then raise exception 'Originale già presente'; end if;
   ricevuta_id:=f.id;
 else
   if exists(select from public.fatture_ricevute where company_id=p_company and
     (upper(trim(numero_fattura))=n or position(p_hash in note_interne)>0)) then raise exception 'Originale già presente'; end if;
 nuovo:=true;
 if contabilizza then
   if coalesce(chiave,'')='' then raise exception 'ID fiscale mancante'; end if;
   perform pg_advisory_xact_lock(hashtextextended(p_company::text||chiave,2));
   begin
     select s.id into strict fornitore from public.suppliers s where s.company_id=p_company and (public.partner_tax_key(s.vat_number)=chiave or (upper(trim(s.country))=paese and public.partner_tax_key(s.foreign_tax_id)=chiave));
     if not exists(select from public.suppliers s where s.id=fornitore and upper(trim(s.country))=paese)
       then raise exception 'Verificare il paese del fornitore'; end if;
   exception when too_many_rows then raise exception 'Più fornitori con lo stesso ID fiscale';
   when no_data_found then
     if crea then
       insert into public.suppliers(company_id,name,foreign_tax_id,country,city,postal_code,is_foreign)
       values(p_company,p_dati->>'cedente_ragione_sociale',p_dati->>'cedente_piva',paese,p_dati->>'cedente_comune',p_dati->>'cedente_cap',true) returning id into fornitore;
     end if;
   end;
 end if;
 insert into public.fatture_ricevute(company_id,cedente_ragione_sociale,cedente_piva,cedente_paese,numero_fattura,data_fattura,imponibile_totale,iva_totale,totale_documento,tipo_documento,note_interne,cedente_indirizzo,cedente_cap,cedente_comune,fornitore_id,categoria_ai)
 values(p_company,p_dati->>'cedente_ragione_sociale',p_dati->>'cedente_piva',paese,n,giorno,base,0,base,'TD01',nota,p_dati->>'cedente_indirizzo',p_dati->>'cedente_cap',p_dati->>'cedente_comune',fornitore,case when p_scelta->>'operazione'='servizi' then 'servizi' else 'materiali' end) returning id into ricevuta_id;
 insert into public.estere_allegati(company_id,ricevuta,formato,contenuto) values(p_company,ricevuta_id,'pdf',originale);
 if allegato is not null then
   insert into public.estere_allegati(company_id,ricevuta,formato,contenuto) values(p_company,ricevuta_id,'xml',allegato);
 end if;
 end if;
 select * into strict f from public.fatture_ricevute where company_id=p_company and id=ricevuta_id;
 risultato:=public.estere_prepara(p_company,ricevuta_id,f.updated_at,p_scelta);
 if nuovo then
   if contabilizza then
     costo:=(public.contabilizza_fattura_ricevuta(ricevuta_id)->>'company_cost_id')::uuid;
     if costo is null then raise exception 'Costo non creato';end if;
     if quote is not null then
       perform public.fattura_collega_commesse(ricevuta_id,quote,0,null);
     elsif cantiere is not null then perform public.commessa_collega_fattura_ricevuta(ricevuta_id,cantiere);end if;
   end if;
   if scad is not null then perform public.fattura_ricevuta_imposta_scadenza(ricevuta_id,scad,null);end if;
 elsif contabilizza or scad is not null then
   if (crea and f.fornitore_id is null) or contabilizza is distinct from (f.company_cost_id is not null)
    or (contabilizza and not exists(select from public.company_costs where id=f.company_cost_id and company_id=p_company and order_id is not distinct from cantiere
      and (case when quote is null then coalesce(allocations,'[]'::jsonb)='[]'::jsonb
                else allocations @> quote and jsonb_array_length(allocations)=jsonb_array_length(quote) end)))
    or not exists(select from public.rate_fornitori where company_id=p_company and fattura_ricevuta_id=f.id and scadenza=scad)
   then raise exception 'Documento già registrato con dati diversi';end if;
 end if;
 return risultato||jsonb_build_object('ricevuta',ricevuta_id);
end $$;
revoke all on function public.estere_conferma_pdf(uuid,text,text,jsonb,jsonb) from public,anon;
grant execute on function public.estere_conferma_pdf(uuid,text,text,jsonb,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
