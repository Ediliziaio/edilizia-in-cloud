begin;
set local lock_timeout='3s';
set local statement_timeout='30s';
-- This page must stop on the chronological index before evaluating every attachment.
-- Scoped to this invoker function; global planner settings and RLS remain unchanged.
alter function public.drive_allegati_commesse(uuid,integer,integer) set enable_sort='off';
alter function public.drive_allegati_commesse(uuid,integer,integer) set jit='off';
commit;
