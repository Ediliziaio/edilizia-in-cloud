-- Recupero dello storico già applicato su Supabase il 21/12/2026.
-- La definizione della funzione è quella registrata. Il trigger è ripetibile.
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
  values(new.company_id,new.contact_id,responsabile,responsabile,'[Testate] '||testata||' · '||oggetto,
    case when d->>'motivo'='rettifica' then 'alta' else 'normale' end,'lead',
    concat_ws(chr(10),left(d->>'nome',120),left(d->>'azienda',160),left(d->>'email',200),left(d->>'telefono',30),
      'Risposta preferita '||left(d->>'risposta',20),left(d->>'articolo',500),left(d->>'link',1000),'',left(d->>'messaggio',5000),'','Invio '||new.id::text));
  return new;
end $$;
revoke all on function public.registra_richiesta_testata() from public, anon, authenticated;
create or replace trigger richiesta_testata_in_attivita after insert on public.form_submissions for each row
when (new.company_id='00000000-0000-0000-0000-000000000001'::uuid and new.data->>'tipo'='contatto' and new.data->>'motivo' is not null)
execute function public.registra_richiesta_testata();
