-- Il conto di costo dell'azienda → la voce del conto economico della commessa (19/12/2026).
-- Applicata con apply_migration il 19/12/2026 e riallineata nel registro. Il ragionamento e le
-- prove sono in testa e in fondo a questo file (nata come bozza in docs/bozze).
--
-- Il conto di costo dell'azienda → la voce del conto economico della commessa (18/12/2026).
--
-- Oggi il conto economico della commessa decide la voce dal tipo del fornitore
-- (voceDaTipoFornitore). Con questa tabella l'azienda dice, conto per conto, a quale voce
-- appartiene: materiali, manodopera, subappalti, professionisti, noleggi, costi di cantiere,
-- oppure «struttura» (non è un costo di cantiere). Il codice che la legge è
-- src/lib/orders/vociCantierePerConto.ts.
--
-- PERCHÉ UNA TABELLA E NON UNA COLONNA SU cost_categories
--   1. company_costs.category è un testo libero, non un riferimento a cost_categories. Su
--      Demo Azienda 2 (18/12/2026) i costi di commessa usano «trasporti_noleggi» (132 costi),
--      «trasporti_logistica», «carburante», «materiali_edili», «subappalti»…: NESSUNO di questi
--      nomi è fra le sue 21 cost_categories. Una colonna lì non li raggiungerebbe.
--   2. Chi tiene la contabilità generale sceglie un conto del piano (contabilita_conti,
--      scritto «conto:<id>» nelle parti): servirebbe una seconda colonna su un'altra tabella,
--      e la stessa regola in due posti.
--   3. La mappa di serie sta nel codice (MAPPA_DI_SERIE): qui finiscono SOLO le scelte
--      dell'azienda. Tabella vuota = tutto come di serie. Nessuna riga da seminare per le
--      aziende esistenti, nessuna riclassificazione dei dati: i costi non si toccano.
--   4. Su cost_categories l'app fa select("*") e la pagina delle impostazioni vieta di
--      rinominare un conto usato: aggiungere lì una colonna che cambia i numeri delle commesse
--      la legherebbe a regole nate per altro.
--
-- La chiave è il nome ripulito (senza maiuscole, «_» come spazio, spazi singoli): lo stesso
-- calcolo di chiaveConto() nel codice. Se cambia qui, cambia là.

set local lock_timeout = '3s';
set local statement_timeout = '30s';

-- Prima di creare: la tabella non deve esistere (CREATE TABLE IF NOT EXISTS su una tabella
-- che c'è già non fa niente e non lo dice). Verificato il 18/12/2026: non esiste.
--   select 1 from information_schema.tables where table_schema='public' and table_name='conti_costo_voce_cantiere';

create table if not exists public.conti_costo_voce_cantiere (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  -- Il conto com'è scritto: il nome di una categoria («Finestre Legno-Alluminio») o «conto:<id>».
  conto text not null check (btrim(conto) <> ''),
  chiave text generated always as (
    btrim(regexp_replace(replace(lower(conto), '_', ' '), '\s+', ' ', 'g'))
  ) stored,
  voce text not null check (voce in ('materiali', 'manodopera', 'subappalti', 'professionisti', 'noleggi', 'cantiere', 'struttura')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);

create unique index if not exists conti_costo_voce_cantiere_azienda_chiave
  on public.conti_costo_voce_cantiere (company_id, chiave);

comment on table public.conti_costo_voce_cantiere is
  'Le scelte dell''azienda: a quale voce del conto economico della commessa appartiene un conto di costo. Vuota = mappa di serie (src/lib/orders/vociCantierePerConto.ts).';

alter table public.conti_costo_voce_cantiere enable row level security;

revoke all on public.conti_costo_voce_cantiere from public, anon;
grant select, insert, update, delete on public.conti_costo_voce_cantiere to authenticated;
grant all on public.conti_costo_voce_cantiere to service_role;

-- Le regole guardano solo company_id: nessuna passa l'id della riga a una funzione, quindi
-- INSERT … RETURNING non incontra il difetto della «riga appena creata» e
-- v_regole_che_pretendono_la_riga resta vuota (da ricontrollare comunque, vedi in fondo).
--
-- Legge: chi vede i costi (Costi o Gestione acquisti), come cost_categories.
-- Scrive: PROPOSTA, da far decidere al titolare — solo chi ha «Costi» (can_view_costs), non chi
-- ha solo «Gestione acquisti»: la mappa sposta i numeri del conto economico di tutte le
-- commesse, non è un'anagrafica. Per allinearla a cost_categories basta aggiungere
-- «|| public.aziende_con_permesso('can_manage_purchasing')» nelle tre regole di scrittura.
drop policy if exists "Voci di cantiere: legge" on public.conti_costo_voce_cantiere;
create policy "Voci di cantiere: legge" on public.conti_costo_voce_cantiere
  for select to authenticated
  using (company_id in (select unnest(public.aziende_con_permesso('can_view_costs') || public.aziende_con_permesso('can_manage_purchasing'))));

drop policy if exists "Voci di cantiere: inserisce" on public.conti_costo_voce_cantiere;
create policy "Voci di cantiere: inserisce" on public.conti_costo_voce_cantiere
  for insert to authenticated
  with check (
    company_id in (select unnest(public.aziende_con_permesso('can_view_costs')))
    and not public.utente_sola_lettura(company_id)
  );

drop policy if exists "Voci di cantiere: modifica" on public.conti_costo_voce_cantiere;
create policy "Voci di cantiere: modifica" on public.conti_costo_voce_cantiere
  for update to authenticated
  using (
    company_id in (select unnest(public.aziende_con_permesso('can_view_costs')))
    and not public.utente_sola_lettura(company_id)
  )
  with check (
    company_id in (select unnest(public.aziende_con_permesso('can_view_costs')))
    and not public.utente_sola_lettura(company_id)
  );

drop policy if exists "Voci di cantiere: elimina" on public.conti_costo_voce_cantiere;
create policy "Voci di cantiere: elimina" on public.conti_costo_voce_cantiere
  for delete to authenticated
  using (
    company_id in (select unnest(public.aziende_con_permesso('can_view_costs')))
    and not public.utente_sola_lettura(company_id)
  );

-- L'utente bloccato non passa, come su tutte le tabelle delle aziende.
drop policy if exists blocco_utente_bloccato on public.conti_costo_voce_cantiere;
create policy blocco_utente_bloccato on public.conti_costo_voce_cantiere as restrictive for all to authenticated
  using (not (select public.utente_bloccato())) with check (not (select public.utente_bloccato()));

-- Super admin e commercialista: le stesse regole di cost_categories (lette da pg_policies il
-- 18/12/2026, non da un file). Il commercialista che tiene i conti dell'azienda abbina i conti
-- come li crea; il super admin aiuta l'azienda dall'assistenza.
drop policy if exists "Voci di cantiere: super admin" on public.conti_costo_voce_cantiere;
create policy "Voci di cantiere: super admin" on public.conti_costo_voce_cantiere
  for all to authenticated
  using (public.has_role((select auth.uid()), 'super_admin'::public.app_role))
  with check (public.has_role((select auth.uid()), 'super_admin'::public.app_role));

drop policy if exists "Voci di cantiere: commercialista legge" on public.conti_costo_voce_cantiere;
create policy "Voci di cantiere: commercialista legge" on public.conti_costo_voce_cantiere
  for select to authenticated using (public.user_can_read_accountant_company(company_id));

drop policy if exists "Voci di cantiere: commercialista scrive" on public.conti_costo_voce_cantiere;
create policy "Voci di cantiere: commercialista scrive" on public.conti_costo_voce_cantiere
  for insert to authenticated with check (public.user_can_write_accountant_company(company_id));

drop policy if exists "Voci di cantiere: commercialista modifica" on public.conti_costo_voce_cantiere;
create policy "Voci di cantiere: commercialista modifica" on public.conti_costo_voce_cantiere
  for update to authenticated
  using (public.user_can_write_accountant_company(company_id))
  with check (public.user_can_write_accountant_company(company_id));

drop policy if exists "Voci di cantiere: commercialista elimina" on public.conti_costo_voce_cantiere;
create policy "Voci di cantiere: commercialista elimina" on public.conti_costo_voce_cantiere
  for delete to authenticated using (public.user_can_write_accountant_company(company_id));

-- updated_at e updated_by si tengono da soli: il client manda solo conto e voce.
create or replace function public.conti_costo_voce_cantiere_tocca()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end $$;
revoke all on function public.conti_costo_voce_cantiere_tocca() from public, anon, authenticated;

drop trigger if exists conti_costo_voce_cantiere_tocca on public.conti_costo_voce_cantiere;
create trigger conti_costo_voce_cantiere_tocca before update on public.conti_costo_voce_cantiere
  for each row execute function public.conti_costo_voce_cantiere_tocca();

-- Verificato il 18/12/2026 in sola lettura (execute_sql):
--   * la tabella non esiste;
--   * esistono aziende_con_permesso(text) → uuid[], utente_sola_lettura(uuid), utente_bloccato(),
--     has_role(uuid, app_role), user_can_read/write_accountant_company(uuid): sono quelle delle
--     regole di cost_categories;
--   * demo2@azienda.srl (e592255e-0c82-86cd-7f7b-d3046317f9cd) ha «Costi» su Demo 2, non in sola lettura.
-- DOPO l'applicazione:
--   * admin_backup_tabelle_scoperte() deve restare vuota (la tabella ha company_id);
--   * i tipi della tabella sono scritti a mano in src/hooks/useVociCantiereAzienda.ts:
--     dopo la rigenerazione di types.ts si può togliere il cast.

-- ─────────────────────────────────────────────────────────────────────────────────────────
-- PROVA (come chiede CLAUDE.md): insert vero CON la RETURNING, da utente dell'azienda, in una
-- transazione annullata. Su Demo Azienda 2; l'utente è demo2@azienda.srl.
-- Ogni blocco è una chiamata a execute_sql a sé, DOPO l'apply_migration e il riallineamento.
-- Attenzione: se la migrazione e la prova passano dallo stesso strumento, il rollback della
-- prova non deve stare nella stessa chiamata del riallineamento del registro.
--
-- 1) Chi ha «Costi» nell'azienda: inserisce, rilegge, corregge, toglie.
-- begin;
-- set local request.jwt.claims = '{"sub":"e592255e-0c82-86cd-7f7b-d3046317f9cd","role":"authenticated"}';
-- set local role authenticated;
-- insert into public.conti_costo_voce_cantiere (company_id, conto, voce)
--   values ('d2000000-0000-4000-a000-000000000002', 'Finestre Legno-Alluminio', 'materiali')
--   returning id, chiave;                                  -- deve passare; chiave = 'finestre legno-alluminio'
-- savepoint doppio;
-- insert into public.conti_costo_voce_cantiere (company_id, conto, voce)
--   values ('d2000000-0000-4000-a000-000000000002', 'finestre_legno-alluminio', 'noleggi')
--   returning id;                                          -- NON deve passare: 23505, stesso conto
-- rollback to savepoint doppio;                            -- l'errore non chiude la prova
-- update public.conti_costo_voce_cantiere set voce = 'cantiere'
--   where company_id = 'd2000000-0000-4000-a000-000000000002' and chiave = 'finestre legno-alluminio'
--   returning id, voce;                                    -- una riga
-- delete from public.conti_costo_voce_cantiere
--   where company_id = 'd2000000-0000-4000-a000-000000000002' returning id;  -- una riga
-- rollback;
--
-- 2) Lo stesso utente su un'altra azienda: rifiutato.
-- begin;
-- set local request.jwt.claims = '{"sub":"e592255e-0c82-86cd-7f7b-d3046317f9cd","role":"authenticated"}';
-- set local role authenticated;
-- insert into public.conti_costo_voce_cantiere (company_id, conto, voce)
--   values ('778a2c76-1253-49f2-a5e8-283363ac3e29', 'Trasporti', 'noleggi') returning id;    -- 42501
-- rollback;
--
-- 3) Un utente di Demo 2 SENZA «Costi» (e uno con la sola «Gestione acquisti», se la scelta
--    resta quella proposta): la select torna zero righe / le legge, l'insert dà 42501.
-- 4) Una voce che non esiste: 23514.
--   … values ('d2000000-0000-4000-a000-000000000002', 'Trasporti', 'varie') returning id;
-- 5) anon: nessun permesso.
--   begin; set local role anon; select 1 from public.conti_costo_voce_cantiere limit 0; rollback;  -- 42501
-- 6) I guardiani, dopo:
--   select * from public.v_regole_che_pretendono_la_riga;        -- vuota
--   select * from public.admin_backup_tabelle_scoperte();        -- vuota
