-- In una transazione già aperta dal test. Nessun identificativo reale.
do $$ begin
 if not exists(select from companies where id='d3000000-0000-4000-a000-000000000001' and name='Demo Azienda 2 · Locale') then raise exception 'Demo assente'; end if;
end $$;
update companies set billing_mode='native',billing_mode_set_at=now() where id='d3000000-0000-4000-a000-000000000001';
insert into estere_pilota values('d3000000-0000-4000-a000-000000000001','d3000000-0000-4000-a000-000000000010') on conflict do nothing;
set local role authenticated;
select set_config('request.jwt.claim.sub','d3000000-0000-4000-a000-000000000010',true);
do $$
declare
 c uuid:='d3000000-0000-4000-a000-000000000001';
 v jsonb; x jsonb; p jsonb; r jsonb; b jsonb; s jsonb;
 f fatture_ricevute;
 n int:=0;
 op text;
 t text;
 tot numeric:=0;
begin
 for v in select value from jsonb_array_elements(current_setting('test.lotto')::jsonb) loop
 n:=n+1;
 x:=jsonb_build_object('numero','FW90909090'||n,'data',v->>0,'importo',v->>1,'netto',v->>3,'iva',v->>4,'valuta','EUR','gruppo','Drutex','tipo','xml','hash',lpad(n::text,64,'a'));
 p:=x||jsonb_build_object('tipo','pdf','hash',lpad(n::text,64,'b'),'importo',v->>2);
 if (estere_coppia(c,p,x,'1234567890',false)->>'stato') is distinct from 'Nuova' then raise exception 'anteprima'; end if;
 r:=estere_coppia(c,p,x,'1234567890',true);
 if r->>'stato' is distinct from 'Importata' then raise exception 'importazione'; end if;
 if estere_coppia(c,p,x,'PL1234567890',true)->>'id' is distinct from r->>'id' then raise exception 'duplicato'; end if;
 if estere_coppia(c,p,x,'1234567891',true)->>'stato' is distinct from 'Conflitto da verificare' then raise exception 'conflitto'; end if;
 if (select occorrenze from estere_riscontri(c,array[x->>'numero'])) is distinct from 1 then raise exception 'riscontro'; end if;
 select * into strict f from fatture_ricevute where company_id=c and id=(r->>'id')::uuid;
 tot:=tot+f.totale_documento;
 op:=(array['servizi','spediti','italia'])[1+(n-1)%3];
 t:=(array['integrazione_servizi_estero','integrazione_beni_ue','integrazione_beni_extra_ue'])[1+(n-1)%3];
 s:=jsonb_build_object('operazione',op,'aliquota','22','ordinaria',true,'data',f.data_fattura,'ricezione',f.data_fattura);
 b:=estere_prepara(c,f.id,f.updated_at,s);
 if estere_prepara(c,f.id,f.updated_at,s)->>'id' is distinct from b->>'id' or
 (select count(*) from documenti_fiscali where fattura_ricevuta_id=f.id)<>1 or
 not exists(select from documenti_fiscali where id=(b->>'id')::uuid and tipo::text=t and stato='bozza' and iva_totale=round(f.imponibile_totale*0.22,2) and totale_da_pagare=0 and totale_documento=f.imponibile_totale+iva_totale)
 or exists(select from scadenze where invoice_id=(b->>'id')::uuid) then raise exception 'bozza incoerente'; end if;
 end loop;
 if n<>19 or tot<>44423.37 then raise exception 'totale incoerente'; end if;
 raise notice '19 importazioni, 19 riusi, 19 conflitti, 7 TD17, 6 TD18, 6 TD19. Totale %',tot;
end $$;
rollback;
