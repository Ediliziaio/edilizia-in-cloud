set local lock_timeout = '3s';
set local statement_timeout = '60s';

do $ordine$
declare def text; nuova text; n int := 0;
begin
  def := coalesce(pg_get_functiondef(to_regprocedure('public.check71_verifica_erogazione()')), '');
  nuova := replace(def,
    'o := private.ordine_riga_reale(oid); perform 1 from public.orders where id=oid for update;',
    'perform 1 from public.orders where id=oid for update; o := private.ordine_riga_reale(oid);');
  if nuova <> def then execute nuova; n := n + 1;
  elsif def !~ 'perform 1 from public\.orders where id=oid for update; o :=' then
    raise exception 'check71_verifica_erogazione: testo cambiato, controllare a mano';
  end if;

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