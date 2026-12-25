-- Un pagamento segnato per errore dallo Scadenzario si può togliere, come già si fa con gli incassi dei clienti.
--
-- Vale per le scadenze in uscita che non vengono da un costo o da una fattura: stipendi, F24, Cassa Edile e quelle
-- scritte a mano. La scadenza torna da pagare, il movimento esce dalla prima nota e resta nell'archivio delle
-- cancellazioni, la busta torna «da pagare». Il giornale si riallinea al giro successivo.
--
-- Non si tocca ciò che ha un'altra origine: costi e fatture, movimenti divisi, banca, assegni e Ri.Ba., SAL.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace function private.scadenza_pagamento_togli(p_scadenza uuid)
returns jsonb
language plpgsql security definer set search_path to ''
as $function$
declare
  s public.scadenze;
  v_movimenti uuid[];
  v_importo numeric;
  v_esito jsonb;
  v_n integer;
begin
  select * into s from public.scadenze where id = p_scadenza for update;
  if not found then raise exception 'Scadenza non trovata.' using errcode = 'P0002'; end if;
  if auth.uid() is null or public.utente_bloccato() is not false or public.utente_e_cliente_esterno() is not false
     or public.user_can_access_company(s.company_id) is not true or public.utente_sola_lettura(s.company_id) is not false
     or public.puo_gestire_scadenze(s.company_id) is not true then
    raise exception 'Non hai il permesso di togliere questo pagamento.' using errcode = '42501';
  end if;

  if s.direction <> 'uscita' then
    raise exception 'È un incasso: usa «Annulla incasso».' using errcode = '23514';
  end if;
  if s.cost_id is not null or s.fattura_ricevuta_id is not null or s.invoice_id is not null or coalesce(s.notes, '') like '%[DOC:%' then
    raise exception 'Questa scadenza viene da una fattura o da un costo: togli il pagamento da lì.' using errcode = '23514';
  end if;
  if s.status not in ('pagata', 'parziale') or s.prima_nota_entry_id is null then
    raise exception 'Su questa scadenza non c''è un pagamento da togliere.' using errcode = '23514';
  end if;

  perform 1 from public.prima_nota_entries p where p.scadenza_id = s.id and p.company_id = s.company_id order by p.id for update;
  select array_agg(p.id order by p.id), coalesce(sum(p.amount), 0) into v_movimenti, v_importo
    from public.prima_nota_entries p where p.scadenza_id = s.id and p.company_id = s.company_id;

  if exists (select 1 from public.prima_nota_entries p where p.id = any (v_movimenti) and p.gruppo_id is not null) then
    raise exception 'Il pagamento fa parte di un movimento diviso: annullalo da Prima nota.' using errcode = '23514';
  end if;
  if exists (select 1 from public.effetti_pagamento e where e.company_id = s.company_id and e.stato = 'pagato'
              and (e.scadenza_id = s.id or e.prima_nota_entry_id = any (v_movimenti))) then
    raise exception 'Il pagamento viene da un assegno, da una Ri.Ba. o da un RID già pagato: da qui non si toglie.' using errcode = '23514';
  end if;
  if exists (select 1 from public.prima_nota_entries p where p.id = any (v_movimenti) and p.bank_transaction_id is not null)
     or exists (select 1 from public.bank_transactions t where t.company_id = s.company_id and t.linked_scadenza_id = s.id)
     or exists (select 1 from public.bank_reconciliations r where r.unmatched_at is null
                 and (r.scadenza_id = s.id or r.prima_nota_id = any (v_movimenti)))
     or exists (select 1 from public.bank_payments b where b.scadenza_id = s.id and b.paid_at is not null) then
    raise exception 'Un movimento della banca è agganciato a questo pagamento: sgancialo prima dalla Tesoreria.' using errcode = '23514';
  end if;
  if exists (select 1 from public.sal_sub_pagamenti x where x.prima_nota_id = any (v_movimenti)) then
    raise exception 'Il pagamento è di un SAL: toglilo dal SAL.' using errcode = '23514';
  end if;
  if v_movimenti is null or not (s.prima_nota_entry_id = any (v_movimenti))
     or exists (select 1 from public.prima_nota_entries p where p.id = any (v_movimenti)
                 and (not coalesce(p.is_auto, false) or p.auto_source is distinct from 'scadenzario' or p.direction <> 'uscita')) then
    raise exception 'Questo pagamento non è stato registrato dallo Scadenzario: toglilo da dove è nato.' using errcode = '23514';
  end if;
  if exists (select 1 from public.prima_nota_entries p where p.reversal_of = any (v_movimenti)
              or (p.id = any (v_movimenti) and p.reversal_of is not null)) then
    raise exception 'Questo pagamento ha già uno storno in prima nota: va controllato a mano.' using errcode = '23514';
  end if;
  -- Il pagato deve venire tutto da questi movimenti: azzerarlo cancellerebbe anche il resto.
  if abs(coalesce(s.paid_amount, 0) - v_importo) > 0.005 then
    raise exception 'Il pagato della scadenza (% €) non corrisponde ai movimenti di prima nota (% €): va controllato a mano.',
      s.paid_amount, v_importo using errcode = '23514';
  end if;

  v_esito := jsonb_build_object('eliminata', true, 'scadenza_id', s.id, 'importo', v_importo, 'eliminati_ids', to_jsonb(v_movimenti));
  insert into public.prima_nota_cancellazioni (entry_id, company_id, payment_request_id, snapshot, esito, deleted_by)
    select p.id, p.company_id, p.payment_request_id, to_jsonb(p), v_esito, auth.uid()
      from public.prima_nota_entries p where p.id = any (v_movimenti);

  -- Prima la scadenza: la busta la segue e torna da pagare.
  update public.scadenze
     set paid_amount = 0, status = 'da_pagare', paid_date = null, prima_nota_entry_id = null, updated_at = now(),
         -- Stipendi e F24 nascono senza modalità: quella che c'è l'ha scritta il pagamento.
         payment_method = case when auto_source in ('stipendio_cedolino', 'f24_documento') then null else payment_method end
   where id = s.id;
  delete from public.prima_nota_entries where id = any (v_movimenti);
  get diagnostics v_n = row_count;
  if v_n <> cardinality(v_movimenti) then
    raise exception 'Il pagamento è cambiato nel frattempo: ricarica e riprova.' using errcode = 'P0001';
  end if;
  return v_esito;
end $function$;

revoke all on function private.scadenza_pagamento_togli(uuid) from public, anon;
grant execute on function private.scadenza_pagamento_togli(uuid) to authenticated;

-- Il comando dello Scadenzario. Gira coi permessi di chi lo chiede: una scadenza che non può modificare non la trova.
create or replace function public.togli_pagamento_scadenza(p_scadenza_id uuid)
returns jsonb
language plpgsql security invoker set search_path to ''
as $function$
declare v_azienda uuid;
begin
  if auth.uid() is null then raise exception 'Accedi prima di togliere un pagamento.' using errcode = '42501'; end if;
  select s.company_id into v_azienda from public.scadenze s where s.id = p_scadenza_id;
  if not found then raise exception 'Scadenza non trovata o non visibile.' using errcode = 'P0002'; end if;
  -- Lo stesso lucchetto di chi registra un pagamento: pagare e togliere vanno in fila.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_azienda::text, 2810));
  perform 1 from public.scadenze s where s.id = p_scadenza_id for update;
  if not found then raise exception 'Non hai il permesso di togliere questo pagamento.' using errcode = '42501'; end if;
  return private.scadenza_pagamento_togli(p_scadenza_id);
end $function$;

revoke all on function public.togli_pagamento_scadenza(uuid) from public, anon;
grant execute on function public.togli_pagamento_scadenza(uuid) to authenticated;

-- Chi corregge una busta già pagata legge il nome del comando che trova nello Scadenzario.
do $testo$
declare v_def text := pg_get_functiondef('private.stipendio_scadenza_allinea()'::regprocedure);
begin
  if strpos(v_def, 'Storna il pagamento nello scadenzario prima di modificare il cedolino.') > 0 then
    execute replace(v_def, 'Storna il pagamento nello scadenzario prima di modificare il cedolino.',
                    'Togli prima il pagamento dallo Scadenzario, poi correggi la busta.');
  end if;
end $testo$;

-- ── Il giornale ──────────────────────────────────────────────────────────────────────────────────────────────
-- Tolto il pagamento, la sua scrittura si storna da sola. La rettifica dei crediti F24 fatta su quella scrittura
-- restava viva e correggeva un pagamento che non c'è più: adesso la segue.

do $generatore$
declare v_def text; v_n text; v_dove text; v_prima text; v_quante int;
begin
  v_n := substring(pg_get_functiondef('public.contabilita_genera_da_documenti(uuid,integer,uuid)'::regprocedure) from 'commercial_[a-z]+_rpc_([0-9]+)');
  foreach v_dove in array case when v_n is null then array['public.contabilita_genera_da_documenti(uuid,integer,uuid)']
    else array[format('private.commercial_raw_rpc_%s(uuid,integer,uuid)', v_n), format('private.commercial_rls_rpc_%s(uuid,integer,uuid)', v_n)] end loop
    v_def := pg_get_functiondef(v_dove::regprocedure);
    if strpos(v_def, '''rettifica_f24''') > 0 then continue; end if;
    v_quante := (select count(*) from regexp_matches(v_def, '''ritenuta_subita'', ''f24''(?:, ''incasso_fattura'')?\)', 'g'));
    if v_quante <> 1 then raise exception 'Generatore: l''elenco delle origini c''è % volte in %', v_quante, v_dove; end if;
    v_def := regexp_replace(v_def, '(''ritenuta_subita'', ''f24''(?:, ''incasso_fattura'')?)\)', '\1, ''rettifica_f24'')');
    v_prima := '       WHEN ''f24'' THEN EXISTS (SELECT 1 FROM public.f24_entries f WHERE f.id = s.origine_id';
    v_quante := (length(v_def) - length(replace(v_def, v_prima, ''))) / length(v_prima);
    if v_quante <> 1 then raise exception 'Generatore: il controllo degli F24 c''è % volte in %', v_quante, v_dove; end if;
    v_def := replace(v_def, v_prima,
$riga$       -- La rettifica dei crediti vive finché vivono il pagamento dell'F24 e la sua scrittura.
       WHEN 'rettifica_f24' THEN EXISTS (SELECT 1 FROM public.contabilita_scritture b
              JOIN public.prima_nota_entries pn ON pn.id = b.origine_id AND pn.company_id = p_company AND pn.amount <> 0
              WHERE b.company_id = p_company AND b.origine = 'prima_nota' AND md5('rettifica-f24:' || b.id)::uuid = s.origine_id
              AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture z WHERE z.storno_di = b.id))
$riga$ || v_prima);
    execute v_def;
  end loop;
  -- Anche il testo da cui il controllo commerciale ricostruirebbe la funzione prende il corpo appena corretto.
  if v_n is not null and to_regclass('private.commercial_rpc_versions') is not null then
    select p.prosrc into v_def from pg_proc p where p.oid = to_regprocedure(format('private.commercial_raw_rpc_%s(uuid,integer,uuid)', v_n));
    update private.commercial_rpc_versions v
       set original_definition = left(v.original_definition, strpos(v.original_definition, 'AS $function$') + 12) || v_def || E'$function$\n'
     where v_def is not null and v.signature = 'contabilita_genera_da_documenti(uuid,integer,uuid)' and strpos(v.original_definition, 'AS $function$') > 0;
  end if;
end $generatore$;
