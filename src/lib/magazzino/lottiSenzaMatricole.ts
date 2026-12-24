import type { BatchScanEntry } from "@/components/warehouse/BatchBarcodeScanner";
import { supabase } from "@/integrations/supabase/client";

/**
 * Lotto e scadenza della merce senza matricole (colle, resine, sacchi).
 *
 * Fino al 24/12/2026 l'arrivo senza ordine scriveva `stock_lotti` solo quando c'erano matricole da
 * raggruppare: per il resto della merce il codice e la scadenza scritti a mano si perdevano in silenzio.
 * Gli arrivi con matricole restano a `CaricoRapidoSheet`: un lotto solo, legato alle matricole.
 */

type RigaCarico = Pick<BatchScanEntry, "stockItemId" | "itemName" | "quantity" | "trackingMode" | "unitOfMeasure">;

export const arrivoSenzaMatricole = (righe: readonly Pick<RigaCarico, "trackingMode">[]) =>
  righe.length > 0 && righe.every((riga) => riga.trackingMode !== "serialized");

/** `stock_lotti` non ha righe senza codice: una scadenza da sola non ha dove andare, e va detto prima. */
export const scadenzaSenzaLotto = (righe: readonly Pick<RigaCarico, "trackingMode">[], codice: string, scadenza: string) =>
  arrivoSenzaMatricole(righe) && !!scadenza && !codice.trim();

export interface DatiLottoCarico {
  companyId: string;
  warehouseId: string;
  codice: string;
  scadenza: string;
  supplierId: string | null;
  fornitore: string | null;
  posizione: string | null;
  note: string;
}

/**
 * Un lotto per articolo, con la quantità arrivata nella sua unità: sacchi e litri non si sommano.
 * I lotti entrano tutti insieme o nessuno. Lancia se non si salvano: il carico a quel punto è già
 * registrato, quindi chi chiama avvisa e non lo annulla.
 */
export async function salvaLottiSenzaMatricole(righe: readonly RigaCarico[], dati: DatiLottoCarico): Promise<void> {
  const codice = dati.codice.trim();
  if (!codice || !arrivoSenzaMatricole(righe)) return;

  const articoli = new Map<string, { nome: string; quantita: number; unita: string | null }>();
  for (const riga of righe) {
    if (!riga.stockItemId) continue;
    const gia = articoli.get(riga.stockItemId);
    articoli.set(riga.stockItemId, {
      nome: gia?.nome || riga.itemName || codice,
      quantita: (gia?.quantita ?? 0) + riga.quantity,
      unita: gia?.unita || riga.unitOfMeasure || null,
    });
  }

  // Le righe scansionate o lette dalla bolla non portano l'unità: si legge dalla scheda, non si suppone «pz».
  const senzaUnita = [...articoli].filter(([, articolo]) => !articolo.unita).map(([id]) => id);
  if (senzaUnita.length > 0) {
    const { data, error } = await supabase
      .from("warehouse_stock")
      .select("id, unita_misura")
      .eq("company_id", dati.companyId)
      .in("id", senzaUnita);
    if (error) throw error;
    for (const scheda of data ?? []) articoli.get(scheda.id)!.unita = scheda.unita_misura;
  }

  const { error } = await supabase.from("stock_lotti").insert(
    [...articoli].map(([stockItemId, articolo]) => ({
      company_id: dati.companyId,
      codice_lotto: codice,
      articolo: articolo.nome,
      descrizione: articolo.nome,
      stock_item_id: stockItemId,
      supplier_id: dati.supplierId,
      fornitore: dati.fornitore,
      warehouse_id: dati.warehouseId,
      quantita: articolo.quantita,
      unita_misura: articolo.unita || "pz",
      data_scadenza: dati.scadenza || null,
      posizione: dati.posizione,
      note: dati.note,
    })),
  );
  if (error) throw error;
}
