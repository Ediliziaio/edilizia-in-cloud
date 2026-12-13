-- 07/12/2026 — SAL, fase 1 del piano (docs/piano-sal-situazioni.md): la blindatura.
--
-- Prima di oggi le regole RLS di sal_records, sal_voci e sal_certificati controllavano solo
-- «può scrivere SAL su questa commessa», non lo stato: dal browser un SAL emesso o firmato
-- si poteva cambiare d'importo, rinumerare o cancellare, e il tetto del contratto lo
-- controllava solo l'interfaccia. Qui le regole passano nel database:
--
--  1. SAL emesso intoccabile. Su un SAL non in bozza non cambiano più importo, numero,
--     commessa, azienda e data; lo stato va solo avanti (emesso → approvato → firmato);
--     dal browser non si cancella, e le sue voci non si toccano.
--  2. Certificato di pagamento: su un SAL emesso si può ancora aggiungere o correggere
--     (era già così nell'interfaccia) finché il SAL non è approvato o firmato, la sua rata
--     non è fatturata o incassata e nessun certificato successivo parte da lui. Le stesse
--     tre condizioni di `certificatoBloccato` (src/lib/orders/salCertificato.ts), ora vere
--     anche fuori dall'interfaccia.
--  3. Tetto. Un SAL non diventa emesso se il cumulativo supera il valore del contratto:
--     per la commessa generale `generale_contratto_valore` (o il tetto dell'accordo); per la
--     commessa normale l'importo più le varianti approvate.
--  4. Contratto pubblico (split payment) senza CIG: il SAL della generale non si emette.
--  5. Una sola bozza per commessa (indice unico): c'era già per la generale
--     (`generale_sal_crea`), ora vale anche per la commessa normale.
--  6. Ritenuta tra 0 e 20%: un 50 scritto al posto di 0,50 non passa più.
--
-- Chi è vincolato: i ruoli dei client (authenticated, anon, service_role). Il codice
-- SECURITY DEFINER del database (emissione, firma, maturazione, purga, cascate) gira come
-- proprietario ed è già scritto per toccare solo le bozze; il blocco su importi, numero e
-- stato vale comunque per tutti. Per un intervento a mano motivato:
--   set local eic.sal_sblocco = 'on';
--
-- Idempotente.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- ── Chi chiama ──────────────────────────────────────────────────────────────────────────
-- I trigger sono SECURITY INVOKER apposta: dentro una funzione SECURITY DEFINER current_user
-- è il proprietario, e il trigger non saprebbe più se a scrivere è il browser. Il trigger
-- legge chi chiama e passa la decisione a una funzione definer, che vede tutte le righe.
create or replace function private.sal_sbloccato()
returns boolean language sql stable set search_path to '' as $$
  select coalesce(current_setting('eic.sal_sblocco', true), '') = 'on'
$$;

-- Importo all'italiana nei messaggi: 274.701,27
create or replace function private.sal_euro(p numeric)
returns text language sql immutable set search_path to '' as $$
  select translate(to_char(p, 'FM999,999,999,990.00'), ',.', '.,')
$$;

-- ── Il tetto ───────────────────────────────────────────────────────────────────────────
-- Il valore oltre il quale il cumulativo di un SAL non può andare. NULL = nessun valore
-- di contratto scritto: non si controlla.
create or replace function private.sal_tetto(p_sal_id uuid, p_order_id uuid)
returns numeric language plpgsql stable security definer set search_path to '' as $$
declare
  v numeric;
begin
  if exists (select 1 from public.generale_sal gs where gs.sal_id = p_sal_id)
     or exists (select 1 from public.generale_contratti c where c.generale_id = p_order_id) then
    select coalesce(public.generale_contratto_valore(c.generale_id), c.tetto_accordo)
      into v from public.generale_contratti c where c.generale_id = p_order_id;
    return nullif(v, 0);
  end if;
  select o.total_amount + coalesce((
           select sum(v2.impatto_economico) from public.ordini_variazione v2
            where v2.order_id = o.id and v2.company_id = o.company_id and v2.status = 'approvato'), 0)
    into v
    from public.orders o where o.id = p_order_id;
  if v is null or v <= 0 then return null; end if;
  return v;
end $$;

-- ── sal_records ────────────────────────────────────────────────────────────────────────
create or replace function private.sal_blindatura_controlla(p_op text, p_old jsonb, p_new jsonb, p_client boolean)
returns void language plpgsql stable security definer set search_path to '' as $$
declare
  o public.sal_records;
  n public.sal_records;
  v_tetto numeric;
  c public.generale_contratti%rowtype;
begin
  if p_old is not null then o := jsonb_populate_record(null::public.sal_records, p_old); end if;
  if p_new is not null then n := jsonb_populate_record(null::public.sal_records, p_new); end if;

  if p_op = 'DELETE' then
    if o.stato <> 'bozza' and p_client then
      raise exception 'Il SAL n. % è %: non si cancella. Si cancella solo una bozza.', o.numero_sal, o.stato
        using errcode = '42501';
    end if;
    return;
  end if;

  if p_op = 'UPDATE' and o.stato <> 'bozza' then
    if n.importo_totale is distinct from o.importo_totale
       or n.numero_sal is distinct from o.numero_sal
       or n.order_id is distinct from o.order_id
       or n.company_id is distinct from o.company_id
       or n.data_emissione is distinct from o.data_emissione then
      raise exception 'Il SAL n. % è già %: importo, numero e data non si cambiano più. Per correggerlo serve un SAL successivo di rettifica.', o.numero_sal, o.stato
        using errcode = '42501';
    end if;
    if n.stato is distinct from o.stato and not (
         (o.stato = 'emesso' and n.stato in ('approvato', 'firmato'))
      or (o.stato = 'approvato' and n.stato = 'firmato')) then
      raise exception 'Il SAL n. % è %: non può tornare «%».', o.numero_sal, o.stato, n.stato
        using errcode = '42501';
    end if;
    return;
  end if;

  -- Una sola bozza per commessa: il messaggio chiaro prima dell'indice unico.
  if n.stato = 'bozza' and (p_op = 'INSERT' or o.stato is distinct from 'bozza' or o.order_id <> n.order_id)
     and exists (select 1 from public.sal_records x
                  where x.order_id = n.order_id and x.stato = 'bozza' and x.id <> n.id) then
    raise exception 'C''è già un SAL in bozza su questa commessa: emettilo o eliminalo prima di comporne un altro.'
      using errcode = '23505';
  end if;

  -- Una riga nuova o una bozza che diventa emessa: i controlli di emissione.
  if n.stato <> 'bozza' then
    v_tetto := private.sal_tetto(n.id, n.order_id);
    if v_tetto is not null and n.importo_totale > v_tetto + 0.01 then
      raise exception 'Il SAL n. % porta il cumulativo a % €, oltre il valore del contratto (% €). Serve prima una variante o un atto aggiuntivo.',
        n.numero_sal, private.sal_euro(n.importo_totale), private.sal_euro(v_tetto)
        using errcode = '23514';
    end if;
    select * into c from public.generale_contratti where generale_id = n.order_id;
    if found and c.split_payment and coalesce(btrim(c.cig), '') = ''
       and exists (select 1 from public.generale_sal gs where gs.sal_id = n.id) then
      raise exception 'Contratto con un ente pubblico (split payment) senza CIG: scrivi il CIG nel contratto prima di emettere il SAL.'
        using errcode = '23514';
    end if;
  end if;
end $$;

create or replace function private.sal_blindatura()
returns trigger language plpgsql set search_path to '' as $$
begin
  if not private.sal_sbloccato() then
    perform private.sal_blindatura_controlla(tg_op,
      case when tg_op <> 'INSERT' then to_jsonb(old) end,
      case when tg_op <> 'DELETE' then to_jsonb(new) end,
      current_user in ('authenticated', 'anon', 'service_role'));
  end if;
  return coalesce(new, old);
end $$;

drop trigger if exists sal_blindatura on public.sal_records;
create trigger sal_blindatura
  before insert or update or delete on public.sal_records
  for each row execute function private.sal_blindatura();

-- ── sal_voci ───────────────────────────────────────────────────────────────────────────
create or replace function private.sal_voci_controlla(p_sal_ids uuid[])
returns void language plpgsql stable security definer set search_path to '' as $$
declare
  s record;
begin
  select r.numero_sal, r.stato into s from public.sal_records r
   where r.id = any(p_sal_ids) and r.stato <> 'bozza' limit 1;
  if found then
    raise exception 'Il SAL n. % è %: le sue voci non si cambiano più.', s.numero_sal, s.stato
      using errcode = '42501';
  end if;
end $$;

create or replace function private.sal_voci_blindatura()
returns trigger language plpgsql set search_path to '' as $$
begin
  if current_user in ('authenticated', 'anon', 'service_role') and not private.sal_sbloccato() then
    perform private.sal_voci_controlla(array[
      case when tg_op <> 'INSERT' then old.sal_id end,
      case when tg_op <> 'DELETE' then new.sal_id end]);
  end if;
  return coalesce(new, old);
end $$;

drop trigger if exists sal_voci_blindatura on public.sal_voci;
create trigger sal_voci_blindatura
  before insert or update or delete on public.sal_voci
  for each row execute function private.sal_voci_blindatura();

-- ── sal_certificati ────────────────────────────────────────────────────────────────────
create or replace function private.sal_certificati_controlla(p_op text, p_sal_id uuid)
returns void language plpgsql stable security definer set search_path to '' as $$
declare
  s public.sal_records%rowtype;
  v_dopo integer;
begin
  select * into s from public.sal_records r where r.id = p_sal_id;
  if not found or s.stato = 'bozza' then
    return;
  end if;
  if s.stato = 'firmato' or (s.stato = 'approvato' and p_op <> 'INSERT') then
    raise exception 'Il SAL n. % è %: il suo certificato resta com''è.', s.numero_sal, s.stato using errcode = '42501';
  end if;
  if s.installment_id is not null and exists (
       select 1 from public.order_installments i
        where i.id = s.installment_id and (i.documento_fiscale_id is not null or coalesce(i.is_paid, false))) then
    raise exception 'La rata del SAL n. % è già fatturata o incassata: il certificato resta com''è.', s.numero_sal using errcode = '42501';
  end if;
  select min(x.numero_sal) into v_dopo
    from public.sal_records x join public.sal_certificati c on c.sal_id = x.id
   where x.order_id = s.order_id and x.numero_sal > s.numero_sal and x.stato <> 'bozza';
  if v_dopo is not null then
    raise exception 'Il certificato del SAL n. % parte da questo: per cambiarlo, cambia prima quello.', v_dopo using errcode = '42501';
  end if;
end $$;

create or replace function private.sal_certificati_blindatura()
returns trigger language plpgsql set search_path to '' as $$
begin
  if current_user in ('authenticated', 'anon', 'service_role') and not private.sal_sbloccato() then
    if tg_op <> 'INSERT' then perform private.sal_certificati_controlla(tg_op, old.sal_id); end if;
    if tg_op <> 'DELETE' and (tg_op = 'INSERT' or new.sal_id is distinct from old.sal_id) then
      perform private.sal_certificati_controlla(tg_op, new.sal_id);
    end if;
  end if;
  return coalesce(new, old);
end $$;

drop trigger if exists sal_certificati_blindatura on public.sal_certificati;
create trigger sal_certificati_blindatura
  before insert or update or delete on public.sal_certificati
  for each row execute function private.sal_certificati_blindatura();

-- ── generale_sal: i numeri di un SAL emesso ────────────────────────────────────────────
-- Solo il service role ha il GRANT di scrittura; resta libero ritenuta_registro_id, che il
-- registro delle ritenute scrive dopo l'emissione.
create or replace function private.generale_sal_blindatura_controlla(p_op text, p_old jsonb, p_new jsonb)
returns void language plpgsql stable security definer set search_path to '' as $$
declare
  v_stato text;
begin
  select r.stato into v_stato from public.sal_records r where r.id = (p_old ->> 'sal_id')::uuid;
  if v_stato is null or v_stato = 'bozza' then
    return;
  end if;
  if p_op = 'DELETE' or (p_new - 'ritenuta_registro_id') is distinct from (p_old - 'ritenuta_registro_id') then
    raise exception 'Questo SAL di contratto è %: i suoi importi non si cambiano più.', v_stato using errcode = '42501';
  end if;
end $$;

create or replace function private.generale_sal_blindatura()
returns trigger language plpgsql set search_path to '' as $$
begin
  if current_user in ('authenticated', 'anon', 'service_role') and not private.sal_sbloccato() then
    perform private.generale_sal_blindatura_controlla(tg_op, to_jsonb(old),
      case when tg_op = 'UPDATE' then to_jsonb(new) end);
  end if;
  return coalesce(new, old);
end $$;

drop trigger if exists generale_sal_blindatura on public.generale_sal;
create trigger generale_sal_blindatura
  before update or delete on public.generale_sal
  for each row execute function private.generale_sal_blindatura();

-- ── Permessi ───────────────────────────────────────────────────────────────────────────
-- I trigger non chiedono EXECUTE; le funzioni che chiamano sì, a chi scrive davvero.
do $$
declare f text;
begin
  foreach f in array array[
    'private.sal_sbloccato()', 'private.sal_euro(numeric)', 'private.sal_tetto(uuid, uuid)',
    'private.sal_blindatura_controlla(text, jsonb, jsonb, boolean)',
    'private.sal_voci_controlla(uuid[])', 'private.sal_certificati_controlla(text, uuid)',
    'private.generale_sal_blindatura_controlla(text, jsonb, jsonb)',
    'private.sal_blindatura()', 'private.sal_voci_blindatura()',
    'private.sal_certificati_blindatura()', 'private.generale_sal_blindatura()'] loop
    execute format('revoke all on function %s from public, anon', f);
  end loop;
  foreach f in array array[
    'private.sal_sbloccato()', 'private.sal_euro(numeric)', 'private.sal_tetto(uuid, uuid)',
    'private.sal_blindatura_controlla(text, jsonb, jsonb, boolean)',
    'private.sal_voci_controlla(uuid[])', 'private.sal_certificati_controlla(text, uuid)',
    'private.generale_sal_blindatura_controlla(text, jsonb, jsonb)'] loop
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

-- ── Una sola bozza per commessa ────────────────────────────────────────────────────────
-- L'unico doppione al 07/12/2026: due bozze su una commessa cestinata della Demo Azienda 2.
-- Resta la n. 1, si toglie la n. 2.
do $$
begin
  perform set_config('eic.sal_sblocco', 'on', true);
  delete from public.sal_records
   where id = '4eed3b8c-9f14-4c35-b11a-751e7bda21eb' and stato = 'bozza'
     and order_id = '149caa43-e50b-49de-8ff8-1674c4e157aa';
  perform set_config('eic.sal_sblocco', '', true);
end $$;

create unique index if not exists sal_records_una_bozza_per_commessa
  on public.sal_records (order_id) where stato = 'bozza';

-- ── Ritenuta tra 0 e 20% ───────────────────────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'generale_contratti_ritenuta_pct_range') then
    alter table public.generale_contratti
      add constraint generale_contratti_ritenuta_pct_range check (ritenuta_pct >= 0 and ritenuta_pct <= 20);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'sal_certificati_ritenuta_pct_range') then
    alter table public.sal_certificati
      add constraint sal_certificati_ritenuta_pct_range check (ritenuta_pct >= 0 and ritenuta_pct <= 20);
  end if;
end $$;
