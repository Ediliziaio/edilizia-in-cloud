-- Commesse che oggi hanno il venduto delle fasi oltre contratto e varianti approvate, per azienda.
-- SOLA LETTURA. Non eseguita in produzione da chi l'ha scritta (22/12/2026, conto economico A01).
--
-- Stessa regola di 20291230090200: somma venduto fasi > contratto + varianti approvate + 1 centesimo.
-- Queste commesse, dopo la migrazione, restano modificabili: rinomina, ribasso, chiusura e
-- spostamento fra le fasi passano; solo un nuovo aumento chiede la conferma col motivo.
-- «senza_contratto»: contratto zero o vuoto e fasi con un venduto. Sono le più probabili da sistemare
-- compilando l'importo della commessa, non toccando le fasi.
begin transaction read only;
set local statement_timeout = '30s';
set local lock_timeout = '2s';

with fasi as (
  select order_id, sum(importo_venduto) as venduto
    from public.order_work_phases where importo_venduto > 0 group by order_id
), varianti as (
  select order_id, sum(impatto_economico) as approvate
    from public.ordini_variazione where status = 'approvato' group by order_id
), confronto as (
  select o.company_id, o.id, coalesce(o.total_amount, 0) as contratto, f.venduto,
         f.venduto - coalesce(o.total_amount, 0) - coalesce(v.approvate, 0) as eccedenza
    from fasi f
    join public.orders o on o.id = f.order_id and o.deleted_at is null
    left join varianti v on v.order_id = f.order_id
)
select c.name as azienda,
       count(*) as commesse_con_venduto,
       count(*) filter (where x.eccedenza > 0.01) as oltre_limite,
       count(*) filter (where x.eccedenza > 0.01 and x.eccedenza <= 1) as di_cui_entro_1_euro,
       count(*) filter (where x.eccedenza > 0.01 and x.contratto = 0) as di_cui_senza_contratto,
       round(sum(x.eccedenza) filter (where x.eccedenza > 0.01), 2) as eccedenza_totale,
       round(max(x.eccedenza) filter (where x.eccedenza > 0.01), 2) as eccedenza_massima
  from confronto x join public.companies c on c.id = x.company_id
 group by c.id, c.name
having count(*) filter (where x.eccedenza > 0.01) > 0
 order by oltre_limite desc, eccedenza_totale desc;

rollback;
