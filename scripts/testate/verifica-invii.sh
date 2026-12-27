set -eu
export PATH=/opt/homebrew/opt/postgresql@17/bin:$PATH
export PGHOST=$(mktemp -d /tmp/testate27.XXXXXX)
initdb -D "$PGHOST/data" -A trust >/dev/null
pg_ctl -D "$PGHOST/data" -l "$PGHOST/log" -o "-k $PGHOST -h ''" start
trap 'pg_ctl -D "$PGHOST/data" stop' EXIT
export PGDATABASE=postgres
psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
create role anon;create role authenticated;create role service_role;
create table lead_forms(id uuid,company_id uuid default '00000000-0000-0000-0000-000000000001',slug text,settings jsonb,is_active boolean default true,is_published boolean default true,created_by uuid default gen_random_uuid());
create table marketing_contacts(id uuid default gen_random_uuid(),company_id uuid,email text,first_name text,last_name text,phone text,source text,tags text[],attr_source text,attr_medium text,attr_campaign text,attr_content text,company_name text,city text,address text,postal_code text,province text,notes text,fbclid text,fbc text,assigned_to uuid,call_center_id uuid,deleted_at timestamp,deleted_by uuid,created_at timestamp default now());
create table form_submissions(id uuid default gen_random_uuid(),company_id uuid,contact_id uuid,form_id uuid,data jsonb,submitted_at timestamptz default now());
create table tasks(company_id uuid,contact_id uuid,created_by uuid,assigned_to uuid,title text,priority text,category text,notes text);
create table events(id uuid);
create function fire_form_submission_automation() returns trigger language plpgsql as $$begin insert into events values(new.id);return new;end$$;
insert into lead_forms(id,slug,settings) select gen_random_uuid(),s,jsonb_build_object('defaultTags',array['testata',s]) from unnest(array['corriere-edile','il-giornale-edile','infissi-media','gazzetta-edile']) s;
\i supabase/migrations/20300131070000_testate_contatti_atomici.sql
create trigger richiesta after insert on form_submissions for each row execute function registra_richiesta_testata();
SQL
for s in corriere-edile il-giornale-edile infissi-media gazzetta-edile; do
psql -Xq -v ON_ERROR_STOP=1 -c "insert into form_submissions(company_id,contact_id,form_id,data) select company_id,testate_contatto(id,jsonb_build_object('email',' Demo@Example.org ')),id,jsonb_build_object('tipo','contatto','motivo','articolo','messaggio','https://example.org/'||slug) from lead_forms where slug='$s'" &
done
wait
psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
insert into form_submissions(company_id,contact_id,form_id,data) select company_id,contact_id,form_id,'{"tipo":"newsletter"}' from form_submissions limit 1;
insert into form_submissions(company_id,contact_id,form_id,data) select company_id,contact_id,form_id,'{"tipo":"contatto","motivo":"rettifica","messaggio":"https://example.org"}' from form_submissions limit 1;
select count(*) contacts,max(cardinality(tags)) tags,(select count(*) from tasks) tasks,(select count(*) from events) events,(select count(*) from form_submissions where editorial_review) flagged from marketing_contacts;
do $$begin assert (select count(*)=1 and max(cardinality(tags))=5 from marketing_contacts);assert (select count(*)=5 from tasks);assert (select count(*)=3 from events);assert (select count(*)=3 from tasks where title like '%Da verificare%');assert (select count(*)=1 from form_submissions where data->>'canale_testata'='newsletter' and not editorial_review);end$$;
SQL
