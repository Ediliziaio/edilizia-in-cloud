-- L'arrivo della merce di un ODA con la commessa, ma senza righe legate alle righe di commessa,
-- era invisibile a tutti (42501 «Non puoi vedere l'arrivo di questa merce», anche al titolare):
-- il controllo cercava il permesso solo attraverso purchase_order_items.order_item_id.
-- Al 07/12/2026 erano 71 ODA in 4 aziende. Ora basta anche il permesso sulla commessa dell'ODA.
do $m$
declare
  f regprocedure;
  def text;
  ancora constant text := 'where p.purchase_order_id = po.id and public.arrivo_puo_registrare(v_company, oi.order_id))) then';
  nuovo constant text := 'where p.purchase_order_id = po.id and public.arrivo_puo_registrare(v_company, oi.order_id))
         and not public.arrivo_puo_registrare(v_company, v_order)) then';
begin
  -- I corpi si trovano dall'OID di public.arrivo_elenco: in un'altra base (replay) l'OID cambia.
  foreach f in array array[
      ('private.commercial_raw_rpc_'||'public.arrivo_elenco(uuid,uuid)'::regprocedure::oid||'(uuid,uuid)')::regprocedure,
      ('private.commercial_rls_rpc_'||'public.arrivo_elenco(uuid,uuid)'::regprocedure::oid||'(uuid,uuid)')::regprocedure] loop
    def := pg_get_functiondef(f);
    if position('and not public.arrivo_puo_registrare(v_company, v_order)) then' in def) > 0 then
      continue;
    end if;
    if cardinality(string_to_array(def, ancora)) <> 2 then
      raise exception 'Ancora non trovata una sola volta in %', f;
    end if;
    execute replace(def, ancora, nuovo);
  end loop;
end
$m$;
