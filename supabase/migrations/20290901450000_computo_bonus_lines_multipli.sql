-- Bonus fiscali multipli (ripartizione su più agevolazioni, come quotes.bonus_lines):
-- jsonb RigaDb[], vedi src/lib/orders/bonusFiscali.ts (parseBonusLines/serializeBonusLines).
alter table public.bgn_progetti add column if not exists bonus_lines jsonb;
alter table public.clm_progetti add column if not exists bonus_lines jsonb;
alter table public.ele_progetti add column if not exists bonus_lines jsonb;
alter table public.idr_progetti add column if not exists bonus_lines jsonb;
alter table public.pav_progetti add column if not exists bonus_lines jsonb;
alter table public.pis_progetti add column if not exists bonus_lines jsonb;
alter table public.rst_progetti add column if not exists bonus_lines jsonb;
alter table public.tet_progetti add column if not exists bonus_lines jsonb;
