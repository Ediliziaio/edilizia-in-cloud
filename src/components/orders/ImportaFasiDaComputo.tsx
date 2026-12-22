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

type Traduci = (testo: string, valori?: Record<string, string | number>) => string;

export interface EsitoImportFasi {
  aggiunte: number; saltate: number; voci: number; con_importi: boolean;
  /** Righe dello stesso documento che la commessa aveva già. */
  righe_presenti?: number;
  /** Il documento aveva importi, ma chi importa non li può scrivere. */
  importi_omessi?: boolean;
}

/**
 * Scrive le fasi scelte nella commessa (RPC commessa_importa_fasi) e dice com'è andata.
 * Il limite su contratto e varianti lo controlla il database, dentro la stessa transazione:
 * oltre, non entra niente e arriva il suo messaggio.
 */
export async function importaFasiNelDatabase(orderId: string, fasi: ReturnType<typeof fasiPerIlDatabase>, origine: "computo" | "preventivo", codice: string | null, tr: Traduci): Promise<EsitoImportFasi> {
  if (!fasi.length) throw new Error(tr("Nessuna voce da importare."));
  const { data, error } = await db.rpc("commessa_importa_fasi", { p_order_id: orderId, p_fasi: fasi, p_origine: origine, p_codice: codice });
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") throw new Error(tr("L'import nelle fasi non è ancora attivo: serve un aggiornamento del database."));
    throw error;
  }
  return data as EsitoImportFasi;
}

/** Il messaggio dopo l'import, uguale da ogni fonte: se manca qualcosa è un avviso, non un «fatto». */
export function avvisaEsitoImport(r: EsitoImportFasi, tr: Traduci) {
  const presenti = r.righe_presenti ?? 0;
  if (!r.aggiunte) {
    toast.info(tr("Niente di nuovo da importare"), { description: tr("Le fasi o le righe scelte ci sono già, anche se con un altro nome.") });
    return;
  }
  const titolo = [
    tr("Fasi aggiunte: {fasi} · righe: {righe}", { fasi: r.aggiunte, righe: r.voci }),
    r.saltate ? tr("fasi già presenti: {n}", { n: r.saltate }) : null,
    presenti ? tr("righe già presenti: {n}", { n: presenti }) : null,
  ].filter(Boolean).join(" · ");
  if (r.importi_omessi ?? !r.con_importi) {
    toast.warning(tr("Importate solo le quantità, senza importi"), {
      description: `${titolo}. ${tr("Per scrivere gli importi serve il permesso «Venduto e importi»: chiedilo al titolare dell'azienda.")}`,
      duration: 12000,
    });
  } else toast.success(titolo);
}
