-- Prima il lock, poi la lettura: `select * … for update` faceva le due cose in
-- un comando solo, la sostituzione le aveva separate nell'ordine sbagliato.
--
-- In 20290801170000 ho sostituito
--     select * into o from public.orders where id=oid for update;
-- con
--     o := private.ordine_riga_reale(oid); perform 1 from public.orders … for update;
-- La riga è giusta nei valori, ma l'ordine è sbagliato: `ordine_riga_reale` è
-- STABLE e non prende alcun lock, quindi fra la lettura e il `for update` della
-- riga dopo un'altra transazione può modificare la commessa. I tre punti
-- toccati sono controlli che convalidano quello che hanno appena letto:
-- `check71_verifica_erogazione` (trigger su orders e su order_installments,
-- controlla il costo della finanziaria), `create_contract_intervention` (copia
-- i dati del contratto sull'intervento) e `riclassifica_righe_storiche`.
-- Convaliderebbero valori già vecchi — raro, ma è esattamente il caso che il
-- `for update` doveva impedire.
--
-- Qui si invertono: prima `perform … for update`, che prende il lock, poi la
-- lettura. Si può fare senza aggiungere variabili perché **un'assegnazione in
-- plpgsql non tocca `FOUND`** (provato sul database: dopo un `perform` che
-- trova, `found` resta true anche dopo un'assegnazione che non trova, e
-- viceversa). Quindi `FOUND` continua a dire quello che ha trovato il
-- `perform`, che è ciò che leggono le righe successive — `if not found …
-- continue` in check71 e i controlli negli altri due.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

do $ordine$
declare def text; nuova text; n int := 0;
begin
  -- (a) check71_verifica_erogazione
  def := coalesce(pg_get_functiondef(to_regprocedure('public.check71_verifica_erogazione()')), '');
  nuova := replace(def,
    'o := private.ordine_riga_reale(oid); perform 1 from public.orders where id=oid for update;',
    'perform 1 from public.orders where id=oid for update; o := private.ordine_riga_reale(oid);');
  if nuova <> def then execute nuova; n := n + 1;
  elsif def !~ 'perform 1 from public\.orders where id=oid for update; o :=' then
    raise exception 'check71_verifica_erogazione: testo cambiato, controllare a mano';
  end if;

  -- (b) create_contract_intervention, due punti
  select pg_get_functiondef(p.oid) into def from pg_proc p join pg_namespace n2 on n2.oid = p.pronamespace
    where n2.nspname = 'public' and p.proname = 'create_contract_intervention' limit 1;
  def := coalesce(def, '');
  nuova := replace(def,
    'v_parent := private.ordine_riga_reale(p_contract_id); if v_parent.company_id is distinct from p_company_id or v_parent.workflow_kind is distinct from ''contratto'' then v_parent := null; end if; perform 1 from public.orders where id=p_contract_id and company_id=p_company_id and workflow_kind=''contratto'' for update;',
    'perform 1 from public.orders where id=p_contract_id and company_id=p_company_id and workflow_kind=''contratto'' for update; v_parent := private.ordine_riga_reale(p_contract_id); if v_parent.company_id is distinct from p_company_id or v_parent.workflow_kind is distinct from ''contratto'' then v_parent := null; end if;');
  nuova := replace(nuova,
    'v_existing := private.ordine_riga_reale(p_id); perform 1 from public.orders where id=p_id;',
    'perform 1 from public.orders where id=p_id; v_existing := private.ordine_riga_reale(p_id);');
  if nuova <> def then execute nuova; n := n + 1;
  elsif def !~ 'for update; v_parent :=' then
    raise exception 'create_contract_intervention: testo cambiato, controllare a mano';
  end if;

  -- (c) riclassifica_righe_storiche
  select pg_get_functiondef(p.oid) into def from pg_proc p join pg_namespace n2 on n2.oid = p.pronamespace
    where n2.nspname = 'public' and p.proname = 'riclassifica_righe_storiche' limit 1;
  def := coalesce(def, '');
  nuova := replace(def,
    'o := private.ordine_riga_reale(p_order_id); if o.company_id is distinct from p_company_id or o.deleted_at is not null then o := null; end if; perform 1 from public.orders where id=p_order_id and company_id=p_company_id and deleted_at is null for update;',
    'perform 1 from public.orders where id=p_order_id and company_id=p_company_id and deleted_at is null for update; o := private.ordine_riga_reale(p_order_id); if o.company_id is distinct from p_company_id or o.deleted_at is not null then o := null; end if;');
  if nuova <> def then execute nuova; n := n + 1;
  elsif def !~ 'for update; o := private\.ordine_riga_reale\(p_order_id\)' then
    raise exception 'riclassifica_righe_storiche: testo cambiato, controllare a mano';
  end if;

  raise notice 'funzioni riordinate: %', n;
end $ordine$;
