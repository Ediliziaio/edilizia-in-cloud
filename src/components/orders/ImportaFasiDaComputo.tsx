/**
 * «Importa le fasi» della commessa (14/11/2026).
 *
 * Il computo diventa le fasi della commessa: un capitolo, una fase; una riga, una sottofase con
 * quantità, unità e importo, pronte per i SAL. I file li legge la finestra «Importa voci»; qui
 * c'è l'altra strada, i documenti già nel gestionale: computi e preventivi in un elenco solo
 * (per il titolare sono la stessa cosa), con la ricerca. Scelto un documento, le sue voci
 * finiscono nella stessa schermata di scelta dei file, voce per voce e per capitolo.
 */
import { formatCurrency } from "@/lib/formatters";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { fasiPerIlDatabase } from "@/lib/orders/fasiDaComputo";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export interface EsitoImportFasi { aggiunte: number; saltate: number; voci: number; con_importi: boolean }

/** Scrive le fasi scelte nella commessa (RPC commessa_importa_fasi) e dice com'è andata. */
export async function importaFasiNelDatabase(orderId: string, fasi: ReturnType<typeof fasiPerIlDatabase>, origine: "computo" | "preventivo", codice: string | null, vendutoEsistente: number | null): Promise<EsitoImportFasi> {
  if (!fasi.length) throw new Error("Nessuna fase nuova da importare: quelle scelte ci sono già.");
  // I permessi senza visibilità del venduto importano solo quantità tramite la RPC.
  const nuovi = fasi.flatMap(f => f.voci).reduce((s, v) => s + Math.max(0, Math.round(v.importo * 100)), 0);
  if (vendutoEsistente !== null && nuovi > 0) {
    const verifica = await db.rpc("commessa_iva", { p_order_id: orderId });
    const valore = verifica.data?.valore_commessa;
    const contratto = Math.round(Number(valore) * 100);
    if (verifica.error || valore == null || !Number.isSafeInteger(contratto)) {
      throw new Error("Impossibile verificare il contratto. Riprova prima di importare gli importi.");
    }
    const residuo = contratto - Math.round(vendutoEsistente * 100);
    if (contratto > 0 && nuovi > residuo) {
      throw new Error(`Importazione sospesa. Le nuove voci valgono ${formatCurrency(nuovi / 100)}. Restano da ripartire ${formatCurrency(Math.max(0, residuo) / 100)}. Verifica le voci selezionate e le varianti approvate.`);
    }
  }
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
