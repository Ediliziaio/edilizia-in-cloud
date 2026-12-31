-- Allinea i campi già usati da email-triage-ai e send-nps-survey.
-- Nessuna riscrittura di righe, autorizzazioni, contatti o log di invio.
-- I flag sono quelli della 20260907000003. La cronologia resta in nps_surveys.
set local lock_timeout='3s';
alter table public.companies
  add column if not exists inbound_email_address text,
  add column if not exists nps_sent_30d boolean not null default false,
  add column if not exists nps_sent_90d boolean not null default false,
  add column if not exists nps_sent_at timestamptz;

do $contratto$
declare attesa record;
begin
 for attesa in select * from (values
   ('inbound_email_address','text'::regtype,false),
   ('nps_sent_30d','boolean'::regtype,true),
   ('nps_sent_90d','boolean'::regtype,true),
   ('nps_sent_at','timestamptz'::regtype,false)
 ) as campi(nome,tipo,obbligatorio) loop
   if not exists(select from pg_catalog.pg_attribute a
     left join pg_catalog.pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
     where a.attrelid='public.companies'::regclass and not a.attisdropped
       and a.attname=attesa.nome and a.atttypid=attesa.tipo and a.attnotnull=attesa.obbligatorio
       and (case when attesa.obbligatorio then pg_catalog.pg_get_expr(d.adbin,d.adrelid)='false'
                 else d.adbin is null end)) then
     raise exception 'Definizione companies.% inattesa, verifica manuale richiesta',attesa.nome;
   end if;
 end loop;
end $contratto$;
