-- Mantiene SECURITY INVOKER, i permessi di colonna e il lock del movimento.
do $patch$
declare
  fn regprocedure := 'public.registra_pagamento_costo(uuid,uuid,numeric,date,text,text,uuid,uuid)'::regprocedure;
  ddl text := pg_get_functiondef(fn);
  prima text := 'select * into tx from public.bank_transactions where id=p_banca and company_id=c.company_id for update;';
  dopo text := $query$select b.id,b.transaction_type,b.currency,b.amount,b.linked_invoice_id,b.linked_installment_id,
         b.linked_scadenza_id,b.reconciliation_status,b.linked_cost_id
    into tx.id,tx.transaction_type,tx.currency,tx.amount,tx.linked_invoice_id,tx.linked_installment_id,
         tx.linked_scadenza_id,tx.reconciliation_status,tx.linked_cost_id
    from public.bank_transactions b where b.id=p_banca and b.company_id=c.company_id for update;$query$;
begin
  if strpos(ddl,dopo)>0 then return; end if;
  if strpos(ddl,prima)=0 then raise exception 'Definizione di registra_pagamento_costo da verificare'; end if;
  execute replace(ddl,prima,dopo);
end $patch$;
