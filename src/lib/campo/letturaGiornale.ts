import { supabase } from "@/integrations/supabase/client";
import { restrictedColumns } from "@/integrations/supabase/columnAccess";

// L’elenco indica il numero di foto. Le relative URL si leggono all’apertura del report.
const campi = "id,order_id,data_lavori,stato,temperatura,condizioni_meteo,lavorazioni_eseguite,materiali_utilizzati,personale_presente,note,avanzamento_percentuale,firmato_da,visibile_cliente,pm_signed_at,pm_signed_by,dl_notified_at,versioni_rapportini,source_rapportini_ids,source_ddt_ids,source_segnalazioni_ids,source_foto_ids,aggiornamento_disponibile_il,giornale_foto(id)" as const;
export function letturaGiornale() {
  const tabella = supabase.from("giornale_lavori");
  return restrictedColumns ? tabella.select(campi) : tabella.select(`${campi},latitude,longitude` as const);
}
