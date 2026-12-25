begin;
do $$begin
 if exists(select from pg_catalog.pg_extension where extname='pg_cron') then
 perform cron.unschedule(jobid) from cron.job where jobname='order-task-reminders';
 end if;
end$$;
drop trigger task_refresh_notify on public.tasks;
drop function public.task_refresh_notify();
drop table public.task_refresh_signal;
drop trigger order_task_payment_close on public.orders;
drop trigger order_task_material on public.order_items;
drop trigger if exists order_task_arrivo on public.purchase_order_items;
drop trigger if exists order_task_arrivo on public.ddt_consegne;
drop function public.order_task_event(),public.order_task_reminders(),public.order_task_config(uuid,text,boolean);
drop table public.order_task_runs, public.order_task_rules;
commit;
