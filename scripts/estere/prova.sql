-- Solo replica locale. Tutte le scritture si annullano.
begin;
do $$ begin
 if not exists(select from companies where id='d3000000-0000-4000-a000-000000000001' and name='Demo Azienda 2 · Locale') then raise exception 'Demo assente'; end if;
end $$;
update companies set billing_mode='native',billing_mode_set_at=now() where id='d3000000-0000-4000-a000-000000000001';
insert into estere_pilota values('d3000000-0000-4000-a000-000000000001','d3000000-0000-4000-a000-000000000010') on conflict do nothing;
insert into fatture_ricevute(company_id,cedente_ragione_sociale,cedente_piva,cedente_paese,numero_fattura,data_fattura,imponibile_totale,iva_totale,totale_documento,pagata_il)
select 'd3000000-0000-4000-a000-000000000001','Sintetico','123456789','PL','LOTTEST-'||lpad(i::text,3,'0'),'2026-03-10',1000,0,1000,case when i%2=0 then date '2026-03-15' end from generate_series(1,30)i;
set local role authenticated;
select set_config('request.jwt.claim.sub','d3000000-0000-4000-a000-000000000010',true);
do $$
declare
 f record;
 x jsonb;
 s jsonb;
 n integer:=0;
begin
 for f in select * from fatture_ricevute where numero_fattura like 'LOTTEST-%' and company_id='d3000000-0000-4000-a000-000000000001' loop
  s:=jsonb_build_object('operazione',(array['servizi','spediti','italia'])[1+n%3],'aliquota','22','ordinaria',true,'data','2026-03-11','ricezione','2026-03-11');
  begin
   perform estere_prepara(f.company_id,f.id,f.updated_at-interval '1 second',s);
   raise exception 'versione obsoleta accettata';
  exception when others then if sqlerrm not like 'Originale modificato%' then raise; end if;
  end;
  x:=estere_prepara(f.company_id,f.id,f.updated_at,s);
  if x->>'id' is distinct from (estere_prepara(f.company_id,f.id,f.updated_at,s)->>'id') then raise exception 'doppione'; end if;
  if (select count(*) from documenti_fiscali where fattura_ricevuta_id=f.id)<>1 or
    not exists(select from documenti_fiscali where id=(x->>'id')::uuid and stato='bozza' and iva_totale=220 and totale_da_pagare=0)
    or exists(select from scadenze where invoice_id=(x->>'id')::uuid) then raise exception 'bozza incoerente'; end if;
  n:=n+1;
 end loop;
 if n<>30 then raise exception 'lotto incompleto'; end if;
 raise notice 'Verificate % bozze con ripetizione e controllo versione',n;
end $$;
rollback;
