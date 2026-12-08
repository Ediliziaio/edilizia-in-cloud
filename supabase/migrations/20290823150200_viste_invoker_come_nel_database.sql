set local lock_timeout = '3s';
alter view if exists public.giornale_cliente set (security_invoker = true);
alter view if exists public.impegni_interni_persona set (security_invoker = true);;
