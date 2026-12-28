/**
 * Le versioni di un preventivo, uguali per tutti i tipi (28/12/2026, tabella `preventivi_versioni`).
 *
 * Un preventivo già vinto non si riscrive: «Modifica» crea la versione dopo e lascia l'originale com'era firmato.
 * La commessa resta una per tutta la serie: quando la versione nuova è accettata ci si porta solo la differenza.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { PreventivoTipo } from "@/components/marketing/preventivi/UnifiedPreventiviList";
import type { TipoCopiaPreventivo } from "@/lib/quotes/copiaPreventivoAtomica";
import type { VariationDraft } from "@/lib/orders/variationDraft";
import { imponibilePreventivo, type RigaPerVariante, type TestataPerVariante } from "./preventiviCommittente";

// Le tabelle nuove non sono nei tipi generati.
const db = supabase as unknown as SupabaseClient;

/** Come si chiama ogni tipo nel database e, per i preventivatori, nel documento del cliente (`modulo:<chiave>:<id>`). */
const TIPI: Record<PreventivoTipo, { copia: TipoCopiaPreventivo; chiave?: string; progetto?: string }> = {
  classico: { copia: "classico" },
  computo: { copia: "computo", chiave: "computo" },
  serramenti: { copia: "sr", chiave: "sr", progetto: "sr_progetti" },
  fotovoltaico: { copia: "fv", chiave: "fv", progetto: "fv_progetti" },
  ristrutturazione: { copia: "ristrutturazione", chiave: "rst", progetto: "rst_progetti" },
  bagni: { copia: "bagni", chiave: "bagni", progetto: "bgn_progetti" },
  tetti: { copia: "tetti", chiave: "tetti", progetto: "tet_progetti" },
  climatizzazione: { copia: "climatizzazione", chiave: "clm", progetto: "clm_progetti" },
  elettrico: { copia: "elettrico", chiave: "ele", progetto: "ele_progetti" },
  termoidraulico: { copia: "termoidraulico", chiave: "idr", progetto: "idr_progetti" },
  pavimenti: { copia: "pavimenti", chiave: "pav", progetto: "pav_progetti" },
  piscine: { copia: "piscine", chiave: "pis", progetto: "pis_progetti" },
};
export const tipoDocumento = (tipo: PreventivoTipo) => TIPI[tipo].copia;

/** Da una riga di `quotes` al preventivo che rappresenta. */
export function documentoDiQuote(q: { id: string; source?: string | null }): { tipo: PreventivoTipo; id: string } | null {
  const m = /^modulo:([a-z]+):([0-9a-f-]{36})$/i.exec(q.source ?? "");
  if (!m) return q.source?.startsWith("modulo:") ? null : { tipo: "classico", id: q.id };
  const tipo = (Object.keys(TIPI) as PreventivoTipo[]).find((k) => TIPI[k].chiave === m[1]);
  return tipo ? { tipo, id: m[2] } : null;
}

export interface VersionePreventivo { id: string; numero: number; creataIl: string | null; creataDa: string | null }

/** Tutta la serie, dalla prima. Vuota se il preventivo non ha altre versioni. */
export async function leggiVersioni(companyId: string, documentoId: string): Promise<VersionePreventivo[]> {
  const mia = await db.from("preventivi_versioni").select("radice_id").eq("company_id", companyId)
    .or(`documento_id.eq.${documentoId},radice_id.eq.${documentoId}`).limit(1).maybeSingle();
  if (mia.error) throw mia.error;
  if (!mia.data) return [];
  const radice = mia.data.radice_id as string;
  const { data, error } = await db.from("preventivi_versioni").select("documento_id,numero,created_at,created_by")
    .eq("company_id", companyId).eq("radice_id", radice).order("numero");
  if (error) throw error;
  return [
    { id: radice, numero: 1, creataIl: null, creataDa: null },
    ...(data ?? []).map((v) => ({ id: v.documento_id as string, numero: v.numero as number, creataIl: v.created_at as string, creataDa: (v.created_by as string) ?? null })),
  ];
}

export interface QuoteDiSerie extends TestataPerVariante {
  id: string; numero: number; status: string | null; variante_id: string | null;
  /** La commessa in cui questa versione è già entrata: nata da lei, o come lavoro extra ancora valido. */
  commessa: string | null;
}
export interface SerieInCommessa {
  versioni: VersionePreventivo[];
  quotes: QuoteDiSerie[];
  commessa: { id: string; codice: string | null } | null;
}

const VARIANTE_SENZA_EFFETTO = ["rifiutata", "annullata"];

/** La serie coi suoi documenti e la commessa nata da una delle versioni. */
export async function leggiSerieInCommessa(companyId: string, tipo: PreventivoTipo, documentoId: string): Promise<SerieInCommessa> {
  const versioni = await leggiVersioni(companyId, documentoId);
  if (!versioni.length) return { versioni, quotes: [], commessa: null };
  const { chiave, progetto } = TIPI[tipo];
  const ids = versioni.map((v) => v.id);
  const numeroDi = new Map(versioni.map((v) => [chiave ? `modulo:${chiave}:${v.id}` : v.id, v.numero]));
  const base = db.from("quotes")
    .select("id,source,status,variante_id,quote_number,title,description,signed_at,signed_by_name,subtotal,discount_amount,total,vat_amount")
    .eq("company_id", companyId).is("deleted_at", null);
  const [documenti, progetti] = await Promise.all([
    chiave ? base.in("source", [...numeroDi.keys()]) : base.in("id", ids),
    progetto ? db.from(progetto).select("id,ordine_id").eq("company_id", companyId).in("id", ids).not("ordine_id", "is", null) : null,
  ]);
  if (documenti.error || progetti?.error) throw documenti.error ?? progetti?.error;
  const righe = (documenti.data ?? []) as Array<QuoteDiSerie & { source: string | null }>;
  const varianti = righe.map((q) => q.variante_id).filter((x): x is string => !!x);
  const [ordini, extra] = await Promise.all([
    righe.length ? db.from("orders").select("id,order_code,quote_id").eq("company_id", companyId).is("deleted_at", null).in("quote_id", righe.map((q) => q.id)) : null,
    varianti.length ? db.from("ordini_variazione").select("id,order_id,stato").in("id", varianti) : null,
  ]);
  if (ordini?.error || extra?.error) throw ordini?.error ?? extra?.error;
  const delProgetto = new Map(((progetti?.data ?? []) as Array<{ id: string; ordine_id: string }>).map((p) => [p.id, p.ordine_id]));
  const quotes = righe.map((q) => {
    const numero = numeroDi.get(chiave ? q.source ?? "" : q.id) ?? 0;
    const documento = versioni.find((v) => v.numero === numero)?.id ?? "";
    const variante = extra?.data?.find((v) => v.id === q.variante_id && !VARIANTE_SENZA_EFFETTO.includes(v.stato as string));
    return { ...q, numero, commessa: (ordini?.data?.find((o) => o.quote_id === q.id)?.id ?? delProgetto.get(documento) ?? variante?.order_id ?? null) as string | null };
  });
  const idCommessa = (ordini?.data?.[0]?.id ?? [...delProgetto.values()][0] ?? null) as string | null;
  let codice = (ordini?.data?.[0]?.order_code ?? null) as string | null;
  if (idCommessa && !ordini?.data?.length) {
    // La commessa di un preventivatore può essere nel cestino: allora per la serie non c'è.
    const { data, error } = await db.from("orders").select("order_code").eq("id", idCommessa).is("deleted_at", null).maybeSingle();
    if (error) throw error;
    if (!data) return { versioni, quotes, commessa: null };
    codice = data.order_code as string | null;
  }
  return { versioni, quotes, commessa: idCommessa ? { id: idCommessa, codice } : null };
}

/** La versione i cui importi sono già in commessa: l'ultima usata, esclusa quella che si sta portando. */
export function versioneGiaInCommessa(serie: SerieInCommessa, quoteId: string): QuoteDiSerie | null {
  return serie.quotes.filter((q) => q.id !== quoteId && q.commessa && q.commessa === serie.commessa?.id)
    .sort((a, b) => b.numero - a.numero)[0] ?? null;
}

/**
 * Il lavoro extra di una versione nuova: solo la differenza d'imponibile con quello che la commessa ha già.
 * Niente cifre nella descrizione: la legge anche chi non può vedere gli importi.
 */
export function bozzaDifferenzaVersione(
  nuova: TestataPerVariante & { numero: number }, prima: TestataPerVariante & { numero: number }, righe: RigaPerVariante[], base: VariationDraft,
): VariationDraft {
  const centesimi = Math.round(imponibilePreventivo(nuova) * 100) - Math.round(imponibilePreventivo(prima) * 100);
  const voci = righe.filter((r) => !r.is_optional && !["nota", "subtotale", "sconto"].includes(r.item_category ?? "") && (r.name ?? "").trim())
    .map((r) => `- ${(r.name ?? "").trim()}: ${String(Math.round(Number(r.quantity ?? 0) * 100) / 100).replace(".", ",")} ${(r.unit_of_measure ?? "").trim()}`.trim());
  return {
    ...base,
    kind: centesimi < 0 ? "riduzione" : centesimi > 0 ? "aggiunta" : "modifica",
    title: `Modifiche al preventivo ${prima.quote_number ?? ""}`.trim(),
    description: [
      `Il preventivo ${nuova.quote_number ?? ""} (versione ${nuova.numero}) sostituisce il ${prima.quote_number ?? ""} (versione ${prima.numero}). L'importo è la sola differenza fra i due.`,
      voci.length ? `Voci della nuova versione:\n${voci.join("\n")}` : "",
    ].filter(Boolean).join("\n\n"),
    pricing: "corpo",
    amount: (Math.abs(centesimi) / 100).toFixed(2).replace(".", ","),
    lines: [],
    contractReference: `Preventivo ${nuova.quote_number ?? ""}`.trim(),
    requester: (nuova.signed_by_name ?? "").trim() || base.requester,
    destinazione: "nuova",
  };
}

/** Un'altra versione è già una commessa? Allora da questa non ne nasce una seconda: ci si porta la differenza. */
export async function serieGiaInCommessa(companyId: string, quoteId: string): Promise<boolean> {
  const { data, error } = await db.from("quotes").select("id,source").eq("company_id", companyId).eq("id", quoteId).maybeSingle();
  if (error) throw error;
  const documento = data && documentoDiQuote(data as { id: string; source: string | null });
  if (!documento) return false;
  return !!(await leggiSerieInCommessa(companyId, documento.tipo, documento.id)).commessa;
}
export const SERIE_GIA_IN_COMMESSA = "Un'altra versione di questo preventivo è già una commessa: aprila dal preventivo e portaci la differenza.";
