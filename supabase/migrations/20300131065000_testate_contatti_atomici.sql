-- Only the publishing network. Service role resolves the stored form, never a client-supplied tenant.
create or replace function public.testate_contatto(p_form uuid, p_values jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  tenant constant uuid := '00000000-0000-0000-0000-000000000001';
  mail text := lower(btrim(p_values->>'email'));
  cid uuid;
  labels text[];
  kind text;
begin
  select array(select jsonb_array_elements_text(f.settings->'defaultTags')),
         case when f.slug in ('guida-edile-newsletter','guida-serramenti-newsletter') then 'newsletter'
              when f.settings->'defaultTags' ? 'testata' then 'testata' end
  into labels,kind from public.lead_forms f
  where f.id=p_form and f.company_id=tenant and f.is_published and f.is_active is not false;
  if kind is null or mail is null or mail !~ '^[^@[:space:]]+@[^@[:space:]]+$' then
    raise exception 'Modulo o indirizzo non valido';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(tenant::text||mail,0));
  select id into cid from public.marketing_contacts
    where company_id=tenant and lower(btrim(email))=mail
    order by deleted_at desc nulls first, created_at, id limit 1 for update;
  if cid is null then
    insert into public.marketing_contacts(company_id,email,first_name,last_name,phone,source,tags,
      attr_source,attr_medium,attr_campaign,attr_content,company_name,city,address,postal_code,province,notes,fbclid,fbc,assigned_to,call_center_id)
    values(tenant,mail,p_values->>'first_name',p_values->>'last_name',p_values->>'phone','form',labels,
      p_values->>'attr_source',p_values->>'attr_medium',p_values->>'attr_campaign',p_values->>'attr_content',
      p_values->>'company_name',p_values->>'city',p_values->>'address',p_values->>'postal_code',p_values->>'province',
      p_values->>'notes',p_values->>'fbclid',p_values->>'fbc',(p_values->>'assigned_to')::uuid,(p_values->>'call_center_id')::uuid)
    returning id into cid;
  else
    update public.marketing_contacts c set
      tags=array(select distinct t from unnest(coalesce(c.tags,'{}')||labels) t order by t),
      phone=coalesce(c.phone,p_values->>'phone'), company_name=coalesce(c.company_name,p_values->>'company_name'),
      deleted_at=null,deleted_by=null
    where c.company_id=tenant and c.id=cid;
  end if;
  return cid;
end $$;
revoke all on function public.testate_contatto(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.testate_contatto(uuid,jsonb) to service_role;

alter table public.form_submissions add column if not exists editorial_review boolean not null default false;
create or replace function public.testate_filtro() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
  slug_form text;
  canale text;
begin
  new.editorial_review:=false;
  if new.company_id is distinct from '00000000-0000-0000-0000-000000000001'::uuid then return new; end if;
  select slug into slug_form from public.lead_forms where id=new.form_id and company_id=new.company_id
    and (settings->'defaultTags' ? 'testata' or slug in ('guida-edile-newsletter','guida-serramenti-newsletter'));
  if slug_form is null then return new; end if;
  canale:=case when slug_form like '%-diventa-autore' then 'autore'
    when new.data->>'tipo'='contatto' or nullif(btrim(new.data->>'messaggio'),'') is not null then 'contatto'
    when new.data->>'tipo'='newsletter' or slug_form like '%-newsletter' then 'newsletter'
    else 'altro' end;
  new.data:=new.data||jsonb_build_object('canale_testata',canale);
  if canale='contatto' and new.data->>'motivo'='articolo' and new.contact_id is not null
     and concat_ws(' ',new.data->>'messaggio',new.data->>'link') ~* '(https?://|www\.)' then
    perform pg_advisory_xact_lock(hashtextextended(new.contact_id::text,1));
    new.editorial_review:=exists(
      select 1 from public.form_submissions s join public.lead_forms f on f.id=s.form_id and f.company_id=s.company_id
      where s.company_id=new.company_id and s.contact_id=new.contact_id and s.form_id<>new.form_id
        and f.settings->'defaultTags' ? 'testata' and s.data->>'tipo'='contatto' and s.data->>'motivo'='articolo'
        and s.submitted_at between clock_timestamp()-interval '60 seconds' and clock_timestamp()
        and concat_ws(' ',s.data->>'messaggio',s.data->>'link') ~* '(https?://|www\.)');
  end if;
  return new;
end $$;
revoke all on function public.testate_filtro() from public, anon, authenticated;
create or replace trigger testate_filtro before insert on public.form_submissions
for each row execute function public.testate_filtro();
-- Reviewed submissions remain in the inbox and still generate a visible editorial task.
create or replace trigger trg_form_submission_automation after insert on public.form_submissions
for each row when (not new.editorial_review) execute function public.fire_form_submission_automation();
create or replace function public.registra_richiesta_testata()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  responsabile uuid;
  testata text;
  oggetto text;
  d jsonb := new.data;
begin
  if new.company_id is distinct from '00000000-0000-0000-0000-000000000001'::uuid or d->>'tipo' is distinct from 'contatto' then return new; end if;
  select l.created_by,case l.slug
    when 'corriere-edile' then 'Corriere Edile'
    when 'edilizia24ore' then 'Edilizia 24 Ore'
    when 'gazzetta-edile' then 'Gazzetta Edile'
    when 'guida-edile-redazione' then 'Guida Edile'
    when 'guida-serramenti-redazione' then 'Guida Serramenti'
    when 'il-cardine' then 'Il Cardine'
    when 'il-fatto-edile' then 'Il Fatto Edile'
    when 'il-giornale-edile' then 'Il Giornale Edile'
    when 'media-edile' then 'Il Media Edile'
    when 'infissi-media' then 'Infissi Media'
    when 'rassegna-edile' then 'Rassegna Edile' end
  into responsabile,testata from public.lead_forms l where l.id=new.form_id and l.company_id=new.company_id;
  if testata is null or responsabile is null then return new; end if;
  oggetto:=case d->>'motivo'
    when 'rettifica' then 'Redazione · Rettifica'
    when 'articolo' then 'Redazione · Proposta articolo'
    when 'notizia' then 'Redazione · Notizia o comunicato'
    when 'pubblicita' then 'Commerciale · Pubblicità'
    when 'partnership' then 'Partnership'
    when 'altro' then 'Informazioni' end;
  if oggetto is null then return new; end if;
  insert into public.tasks(company_id,contact_id,created_by,assigned_to,title,priority,category,notes)
  values(new.company_id,new.contact_id,responsabile,responsabile,'[Testate] '||case when new.editorial_review then 'Da verificare · ' else '' end||testata||' · '||oggetto,
    case when d->>'motivo'='rettifica' then 'alta' else 'normale' end,'lead',
    concat_ws(chr(10),left(d->>'nome',120),left(d->>'azienda',160),left(d->>'email',200),left(d->>'telefono',30),
      'Risposta preferita '||left(d->>'risposta',20),left(d->>'articolo',500),left(d->>'link',1000),'',left(d->>'messaggio',5000),'','Invio '||new.id::text));
  return new;
end $$;
