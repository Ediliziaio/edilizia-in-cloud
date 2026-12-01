-- ============================================================================
-- Dentro l'addebito Ri.Ba. si caricano i documenti (01/12/2026)
-- ----------------------------------------------------------------------------
-- `distinta_abbina` chiude una distinta solo quando le rate scelte fanno, al
-- centesimo, l'addebito. È la regola giusta e non si tocca. Ma su Impresa
-- Vulcano la distinta del 30/09 balla, quella del 2/11 di 7.542,56 €, e la
-- persona rimaneva con una differenza e nessun modo di spiegarla: la finestra
-- la mostrava e si fermava lì.
--
-- Qui arrivano i documenti che la differenza la spiegano: l'Excel che l'ufficio
-- compila effetto per effetto, la contabile della banca, l'avviso di insoluto.
-- Questa migrazione è il posto dove si posano (`distinta_documenti`) con gli
-- effetti che ci sono scritti (`distinta_effetti_documento`), e dove resta
-- scritto quello che una persona ha poi corretto (`distinta_correzioni`): chi,
-- quando, da quale documento, e come si disfa.
--
-- I FILE NON SI ARCHIVIANO, SI LEGGONO. Di ogni documento si tiene il nome,
-- l'impronta SHA-256, la via con cui è stato letto e le righe lette. Lo stesso
-- file caricato due volte non raddoppia gli effetti (l'impronta è unica per
-- movimento); un documento sbagliato si rimuove e le sue righe escono dal
-- confronto, senza cancellare la traccia.
--
-- LE SCRITTURE PASSANO SOLO DALLE FUNZIONI. Dal browser queste tre tabelle si
-- leggono e basta: registrare un effetto a mano vorrebbe dire inventarsi cosa
-- c'era scritto nel documento della banca.
-- ============================================================================

create table if not exists public.distinta_documenti (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  movimento_id uuid not null references public.bank_transactions(id) on delete cascade,
  nome_file text not null check (length(btrim(nome_file)) between 1 and 300),
  -- Che documento è: lo dice chi carica, perché un insoluto si legge al
  -- contrario (quegli effetti NON sono stati pagati).
  genere text not null default 'distinta' check (genere in ('distinta', 'contabile', 'insoluto')),
  -- Come è stato letto: la regola «prima il testo, poi la vista».
  via_lettura text not null check (via_lettura in ('excel', 'csv', 'pdf_testo', 'pdf_visione', 'a_mano')),
  impronta text check (impronta is null or impronta ~ '^[0-9a-f]{64}$'),
  effetti integer not null default 0 check (effetti >= 0),
  importo_totale numeric not null default 0,
  nota text,
  caricato_da uuid references public.profiles(id) on delete set null,
  caricato_il timestamptz not null default now(),
  rimosso_da uuid references public.profiles(id) on delete set null,
  rimosso_il timestamptz
);

-- Lo stesso file, sullo stesso addebito, una volta sola. Un documento rimosso
-- libera il posto: si può ricaricare dopo averlo corretto.
create unique index if not exists distinta_documenti_impronta_idx
  on public.distinta_documenti(movimento_id, impronta)
  where impronta is not null and rimosso_il is null;
create index if not exists distinta_documenti_movimento_idx
  on public.distinta_documenti(company_id, movimento_id, caricato_il desc);

create table if not exists public.distinta_effetti_documento (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  documento_id uuid not null references public.distinta_documenti(id) on delete cascade,
  movimento_id uuid not null references public.bank_transactions(id) on delete cascade,
  numero text,
  fornitore text,
  importo numeric not null check (importo <> 0),
  -- La riga del file da cui viene: serve a dire «riga 18 del tuo Excel».
  riga integer,
  created_at timestamptz not null default now()
);
create index if not exists distinta_effetti_documento_mov_idx
  on public.distinta_effetti_documento(company_id, movimento_id);
create index if not exists distinta_effetti_documento_doc_idx
  on public.distinta_effetti_documento(documento_id);

create table if not exists public.distinta_correzioni (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  movimento_id uuid not null references public.bank_transactions(id) on delete cascade,
  documento_id uuid references public.distinta_documenti(id) on delete set null,
  -- Il nome della famiglia: una differenza senza nome non si scrive.
  famiglia text not null check (famiglia in (
    'rata_non_spezzata', 'metodo_sbagliato', 'data_spostata', 'ritenuta_o_bollo',
    'sconto_o_arrotondamento', 'insoluto', 'nostra_rata_in_piu', 'fattura_mancante')),
  azione text not null check (azione in (
    'spezza_rata', 'correggi_metodo', 'sposta_scadenza', 'scrivi_netto',
    'riapri_insoluto', 'accetta_senza_modifica')),
  rata_id uuid,
  fornitore_id uuid,
  fattura_ricevuta_id uuid,
  -- Gli effetti del documento che l'hanno motivata, com'erano letti.
  effetti jsonb not null default '[]'::jsonb,
  -- Com'erano le rate prima: è l'unica cosa che permette di disfare.
  prima jsonb not null default '{}'::jsonb,
  dopo jsonb not null default '{}'::jsonb,
  importo numeric,
  nota text,
  fatta_da uuid references public.profiles(id) on delete set null,
  fatta_il timestamptz not null default now(),
  disfatta_da uuid references public.profiles(id) on delete set null,
  disfatta_il timestamptz
);
create index if not exists distinta_correzioni_movimento_idx
  on public.distinta_correzioni(company_id, movimento_id, fatta_il desc);
create index if not exists distinta_correzioni_rata_idx
  on public.distinta_correzioni(rata_id) where rata_id is not null;

alter table public.distinta_documenti enable row level security;
alter table public.distinta_effetti_documento enable row level security;
alter table public.distinta_correzioni enable row level security;
revoke all on public.distinta_documenti from public, anon;
revoke all on public.distinta_effetti_documento from public, anon;
revoke all on public.distinta_correzioni from public, anon;
-- Sola lettura dal browser: chi scrive sono le funzioni qui sotto.
grant select on public.distinta_documenti to authenticated;
grant select on public.distinta_effetti_documento to authenticated;
grant select on public.distinta_correzioni to authenticated;

drop policy if exists distinta_documenti_leggi on public.distinta_documenti;
create policy distinta_documenti_leggi on public.distinta_documenti
  for select to authenticated
  using (company_id = (select public.get_my_company_id()) and public.puo_vedere_costi(company_id));
drop policy if exists distinta_documenti_blocco on public.distinta_documenti;
create policy distinta_documenti_blocco on public.distinta_documenti as restrictive for all to authenticated
  using (not (select public.utente_bloccato())) with check (not (select public.utente_bloccato()));

drop policy if exists distinta_effetti_documento_leggi on public.distinta_effetti_documento;
create policy distinta_effetti_documento_leggi on public.distinta_effetti_documento
  for select to authenticated
  using (company_id = (select public.get_my_company_id()) and public.puo_vedere_costi(company_id));
drop policy if exists distinta_effetti_documento_blocco on public.distinta_effetti_documento;
create policy distinta_effetti_documento_blocco on public.distinta_effetti_documento as restrictive for all to authenticated
  using (not (select public.utente_bloccato())) with check (not (select public.utente_bloccato()));

drop policy if exists distinta_correzioni_leggi on public.distinta_correzioni;
create policy distinta_correzioni_leggi on public.distinta_correzioni
  for select to authenticated
  using (company_id = (select public.get_my_company_id()) and public.puo_vedere_costi(company_id));
drop policy if exists distinta_correzioni_blocco on public.distinta_correzioni;
create policy distinta_correzioni_blocco on public.distinta_correzioni as restrictive for all to authenticated
  using (not (select public.utente_bloccato())) with check (not (select public.utente_bloccato()));

-- ----------------------------------------------------------------------------
-- Confrontare un nome e un numero scritti da due uffici diversi
-- ----------------------------------------------------------------------------
-- Senza estensioni: `pg_trgm` c'è in produzione ma non su PGlite, dove girano
-- i test, e una regola che nei test non si può provare è una regola che nessuno
-- controlla. Bastano tre prove, tutte esatte:
--   · la chiave uguale («CANDIANI SRL» = «Candiani s.r.l.»);
--   · una chiave che comincia come l'altra («PASERIO» dentro «PASERIO &
--     PARTNERS DI PASERIO SANDRA E VIGNATI GIULIA»);
--   · lo scheletro di consonanti uguale («galmberti» → glmbrt ← «GALIMBERTI»).
-- Quello che resta fuori da queste tre è il lavoro dell'AI, e solo quello.

create or replace function private.chiave_fornitore(p_nome text)
returns text
language sql
immutable
set search_path to ''
as $$
  select nullif(btrim(regexp_replace(
    regexp_replace(
      -- Senza `unaccent`: l'estensione c'è in produzione e non su PGlite.
      translate(lower(coalesce(p_nome, '')),
                'àáâäãåèéêëìíîïòóôöõùúûüçñ', 'aaaaaaeeeeiiiiooooouuuucn'),
      -- Le forme sociali e i riempitivi non distinguono un fornitore da un altro.
      '\m(s\.?r\.?l\.?s?|s\.?p\.?a\.?|s\.?n\.?c\.?|s\.?a\.?s\.?|soc\.?|societa|unipersonale|&\s*c\.?|di|e|s\.?c\.?)\M',
      ' ', 'g'),
    '[^a-z0-9]+', ' ', 'g')), '');
$$;
revoke all on function private.chiave_fornitore(text) from public, anon, authenticated, service_role;

create or replace function private.scheletro_fornitore(p_nome text)
returns text
language sql
immutable
set search_path to ''
as $$
  select nullif(regexp_replace(coalesce(private.chiave_fornitore(p_nome), ''), '[aeiou\s]+', '', 'g'), '');
$$;
revoke all on function private.scheletro_fornitore(text) from public, anon, authenticated, service_role;

create or replace function private.nomi_simili(p_a text, p_b text)
returns boolean
language sql
immutable
set search_path to ''
as $$
  with k as (select private.chiave_fornitore(p_a) a, private.chiave_fornitore(p_b) b)
  select case
    when (select a from k) is null or (select b from k) is null then false
    when (select a = b from k) then true
    when (select length(a) >= 4 and length(b) >= 4 from k)
         and (select left(a, length(b)) = b or left(b, length(a)) = a from k) then true
    when coalesce(length(private.scheletro_fornitore(p_a)), 0) >= 4
         and private.scheletro_fornitore(p_a) = private.scheletro_fornitore(p_b) then true
    else false end;
$$;
revoke all on function private.nomi_simili(text, text) from public, anon, authenticated, service_role;

-- Il numero di fattura: «808/A», «FTV/00862», «000357/026», «1/1476». Si
-- confronta senza zeri davanti e senza punteggiatura, ma NON si spezza: «1/1476»
-- e «1476» sono due fatture diverse, e confonderle chiuderebbe il pagamento
-- sbagliato.
create or replace function private.chiave_numero_fattura(p_numero text)
returns text
language sql
immutable
set search_path to ''
as $$
  select nullif(regexp_replace(
    regexp_replace(lower(btrim(coalesce(p_numero, ''))), '[^a-z0-9]+', '', 'g'),
    '^0+', ''), '');
$$;
revoke all on function private.chiave_numero_fattura(text) from public, anon, authenticated, service_role;

-- Un importo dentro una frase italiana: le prove del classificatore le legge
-- una persona, e «180.00» non è un importo che qualcuno scriverebbe.
create or replace function private.euro_it(p_importo numeric)
returns text
language sql
immutable
set search_path to ''
as $$
  select replace(replace(replace(
    to_char(coalesce(p_importo, 0), 'FM999G999G990D00'), '.', '§'), ',', '.'), '§', ',');
$$;
revoke all on function private.euro_it(numeric) from public, anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- Posare un documento letto
-- ----------------------------------------------------------------------------
-- Gli effetti arrivano già letti: da Excel o CSV li legge il browser
-- (`src/lib/finance/distintaRibaTabella.ts`, nessuna AI), da un PDF la funzione
-- edge `distinta-leggi-documento` — col testo se il PDF ce l'ha dentro, con la
-- visione solo se è una scansione. Qui si controlla chi scrive, che il
-- movimento sia davvero un addebito Ri.Ba./RID di quell'azienda, e che gli
-- importi siano numeri.

create or replace function public.distinta_documento_registra(
  p_movimento uuid,
  p_nome_file text,
  p_via_lettura text,
  p_effetti jsonb,
  p_genere text default 'distinta',
  p_impronta text default null,
  p_nota text default null
) returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  t public.bank_transactions;
  v_doc uuid;
  v_quanti integer;
  v_totale numeric;
  v_gia uuid;
begin
  select * into t from public.bank_transactions where id = p_movimento;
  if not found then
    raise exception 'Movimento bancario non trovato' using errcode = 'P0002';
  end if;
  if not (public.ai_is_service_role()
       or public.has_role(auth.uid(), 'super_admin'::public.app_role)
       or (public.puo_vedere_costi(t.company_id) and not public.utente_sola_lettura(t.company_id))) then
    raise exception 'Non hai il permesso di lavorare sui costi di questa azienda.' using errcode = '42501';
  end if;
  if (public.distinta_proposta(p_movimento)->>'strumento') is null then
    raise exception 'Questo movimento non è una distinta Ri.Ba. né un addebito RID: non c''è niente da confrontare.'
      using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_effetti, 'null'::jsonb)) <> 'array' then
    raise exception 'Serve un elenco di effetti.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_effetti) = 0 then
    raise exception 'Il documento non contiene nessun effetto leggibile.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_effetti) > 2000 then
    raise exception 'Troppi effetti in un documento (%): dividi il file.', jsonb_array_length(p_effetti)
      using errcode = '22023';
  end if;

  -- Lo stesso file due volte non raddoppia niente: si torna il documento che
  -- c'è già, e chi ha cliccato due volte vede lo stesso elenco.
  if p_impronta is not null then
    select d.id into v_gia from public.distinta_documenti d
     where d.movimento_id = p_movimento and d.impronta = p_impronta and d.rimosso_il is null;
    if v_gia is not null then
      return jsonb_build_object('documento_id', v_gia, 'gia_caricato', true);
    end if;
  end if;

  insert into public.distinta_documenti
    (company_id, movimento_id, nome_file, genere, via_lettura, impronta, nota, caricato_da)
  values
    (t.company_id, p_movimento, btrim(p_nome_file), coalesce(p_genere, 'distinta'),
     p_via_lettura, p_impronta, nullif(btrim(coalesce(p_nota, '')), ''), auth.uid())
  returning id into v_doc;

  insert into public.distinta_effetti_documento
    (company_id, documento_id, movimento_id, numero, fornitore, importo, riga)
  select t.company_id, v_doc, p_movimento,
         nullif(btrim(left(coalesce(e->>'numero', ''), 100)), ''),
         nullif(btrim(left(coalesce(e->>'fornitore', ''), 200)), ''),
         round((e->>'importo')::numeric, 2),
         nullif(e->>'riga', '')::integer
  from jsonb_array_elements(p_effetti) e
  where (e->>'importo') is not null
    and round((e->>'importo')::numeric, 2) <> 0;

  select count(*)::integer, coalesce(sum(importo), 0) into v_quanti, v_totale
  from public.distinta_effetti_documento where documento_id = v_doc;
  if v_quanti = 0 then
    raise exception 'Nessun effetto del documento ha un importo: controlla la colonna degli importi.'
      using errcode = '22023';
  end if;
  update public.distinta_documenti
     set effetti = v_quanti, importo_totale = round(v_totale, 2)
   where id = v_doc;

  return jsonb_build_object(
    'documento_id', v_doc, 'gia_caricato', false,
    'effetti', v_quanti, 'importo_totale', round(v_totale, 2));
end
$$;

revoke all on function public.distinta_documento_registra(uuid, text, text, jsonb, text, text, text)
  from public, anon;
grant execute on function public.distinta_documento_registra(uuid, text, text, jsonb, text, text, text)
  to authenticated, service_role;

comment on function public.distinta_documento_registra(uuid, text, text, jsonb, text, text, text) is
  'Posa su un addebito Ri.Ba./RID un documento già letto (Excel, CSV, testo del PDF o visione) con i suoi effetti. Lo stesso file, riconosciuto dall''impronta, non si carica due volte.';

-- Un documento sbagliato esce dal confronto, ma la traccia resta: chi l'ha
-- caricato e chi l'ha rimosso si leggono sempre.
create or replace function public.distinta_documento_rimuovi(p_documento uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  d public.distinta_documenti;
begin
  select * into d from public.distinta_documenti where id = p_documento;
  if not found then
    raise exception 'Documento non trovato' using errcode = 'P0002';
  end if;
  if not (public.ai_is_service_role()
       or public.has_role(auth.uid(), 'super_admin'::public.app_role)
       or (public.puo_vedere_costi(d.company_id) and not public.utente_sola_lettura(d.company_id))) then
    raise exception 'Non hai il permesso di lavorare sui costi di questa azienda.' using errcode = '42501';
  end if;
  if d.rimosso_il is not null then
    return jsonb_build_object('documento_id', d.id, 'rimosso', false);
  end if;
  update public.distinta_documenti
     set rimosso_il = now(), rimosso_da = auth.uid()
   where id = p_documento;
  return jsonb_build_object('documento_id', d.id, 'rimosso', true);
end
$$;

revoke all on function public.distinta_documento_rimuovi(uuid) from public, anon;
grant execute on function public.distinta_documento_rimuovi(uuid) to authenticated, service_role;

comment on function public.distinta_documento_rimuovi(uuid) is
  'Toglie un documento dal confronto di una distinta. Non cancella niente: resta scritto chi l''ha caricato e chi l''ha rimosso.';

notify pgrst, 'reload schema';
