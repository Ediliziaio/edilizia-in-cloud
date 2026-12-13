-- Rapportino: il prezzo delle ore degli operai dal listino del committente, anche senza la voce delle ore
-- scelta sulla commessa (10/12/2026).
--
-- Il difetto: `prezzo_ore_commessa` cercava il prezzo delle ore solo con `orders.tariffa_manodopera_id`.
-- Sulle commesse Techbau (Impresa Vulcano) quella voce non è mai stata scelta, e il listino del
-- committente le ore le ha: 32 €/h. Risultato: nel rapportino gli operai restavano senza ricavo (il
-- trigger `fn_rapportino_costo_manodopera`) e il riepilogo economico del rapportino
-- (`office_rapportino_economia_raw`) li dava senza prezzo. Le voci predefinite del rendiconto e il suo
-- salvataggio lo facevano già (20290901330000, 20290901340000): qui la stessa regola, con la stessa
-- funzione, `private.voce_ore_committente` — la voce delle ore del contratto, se le righe di
-- manodopera ne usano una sola.
-- I rapportini già salvati prendono il prezzo al salvataggio successivo.

CREATE OR REPLACE FUNCTION private.prezzo_ore_commessa(p_order uuid, p_data date, p_ore numeric)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.prezzo_ore_voce(p_order,
           coalesce(o.tariffa_manodopera_id, private.voce_ore_committente(p_order, p_data)), p_data, p_ore)
    from public.orders o where o.id = p_order and o.deleted_at is null
$function$;
REVOKE ALL ON FUNCTION private.prezzo_ore_commessa(uuid, date, numeric) FROM PUBLIC, anon;
