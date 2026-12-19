-- Ritirare il link di firma di un rendiconto o di un contratto di subappalto.
--
-- «Manda da firmare» (rendiconti d'appalto) chiama appalto_sal_firma_annulla
-- PRIMA di spedire, per non lasciare due link validi: dall'08/12/2026, provato
-- come utente di Demo 2 in transazione annullata, rispondeva
-- «permission denied for table signature_requests», quindi l'invio si fermava
-- sempre con «Non riesco a ritirare il link precedente». Anche «Ritira link»
-- falliva. Stessa forma per subappalto_firma_annulla.
--
-- Perché: il confine commerciale (20290801124900) instrada le chiamate verso
-- private.commercial_rls_rpc_N, che gira coi diritti di chi chiama. Gli id dei
-- rendiconti e dei contratti non sono fra le entità che
-- commercial_rpc_restricted riconosce, e allora la risposta è «ristretto» per
-- chiunque non amministri TUTTE le aziende configurate: cioè per tutti. Quella
-- variante aggiorna signature_requests, dove authenticated non ha UPDATE (le
-- richieste di firma le scrivono solo le edge function).
--
-- Correzione: la variante coi diritti di chi chiama fa i suoi controlli come
-- prima (la lettura del rendiconto/contratto passa dalle regole sulle righe),
-- poi delega la scrittura alla variante definer, che rifà da sé tutti i
-- controlli di permesso. Il GRANT a authenticated è solo su quelle due: lo
-- schema private non è esposto da PostgREST.
--
-- Lo stesso difetto riguarda molte altre commercial_rls_rpc_* (censimento
-- dell'08/12): qui si correggono solo le due della firma.

-- I nomi portano il numero interno (oid) della funzione pubblica, diverso da
-- un database all'altro (in produzione 1152326 e 1050632): si cerca dal nome.
do $migr$
declare
  v_oid oid;
begin
  v_oid := to_regprocedure('public.appalto_sal_firma_annulla(uuid)');
  if v_oid is not null
     and to_regprocedure(format('private.commercial_raw_rpc_%s(uuid)', v_oid)) is not null
     and to_regprocedure(format('private.commercial_rls_rpc_%s(uuid)', v_oid)) is not null then
    execute format($f$
      create or replace function private.commercial_rls_rpc_%1$s(p_id uuid)
      returns void
      language plpgsql
      set search_path = ''
      as $b$
      declare c uuid;
      begin
        select company_id into c from public.appalto_sal where id = p_id;
        if c is null or auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or public.utente_sola_lettura(c)
           or public.has_permission_for_company(auth.uid(), 'can_edit_orders', c) is not true
           or public.has_permission_for_company(auth.uid(), 'can_view_order_amounts', c) is not true then
          raise exception 'Non hai il permesso' using errcode = '42501';
        end if;
        -- signature_requests non è scrivibile da authenticated: la scrittura passa
        -- dalla variante definer, che rifà i controlli qui sopra.
        perform private.commercial_raw_rpc_%1$s(p_id);
      end $b$
    $f$, v_oid);
    execute format('grant execute on function private.commercial_raw_rpc_%s(uuid) to authenticated', v_oid);
  else
    raise notice 'appalto_sal_firma_annulla: nessuna variante commerciale, salto';
  end if;

  v_oid := to_regprocedure('public.subappalto_firma_annulla(uuid,uuid)');
  if v_oid is not null
     and to_regprocedure(format('private.commercial_raw_rpc_%s(uuid,uuid)', v_oid)) is not null
     and to_regprocedure(format('private.commercial_rls_rpc_%s(uuid,uuid)', v_oid)) is not null then
    execute format($f$
      create or replace function private.commercial_rls_rpc_%1$s(p_company uuid, p_contratto uuid)
      returns jsonb
      language plpgsql
      set search_path = ''
      as $b$
      begin
        perform public.subappalto_lavori_autorizza(p_company);
        if not exists(select 1 from public.contratti_subappalto where id = p_contratto and company_id = p_company) then
          raise exception 'Contratto non disponibile' using errcode = '42501';
        end if;
        return private.commercial_raw_rpc_%1$s(p_company, p_contratto);
      end $b$
    $f$, v_oid);
    execute format('grant execute on function private.commercial_raw_rpc_%s(uuid,uuid) to authenticated', v_oid);
  else
    raise notice 'subappalto_firma_annulla: nessuna variante commerciale, salto';
  end if;
end
$migr$;
