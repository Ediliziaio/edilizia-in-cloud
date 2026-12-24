-- Le varianti nel portale del cliente: solo quelle che gli sono state mandate, e mai le note interne.
--
-- IN ATTESA DEL SÌ DEL TITOLARE. Prima di spostarla in supabase/migrations/ ricontrollare che la versione sia ancora
-- libera e successiva all'ultima registrata. Non fra le 07:00 e le 09:30 UTC: cambiare una regola tiene per un attimo
-- anche gli accessi (supautils), per questo la regola è l'ultimo passo.
--
-- Prima: `ordini_variazione_cliente_select` guardava solo che la commessa fosse del cliente. Chi ha il portale attivo
-- riceveva dal database anche le bozze e le varianti annullate prima dell'invio, con importo e note interne. La pagina
-- toglieva le bozze solo a schermo.
--
-- Adesso al cliente arrivano:
--   * le varianti in attesa della sua firma, approvate e rifiutate (le approvate contano anche nelle rate del portale);
--   * quelle annullate dopo l'invio: ha ricevuto un'email con un link che non funziona più, e deve capire perché. Si
--     riconoscono dal link di firma, che nasce con l'invio e resta scritto. Annullata prima dell'invio, resta in azienda.
--
-- Chi lavora nell'azienda passa da `company_access_odv` e vede tutto come prima. La firma non passa da questa regola:
-- le funzioni del link (`odv_view_by_token`, `odv_reject_with_token`) girano da proprietario, le firme dal servizio.
--
-- Va bene prima o dopo `importi_varianti_protetti` e `importi_varianti_colonne`, e si può rilanciare.
set local lock_timeout = '3s';
set local statement_timeout = '30s';

-- ── 1. Le note interne ───────────────────────────────────────────────────────────────────────────────────────
-- La funzione e la vista sono quelle di `importi_varianti_protetti`: si ripetono qui per il caso in cui fosse già
-- entrata in produzione nella versione che lasciava passare le note.
create or replace function private.variante_note_interne(p_id uuid)
returns text language sql stable security definer set search_path = ''
as $f$
 select v.note_interne from public.ordini_variazione v
  where v.id = p_id
    and (coalesce(auth.role(), '') not in ('authenticated', 'anon')
      or (v.company_id = public.get_my_company_id() and not public.utente_e_cliente_esterno()))
$f$;
revoke all on function private.variante_note_interne(uuid) from public, anon;
grant execute on function private.variante_note_interne(uuid) to authenticated, service_role;

do $note$
declare
 protette constant jsonb := '{"impatto_economico":"private.variante_importo","descrizione":"private.variante_descrizione","firma_token":"private.variante_token_firma","note_interne":"private.variante_note_interne"}';
 cols text;
begin
 -- Se la vista non c'è ancora, nascerà già con le note coperte.
 if to_regclass('public.ordini_variazione_visibili') is not null then
  select string_agg(case when protette ? a.attname
      then format('%s(v.id) as %I', protette ->> a.attname, a.attname)
      else format('v.%I', a.attname) end, ', ' order by a.attnum)
    into cols
    from pg_attribute a
   where a.attrelid = 'public.ordini_variazione'::regclass and a.attnum > 0 and not a.attisdropped;
  execute format('create or replace view public.ordini_variazione_visibili with (security_invoker = true) as select %s from public.ordini_variazione v', cols);
 end if;
 -- La lettura diretta dalla tabella si chiude insieme a quella degli importi, quando le pagine online leggono già dalla
 -- vista. Prima, il `select("*")` di quelle vecchie fallirebbe per tutti: ci penserà `importi_varianti_colonne`.
 if not has_column_privilege('authenticated', 'public.ordini_variazione', 'impatto_economico', 'select') then
  revoke select (note_interne) on public.ordini_variazione from authenticated;
 end if;
end $note$;

-- ── 2. La richiesta di firma col codice ──────────────────────────────────────────────────────────────────────
-- «Manda al cliente» apre una richiesta di firma col codice: il pulsante del portale deve portare a quella, e la trova
-- dalla variante. Su questa tabella si legge per colonna, e `odv_id` non era leggibile da nessuno (come lo erano `sal_id`
-- e `appalto_sal_id`): nemmeno l'ufficio, riaprendo la variante, ritrovava il link già mandato. Le righe restano quelle.
grant select (odv_id) on public.signature_requests to authenticated;

-- ── 3. Quali varianti ────────────────────────────────────────────────────────────────────────────────────────
-- Prima la tabella: se qualcuno la sta usando si aspetta qui, senza tenere fermi gli accessi.
lock table public.ordini_variazione in access exclusive mode;
drop policy if exists ordini_variazione_cliente_select on public.ordini_variazione;
create policy ordini_variazione_cliente_select on public.ordini_variazione for select to authenticated
 using (
  (status in ('in_attesa', 'approvato', 'rifiutato') or (status = 'annullato' and firma_token is not null))
  and exists (select 1 from public.orders_visibili o
               where o.id = ordini_variazione.order_id and o.customer_id = (select auth.uid()))
 );
