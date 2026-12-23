/**
 * La bolla aperta da un ordine d'acquisto (23/12/2026).
 *
 * L'ordine si sa già, eppure la finestra partiva vuota: si riscrivevano articolo, unità e quantità, e
 * una riga scritta un po' diversa restava «da verificare: nessun abbinamento univoco». Ora le righe
 * partono da quello che manca ancora, già legate alla loro riga d'ordine: chi registra corregge le
 * quantità guardando la bolla. Niente si riceve da qui: la merce entra con la conferma della consegna.
 */
import type { DDTRigaNuova } from "@/hooks/useDDTRicezione";
import { abbinamentiCerti, type RigaOrdine } from "./abbinaRigheOrdine";
import { quantitaResiduaDDT } from "./riepilogoConsegne";
import { rigaBollaVuota } from "./righeBolla";

const manca = (o: RigaOrdine) => quantitaResiduaDDT(Number(o.quantity), Number(o.quantity_received ?? 0));
const nome = (o: RigaOrdine) => o.description?.trim() || o.sku?.trim() || "Articolo";

/** Le righe con cui parte la bolla. Gli articoli su misura no: si spuntano posizione per posizione. */
export function righeDaOrdine(ordine: ReadonlyArray<RigaOrdine>, ordineId: string): DDTRigaNuova[] {
  return ordine
    .filter((o) => o.purchase_order_id === ordineId && !o.su_misura && manca(o) > 0)
    .map((o, i) => ({
      ...rigaBollaVuota(i + 1),
      descrizione: nome(o),
      codice_articolo: o.sku?.trim() || null,
      unita_misura: o.unit_of_measure || null,
      quantita: manca(o),
      purchase_order_item_id: o.id,
      abbinamento: "auto" as const,
    }));
}

/**
 * Correggere la quantità o il prezzo non cambia l'articolo: la riga resta quella dell'ordine.
 * Se cambiano descrizione, codice o unità vale la regola di sempre (`correggiRiga`): il legame cade.
 */
export function mantieniLegameOrdine(prima: ReadonlyArray<DDTRigaNuova>, dopo: DDTRigaNuova[]): DDTRigaNuova[] {
  if (prima.length !== dopo.length) return dopo;
  const uguale = (a: string | null | undefined, b: string | null | undefined) => (a ?? "") === (b ?? "");
  return dopo.map((r, i) => {
    const p = prima[i];
    if (!p.purchase_order_item_id || r.purchase_order_item_id) return r;
    if (!uguale(r.descrizione, p.descrizione) || !uguale(r.codice_articolo, p.codice_articolo) || !uguale(r.unita_misura, p.unita_misura)) return r;
    return { ...r, purchase_order_item_id: p.purchase_order_item_id, abbinamento: p.abbinamento ?? null };
  });
}

/** Quale riga dell'ordine consegna ogni riga della bolla: il legame che ha già, poi solo ciò che è certo. */
export function righeOrdineDellaBolla(
  righe: ReadonlyArray<DDTRigaNuova>,
  ordine: ReadonlyArray<RigaOrdine>,
  ordineId: string,
  citate: ReadonlyArray<RigaOrdine | null> = [],
): Array<RigaOrdine | null> {
  const perId = new Map(ordine.map((o) => [o.id, o]));
  const legate = righe.map((r, i) => (r.purchase_order_item_id ? perId.get(r.purchase_order_item_id) : citate[i]) ?? null);
  const certe = abbinamentiCerti(
    righe.map((r, i) => ({
      id: String(i),
      codice_articolo: r.codice_articolo ?? null,
      descrizione: r.descrizione,
      quantita: r.quantita ?? null,
      unita_misura: r.unita_misura ?? null,
      purchase_order_item_id: legate[i]?.id ?? r.purchase_order_item_id ?? null,
    })),
    ordine.filter((o) => o.purchase_order_id === ordineId && !o.su_misura && manca(o) > 0),
  );
  return legate.map((o, i) => o ?? perId.get(certe[String(i)] ?? "") ?? null);
}

export interface RigaConfrontoOrdine {
  id: string;
  articolo: string;
  unita: string | null;
  ordinato: number;
  ricevuto: number;
  inBolla: number;
  residuo: number;
  /** Quanto la bolla porta oltre l'ordine. */
  inPiu: number;
}

/** L'ordine riga per riga con questa bolla dentro. Le righe già arrivate tutte e non in bolla non servono. */
export function confrontoConOrdine(
  righe: ReadonlyArray<DDTRigaNuova>,
  legate: ReadonlyArray<RigaOrdine | null>,
  ordine: ReadonlyArray<RigaOrdine>,
  ordineId: string,
): RigaConfrontoOrdine[] {
  return ordine
    .filter((o) => o.purchase_order_id === ordineId && !o.su_misura)
    .map((o) => {
      const inBolla = quantitaResiduaDDT(righe.reduce((s, r, i) => s + (legate[i]?.id === o.id ? Number(r.quantita) || 0 : 0), 0), 0);
      const ricevuto = Number(o.quantity_received ?? 0);
      const dopo = Number(o.quantity) - ricevuto - inBolla;
      return {
        id: o.id, articolo: nome(o), unita: o.unit_of_measure, ordinato: Number(o.quantity), ricevuto, inBolla,
        residuo: quantitaResiduaDDT(dopo, 0), inPiu: quantitaResiduaDDT(-dopo, 0),
      };
    })
    .filter((r) => r.inBolla > 0 || r.residuo > 0);
}
