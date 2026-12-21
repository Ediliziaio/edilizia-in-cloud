-- Ipotesi esplicita della sola simulazione 048: concluso il nolo, nessun altro costo.
-- Non attribuisce un pagamento, non retrodata gli ODA e non modifica il preventivo.
begin;
set local statement_timeout='30s';
set local lock_timeout='3s';
do $$
declare
 a constant uuid := 'd2000000-0000-4000-a000-000000000002';
 o constant uuid := 'd2550000-0000-4000-a000-000000000048';
 u uuid; extra numeric; ricavi numeric; costi numeric; margine_oggi numeric;
 nota constant text := 'Simulazione 048 · nolo concluso, nessun altro costo previsto';
begin
 if current_database() !~ '^ce22_[a-f0-9]{10}$'
   or not exists(select from companies where id=a and email='ce22@example.invalid')
 then raise exception 'Solo clone CE22'; end if;
 select id into strict u from auth.users where email='ce22-admin@example.invalid';
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 perform from orders where company_id=a and id=o and order_code='DEMO-2025-048'
   and description='Rinnovo locali commerciali · Simulazione 048' and client_name='Cliente demo locale'
   and work_end_date=date '2025-12-03' and percentuale_avanzamento=100 for update;
 if not found or not exists(select from order_work_phases where company_id=a and order_id=o
   having count(*)=2 and bool_and(percentuale=100))
 then raise exception 'La simulazione dei lavori conclusi è cambiata'; end if;
 if not exists(select from company_costs c join suppliers s on s.id=c.supplier_id and s.company_id=c.company_id
   where c.order_id=o and c.company_id=a and c.annullato_il is null and c.category='trasporti_noleggi'
   having count(*)=1 and sum(c.amount)=1706.16 and bool_and(s.name='Noli Demo 048'))
 then raise exception 'Noleggio diverso dalla simulazione'; end if;
 if exists(select from order_stime_a_finire where company_id=a and order_id=o and voce='noleggi') then
   if (select importo=0 and motivo=nota from order_stime_a_finire where company_id=a and order_id=o
       and voce='noleggi' order by creato_il desc,id desc limit 1) is not true
   then raise exception 'Stima esistente da conservare'; end if;
 else
   insert into order_stime_a_finire(company_id,order_id,voce,importo,motivo)
   values(a,o,'noleggi',0,nota);
 end if;
 select sum(c.amount) into strict extra from purchase_orders p join company_costs c
   on p.id=c.purchase_order_id and c.company_id=p.company_id and c.order_id=p.order_id
   where p.company_id=a and p.order_id=o and p.issue_date>date '2025-12-03' and c.annullato_il is null
   having count(distinct p.id)=5 and count(*)=6;
 select round(preventivo_totale,2),round(consuntivo,2),round(margine,2) into strict ricavi,costi,margine_oggi
   from private.office_order_economics_base where company_id=a and id=o;
 if not exists(select from sal_records where company_id=a and order_id=o and stato='approvato'
    having count(*)=1 and sum(importo_totale)=ricavi)
    or extra is distinct from 5459.90 or ricavi is distinct from 58264.08 or costi is distinct from 59843.84
    or margine_oggi is distinct from ricavi-costi or margine_oggi+extra<>3880.14
 then raise exception 'Margine o SAL inatteso'; end if;
 raise notice '048, SAL %, costi %, margine %, senza i 5 ordini % (sensibilità, nessuno storno)',ricavi,costi,margine_oggi,margine_oggi+extra;
end$$;
commit;
