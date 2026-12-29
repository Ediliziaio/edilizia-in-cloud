-- Test isolato su PostgreSQL locale vuoto con ruoli anon e authenticated.
-- Eseguire con psql -v ON_ERROR_STOP=1 -f supabase/tests/personale_eliminazione_dipendente.sql
begin;
create schema private;
create table public.employees(id int primary key);
create table public.hr_profili(
  id int primary key, company_id int,
  employee_id int references public.employees(id) on delete set null,
  attivo boolean, updated_at timestamptz
);
\ir ../migrations/20300201091000_personale_eliminazione_dipendente.sql
insert into public.employees values(1),(2),(3);
insert into public.hr_profili values (1,1,1,true),(2,1,2,true),(3,2,3,true),(4,1,null,true);
-- Uno scollegamento intenzionale non equivale a un'eliminazione.
update public.hr_profili set employee_id=null where id=2;
delete from public.employees where id=1;
do $$ begin
  if (select array_agg(id order by id) from public.hr_profili where attivo) is distinct from array[2,3,4]
     or not exists(select from public.hr_profili where id=1 and employee_id is null and not attivo and updated_at is not null)
  then raise exception 'La rimozione deve disattivare solo la scheda collegata'; end if;
end $$;
rollback;
