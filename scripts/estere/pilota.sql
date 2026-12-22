-- Solo database locale, abilitazione esplicita per azienda e operatore.
begin;
create table if not exists public.estere_pilota (
 company_id uuid not null, operatore uuid not null, primary key(company_id,operatore)
);
alter table public.estere_pilota enable row level security;
revoke all on public.estere_pilota from public,anon,authenticated;
grant select on public.estere_pilota to authenticated;
drop policy if exists abilitato on public.estere_pilota;
create policy abilitato on public.estere_pilota for select to authenticated using (operatore=auth.uid() and company_id=public.get_my_company_id());
create or replace function public.estere_prepara(p_company uuid,p_id uuid,p_versione timestamptz,p_scelta jsonb)
returns jsonb language plpgsql security invoker set search_path = public,pg_temp as $$
declare
 f public.fatture_ricevute;
 d public.documenti_fiscali;
 op text:=p_scelta->>'operazione';
 a numeric:=nullif(p_scelta->>'aliquota','multi')::numeric;
 parti jsonb;
 voce record;
 quota numeric;
 tassa numeric;
 somma numeric:=0;
 linee jsonb:='[]';
 riepilogo jsonb:='[]';
 ricezione date:=(p_scelta->>'ricezione')::date;
 effettuazione date:=nullif(p_scelta->>'effettuazione','')::date;
 giorno date:=(p_scelta->>'data')::date;
 ue boolean;
 base numeric;
 iva numeric;
 tipo_doc text;
 risultato jsonb;
begin
 tipo_doc:=case op when 'servizi' then 'integrazione_servizi_estero' when 'spediti' then 'integrazione_beni_ue' when 'italia' then 'integrazione_beni_extra_ue' end;
 if tipo_doc is null or not exists(select 1 from public.companies where id=p_company and billing_mode='native' and billing_mode_set_at is not null)
    or not exists(select 1 from public.estere_pilota where company_id=p_company and operatore=auth.uid())
    or public.puo_gestire_documento_fiscale(p_company,tipo_doc) is not true then raise exception 'Pilota non abilitato'; end if;
 select * into strict f from public.fatture_ricevute where id=p_id and company_id=p_company for update;
 if f.updated_at is distinct from p_versione or p_versione is null then raise exception 'Originale modificato, riaprire la selezione'; end if;
 base:=f.imponibile_totale;
 iva:=0;
 if p_scelta->>'aliquota'='multi' then
   parti:=p_scelta->'basi';
   if jsonb_typeof(parti) is distinct from 'object' then raise exception 'Basi mancanti';end if;
 else
   if a is null or a not in (4,5,10,22) then raise exception 'Aliquota non valida';end if;
   parti:=jsonb_build_object(a::int::text,base);
 end if;
 for voce in select * from jsonb_each_text(parti) order by key loop
   if voce.value='' then continue; end if;
   if voce.key not in ('4','5','10','22') or voce.value is null or voce.value !~ '^[0-9]{1,10}([,.][0-9]{1,2})?$' then raise exception 'Base non valida';end if;
   quota:=replace(voce.value,',','.')::numeric;
   if quota<=0 then raise exception 'Base non positiva';end if;
   tassa:=round(quota*voce.key::numeric/100,2);
   somma:=somma+quota;
   iva:=iva+tassa;
   linee:=linee||jsonb_build_object('id',gen_random_uuid(),'numero_linea',jsonb_array_length(linee)+1,'descrizione',format('Integrazione fattura %s del %s',f.numero_fattura,f.data_fattura),
     'quantita',1,'unita_misura','pz','prezzo_unitario',quota,'imponibile',quota,'aliquota_iva',voce.key,'imposta',tassa,'totale_riga',quota+tassa);
   riepilogo:=riepilogo||jsonb_build_object('aliquota',voce.key,'imponibile',quota,'imposta',tassa,'esigibilita','I');
 end loop;
 if somma is distinct from base or (a is null and jsonb_array_length(linee)<2) then raise exception 'Riparto incompleto';end if;
 base:=f.imponibile_totale;
 ue:=f.cedente_paese=any(string_to_array('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE LV LT LU MT NL PL PT RO SK SI ES SE',' '));
 if (coalesce(f.stato,'') not in ('annullata','scartata','rifiutata') and f.tipo_documento='TD01' and f.cedente_paese ~ '^[A-Z]{2}$' and f.cedente_paese not in ('IT','XX','ZZ','SM','VA','XI')
   and trim(f.cedente_piva)<>'' and trim(f.cedente_ragione_sociale)<>'' and trim(f.numero_fattura)<>''
   and base>0 and base=f.totale_documento and f.iva_totale=0 and coalesce(f.detraibilita_percentuale,100)=100
   and coalesce(jsonb_array_length(f.riepilogo_iva),0)<=1
   and p_scelta->'ordinaria'='true'::jsonb
   and (op<>'spediti' or ue) and ricezione>=f.data_fattura and ricezione<=current_date
   and giorno>=case when ue then ricezione else effettuazione end and giorno<=current_date
   and (ue or effettuazione<=ricezione)) is not true then raise exception 'Dati fiscali da verificare'; end if;
 if exists(select from public.fatture_ricevute x where x.company_id=p_company and x.id<>p_id and x.cedente_paese=f.cedente_paese
   and upper(trim(x.cedente_piva))=upper(trim(f.cedente_piva)) and upper(trim(x.numero_fattura))=upper(trim(f.numero_fattura))
   and extract(year from x.data_fattura)=extract(year from f.data_fattura)) then raise exception 'Possibile doppione, verificare gli originali'; end if;

 select * into d from public.documenti_fiscali where company_id=p_company and fattura_ricevuta_id=p_id and deleted_at is null order by created_at desc limit 1;
 if found then
   if d.stato is distinct from 'bozza' or d.tipo::text is distinct from tipo_doc
      or d.data_emissione is distinct from giorno or d.totale_da_pagare is distinct from 0
      or d.imponibile_totale is distinct from base or d.totale_documento is distinct from base+iva
      or d.iva_totale is distinct from iva
      or d.riepilogo_iva is distinct from riepilogo or p_scelta->'ordinaria' is distinct from 'true'::jsonb then raise exception 'Documento già presente, verificare lo stato'; end if;
   return jsonb_build_object('id',d.id,'riutilizzata',true);
 end if;
 risultato:=public.documento_crea(p_company,jsonb_build_object(
   'tipo',tipo_doc,'data_emissione',giorno,'fattura_ricevuta_id',f.id,'valuta','EUR',
   'cliente_snapshot',jsonb_strip_nulls(jsonb_build_object('ragione_sociale',f.cedente_ragione_sociale,'partita_iva',f.cedente_piva,'tipo_cliente','Estero',
   'indirizzo_via',f.cedente_indirizzo,'indirizzo_comune',f.cedente_comune,'indirizzo_cap',f.cedente_cap,'indirizzo_nazione',f.cedente_paese)),
   'righe',linee,'riepilogo_iva',riepilogo,
   'subtotale',base,'imponibile_totale',base,'iva_totale',iva,'totale_documento',base+iva,'totale_da_pagare',0));
 select * into strict d from public.documenti_fiscali where id=(risultato->>'id')::uuid and company_id=p_company and fattura_ricevuta_id=p_id;
 if d.stato is distinct from 'bozza' or d.totale_da_pagare is distinct from 0 or d.iva_totale is distinct from iva or d.data_emissione is distinct from giorno then
  raise exception 'Bozza non coerente'; end if;
 return jsonb_build_object('id',d.id,'riutilizzata',false);
end $$;
revoke all on function public.estere_prepara(uuid,uuid,timestamptz,jsonb) from public,anon;
grant execute on function public.estere_prepara(uuid,uuid,timestamptz,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
