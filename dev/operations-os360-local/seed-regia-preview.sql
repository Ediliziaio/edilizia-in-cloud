-- Synthetic local preview ONLY. No schema/RLS/trigger bypass. Idempotent; decisions untouched.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.companies WHERE id='d2000000-0000-4000-a000-000000000002' AND name='Demo Azienda 2') THEN RAISE EXCEPTION 'Synthetic Demo fixture required';END IF;
END $$;
INSERT INTO public.order_statuses(id,company_id,name,position,is_default,is_support_phase) VALUES
 ('d2000000-0000-4000-b000-000000008001','d2000000-0000-4000-a000-000000000002','Lavori in corso',10,true,false),
 ('d2000000-0000-4000-b000-000000008002','d2000000-0000-4000-a000-000000000002','Lavori conclusi',20,false,false)
ON CONFLICT(id) DO NOTHING;
UPDATE public.orders SET current_status_id='d2000000-0000-4000-b000-000000008001',work_start_date=(now() AT TIME ZONE 'Europe/Rome')::date-3,work_end_date=(now() AT TIME ZONE 'Europe/Rome')::date-1,expected_date=(now() AT TIME ZONE 'Europe/Rome')::date-3
WHERE id='d2000000-0000-4000-a000-000000000020' AND company_id='d2000000-0000-4000-a000-000000000002' AND current_status_id IS NULL;
INSERT INTO public.orders(id,company_id,order_code,description,current_status_id,workflow_kind,created_by,work_start_date,work_end_date,expected_date)
VALUES('d2000000-0000-4000-b000-000000008020','d2000000-0000-4000-a000-000000000002','DEMO-OS-COPERTURA','Demo · Rifacimento copertura','d2000000-0000-4000-b000-000000008001','commessa','d2000000-0000-4000-a000-000000000010',(now() AT TIME ZONE 'Europe/Rome')::date,(now() AT TIME ZONE 'Europe/Rome')::date+4,(now() AT TIME ZONE 'Europe/Rome')::date+1)
-- Dates relative to today: re-running the seed refreshes them (otherwise they stay frozen at the first day).
ON CONFLICT(id) DO UPDATE SET work_start_date=EXCLUDED.work_start_date,work_end_date=EXCLUDED.work_end_date,expected_date=EXCLUDED.expected_date
 WHERE orders.company_id=EXCLUDED.company_id AND orders.order_code='DEMO-OS-COPERTURA';
INSERT INTO public.suppliers(id,company_id,name) VALUES('d2000000-0000-4000-b000-000000008010','d2000000-0000-4000-a000-000000000002','Fornitore dimostrativo · nessun invio') ON CONFLICT(id) DO NOTHING;
INSERT INTO public.purchase_orders(id,company_id,supplier_id,oda_number,status,expected_delivery_date,order_id,created_by,notes) VALUES
 ('d2000000-0000-4000-b000-000000008030','d2000000-0000-4000-a000-000000000002','d2000000-0000-4000-b000-000000008010','DEMO-OS-001','confermato',(now() AT TIME ZONE 'Europe/Rome')::date-2,'d2000000-0000-4000-a000-000000000020','d2000000-0000-4000-a000-000000000010','Prova locale: verificare la data di arrivo; nessun ordine trasmesso'),
 ('d2000000-0000-4000-b000-000000008031','d2000000-0000-4000-a000-000000000002','d2000000-0000-4000-b000-000000008010','DEMO-OS-002','confermato',(now() AT TIME ZONE 'Europe/Rome')::date+1,'d2000000-0000-4000-b000-000000008020','d2000000-0000-4000-a000-000000000010','Prova locale: consegna prevista, non ricevuta')
ON CONFLICT(id) DO UPDATE SET expected_delivery_date=EXCLUDED.expected_delivery_date
 WHERE purchase_orders.company_id=EXCLUDED.company_id AND purchase_orders.status='confermato';
INSERT INTO public.purchase_order_items(id,company_id,purchase_order_id,description,quantity,quantity_received,unit_of_measure) VALUES
 ('d2000000-0000-4000-b000-000000008040','d2000000-0000-4000-a000-000000000002','d2000000-0000-4000-b000-000000008030','Materiale di prova da sollecitare',8,0,'pz'),
 ('d2000000-0000-4000-b000-000000008041','d2000000-0000-4000-a000-000000000002','d2000000-0000-4000-b000-000000008031','Pannelli dimostrativi',12,0,'pz')
ON CONFLICT(id) DO NOTHING;
INSERT INTO public.tickets(id,company_id,order_id,subject,created_by,assigned_to,internal_notes)
VALUES('d2000000-0000-4000-b000-000000008050','d2000000-0000-4000-a000-000000000002','d2000000-0000-4000-a000-000000000020','Demo · Verificare accesso al cantiere','d2000000-0000-4000-a000-000000000010','d2000000-0000-4000-a000-000000000011','Scenario sintetico per il collaudo della Regia; nessuna richiesta reale')
ON CONFLICT(id) DO NOTHING;
COMMIT;
