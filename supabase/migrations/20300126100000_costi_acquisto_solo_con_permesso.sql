-- I costi d'acquisto arrivano solo a chi ha «Costi» o «Acquisti».
--
-- Alcune funzioni leggono i dati al posto di chi le chiama, e davano i prezzi pagati ai fornitori anche a chi
-- a schermo non li vede. Qui la risposta segue il permesso. Le formule restano com'erano: a chi vede i costi,
-- al servizio e ai conti interni del database arrivano le stesse righe di prima.
--
-- La regola è quella che già protegge gli importi delle commesse, `private.office_diritti_commessa_visibile`:
-- vede i costi chi ha «Costi» o «Acquisti», gli amministratori, il commercialista dell'azienda e il servizio.
--
-- 1. Il costo resta vuoto a chi non può vederlo, e tutto il resto della riga c'è:
--      previsionale_letture_uniche (fonte `items`), acquisti_materiali_da_ordinare, silvio_pricing_history.
-- 2. Le funzioni che nessuna pagina chiama restano al servizio:
--      ddt_find_purchase_order_candidates, magazzino_quadratura, get_cashflow_summary,
--      silvio_fattura_categorie_summary, oda_copertura_righe (tutte e due).
-- 3. Il rientro dei materiali, nelle aziende con regole commerciali, gira coi permessi di chi lo registra e legge
--    oda_copertura_righe: da qui chiede la copertura della sua riga a `private.copertura_oda_della_riga`.
--
-- Il permesso di leggere `order_items.purchase_price` non si tocca: magazzino_righe e magazzino_riepilogo girano
-- coi permessi di chi legge e risponderebbero 42501 a tutti.
-- Si può rilanciare: ogni passo riconosce il lavoro già fatto.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- ── 1a. Previsionale: stesse righe e stessi campi, i tre importi solo a chi vede i costi ─────────────────────
create or replace function public.previsionale_letture_uniche(p_company_id uuid, p_fonte text)
returns jsonb language plpgsql stable security invoker set search_path = ''
as $fn$
declare
  risultato jsonb;
  vede_costi boolean;
begin
  perform public.assert_company_access(p_company_id);
  case p_fonte
    when 'residui' then
      select jsonb_agg(x order by x.id) into risultato from (
        select id, residuo from public.scadenzario_rate_fornitori(p_company_id) limit 10001
      ) x;
    when 'incassiRate' then
      select jsonb_agg(x order by x.installment_id,x.data,x.importo,x.order_id,x.documento_fiscale_id) into risultato from (
        select order_id,installment_id,data,importo,documento_fiscale_id
        from public.cruscotto_rate_incassi(p_company_id) limit 10001
      ) x;
    when 'installments' then
      select jsonb_agg(x order by x.id) into risultato from (
        select id,order_id,amount,label,type,expected_date,is_paid,paid_date,invoice_id,
          documento_fiscale_id,order_code,order_deleted_at,client_name,client_company
        from public.previsionale_rate_commesse(p_company_id) limit 5001
      ) x;
    when 'items' then
      -- Prezzo, acconto e saldo di un materiale sono quello che si paga al fornitore. Chi non vede i costi
      -- riceve la riga coi tre importi vuoti, mai a zero.
      vede_costi := coalesce((private.office_diritti_commessa_visibile(p_company_id)->>'costs')::boolean, false);
      select jsonb_agg(x order by x.id) into risultato from (
        select i.id,i.name,i.order_id,case when vede_costi then i.purchase_price end as purchase_price,i.quantity,i.payment_method,
          case when vede_costi then i.deposit_amount end as deposit_amount,case when vede_costi then i.balance_amount end as balance_amount,
          i.deposit_paid,i.balance_paid,i.deposit_expected_date,i.balance_expected_date,i.is_paid,
          case when s.id is not null then jsonb_build_object('name',s.name,'vat_rate',s.vat_rate) end as supplier,
          jsonb_build_object('id',o.id,'order_code',o.order_code,'company_id',o.company_id,'deleted_at',o.deleted_at,'client_name',o.client_name,'client_company',o.client_company) as "order"
        from public.orders_visibili o join public.order_items i on i.order_id=o.id
        left join public.suppliers s on s.id=i.supplier_id
        where o.company_id=p_company_id and i.supplier_id is not null and i.stock_item_id is null
        limit 3001
      ) x;
    else raise exception 'Fonte non prevista' using errcode = '22023';
  end case;
  if jsonb_array_length(risultato) > (case p_fonte when 'items' then 3000 when 'installments' then 5000 else 10000 end) then
    return null;
  end if;
  return coalesce(risultato,'[]'::jsonb);
end
$fn$;
revoke all on function public.previsionale_letture_uniche(uuid,text) from public,anon,service_role;
grant execute on function public.previsionale_letture_uniche(uuid,text) to authenticated;

-- ── La copertura di una riga, per chi sta registrando il suo rientro ─────────────────────────────────────────
-- Il calcolo resta uno: quello della copia ufficiale. Il suo numero è diverso in ogni database e si legge dal
-- testo dell'ingresso. L'ingresso non si può chiamare da qui: nelle aziende con regole commerciali rifiuta chi
-- non arriva direttamente da un utente.
do $copertura$
declare
  numero text;
begin
  select substring(p.prosrc from 'commercial_(?:rls|raw|guard)_rpc_([0-9]+)') into numero
    from pg_catalog.pg_proc p where p.oid = 'public.oda_copertura_righe(uuid)'::regprocedure;
  execute format($f$
create or replace function private.copertura_oda_della_riga(p_riga uuid)
returns table(coperta numeric, valore_oda numeric)
language sql stable security definer set search_path = ''
as $corpo$
  -- Quanto della riga è coperto dagli ordini d'acquisto, e per che valore. Solo per chi può modificare i
  -- materiali di quella commessa: lo stesso controllo con cui comincia il rientro.
  select c.coperta, c.valore_oda
    from public.order_items i
    join public.orders o on o.id = i.order_id
    cross join lateral %s(o.id) c
   where i.id = p_riga and c.order_item_id = i.id
     and auth.uid() is not null
     and coalesce(public.has_permission_for_company(auth.uid(), 'can_edit_orders', o.company_id), false)
     and public.can_see_order(o.id, o.assigned_to, o.destination_warehouse_id)
$corpo$$f$, case when numero is null then 'public.oda_copertura_righe' else 'private.commercial_raw_rpc_' || numero end);
  revoke all on function private.copertura_oda_della_riga(uuid) from public, anon;
  grant execute on function private.copertura_oda_della_riga(uuid) to authenticated, service_role;
end
$copertura$;

-- ── 1b, 1c e 3. Le funzioni dietro il controllo commerciale: si cambia solo il pezzo indicato ────────────────
do $correzione$
declare
  passo record;
  pubblica regprocedure;
  numero text;
  copie regprocedure[];
  copia regprocedure;
  prima record;
  dopo record;
  definizione text;
  nuova text;
  corpo text;
  lettore text;
begin
  for passo in select * from (values
    ('public.acquisti_materiali_da_ordinare', '(uuid)', true, true,
$vecchio$           oi.purchase_price, oi.vat_rate, oi.phase_id, oi.unita_misura, oi.specifiche,$vecchio$,
$nuovo$           case when (select coalesce((private.office_diritti_commessa_visibile(p_company)->>'costs')::boolean, false)) then oi.purchase_price end,
           oi.vat_rate, oi.phase_id, oi.unita_misura, oi.specifiche,$nuovo$),
    ('public.silvio_pricing_history', '(uuid,text)', true, true,
$vecchio$  RETURN COALESCE(v_result, '{}'::jsonb);$vecchio$,
$nuovo$  IF NOT coalesce((private.office_diritti_commessa_visibile(p_company_id)->>'costs')::boolean, false) THEN
    v_result := v_result || jsonb_build_object('costo_medio_eur', null, 'margine_medio_eur', null, 'markup_medio_pct', null);
  END IF;
  RETURN COALESCE(v_result, '{}'::jsonb);$nuovo$),
    -- La copia ufficiale del rientro gira da proprietario e continua a leggere oda_copertura_righe: si cambia l'altra.
    ('public.materiale_rientro_magazzino', '(uuid,numeric,uuid,numeric)', false, true,
$vecchio$    from public.oda_copertura_righe(o.id) c where c.order_item_id = r.id;$vecchio$,
$nuovo$    from private.copertura_oda_della_riga(r.id) c;$nuovo$)
  ) v(api, argomenti, ufficiale, con_permessi_di_chi_chiama, vecchio, nuovo)
  loop
    pubblica := (passo.api || passo.argomenti)::regprocedure;
    select substring(p.prosrc from 'commercial_(?:rls|raw|guard)_rpc_([0-9]+)') into numero
      from pg_catalog.pg_proc p where p.oid = pubblica;
    if numero is not null then
      copie := array_remove(array[
        case when passo.ufficiale then ('private.commercial_raw_rpc_' || numero || passo.argomenti)::regprocedure end,
        case when passo.con_permessi_di_chi_chiama then ('private.commercial_rls_rpc_' || numero || passo.argomenti)::regprocedure end], null);
    elsif passo.ufficiale then
      copie := array[pubblica];
    else
      continue;
    end if;

    foreach copia in array copie loop
      select * into strict prima from pg_catalog.pg_proc where oid = copia;
      if position(passo.nuovo in prima.prosrc) > 0 then continue; end if;  -- già fatta
      if cardinality(string_to_array(prima.prosrc, passo.vecchio)) <> 2 then
        raise exception 'Versione inattesa di %: il punto da correggere non c''è una volta sola.', copia using errcode = '55000';
      end if;
      corpo := replace(prima.prosrc, passo.vecchio, passo.nuovo);
      definizione := pg_get_functiondef(copia);
      nuova := replace(definizione, prima.prosrc, corpo);
      execute nuova;
      select * into strict dopo from pg_catalog.pg_proc where oid = copia;
      if dopo.prosrc is distinct from corpo
         or row(prima.proowner, prima.proacl, prima.proconfig, prima.prosecdef, prima.proargtypes, prima.prorettype, prima.prolang, prima.provolatile)
            is distinct from row(dopo.proowner, dopo.proacl, dopo.proconfig, dopo.prosecdef, dopo.proargtypes, dopo.prorettype, dopo.prolang, dopo.provolatile)
      then raise exception 'Contratto di % alterato.', copia using errcode = '55000'; end if;

      -- Chi legge gli importi delle commesse è registrato con l'impronta del corpo: si aggiorna solo se quella di
      -- prima è quella verificata. Qui non si legge nessun importo in più.
      if to_regclass('private.commessa_importi_lettori_verificati') is not null then
        lettore := 'private.' || prima.proname;
        if exists (select 1 from private.commessa_importi_lettori_verificati v
                    where v.funzione = lettore and v.body_md5 is not null and v.body_md5 <> md5(prima.prosrc)) then
          raise exception 'Il lettore % ha altre modifiche da verificare.', lettore using errcode = '55000';
        end if;
        update private.commessa_importi_lettori_verificati v
           set body_md5 = md5(corpo), verificato_il = current_date,
               motivo = v.motivo || ' · costi_acquisto_solo_con_permesso: il costo segue «Costi» o «Acquisti», nessun importo in più.'
         where v.funzione = lettore and v.body_md5 = md5(prima.prosrc);
      end if;
    end loop;

    -- Il testo da cui il controllo commerciale ricostruirebbe la funzione prende il corpo corretto: se restasse
    -- quello vecchio, un domani la correzione sparirebbe in silenzio.
    if numero is not null and passo.ufficiale and to_regclass('private.commercial_rpc_versions') is not null then
      select p.prosrc into strict corpo from pg_catalog.pg_proc p
       where p.oid = ('private.commercial_raw_rpc_' || numero || passo.argomenti)::regprocedure;
      update private.commercial_rpc_versions v
         set original_definition = left(v.original_definition, strpos(v.original_definition, 'AS $function$') + 12)
             || corpo || E'$function$\n'
       where v.signature = replace(passo.api, 'public.', '') || passo.argomenti
         and strpos(v.original_definition, 'AS $function$') > 0 and strpos(v.original_definition, corpo) = 0;
    end if;
  end loop;
end
$correzione$;

-- ── 2. Le funzioni che nessuna pagina chiama restano al servizio ─────────────────────────────────────────────
-- Una correzione futura usa CREATE OR REPLACE, che conserva i permessi. Un DROP con una nuova CREATE li farebbe
-- ripartire dai predefiniti: in quel caso vanno tolti di nuovo.
do $chiudi$
declare
  firma text;
  ingresso regprocedure;
  argomenti text;
  numero text;
  controllo regprocedure;
  copia regprocedure;
  funzione regprocedure;
begin
  foreach firma in array array[
    'public.ddt_find_purchase_order_candidates(uuid,uuid,numeric,date)',
    'public.magazzino_quadratura(uuid)',
    'public.get_cashflow_summary(uuid,integer)',
    'public.silvio_fattura_categorie_summary(uuid)',
    'public.oda_copertura_righe()',
    'public.oda_copertura_righe(uuid)'] loop
    ingresso := firma::regprocedure;
    argomenti := substring(firma from '\(.*$');
    controllo := null; copia := null;
    select substring(p.prosrc from 'commercial_guard_rpc_([0-9]+)') into numero from pg_catalog.pg_proc p where p.oid = ingresso;
    if numero is not null then
      controllo := ('public.commercial_guard_rpc_' || numero || argomenti)::regprocedure;
      copia := ('private.commercial_raw_rpc_' || numero || argomenti)::regprocedure;
    end if;

    foreach funzione in array array_remove(array[ingresso, controllo, copia], null) loop
      execute format('revoke all on function %s from public, anon, authenticated', funzione);
    end loop;
    foreach funzione in array array_remove(array[ingresso, controllo], null) loop
      execute format('grant execute on function %s to service_role', funzione);
    end loop;

    -- Se qualcosa non torna, la migrazione si annulla da sola.
    foreach funzione in array array_remove(array[ingresso, controllo, copia], null) loop
      if has_function_privilege('anon', funzione, 'execute') or has_function_privilege('authenticated', funzione, 'execute') then
        raise exception 'Il permesso su % è ancora aperto.', funzione using errcode = '55000';
      end if;
    end loop;
    foreach funzione in array array_remove(array[ingresso, controllo], null) loop
      if not has_function_privilege('service_role', funzione, 'execute') then
        raise exception 'Il servizio non può più chiamare %.', funzione using errcode = '55000';
      end if;
    end loop;
  end loop;
end
$chiudi$;
