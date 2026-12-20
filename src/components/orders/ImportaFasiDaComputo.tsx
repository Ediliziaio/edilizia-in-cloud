/**
 * «Importa le fasi» della commessa (14/11/2026).
 *
 * Il computo diventa le fasi della commessa: un capitolo, una fase; una riga, una sottofase con
 * quantità, unità e importo, pronte per i SAL. I file li legge la finestra «Importa voci»; qui
 * c'è l'altra strada, i documenti già nel gestionale: computi e preventivi in un elenco solo
 * (per il titolare sono la stessa cosa), con la ricerca. Scelto un documento, le sue voci
 * finiscono nella stessa schermata di scelta dei file, voce per voce e per capitolo.
 */
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { fasiPerIlDatabase } from "@/lib/orders/fasiDaComputo";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export interface EsitoImportFasi { aggiunte: number; saltate: number; voci: number; con_importi: boolean }

/** Scrive le fasi scelte nella commessa (RPC commessa_importa_fasi) e dice com'è andata. */
export async function importaFasiNelDatabase(orderId: string, fasi: ReturnType<typeof fasiPerIlDatabase>, origine: "computo" | "preventivo", codice: string | null): Promise<EsitoImportFasi> {
  if (!fasi.length) throw new Error("Nessuna fase nuova da importare: quelle scelte ci sono già.");
  const { data, error } = await db.rpc("commessa_importa_fasi", { p_order_id: orderId, p_fasi: fasi, p_origine: origine, p_codice: codice });
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") throw new Error("L'import nelle fasi non è ancora attivo: serve un aggiornamento del database.");
    throw error;
  }
  return data as EsitoImportFasi;
}

/** Il messaggio dopo l'import, uguale da ogni fonte. */
export function avvisaEsitoImport(r: EsitoImportFasi) {
  const parti = [`${r.aggiunte} ${r.aggiunte === 1 ? "fase aggiunta" : "fasi aggiunte"} con ${r.voci} ${r.voci === 1 ? "riga" : "righe"}`];
  if (r.saltate) parti.push(`${r.saltate} già presenti, saltate`);
  toast.success(parti.join(" · "), {
    description: r.con_importi ? undefined : "Gli importi non sono stati scritti: servono «Venduto e importi». Chiedi al titolare dell'azienda di darti l'accesso.",
  });
}
