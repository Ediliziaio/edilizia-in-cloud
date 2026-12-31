-- Solo database locale vuoto. Tutte le modifiche sono annullate a fine prova.
begin;
create role anon;
create role authenticated;
create role service_role;
create schema auth;
create function auth.uid() returns uuid language sql as $$select gen_random_uuid()$$;
create function utente_bloccato() returns boolean language sql as $$select false$$;
create function is_platform_staff(uuid) returns boolean language sql as $$select true$$;
create table outreach_send_queue(id uuid primary key, company_id uuid, status text, channel text default 'email', kind text default 'send', brand_id uuid, contact_id uuid, enrollment_id uuid, to_email text, last_error text, sender_account_id uuid, sent_at timestamptz, updated_at timestamptz, scheduled_for timestamptz);
create table outreach_enrollments(id uuid,company_id uuid,contact_id uuid,sequence_id uuid,status text);
create table outreach_replies(company_id uuid,enrollment_id uuid,intent text, received_at timestamptz default now());
create table outreach_sender_accounts(id uuid,company_id uuid,status text,brand_id uuid);
create table outreach_brands(id uuid,company_id uuid,status text);
create table outreach_sequences(id uuid,company_id uuid,status text,brand_id uuid);
create table marketing_contacts(id uuid,company_id uuid,email text,deleted_at timestamptz,optout_email boolean,unsubscribed boolean,opt_out boolean);
create table email_suppressions(company_id uuid,email_normalized text,reason text,suppressed_at timestamptz default now());
create table outreach_suppression(scope text,value text);
create table appointments(company_id uuid,contact_id uuid,created_at timestamptz,cancelled_at timestamptz,status text,is_blocked_slot boolean);
create table marketing_opportunities(company_id uuid,contact_id uuid,created_at timestamptz,deleted_at timestamptz,source text,status text,won_at timestamptz);
\ir ../supabase/migrations/20300207120500_outreach_controlli_conversioni.sql
do $$
declare
  co uuid:='00000000-0000-0000-0000-000000000001'; c uuid:=gen_random_uuid(); e uuid:=gen_random_uuid();
  q uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); m text:='a@example.org'; d jsonb;
begin
  insert into outreach_sequences values(s,co,'active',null);
  insert into outreach_sender_accounts values(a,co,'active',null);
  insert into outreach_enrollments values(e,co,c,s,'active');
  insert into marketing_contacts values(c,co,m,null,false,false,false);
  insert into outreach_send_queue(id,company_id,status,contact_id,enrollment_id,to_email) values(q,co,'sending',c,e,m);
  insert into outreach_replies values(co,e,'interested');
  assert outreach_verifica_spedizione(q,a,m,c,e)='risposta';
  update outreach_replies set intent='auto_reply';
  update outreach_sequences set status='paused';
  assert outreach_verifica_spedizione(q,a,m,c,e)='pausa';
  update outreach_sequences set status='active';
  update marketing_contacts set opt_out=true;
  assert outreach_verifica_spedizione(q,a,m,c,e)='escluso';
  update marketing_contacts set opt_out=false;
  insert into marketing_contacts values(gen_random_uuid(),co,upper(m),null,false,true,false);
  assert outreach_verifica_spedizione(q,a,m,c,e)='escluso';
  delete from marketing_contacts where id<>c;
  insert into outreach_suppression values('domain','example.org');
  assert outreach_verifica_spedizione(q,a,m,c,e)='escluso';
  delete from outreach_suppression;
  assert outreach_verifica_spedizione(q,a,m,c,e)='ok';
  assert outreach_verifica_spedizione(q,a,m,c,e)<>'ok';
  update outreach_send_queue set status='sent', sent_at=now()-interval '1 day', last_error=null;
  insert into outreach_send_queue(id,company_id,status,contact_id,enrollment_id,to_email,sent_at,scheduled_for)
  values(gen_random_uuid(),co,'sent',c,e,m,now()-interval '2 hours',null),
        (gen_random_uuid(),co,'queued',c,e,m,null,now()-interval '2 days');
  insert into email_suppressions values(null,m,'spam_complaint'),(co,m,'spam_complaint'),(gen_random_uuid(),m,'hard_bounce');
  insert into appointments values(co,c,now(),null,'confirmed',false),(co,c,now(),null,'confirmed',false);
  insert into marketing_opportunities values(co,c,now(),null,'outreach_email','won',now());
  d:=outreach_esiti(co,s);
  assert d->>'raggiunti'='1' and d->>'risposte'='0' and d->>'reclami'='1' and d->>'rimbalzi'='0',d::text;
  assert d->>'appuntamenti'='1' and d->>'vinti'='1' and jsonb_array_length(d->'problemi')=1,d::text;
  insert into outreach_replies values(co,e,'interested'),(co,e,'question'),(co,e,'unsubscribe');
  d:=outreach_esiti(co);
  assert d->>'risposte'='1' and d->>'interessati'='1' and d->>'disiscritti'='1',d::text;
  assert outreach_esiti(co,gen_random_uuid())->>'raggiunti'='0';
  begin
    perform outreach_esiti(gen_random_uuid());
    raise exception 'Accesso fuori azienda';
  exception when insufficient_privilege then null;
  end;
end $$;
create or replace function utente_bloccato() returns boolean language sql as $$select true$$;
do $$
begin
  assert not has_function_privilege('authenticated','public.outreach_verifica_spedizione(uuid,uuid,text,uuid,uuid)','execute');
  assert not has_function_privilege('anon','public.outreach_esiti(uuid,uuid)','execute');
  begin
    perform outreach_esiti('00000000-0000-0000-0000-000000000001');
    raise exception 'Utente bloccato non fermato';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;
