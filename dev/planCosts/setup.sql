begin;
create schema if not exists private;
create table if not exists private.plan_costs (
 plan_id uuid primary key,
 monthly_cents bigint not null check(monthly_cents between 0 and 999999999999),
 updated_at timestamptz not null default now()
);
do $$ begin
 if not exists(select from pg_roles where rolname='local_plan_cost_editor') then
 create role local_plan_cost_editor nologin;
 end if;
end $$;
revoke all on private.plan_costs from public, anon, authenticated;
grant usage on schema private to local_plan_cost_editor;
grant select,insert,update,delete on private.plan_costs to local_plan_cost_editor;
commit;
