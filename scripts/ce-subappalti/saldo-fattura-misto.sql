-- Prova transazionale sul solo cantiere sintetico CE33. Il saldo deve restare parziale dopo il rollback.
begin;
set local statement_timeout = '45s';
set local lock_timeout = '3s';
do $$
declare
 a constant uuid := 'd2000000-0000-4000-a000-000000000002';
 o constant uuid := 'd2330000-0000-4000-a000-000000000033';
 u uuid; f uuid; k uuid; s uuid; richiesta uuid := gen_random_uuid();
 r record; uscite numeric; movimenti integer; i integer;
begin
 if current_database() !~ '^ce22_[a-f0-9]{10}$'
   or not exists(select from companies where id=a and email='ce22@example.invalid')
 then raise exception 'Solo clone CE22'; end if;
 select id into strict u from auth.users where email='ce22-admin@example.invalid';
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 select ft.id,ft.company_cost_id,sal.id into strict f,k,s
 from fatture_ricevute ft join contratti_subappalto c on c.id=ft.contratto_subappalto_id and c.company_id=ft.company_id
 join sal_subappaltatori sal on sal.contratto_id=c.id and sal.company_id=c.company_id
 where ft.company_id=a and ft.numero_fattura='CE33-5' and ft.totale_documento=8800
   and c.order_id=o and c.numero_contratto='CE33-5';
 for i in 0..2 loop
   -- La seconda chiamata identica simula un doppio clic.
   if i>0 then
     perform registra_pagamento_sal_sub(s,richiesta,4400,current_date,'bonifico','Simulazione CE33',k);
   end if;
   set local role authenticated;
   select * into strict r from fatture_ricevute_saldi(a,null) where id=f;
   select sum(amount-paid_amount) into uscite from scadenzario_fonti(a) where order_id=o and direction='uscita';
   select count(*) into movimenti from prima_nota_entries where company_id=a and order_id=o and direction='uscita';
   reset role;
   raise notice 'Passo %, pagato %, residuo %, da pagare in commessa %, movimenti %',i,r.pagato,r.residuo,uscite,movimenti;
   if r.dovuto is distinct from 8800 or r.pagato is distinct from (case when i=0 then 4400 else 8800 end)
     or r.residuo is distinct from (case when i=0 then 4400 else 0 end)
     or uscite is distinct from (case when i=0 then 23920 else 19520 end)
     or movimenti<>(case when i=0 then 3 else 4 end)
     or not exists(select from private.office_order_economics_base where company_id=a and id=o
       and round(consuntivo,2)=49320 and round(margine,2)=30680)
   then raise exception 'Saldo, scadenze, movimenti o costi non coerenti al passo %',i; end if;
 end loop;
end$$;
rollback;
