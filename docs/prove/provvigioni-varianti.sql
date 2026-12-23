-- Prova della migrazione 20291231180900 su un database di laboratorio, tutto annullato alla fine.
-- Uso: psql -v ON_ERROR_STOP=1 -v azienda=<uuid> -v admin=<uuid amministratore> -f questo file
begin;
create temp table p(o uuid, s1 uuid, s2 uuid, s3 uuid, v uuid) on commit drop;
grant all on p to public;
insert into p select gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid();
insert into public.orders(id, company_id, order_code, description, total_amount) select o, :'azienda', 'PROVA-PROVV', 'prova', 50000 from p;
insert into public.salespeople(id, company_id, first_name, last_name, commission_type, commission_value)
  select unnest(array[s1,s2,s3]), :'azienda', 'Prova', 'Provvigioni', 'percentage_sold', 5 from p;
insert into public.order_salespeople(order_id, salesperson_id, commission_type, commission_value) select o, s1, 'percentage_sold', 5 from p;
insert into public.order_salespeople(order_id, salesperson_id, commission_type, commission_value) select o, s2, 'percentage_sold', 5 from p;
insert into public.order_salespeople(order_id, salesperson_id, commission_type, commission_value) select o, s3, 'fixed', 300 from p;
update public.order_salespeople set is_paid = true, paid_date = current_date where salesperson_id = (select s2 from p);
-- variation_frozen_guard accetta l'approvazione solo dalle funzioni del flusso di firma, che sono di
-- postgres: la prova passa di lì con una funzione dello stesso proprietario.
create function pg_temp.variante(x uuid, stato text) returns void language sql security definer
  as 'update public.ordini_variazione set status=$2 where id=$1';
alter function pg_temp.variante(uuid, text) owner to postgres;
create function pg_temp.nuova(numero int, importo numeric, stato text) returns void language sql security definer as
  'insert into public.ordini_variazione(id, company_id, order_id, numero_odv, titolo, descrizione, impatto_economico, status)
   select case when $1 = 1 then p.v else gen_random_uuid() end, o.company_id, o.id, $1, ''prova'', ''prova'', $2, $3
     from pg_temp.p join public.orders o on o.id = p.o';
alter function pg_temp.nuova(int, numeric, text) owner to postgres;
create function pg_temp.atteso(caso text, a numeric, b numeric, c numeric) returns text language plpgsql as $f$
declare r numeric[];
begin
  select array[(select commission_amount from public.order_salespeople where salesperson_id=p.s1),
               (select commission_amount from public.order_salespeople where salesperson_id=p.s2),
               (select commission_amount from public.order_salespeople where salesperson_id=p.s3)] into r from p;
  if r is distinct from array[a,b,c] then raise exception '%: atteso %, trovato %', caso, array[a,b,c], r; end if;
  return 'ok  ' || caso;
end $f$;
select pg_temp.atteso('contratto iniziale', 2500, 2500, 300);
select pg_temp.nuova(1, 10000, 'in_attesa');
select pg_temp.atteso('variante in attesa: non conta', 2500, 2500, 300);
select pg_temp.variante((select v from p), 'approvato');
select pg_temp.atteso('variante approvata: aperta 3.000, pagata ferma', 3000, 2500, 300);
update public.orders set total_amount=60000 where id=(select o from p);
select pg_temp.atteso('contratto a 60.000: la pagata resta ferma', 3500, 2500, 300);

-- Come un amministratore vero: riapre il pagamento e cambia la percentuale.
select set_config('request.jwt.claims', json_build_object('sub', :'admin', 'role','authenticated')::text, true) is not null;
set local role authenticated;
update public.order_salespeople set is_paid=false, paid_date=null where salesperson_id=(select s2 from p);
select pg_temp.atteso('pagamento riaperto: ricalcolata', 3500, 3500, 300);
update public.order_salespeople set commission_value=10 where salesperson_id=(select s1 from p);
select pg_temp.atteso('percentuale cambiata a mano', 7000, 3500, 300);
reset role;

-- Il cliente che firma dal link non ha un utente: il ricalcolo non deve fermare la firma.
select set_config('request.jwt.claims', '{"role":"anon"}', true) is not null;
set local role anon;
select pg_temp.variante((select v from p), 'annullato');
reset role;
select pg_temp.atteso('variante annullata da anonimo: esce dal conto', 6000, 3000, 300);
select set_config('request.jwt.claims', '', true) is not null;
select pg_temp.nuova(2, -10000, 'approvato');
select pg_temp.atteso('variante in diminuzione', 5000, 2500, 300);
delete from public.ordini_variazione where order_id=(select o from p) and numero_odv=2;
select pg_temp.atteso('variante cancellata', 6000, 3000, 300);
select pg_temp.nuova(3, 1000, 'approvato');
select pg_temp.atteso('variante inserita già approvata', 6100, 3050, 300);
delete from public.orders where id=(select o from p);
select 'ok  commessa cancellata con la sua variante' where not exists (select 1 from public.ordini_variazione where order_id=(select o from p));
rollback;
