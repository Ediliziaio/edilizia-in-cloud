import { supabase } from "@/integrations/supabase/client";
import { withClientTimeout } from "@/lib/query-timeout";
import { SyncDeferredError, SyncPermanentError, syncQueue, type CampoSyncResult } from "./sync-queue";

/**
 * Una riga del reso: un articolo di magazzino, una merce arrivata dal fornitore direttamente in cantiere (`chiave`),
 * oppure, senza né l'uno né l'altra, qualcosa che nessuno aveva registrato e che l'operaio descrive.
 */
export interface RigaReso { stock_item_id: string | null; chiave?: string; name: string; unita: string | null; quantita: number }
export const idRigaReso = (r: Pick<RigaReso, "stock_item_id" | "chiave" | "name" | "unita">) => r.stock_item_id ?? r.chiave ?? chiaveLibera(r.name, r.unita ?? "pz");

const semplice = (nome: string) => nome.trim().replace(/\s+/g, " ").toLowerCase();
export const stessoMateriale = (a: string, b: string) => semplice(a) === semplice(b);

const LIBERO = "altro:";
/** Il materiale scritto a mano sta nelle scelte come gli altri: nome e unità sono la sua chiave. */
export const chiaveLibera = (nome: string, unita: string) => LIBERO + JSON.stringify([nome.trim().replace(/\s+/g, " "), unita.trim()]);
export function leggiChiaveLibera(chiave: string): { nome: string; unita: string } | null {
  if (!chiave.startsWith(LIBERO)) return null;
  try {
    const [nome, unita] = JSON.parse(chiave.slice(LIBERO.length)) as unknown[];
    return typeof nome === "string" && typeof unita === "string" ? { nome, unita } : null;
  } catch { return null; }
}

/** Il materiale avanzato che torna in magazzino. Un tipo di invio suo: una scheda vecchia non lo scambia per un prelievo. */
export interface ResoInCoda {
  company_id: string;
  user_id: string;
  order_id: string;
  nomeCantiere: string;
  note: string;
  righe: RigaReso[];
}

export interface MaterialeDaRiportare {
  chiave: string;
  /** Da dove viene: uscito dal magazzino, consegnato in cantiere dal fornitore, o scritto a mano. */
  origine: "magazzino" | "cantiere" | "altro";
  stock_item_id: string | null;
  nome: string;
  unita_misura: string | null;
  magazzino: string | null;
  /** Il massimo che può tornare adesso. */
  rendibile: number;
  /** Dichiarato usato nei rapportini: per la merce di magazzino solo quelli che aspettano l'ufficio. */
  giaUsato: number;
  /** L'avanzo da mettere già scritto: il rendibile senza ciò che è dichiarato usato. Zero se non si può sapere. */
  proposto: number;
}

const preciso = (n: number) => Number(n.toPrecision(15));

type RigaDaRendere = {
  stock_item_id: string | null; nome: string; unita_misura: string | null; magazzino: string | null; rendibile: number; gia_usato?: number | null;
  chiave?: string | null; origine?: string | null; order_item_id?: string | null;
};
export type ArticoloReso = Pick<RigaDaRendere, "stock_item_id" | "order_item_id" | "nome" | "unita_misura">;

/** Toglie ciò che il server non sa ancora: i resi fermi sul telefono e il materiale usato nel rapportino aperto. */
export function materialiDaRiportare(
  righe: ReadonlyArray<RigaDaRendere>,
  inCoda: ReadonlyMap<string, number>,
  usatiOra: (articolo: ArticoloReso) => number,
): MaterialeDaRiportare[] {
  return righe.flatMap((riga): MaterialeDaRiportare[] => {
    const { stock_item_id, nome, unita_misura, magazzino, rendibile, gia_usato } = riga;
    const chiave = stock_item_id ?? riga.chiave;
    if (!chiave) return [];
    const origine = stock_item_id ? "magazzino" : "cantiere";
    const ora = usatiOra(riga);
    const giaUsato = Number(gia_usato) || 0;
    const resta = Math.max(0, preciso(Number(rendibile) - (inCoda.get(chiave) ?? 0) - ora));
    // Della merce arrivata dal fornitore si sa quanta, non quanta ne è stata usata: senza un consumo scritto
    // l'avanzo lo dice chi la vede, e non si propone di riportare tutta la bolla.
    const noto = origine === "magazzino" || giaUsato + ora > 0;
    return [{ chiave, origine, stock_item_id, nome, unita_misura, magazzino, rendibile: resta, giaUsato, proposto: noto ? Math.max(0, preciso(resta - giaUsato)) : 0 }];
  });
}

/** Ogni reso ha il suo identificativo: il server lo riconosce e un doppio invio non conta due volte. */
export async function accodaReso(payload: ResoInCoda): Promise<void> {
  const operationId = crypto.randomUUID();
  await syncQueue.enqueue<ResoInCoda>({ type: "reso", operationId, dedupKey: operationId, payload });
}

export async function inviaResoInCoda(payload: ResoInCoda, operationId: string): Promise<CampoSyncResult> {
  const { company_id, user_id, order_id, righe, note } = payload;
  if (!order_id || !Array.isArray(righe) || !righe.length) throw new SyncPermanentError("Reso non leggibile. Registralo di nuovo.");
  const { data, error } = await withClientTimeout(supabase.rpc("campo_magazzino_rendi", {
    p_azienda: company_id,
    p_cantiere: order_id,
    p_righe: righe.map(({ stock_item_id, chiave, name, unita, quantita }) =>
      stock_item_id ? { stock_item_id, quantita } : chiave ? { chiave, quantita } : { nome: name, unita, quantita }),
    p_note: note?.trim() || null,
    p_richiesta_id: operationId,
  }), "Registrazione reso");
  if (error) {
    if (error.code === "PGRST301" || error.code === "PGRST303") throw new SyncDeferredError("Sessione da rinnovare.");
    if (error.code === "22023" || error.code === "P0001" || error.code === "42501") throw new SyncPermanentError(error.message);
    throw new Error(error.message);
  }
  const esito = data as { id?: unknown; stato?: unknown } | null;
  if (typeof esito?.id !== "string" || (esito.stato !== "richiesto" && esito.stato !== "consegnato" && esito.stato !== "rifiutato")) {
    throw new Error("Il magazzino non ha confermato l’esito del reso.");
  }
  return { tipo: "reso", companyId: company_id, userId: user_id, orderId: order_id, id: esito.id, stato: esito.stato };
}
