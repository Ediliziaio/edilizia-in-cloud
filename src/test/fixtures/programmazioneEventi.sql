-- Dipendenze aggiuntive per eseguire il vero programmazione_pubblica0613.
alter table public.programmazione_giornate add column pubblicata_at timestamptz,add column pubblicata_da uuid;
alter table public.programmazione_interventi add column inizio time,add column fine time,add column momento text default'giornata',add column indirizzo text,add column posizione smallint default 0,add column capo_hr_profilo_id uuid;
alter table public.order_campo_assignments add column assigned_by uuid,add column note text,add column da_programmazione boolean default false;
create unique index on public.order_campo_assignments(order_id,user_id);
create table public.programmazione_avvisi(giornata_id uuid,hr_profilo_id uuid,company_id uuid,firma text,avvisato_at timestamptz default now(),visto_at timestamptz,primary key(giornata_id,hr_profilo_id));
