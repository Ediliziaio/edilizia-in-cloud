-- PROPOSTA, NON APPLICATA (25/12/2026). Sta fuori da supabase/migrations/ apposta: lì andrebbe in produzione al primo push.
--
-- Gare e appalti: accende consegna, ricevute, esiti e «gara vinta → commessa».
-- Le funzioni di consegna e i loro controlli esistono già (20290528113200_gare_pilota_bozze); quella migrazione le ha
-- spente con cinque vincoli «solo bozze» e togliendo i permessi. Qui si tolgono i vincoli e si ridanno i permessi.
-- Il pilota resta limitato alla Demo Azienda 2: `gare_private.pilot` e i ruoli non cambiano.
--
-- L'app chiede `gare_consegna_attiva()`: finché la funzione non c'è, mostra le bozze come oggi. Si può quindi pubblicare
-- l'app prima o dopo. Dopo averla applicata: rigenerare i tipi (`src/integrations/supabase/types.ts`).
-- Per tornare indietro basta `create or replace` di `gare_consegna_attiva` che risponda false: l'app rinasconde tutto.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

alter table public.gare_participations drop constraint if exists gare_pilot_draft_stage;
alter table public.gare_documents drop constraint if exists gare_pilot_draft_document;
alter table public.gare_exports drop constraint if exists gare_pilot_draft_export;
alter table public.gare_submissions drop constraint if exists gare_pilot_no_submission;
alter table public.gare_submission_lots drop constraint if exists gare_pilot_no_lot_submission;

grant insert on public.gare_submissions to authenticated;
grant insert, update on public.gare_submission_lots to authenticated;
-- `gare_record_submission` e `gare_record_lot_submission` girano coi permessi di chi chiama e ne chiamano altre due.
grant execute on function
 public.gare_record_submission(uuid,uuid,uuid,timestamptz,text,int),
 public.gare_record_legacy_submission(uuid,uuid,uuid,timestamptz,text,int),
 public.gare_record_guided_submission(uuid,uuid,uuid[],uuid,timestamptz,text,int),
 public.gare_record_lot_submission(uuid,uuid,uuid[],uuid,timestamptz,text,int)
 to authenticated;

-- Come è finita, e la commessa nata dalla gara vinta.
alter table public.gare_participations
 add column if not exists esito_tipo text,
 add column if not exists importo_aggiudicato numeric(16,2),
 add column if not exists order_id uuid references public.orders(id) on delete set null;
alter table public.gare_participations drop constraint if exists gare_esito_coerente;
alter table public.gare_participations add constraint gare_esito_coerente check (
 (esito_tipo is null or (stage = 'esito' and esito_tipo in ('vinta','persa','annullata')))
 and (importo_aggiudicato is null or (esito_tipo = 'vinta' and importo_aggiudicato >= 0))
 and (order_id is null or esito_tipo = 'vinta')
);
create index if not exists gare_participations_order on public.gare_participations(order_id) where order_id is not null;

create or replace function gare_private.commessa_della_gara() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if new.order_id is not null and not exists (
  select 1 from public.orders o where o.id = new.order_id and o.company_id = new.company_id
 ) then raise exception 'La commessa non appartiene a questa azienda'; end if;
 return new;
end $$;
revoke all on function gare_private.commessa_della_gara() from public, anon, authenticated;
drop trigger if exists commessa_della_gara on public.gare_participations;
create trigger commessa_della_gara before insert or update of order_id on public.gare_participations
 for each row execute function gare_private.commessa_della_gara();

create or replace function public.gare_consegna_attiva() returns boolean
language sql immutable security invoker set search_path = '' as $$ select true $$;
revoke all on function public.gare_consegna_attiva() from public, anon;
grant execute on function public.gare_consegna_attiva() to authenticated;

-- Esito o ritiro. Chi ha attivato la guida passo passo deve indicare anche la comunicazione ufficiale, come già oggi.
create or replace function public.gare_registra_esito(
 pid uuid, tipo text, source_id uuid, note text, importo numeric, expected_revision int
) returns void language plpgsql security invoker set search_path = '' as $$
declare p public.gare_participations;
begin
 select * into p from public.gare_participations where id = pid for update;
 if not found or p.revision <> expected_revision then
  raise exception 'La gara è cambiata: ricarica la pagina prima di registrare l’esito';
 end if;
 if tipo is null or tipo not in ('vinta','persa','annullata','ritirata') then raise exception 'Scegli com’è finita la gara'; end if;
 if length(trim(coalesce(note,''))) < 5 then raise exception 'Scrivi due parole su com’è andata'; end if;
 if p.stage in ('esito','ritirata','non_partecipare') then raise exception 'Questa gara è già chiusa'; end if;
 if tipo in ('vinta','persa') and p.stage <> 'presentata' then
  raise exception 'Prima registra la consegna sul portale';
 end if;
 if source_id is not null and not exists (
  select 1 from public.gare_documents d where d.id = source_id and d.tender_id = p.tender_id
   and d.company_id = p.company_id and d.category = 'fonte' and not d.archived
 ) then raise exception 'Il documento scelto non fa parte di questa gara'; end if;
 if source_id is not null then
  insert into public.gare_communications(company_id,participation_id,kind,title,body,source_document_id,responsible,status,reply,blocking)
  values (p.company_id,pid,'esito','Com’è finita la gara',note,source_id,p.responsible,'chiusa',note,false);
 end if;
 if tipo = 'ritirata' then
  update public.gare_participations set stage = 'ritirata', outcome = note where id = pid;
 else
  update public.gare_participations
   set stage = 'esito', outcome = note, esito_tipo = tipo, importo_aggiudicato = case when tipo = 'vinta' then importo end
   where id = pid;
 end if;
end $$;
revoke all on function public.gare_registra_esito(uuid,text,uuid,text,numeric,int) from public, anon;
grant execute on function public.gare_registra_esito(uuid,text,uuid,text,numeric,int) to authenticated;

create or replace function public.gare_collega_commessa(pid uuid, commessa uuid) returns void
language plpgsql security invoker set search_path = '' as $$
begin
 update public.gare_participations set order_id = commessa where id = pid and esito_tipo = 'vinta' and order_id is null;
 if not found then raise exception 'La gara non risulta vinta, oppure ha già una commessa'; end if;
end $$;
revoke all on function public.gare_collega_commessa(uuid,uuid) from public, anon;
grant execute on function public.gare_collega_commessa(uuid,uuid) to authenticated;
