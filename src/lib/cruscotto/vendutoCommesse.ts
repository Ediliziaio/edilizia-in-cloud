/**
 * Il venduto dei cruscotti (23/12/2026): la stessa formula della pagina Commesse.
 *
 * Prima il Cruscotto sommava `total_amount` (senza IVA) accanto all'incassato (con l'IVA) e, per i
 * dodici mesi, usava un'altra formula ancora nel database. Ne uscivano tre «venduto» diversi per le
 * stesse commesse, fra il 9 e il 18% sotto a quello di Commesse. Qui c'è una lettura sola:
 * contratto più varianti approvate, IVA inclusa (`getGrossOrderAmount`), per data di creazione,
 * senza cestino, commesse interne, commesse generali e unità ancora in vendita.
 */
import { supabase } from "@/integrations/supabase/client";
import { leggiMovimentiUnita, unitaInVendita, type StatoVenditaUnita } from "@/hooks/useCommesseGenerali";
import { caricaImportiFinanziari, type ImportiFinanziari } from "@/lib/orders/importiFinanziari";
import { readAllOrderRows } from "@/lib/orders/listScope";
import { orderCreatedMonth } from "@/lib/orders/monthlyChart";
import { contrattoPattuito, getGrossOrderAmount, type OrderWithDetails } from "@/lib/orderUtils";

export type CommessaVenduta = Pick<OrderWithDetails, "id" | "created_at" | "total_amount" | "vat_rate" | "vat_breakdown" | "variazioni">
  & Omit<ImportiFinanziari, "order_type">
  & { order_type?: string | null; workflow_kind: string | null; commessa_generale_id: string | null };

export interface RigaVenduto {
  id: string;
  creataIl: string;
  /** Contratto più varianti approvate, IVA inclusa. */
  lordo: number;
  /** Lo stesso senza IVA; `null` se non è noto (a misura: si conoscono solo i totali delle fatture). */
  netto?: number | null;
}

/** Totale, imponibile e IVA di un insieme di commesse. Se di una manca l'imponibile, imponibile e IVA non si dicono. */
export function scomponiVenduto(righe: readonly RigaVenduto[]) {
  let totale = 0, netto = 0, senzaImponibile = 0;
  for (const r of righe) {
    totale += Math.round(r.lordo * 100);
    if (r.netto == null) senzaImponibile += 1;
    else netto += Math.round(r.netto * 100);
  }
  return {
    totale: totale / 100,
    imponibile: senzaImponibile ? null : netto / 100,
    iva: senzaImponibile ? null : (totale - netto) / 100,
    senzaImponibile,
  };
}

/** Le commesse che contano come vendute, una riga l'una. */
export function righeVenduto(commesse: readonly CommessaVenduta[], statoVendita?: ReadonlyMap<string, StatoVenditaUnita>): RigaVenduto[] {
  return commesse
    .filter((c) => c.workflow_kind !== "generale" && !unitaInVendita(statoVendita?.get(c.id)))
    .map((c) => {
      const lordo = getGrossOrderAmount(c as Parameters<typeof getGrossOrderAmount>[0]);
      const aMisura = c.order_type === "appaltatore_lavoro" && c.valorizzazione === "a_misura";
      const netto = lordo === 0 ? 0 : aMisura || c.total_amount == null ? null : contrattoPattuito(c as Parameters<typeof contrattoPattuito>[0]);
      return { id: c.id, creataIl: c.created_at, lordo, netto };
    });
}

/** Venduto fra due istanti, estremi compresi. */
export function vendutoFra(righe: readonly RigaVenduto[], da: Date, a: Date): { importo: number; quante: number; ids: string[]; righe: RigaVenduto[] } {
  const dal = da.getTime();
  const al = a.getTime();
  const dentro = righe.filter((r) => {
    const quando = new Date(r.creataIl).getTime();
    return quando >= dal && quando <= al;
  });
  return { importo: dentro.reduce((s, r) => s + r.lordo, 0), quante: dentro.length, ids: dentro.map((r) => r.id), righe: dentro };
}

/** Venduto per mese («2026-12» → importo). Una commessa con data futura non è ancora venduta. */
export function vendutoPerMese(righe: readonly RigaVenduto[], fino: Date): Map<string, number> {
  const mesi = new Map<string, number>();
  for (const r of righe) {
    const mese = orderCreatedMonth(r.creataIl);
    if (!mese || new Date(r.creataIl).getTime() > fino.getTime()) continue;
    mesi.set(mese, (mesi.get(mese) ?? 0) + r.lordo);
  }
  return mesi;
}

type Variante = { order_id: string; status: string | null; impatto_economico: number | string | null };

/** Le varianti lette a parte, rimesse sulla loro commessa. */
export function conVarianti(commesse: readonly Omit<CommessaVenduta, "variazioni">[], varianti: readonly Variante[]): CommessaVenduta[] {
  const perCommessa = new Map<string, Variante[]>();
  for (const v of varianti) perCommessa.set(v.order_id, [...(perCommessa.get(v.order_id) ?? []), v]);
  return commesse.map((c) => ({ ...c, variazioni: (perCommessa.get(c.id) ?? []) as CommessaVenduta["variazioni"] }));
}

/** Le commesse create da `dal` in poi, con l'importo già calcolato. A pagine: nessun taglio a mille righe. */
export async function leggiVendutoCommesse(companyId: string, dal: Date): Promise<RigaVenduto[]> {
  const inizio = dal.toISOString();
  // Due letture leggere insieme: le varianti attaccate a ogni commessa costavano una richiesta ogni cinquanta.
  const [commesse, varianti] = await Promise.all([
    readAllOrderRows<Omit<CommessaVenduta, "variazioni">>((from, to) => supabase.from("orders")
      .select("id, created_at, total_amount, vat_rate, vat_breakdown, order_type, valorizzazione, workflow_kind, commessa_generale_id")
      .eq("company_id", companyId).is("deleted_at", null).neq("order_type", "interna").gte("created_at", inizio)
      .order("id").range(from, to) as unknown as PromiseLike<{ data: Omit<CommessaVenduta, "variazioni">[] | null; error: unknown }>),
    readAllOrderRows<Variante>((from, to) => supabase.from("ordini_variazione")
      .select("order_id, status, impatto_economico, orders!inner(created_at, deleted_at)")
      .eq("company_id", companyId).eq("status", "approvato").is("orders.deleted_at", null).gte("orders.created_at", inizio)
      .order("id").range(from, to) as unknown as PromiseLike<{ data: Variante[] | null; error: unknown }>),
  ]);
  const righe = conVarianti(commesse, varianti);
  // A misura vale il fatturato, che calcola il database: si chiede solo per quelle.
  const aMisura = righe.filter((r) => r.order_type === "appaltatore_lavoro" && r.valorizzazione === "a_misura");
  const [conCrediti, unita] = await Promise.all([
    aMisura.length ? caricaImportiFinanziari(companyId, aMisura.map(({ id }) => ({ id }))) : [],
    righe.some((r) => r.commessa_generale_id) ? leggiMovimentiUnita(companyId) : undefined,
  ]);
  const crediti = new Map(conCrediti.map((c) => [c.id, c.crediti_misura]));
  return righeVenduto(
    righe.map((r) => (crediti.has(r.id) ? { ...r, crediti_misura: crediti.get(r.id) } : r)),
    unita?.statoVendita,
  );
}
