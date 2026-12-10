-- Ricostruita dal registro delle migrazioni il 30/11/2026: applicata in produzione
-- lo stesso giorno da un'altra sessione, senza nessun file nel repository né su un ramo.
-- Rinumerata il 30/11/2026: applicata con un timestamp reale (2026…) dopo tutta la serie
-- post-datata, quindi in ordine di versione non si poteva rigiocare da zero — il controllo
-- «Complete offline database reconstruction» si fermava qui. La riga del registro è stata
-- riallineata a questo nome.

-- Articoli propri dell'assistenza e richieste d'offerta senza commessa fittizia.
create table public.assistenza_articoli (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  fase_id uuid,
  nome text not null check (length(btrim(nome)) between 1 and 200),
  codice text check (length(codice) <= 100),
  quantita numeric not null check (quantita > 0 and quantita <= 100000000),
  unita text not null default 'pz' check (length(btrim(unita)) between 1 and 20),
  misure text check (length(misure) <= 500),
  note text check (length(note) <= 2000),
  versione integer not null default 1 check (versione > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (fase_id, ticket_id, company_id) references public.assistenza_lavorazioni(id, ticket_id, company_id) on delete restrict
);
create index assistenza_articoli_ticket_idx on public.assistenza_articoli(company_id, ticket_id, created_at, id);
alter table public.assistenza_articoli enable row level security;
revoke all on public.assistenza_articoli from anon;
grant select, insert, update, delete on public.assistenza_articoli to authenticated;
create policy assistenza_articoli_lettura on public.assistenza_articoli for select to authenticated using (
  company_id = (select public.get_my_company_id()) and (select public.has_permission(auth.uid(), 'can_view_tickets'))
  and exists (select 1 from public.tickets t where t.id = assistenza_articoli.ticket_id and t.company_id = assistenza_articoli.company_id)
);
create policy assistenza_articoli_inserisci on public.assistenza_articoli for insert to authenticated with check (
  company_id = (select public.get_my_company_id()) and (select public.has_permission(auth.uid(), 'can_edit_tickets')) and not public.utente_sola_lettura(company_id)
  and exists (select 1 from public.tickets t where t.id = assistenza_articoli.ticket_id and t.company_id = assistenza_articoli.company_id)
);
create policy assistenza_articoli_modifica on public.assistenza_articoli for update to authenticated using (
  company_id = (select public.get_my_company_id()) and (select public.has_permission(auth.uid(), 'can_edit_tickets')) and not public.utente_sola_lettura(company_id)
  and exists (select 1 from public.tickets t where t.id = assistenza_articoli.ticket_id and t.company_id = assistenza_articoli.company_id)
) with check (
  company_id = (select public.get_my_company_id()) and (select public.has_permission(auth.uid(), 'can_edit_tickets')) and not public.utente_sola_lettura(company_id)
  and exists (select 1 from public.tickets t where t.id = assistenza_articoli.ticket_id and t.company_id = assistenza_articoli.company_id)
);
create policy assistenza_articoli_elimina on public.assistenza_articoli for delete to authenticated using (
  company_id = (select public.get_my_company_id()) and (select public.has_permission(auth.uid(), 'can_edit_tickets')) and not public.utente_sola_lettura(company_id)
  and exists (select 1 from public.tickets t where t.id = assistenza_articoli.ticket_id and t.company_id = assistenza_articoli.company_id)
);
create policy assistenza_articoli_blocco on public.assistenza_articoli as restrictive for all to authenticated using (not (select public.utente_bloccato())) with check (not (select public.utente_bloccato()));

alter table public.supplier_rfqs add column ticket_id uuid references public.tickets(id) on delete restrict;
alter table public.supplier_rfqs add column articoli_assistenza_origine uuid[];
create index supplier_rfqs_ticket_idx on public.supplier_rfqs(company_id, ticket_id) where ticket_id is not null;
create function public.supplier_rfq_verifica_ticket() returns trigger language plpgsql security invoker set search_path = '' as $$
declare v_order uuid;
begin
  if tg_op = 'UPDATE' and old.purchase_order_id is not null and (new.ticket_id, new.company_id) is distinct from (old.ticket_id, old.company_id) then
    raise exception 'Non si può spostare una richiesta già collegata a un ordine' using errcode = '23514';
  end if;
  if new.ticket_id is not null then
    select t.order_id into v_order from public.tickets t where t.id = new.ticket_id and t.company_id = new.company_id;
    if not found or (new.order_id is not null and new.order_id is distinct from v_order) then
      raise exception 'Assistenza o commessa non disponibili per questa azienda' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger supplier_rfq_ticket before insert or update of ticket_id, company_id, order_id on public.supplier_rfqs for each row execute function public.supplier_rfq_verifica_ticket();

-- L'aggiudicazione esistente crea l'OdA e poi lo collega alla richiesta.
-- Propaghiamo l'assistenza nello stesso commit, senza cambiare il flusso RDO.
create function public.supplier_rfq_collega_oda_assistenza() returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.ticket_id is not null and new.purchase_order_id is not null then
    update public.purchase_orders set ticket_id = new.ticket_id
      where id = new.purchase_order_id and company_id = new.company_id
        and (ticket_id is null or ticket_id = new.ticket_id);
    if not found then raise exception 'Ordine non disponibile o già associato a un’altra assistenza' using errcode = '42501'; end if;
  end if;
  return new;
end $$;
create trigger supplier_rfq_oda_assistenza after update of purchase_order_id on public.supplier_rfqs for each row execute function public.supplier_rfq_collega_oda_assistenza();

-- Un'unica transazione; l'UUID dell'operazione permette il retry senza doppioni.
create function public.assistenza_crea_rdo(p_ticket uuid, p_titolo text, p_articoli uuid[], p_operazione uuid) returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_company uuid := public.get_my_company_id(); v_existing public.supplier_rfqs%rowtype; v_count integer;
begin
  if auth.uid() is null or v_company is null or p_operazione is null or length(btrim(coalesce(p_titolo,''))) not between 1 and 200
     or not public.has_permission(auth.uid(), 'can_edit_tickets') or not public.has_permission(auth.uid(), 'can_manage_purchasing')
     or public.utente_sola_lettura(v_company) or public.utente_bloccato() then
    raise exception 'Operazione non consentita o dati mancanti' using errcode = '42501';
  end if;
  if not exists (select 1 from public.tickets t where t.id = p_ticket and t.company_id = v_company) then
    raise exception 'Assistenza non disponibile' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_articoli),0) > 100 or coalesce(cardinality(p_articoli),0) is distinct from (select count(distinct x) from unnest(coalesce(p_articoli, '{}'::uuid[])) x) then
    raise exception 'Selezione articoli non valida' using errcode = '22023';
  end if;
  select * into v_existing from public.supplier_rfqs where id = p_operazione;
  if found then
    if v_existing.ticket_id is distinct from p_ticket or v_existing.company_id is distinct from v_company or v_existing.titolo is distinct from btrim(p_titolo)
       or v_existing.articoli_assistenza_origine is distinct from array(select x from unnest(coalesce(p_articoli, '{}'::uuid[])) x order by x) then
      raise exception 'Operazione già usata per una richiesta diversa' using errcode = '23505';
    end if;
    return p_operazione;
  end if;
  select count(*) into v_count from public.assistenza_articoli a where a.company_id = v_company and a.ticket_id = p_ticket and a.id = any(coalesce(p_articoli, '{}'::uuid[]));
  if v_count <> coalesce(cardinality(p_articoli),0) then raise exception 'Articoli non disponibili per questa assistenza' using errcode = '42501'; end if;
  insert into public.supplier_rfqs(id, company_id, ticket_id, titolo, created_by, articoli_assistenza_origine) values (p_operazione, v_company, p_ticket, btrim(p_titolo), auth.uid(), array(select x from unnest(coalesce(p_articoli, '{}'::uuid[])) x order by x));
  insert into public.supplier_rfq_items(company_id, rfq_id, descrizione, quantita, unita_misura, sku, misure_testo, note, posizione)
    select v_company, p_operazione, a.nome, a.quantita, a.unita, nullif(a.codice,''), nullif(a.misure,''), nullif(a.note,''), row_number() over(order by a.created_at, a.id)::integer
    from public.assistenza_articoli a where a.company_id = v_company and a.ticket_id = p_ticket and a.id = any(coalesce(p_articoli, '{}'::uuid[]));
  return p_operazione;
end $$;
revoke all on function public.assistenza_crea_rdo(uuid,text,uuid[],uuid) from public, anon;
grant execute on function public.assistenza_crea_rdo(uuid,text,uuid[],uuid) to authenticated;
notify pgrst, 'reload schema';
