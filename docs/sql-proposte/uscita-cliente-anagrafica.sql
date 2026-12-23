-- Uscita merce verso un cliente: `customer_id` è l'anagrafica, dalla registrazione al DDT (23/12/2026)
-- ────────────────────────────────────────────────────────────────────────────────────────────────
-- DA APPLICARE, non ancora in produzione: quando c'è il consenso si applica con `apply_migration`
-- (nome: uscita_cliente_anagrafica), si riallinea la versione e il file si sposta in
-- supabase/migrations/20300120173000_uscita_cliente_anagrafica.sql. Si può rilanciare.
--
-- Il difetto. Desktop manda come `customer_id` l'id di `anagrafiche_native`, ma la registrazione lo
-- cercava in `profiles` (20290704400000 aveva messo `profiles` al posto di una `customers` mai
-- esistita): 42501 «Cliente non accessibile». Con l'id del profilo l'uscita passava, ma
-- `create_ddt_from_uscita` lo scrive in `documenti_fiscali.anagrafica_id`, che punta ad
-- `anagrafiche_native`: 23503 «Cliente non trovato». Nessuna strada portava da un cliente a un DDT,
-- e infatti in produzione non c'è nemmeno un'uscita di tipo «cliente».
--
-- La regola. `warehouse_uscite.customer_id` è un'anagrafica della stessa azienda. Punto.
--   1. Le due registrazioni (v2 e la vecchia) cercano il cliente in `anagrafiche_native`.
--   2. Il DDT di un'uscita «cliente» porta quell'anagrafica. Per gli altri destinatari il
--      collegamento c'è solo se l'id è davvero un'anagrafica dell'azienda: le uscite di cantiere
--      della Demo 2 (48, scritte da uno script) hanno lì il profilo, e il loro DDT falliva.
-- Nessuna riga di dati viene toccata.
--
-- In produzione i corpi veri stanno nelle due copie dietro l'involucro commerciale
-- (commercial_raw_rpc_<oid> e commercial_rls_rpc_<oid>): il numero si legge dalla funzione pubblica.
-- Si cambia solo il pezzo indicato; se non c'è esattamente una volta, ci si ferma.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

do $correzione$
declare
  passo record;
  pubblica regprocedure;
  instradamento text;
  suffisso text;
  firme regprocedure[];
  firma regprocedure;
  vecchio text;
  nuovo text;
  lettore text;
  registrato text;
begin
  for passo in
    select * from (values
      ('public.warehouse_register_uscita_v2', '(uuid,jsonb,jsonb,uuid,jsonb,text)',
       'SELECT id INTO target_customer FROM public.profiles WHERE',
       'SELECT id INTO target_customer FROM public.anagrafiche_native WHERE',
       null),
      -- Su un database ricostruito dalle migrazioni la vecchia registrazione non controlla affatto
      -- il cliente: lì non c'è niente da correggere, e il DDT rifiuta comunque un'anagrafica altrui.
      ('public.register_warehouse_uscita', '(uuid,jsonb,jsonb,jsonb,text)',
       'NOT EXISTS (SELECT 1 FROM public.profiles c',
       'NOT EXISTS (SELECT 1 FROM public.anagrafiche_native c',
       'Cliente non valido per la company'),
      ('public.create_ddt_from_uscita', '(uuid,jsonb)',
       'v_u.order_id, v_u.customer_id, v_snapshot,',
       'v_u.order_id,
    CASE WHEN v_u.destinatario_tipo = ''cliente'' THEN v_u.customer_id
         ELSE (SELECT a.id FROM public.anagrafiche_native a
                WHERE a.id = v_u.customer_id AND a.company_id = v_company_id) END,
    v_snapshot,',
       null)
    ) as v(api, argomenti, prima, dopo, controllo_facoltativo)
  loop
    pubblica := to_regprocedure(passo.api || passo.argomenti);
    if pubblica is null then raise exception 'Funzione assente: %', passo.api; end if;

    select prosrc into strict instradamento from pg_proc where oid = pubblica;
    -- Il numero è lo stesso per le tre copie (guard, raw, rls); non tutti gli involucri le nominano tutte.
    suffisso := substring(instradamento from 'commercial_(?:rls|raw|guard)_rpc_([0-9]+)');
    if suffisso is not null then
      firme := array[
        ('private.commercial_raw_rpc_' || suffisso || passo.argomenti)::regprocedure,
        ('private.commercial_rls_rpc_' || suffisso || passo.argomenti)::regprocedure];
    else
      firme := array[pubblica];
    end if;

    foreach firma in array firme loop
      select prosrc into strict vecchio from pg_proc where oid = firma;
      if position(passo.dopo in vecchio) > 0 and position(passo.prima in vecchio) = 0 then continue; end if;
      if passo.controllo_facoltativo is not null and position(passo.controllo_facoltativo in vecchio) = 0 then
        raise notice '% non controlla il cliente: niente da correggere', firma;
        continue;
      end if;
      if length(vecchio) - length(replace(vecchio, passo.prima, '')) <> length(passo.prima) then
        raise exception 'Versione inattesa di %: il punto da correggere non c''è una volta sola', firma;
      end if;
      nuovo := replace(vecchio, passo.prima, passo.dopo);
      execute replace(pg_get_functiondef(firma), vecchio, nuovo);
      if (select prosrc from pg_proc where oid = firma) is distinct from nuovo then
        raise exception 'Corpo non aggiornato per %', firma;
      end if;
      -- Chi legge gli importi delle commesse è registrato con l'impronta del corpo: si aggiorna solo
      -- se quella di prima è quella verificata. Qui non si legge nessun importo in più.
      if to_regclass('private.commessa_importi_lettori_verificati') is not null then
        select v.funzione, v.body_md5 into lettore, registrato
          from private.commessa_importi_lettori_verificati v
          join pg_proc p on p.oid = firma
          join pg_namespace n on n.oid = p.pronamespace
         where v.funzione = n.nspname || '.' || p.proname and v.body_md5 is not null;
        if found then
          if registrato <> md5(vecchio) then raise exception 'Il lettore % ha altre modifiche da verificare', lettore; end if;
          update private.commessa_importi_lettori_verificati
             set body_md5 = md5(nuovo), verificato_il = current_date,
                 motivo = motivo || ' · uscita_cliente_anagrafica: il cliente si cerca in anagrafiche_native, nessuna nuova lettura di importi.'
           where funzione = lettore;
        end if;
      end if;
    end loop;

    -- Il testo da cui il controllo commerciale ricostruirebbe la funzione prende il corpo corretto.
    if suffisso is not null and to_regclass('private.commercial_rpc_versions') is not null then
      select prosrc into strict nuovo from pg_proc where oid = firme[1];
      update private.commercial_rpc_versions v
         set original_definition = left(v.original_definition, strpos(v.original_definition, 'AS $function$') + 12)
             || nuovo || E'$function$\n'
       where v.signature = replace(passo.api, 'public.', '') || passo.argomenti
         and strpos(v.original_definition, 'AS $function$') > 0;
    end if;
  end loop;
end
$correzione$;

comment on column public.warehouse_uscite.customer_id is
  'Cliente destinatario: id di anagrafiche_native della stessa azienda (NON profiles). Finisce in documenti_fiscali.anagrafica_id del DDT.';
