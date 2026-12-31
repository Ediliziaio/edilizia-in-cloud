/**
 * Il carico rapido con la bolla in mano registra la bolla e ne conferma la merce (31/12/2026).
 *
 * Prima caricava la merce e basta: la bolla non risultava da nessuna parte, e chi la registrava dopo in
 * Documenti in ingresso caricava la stessa merce una seconda volta. Qui la bolla nasce con le righe del carico
 * e la giacenza cresce una volta sola, con la stessa `ddt_conferma_consegna` della pagina della bolla.
 *
 * Gli identificativi (bolla, righe, conferma) li sceglie chi chiama e restano gli stessi a ogni tentativo: se la
 * rete cade a metà, riprovare prosegue da dove si era arrivati.
 */
import type { BatchScanEntry } from "@/components/warehouse/BatchBarcodeScanner";
import { documentiDb } from "@/lib/ddt/documentiPersistenti";
import { unitaDdt } from "@/lib/ddt/caricoAlSalvataggio";
import { quantitaRicevutaLegacy } from "@/lib/ddt/quantitaPerUnita";
import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
import { confrontaNumeri, giorniFra, numeroDocumento } from "../../../shared/acquisti/normalizza";

type Db = Pick<typeof documentiDb, "from" | "rpc">;

/** Il database dice che la stessa merce è già entrata per un'altra strada. */
export const merceGiaCaricata = (messaggio: string | null | undefined) => /merce già caricata/i.test(messaggio ?? "");

export interface BollaPresente {
  id: string;
  numero_ddt: string;
  data_ricezione: string;
  supplier_id: string | null;
}

const SENZA_NUMERO = /^S\/N\b/i;
/** Come si chiama una bolla che non porta il numero. */
export const numeroMancante = (data: string) => `S/N ${data.split("-").reverse().join("/")}`;

/** È la stessa bolla? Stesso anno e stesso numero; se uno dei due fornitori non si sa, anche la stessa data. */
export function stessaBolla(b: BollaPresente, p: { supplierId: string | null; numero: string; data: string }): boolean {
  if (b.data_ricezione?.slice(0, 4) !== p.data.slice(0, 4)) return false;
  if (b.supplier_id && p.supplierId && b.supplier_id !== p.supplierId) return false;
  const fornitoreCerto = !!b.supplier_id && b.supplier_id === p.supplierId;
  if (SENZA_NUMERO.test(p.numero) || SENZA_NUMERO.test(b.numero_ddt)) {
    return fornitoreCerto && b.numero_ddt.trim().toLowerCase() === p.numero.trim().toLowerCase();
  }
  const esito = confrontaNumeri(numeroDocumento(b.numero_ddt), numeroDocumento(p.numero));
  if (!fornitoreCerto) return esito === "uguale" && b.data_ricezione === p.data;
  const giorni = giorniFra(b.data_ricezione, p.data);
  return esito === "uguale" || (esito === "compatibile" && giorni != null && Math.abs(giorni) <= 10);
}

export async function cercaBollaPresente(
  p: { companyId: string; supplierId: string | null; numero: string; data: string; escludi?: string }, db: Db = documentiDb,
): Promise<BollaPresente | null> {
  const anno = p.data.slice(0, 4);
  if (!p.numero.trim() || !/^\d{4}$/.test(anno)) return null;
  const bolle = await loadCatalogPages<BollaPresente>((da, a) => {
    let q = db.from("ddt_ricezione").select("id, numero_ddt, data_ricezione, supplier_id")
      .eq("company_id", p.companyId).gte("data_ricezione", `${anno}-01-01`).lte("data_ricezione", `${anno}-12-31`);
    if (p.supplierId) q = q.or(`supplier_id.eq.${p.supplierId},supplier_id.is.null`);
    return q.order("id").range(da, a);
  });
  return bolle.find((b) => b.id !== p.escludi && stessaBolla(b, p)) ?? null;
}

export type MotivoBolla = "presente" | "permesso" | "unita" | "cambiata" | "righe" | "conferma";
export class ErroreBolla extends Error {
  constructor(readonly motivo: MotivoBolla, messaggio: string, readonly dettagli: {
    bolla?: BollaPresente; articolo?: string; unitaBolla?: string; unitaArticolo?: string;
  } = {}) { super(messaggio); this.name = "ErroreBolla"; }
}

export interface TentativoBolla {
  ddtId: string;
  operazioneId: string;
  righeId: string[];
  /** Cosa c'è scritto sulla bolla già salvata: dopo non si può cambiare da qui. */
  contenuto: string | null;
  righeSalvate: boolean;
}
export const nuovoTentativo = (): TentativoBolla => ({
  ddtId: crypto.randomUUID(), operazioneId: crypto.randomUUID(), righeId: [], contenuto: null, righeSalvate: false,
});

export interface CaricoConBolla {
  companyId: string;
  userId: string | null;
  supplierId: string | null;
  warehouseId: string;
  sectionId: string | null;
  numero: string;
  data: string;
  note: string | null;
  entries: BatchScanEntry[];
  aiLettura: Record<string, unknown> | null;
  /** «È un'altra consegna»: la stessa merce era già entrata, e chi carica dice che questa è in più. */
  altraConsegna: boolean;
}

const codice = (e: unknown) => (e as { code?: string } | null)?.code;
const testo = (e: unknown) => (e as { message?: string } | null)?.message ?? "";

/** Registra la bolla e ne carica la merce. Aggiorna `tentativo` man mano: richiamarla con lo stesso prosegue. */
export async function caricaConBolla(p: CaricoConBolla, tentativo: TentativoBolla, db: Db = documentiDb) {
  const ids = [...new Set(p.entries.map((e) => e.stockItemId!))];
  const { data: articoli, error: erroreArticoli } = await db.from("warehouse_stock")
    .select("id, unita_misura").eq("company_id", p.companyId).in("id", ids);
  if (erroreArticoli) throw erroreArticoli;
  const unita = new Map(((articoli ?? []) as { id: string; unita_misura: string | null }[]).map((a) => [a.id, a.unita_misura]));

  const righe = p.entries.map((e, i) => {
    const suArticolo = unita.get(e.stockItemId!)?.trim() || null;
    const suBolla = e.unitOfMeasure?.trim() || null;
    if (suArticolo && suBolla && unitaDdt(suArticolo) !== unitaDdt(suBolla)) {
      throw new ErroreBolla("unita", "Unità diversa fra bolla e articolo", { articolo: e.itemName ?? "", unitaBolla: suBolla, unitaArticolo: suArticolo });
    }
    return {
      company_id: p.companyId, ddt_ricezione_id: tentativo.ddtId, posizione: i + 1,
      descrizione: e.descrizioneBolla?.trim() || e.itemName || e.rawCode, codice_articolo: e.codiceBolla?.trim() || null,
      quantita: e.quantity, unita_misura: suArticolo ?? suBolla ?? "pz", prezzo_unitario: e.purchasePrice ?? null,
      origine: "manuale", stock_item_id: e.stockItemId, unitaDaScrivere: !suArticolo,
    };
  });
  const contenuto = JSON.stringify([p.supplierId, p.warehouseId, p.numero.trim(), p.data,
    righe.map((r) => [r.stock_item_id, r.quantita, r.unita_misura, r.prezzo_unitario, r.descrizione, r.codice_articolo])]);
  if (tentativo.contenuto !== null && tentativo.contenuto !== contenuto) {
    throw new ErroreBolla("cambiata", "La bolla è già salvata con altre righe");
  }

  if (tentativo.contenuto === null) {
    const presente = await cercaBollaPresente({ ...p, escludi: tentativo.ddtId }, db);
    if (presente) throw new ErroreBolla("presente", "Bolla già registrata", { bolla: presente });
    const { error } = await db.from("ddt_ricezione").insert({
      id: tentativo.ddtId, company_id: p.companyId, supplier_id: p.supplierId, destinazione: "magazzino",
      ricezione_esplicita: true, warehouse_id: p.warehouseId, numero_ddt: p.numero.trim(), data_ricezione: p.data,
      quantita_ricevuta: quantitaRicevutaLegacy(righe), stato: "atteso", note: p.note, created_by: p.userId, ai_lettura: p.aiLettura,
    });
    if (error) {
      if (codice(error) === "42501") throw new ErroreBolla("permesso", testo(error));
      if (codice(error) !== "23505") throw error;
      // La nostra, salvata da un tentativo di cui non era arrivata la risposta, oppure quella di qualcun altro.
      const { data: nostra } = await db.from("ddt_ricezione").select("id").eq("id", tentativo.ddtId).maybeSingle();
      if (!nostra) throw new ErroreBolla("presente", testo(error));
    }
    tentativo.contenuto = contenuto;
    tentativo.righeId = righe.map(() => crypto.randomUUID());
  }
  if (!tentativo.righeSalvate) {
    const { error } = await db.from("ddt_righe").insert(
      righe.map(({ stock_item_id: _articolo, unitaDaScrivere: _unita, ...r }, i) => ({ id: tentativo.righeId[i], ...r })),
    );
    if (error) {
      const { data: salvate } = await db.from("ddt_righe").select("id").in("id", tentativo.righeId);
      if ((salvate ?? []).length !== righe.length) throw new ErroreBolla("righe", testo(error));
    }
    tentativo.righeSalvate = true;
  }

  const { error } = await db.rpc("ddt_conferma_consegna", {
    p_id: tentativo.operazioneId, p_ddt: tentativo.ddtId,
    p_righe: p.entries.map((e, i) => ({
      riga_id: tentativo.righeId[i], quantita: e.quantity, residuo_atteso: e.quantity, destinazione: "magazzino",
      warehouse_id: p.warehouseId, tipo: "ingresso", crea_articolo: false, stock_item_id: e.stockItemId,
      conferma_unita: righe[i].unitaDaScrivere, accetta_eccedenza: false,
      ...(e.trackingMode === "serialized" ? { serial_numbers: e.serialNumbers } : {}),
      ...(p.altraConsegna ? { arrivo_distinto: true } : {}),
    })),
  });
  if (error) throw new ErroreBolla("conferma", testo(error));

  // L'ubicazione non sta sulla bolla: si scrive dopo, e se non riesce la merce è comunque entrata.
  let sezioneSalvata = true;
  if (p.sectionId) {
    const esiti = await Promise.all([
      db.from("warehouse_stock").update({ section_id: p.sectionId }).eq("company_id", p.companyId).in("id", ids),
      db.from("stock_units").update({ section_id: p.sectionId }).eq("company_id", p.companyId).eq("purchase_ddt_ricezione_id", tentativo.ddtId),
    ]);
    sezioneSalvata = esiti.every((r) => !r.error);
  }
  return { ddtId: tentativo.ddtId, matricole: p.entries.reduce((n, e) => n + (e.trackingMode === "serialized" ? e.serialNumbers.length : 0), 0), sezioneSalvata };
}
