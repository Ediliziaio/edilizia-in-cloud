-- Ogni chiamata registrata a mano lascia una riga nelle note del contatto (29/12/2026).
--
-- «Registra chiamata» scriveva solo in call_logs: nella scheda del contatto la chiamata si vedeva nella
-- cronologia ma non fra le note, e chi non rispondeva non lasciava traccia lì. Il popup dell'opportunità
-- (esito_opportunita) scrive già la nota, ma solo quando c'è un testo, e con lo stesso id della chiamata:
-- per questo ON CONFLICT DO NOTHING, che evita il doppione.
--
-- Senza testo la nota è «automatica»: si legge nella scheda, ma non entra nel conto degli appunti
-- delle opportunità né nelle esportazioni, dove conta ciò che qualcuno ha scritto.
-- Le chiamate scritte dal sistema (importazioni, edge function: nessun utente collegato) restano come sono.
set local lock_timeout = '3s';

create or replace function public.chiamata_nelle_note()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_testo text := nullif(btrim(new.notes), '');
begin
  if auth.uid() is null or new.contact_id is null
     or not exists (select 1 from public.marketing_contacts c
                     where c.id = new.contact_id and c.company_id = new.company_id) then
    return new;
  end if;
  insert into public.marketing_contact_notes
    (id, company_id, contact_id, opportunity_id, content, created_by, automatica, callback_source, commercial_opportunity_id)
  values (new.id, new.company_id, new.contact_id, new.commercial_opportunity_id,
    'Chiamata · ' || case new.outcome
        when 'answered' then 'Risposto'
        when 'no_answer' then 'Non risposto'
        when 'busy' then 'Occupato'
        when 'wrong_number' then 'Numero errato'
        when 'callback' then 'Da richiamare'
        else new.outcome end
      || coalesce(chr(10) || v_testo, ''),
    new.user_id, v_testo is null, 'chiamata', new.commercial_opportunity_id)
  on conflict (id) do nothing;
  return new;
end;
$function$;

revoke all on function public.chiamata_nelle_note() from public, anon, authenticated;

drop trigger if exists trg_chiamata_nelle_note on public.call_logs;
create trigger trg_chiamata_nelle_note after insert on public.call_logs
  for each row execute function public.chiamata_nelle_note();

-- «Nota aggiunta» in cronologia sarebbe la terza riga per la stessa chiamata.
create or replace function public.log_note_added()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if new.automatica and new.callback_source = 'chiamata' then return new; end if;
  insert into public.marketing_contact_activities (contact_id, company_id, activity_type, description, metadata, created_by)
  values (new.contact_id, new.company_id, 'note_added', 'Nota aggiunta',
    jsonb_build_object('note_id', new.id, 'content_preview', left(new.content, 100)),
    new.created_by);
  return new;
end;
$function$;
