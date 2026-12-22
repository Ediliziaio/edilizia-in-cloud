-- Una fattura ricevuta che entra da un XML diventa un costo da sola (22/12/2026).
--
-- Prima l'importazione salvava la riga e si fermava: finché qualcuno non premeva «Contabilizza»,
-- la fattura non era un costo, e segnarla pagata non bastava (il saldo conta i pagamenti del
-- costo). 872 fatture di un'impresa risultavano «Da pagare» dopo essere state segnate pagate.
--
-- 1. contabilizza_fattura_ricevuta: due fatture dello stesso fornitore con lo stesso numero in anni
--    diversi, senza scadenza nell'XML, davano lo stesso nome allo stesso costo e la seconda falliva
--    (company_costs_unique_name_date). Se il nome è già preso, ci va anche la data.
-- 2. fattura_xml_diventa_costo(fattura): la chiama l'importazione. Non crea doppioni: se per quel
--    fornitore c'è già un costo senza fattura che può essere lo stesso, si ferma e lo dice.
--
-- Vale per le fatture che entrano da adesso: quelle già in archivio non si toccano.

do $nome$
declare
  v_f     regprocedure;
  v_prima text := $q$'Fattura ' || coalesce(f.numero_fattura, 's/n') || ' - ' || coalesce(f.cedente_ragione_sociale, 'Fornitore'),$q$;
  v_dopo  text := $q$'Fattura ' || coalesce(f.numero_fattura, 's/n')
        || case when exists (select 1 from public.company_costs omonimo
                              where omonimo.company_id = f.company_id
                                and omonimo.name = 'Fattura ' || coalesce(f.numero_fattura, 's/n') || ' - ' || coalesce(f.cedente_ragione_sociale, 'Fornitore'))
                then ' del ' || to_char(f.data_fattura, 'DD/MM/YYYY') else '' end
        || ' - ' || coalesce(f.cedente_ragione_sociale, 'Fornitore'),$q$;
begin
  for v_f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'private')
       and position('Generato contabilizzando la fattura ricevuta' in p.prosrc) > 0
       and position(v_prima in p.prosrc) > 0
  loop
    execute replace(pg_get_functiondef(v_f), v_prima, v_dopo);
  end loop;
end $nome$;

-- La copia privata usa l'OID locale della funzione pubblica.
do $install$
declare
  v_oid constant text := 'public.contabilizza_fattura_ricevuta(uuid)'::regprocedure::oid::text;
begin
  execute replace($ddl$
create or replace function public.fattura_xml_diventa_costo(p_fattura uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  f            record;
  v_imponibile numeric;
  v_nome       text;
  v_esito      jsonb;
  v_costo      uuid;
  v_motivo     constant text := 'fattura caricata da XML';
begin
  select * into f from public.fatture_ricevute where id = p_fattura for update;
  if not found then return jsonb_build_object('esito', 'saltata', 'motivo', 'fattura non trovata'); end if;
  if f.company_cost_id is not null or f.stato in ('contabilizzata', 'rifiutata') then
    return jsonb_build_object('esito', 'saltata', 'motivo', 'già registrata o rifiutata');
  end if;

  -- Documenti con una strada loro: la nota di credito riduce il debito della fattura che storna,
  -- l'autofattura integra l'IVA, il subappalto passa dal contratto e dal SAL.
  if public.e_nota_credito_ricevuta(f.tipo_documento) or public.e_autofattura_ricevuta(f.tipo_documento)
     or f.contratto_subappalto_id is not null or f.sal_subappaltatore_id is not null then
    return jsonb_build_object('esito', 'a_mano', 'motivo', 'documento con una strada sua');
  end if;
  v_imponibile := coalesce(f.imponibile_totale, f.totale_documento - f.iva_totale);
  if coalesce(v_imponibile, 0) <= 0 or coalesce(f.note, '') like 'Dati incompleti%' then
    return jsonb_build_object('esito', 'a_mano', 'motivo', 'importi mancanti o dati incompleti');
  end if;
  -- Una persona l'aveva disfatta: non si rifà da sola.
  if exists (select 1 from public.acquisti_collegamenti x
              where x.company_id = f.company_id and x.da_tipo = 'fattura_ricevuta' and x.da_id = f.id
                and x.regola = 'registrazione_automatica' and x.stato in ('annullato', 'rifiutato')) then
    return jsonb_build_object('esito', 'a_mano', 'motivo', 'registrazione disfatta da una persona');
  end if;

  -- Il costo c'è già, scritto a mano o nato dall'arrivo della merce: crearne un altro lo conterebbe
  -- due volte. Se la fattura ha il suo ordine, ci pensa contabilizza ad aggiornare quel costo.
  if f.purchase_order_id is null then
    v_nome := left(regexp_replace(lower(coalesce(f.cedente_ragione_sociale, '')), '[^a-z0-9]', '', 'g'), 6);
    select c.id into v_costo
      from public.company_costs c
     where c.company_id = f.company_id and c.annullato_il is null
       and (c.supplier_id = f.fornitore_id
            or (c.supplier_id is null and length(v_nome) = 6
                and left(regexp_replace(lower(coalesce(c.name, '')), '[^a-z0-9]', '', 'g'), 6) = v_nome))
       and (c.purchase_order_id is not null or c.amount in (v_imponibile, f.totale_documento))
       and (coalesce(c.recurrence, 'once') <> 'once'
            or abs(coalesce(c.documento_data, nullif(c.due_date, date '9999-12-31'), c.created_at::date) - f.data_fattura) <= 120)
       and not exists (select 1 from public.fatture_ricevute x where x.company_cost_id = c.id)
     limit 1;
    if v_costo is not null then
      return jsonb_build_object('esito', 'a_mano', 'motivo', 'c''è già un costo di questo fornitore senza fattura',
                                'costo_esistente', v_costo);
    end if;
  end if;

  -- La copia interna: l'involucro pubblico rifiuta chi non è una persona nelle aziende con regole
  -- commerciali proprie, e qui chiama il servizio.
  v_esito := private.commercial_raw_rpc_LOCALOID(f.id);
  v_costo := (v_esito ->> 'company_cost_id')::uuid;
  if v_costo is null then return jsonb_build_object('esito', 'saltata', 'motivo', 'nessun costo restituito'); end if;

  update public.company_costs
     set registrata_dal_sistema = registrata_dal_sistema or (v_esito ->> 'esito') = 'costo_creato',
         registrazione_motivo = v_motivo, updated_at = now()
   where id = v_costo and company_id = f.company_id;

  -- La stessa traccia della registrazione automatica: «Disfa registrazione» la ritrova.
  insert into public.acquisti_collegamenti (company_id, da_tipo, da_id, a_tipo, a_id, regola, versione_regola,
                                            esito, prove, stato, autore_tipo, autore_processo, importo, chiave)
  values (f.company_id, 'fattura_ricevuta', f.id, 'costo', v_costo, 'registrazione_automatica', 1, 'automatico',
          jsonb_build_array(jsonb_build_object('campo', 'motivo', 'ruolo', 'conferma', 'esito', 'uguale', 'testo', v_motivo)),
          'collegato', 'processo', 'fattura_xml_diventa_costo', v_imponibile,
          f.company_id || '|fattura_ricevuta:' || f.id || '|costo:' || v_costo || '|registrazione_automatica')
  on conflict (company_id, chiave) do nothing;

  return jsonb_build_object('esito', 'registrata', 'company_cost_id', v_costo, 'contabilizza', v_esito ->> 'esito');
end $function$;
$ddl$, 'LOCALOID', v_oid);
end $install$;

-- Il numero nel nome della copia interna è l'OID di questa installazione: in un database ricostruito
-- da zero è un altro. La si ritrova dal corpo, come sopra per il nome del costo.
do $interna$
declare
  v_interne regprocedure[];
  v_corpo   text := pg_get_functiondef('public.fattura_xml_diventa_costo(uuid)'::regprocedure);
begin
  select array_agg(p.oid::regprocedure) into v_interne
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private')
     and p.prosecdef -- la copia commercial_rls_rpc ha lo stesso corpo ma gira coi diritti dell'utente
     and pg_get_function_identity_arguments(p.oid) ~ '^(\w+ )?uuid$'
     and position('Generato contabilizzando la fattura ricevuta' in p.prosrc) > 0;
  if cardinality(v_interne) is distinct from 1 then
    raise exception 'Attesa una sola registrazione interna della fattura ricevuta, trovate: %', v_interne;
  end if;
  execute replace(v_corpo, 'private.commercial_raw_rpc_578032(',
    (select format('%I.%I(', n.nspname, p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where p.oid = v_interne[1]));
end $interna$;

revoke all on function public.fattura_xml_diventa_costo(uuid) from public, anon, authenticated;
grant execute on function public.fattura_xml_diventa_costo(uuid) to service_role;
comment on function public.fattura_xml_diventa_costo(uuid) is
  'Chiamata dall''importazione XML (salvaFatturaRicevuta): la fattura nuova diventa un costo, senza doppioni. Solo service role.';
