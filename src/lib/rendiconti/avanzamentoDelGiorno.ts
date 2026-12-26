/**
 * L'avanzamento del giorno (lotto 4 del modello, 28/11/2026; le fasi senza sottofasi dal 29/11).
 *
 * Un documento del giorno — il rendiconto al committente, il rapportino di cantiere — dice anche
 * quanto si è fatto delle lavorazioni del computo. Ogni documento scrive UN movimento per
 * lavorazione: risalvare lo stesso giorno sostituisce, mettere zero cancella, e giorni diversi si
 * sommano. Il conto lo tiene il registro (`avanzamento_movimenti`), non questa pagina.
 *
 * Una lavorazione è una **sottofase** quando la fase è divisa (lì ci sono quantità e unità, perché
 * ci sono le voci del computo) e la **fase stessa** quando non lo è: in quel caso si misura solo a
 * percentuale, come fa già il rapportino sulle fasi libere. Per questo ogni riga porta il suo
 * `livello`, e la chiave della griglia è `chiaveLavorazione`, non l'id della sottofase.
 *
 * Le funzioni del database non sono nei tipi generati (si rigenerano a parte): gli accessi non
 * tipizzati stanno qui, in un punto solo.
 */
import { supabase } from "@/integrations/supabase/client";

export type ModoAvanzamento = "quantita" | "percentuale";
export type OrigineAvanzamento = "rendiconto" | "rapportino" | "ufficio" | "campo";
export type LivelloAvanzamento = "fase" | "sottofase";

/** Una lavorazione nella griglia: com'è a contratto, quanto è fatto, quanto dichiara questo giorno. */
export interface LavorazioneDelGiorno {
  fase_id: string;
  fase: string;
  /** Nulla quando la lavorazione è la fase stessa (`livello === "fase"`). */
  sottofase_id: string | null;
  lavorazione: string;
  livello: LivelloAvanzamento;
  modo: ModoAvanzamento;
  unita: string | null;
  quantita_contratto: number | null;
  quantita_fatta: number | null;
  percentuale: number;
  a_movimenti: boolean;
  /** Quello che QUESTO documento ha già dichiarato: null se non ha ancora detto niente. */
  quantita_del_giorno: number | null;
  percentuale_del_giorno: number | null;
  /** La voce del computo di questa lavorazione: è quella che le righe a prezzo citano. */
  voce_computo_id: string | null;
  /**
   * Solo sulle righe di fase: quante voci del computo ha la fase. Più di zero vuol dire che c'è la
   * strada migliore — dividere la fase nelle sue voci — e misurarla a quantità invece che a occhio.
   */
  voci_disponibili: number;
  /**
   * Quanto un ALTRO documento ha già dichiarato su questa lavorazione, nello stesso giorno, e da
   * dove (rapportino, rendiconto, ufficio, campo). I movimenti di documenti diversi si sommano — due
   * squadre possono davvero lavorare insieme — ma il rendiconto del giorno nasce di solito DAI
   * rapportini di quel giorno: scriverci sopra lo stesso lavoro lo conterebbe due volte. Qui non si
   * blocca niente, si dice.
   */
  altrove_quantita: number | null;
  altrove_percentuale: number | null;
  altrove_da: OrigineAvanzamento | null;
}

export interface RigaDelGiorno {
  sottofase_id?: string;
  fase_id?: string;
  quantita?: number | null;
  percentuale?: number | null;
}

export interface EsitoAvanzamento {
  scritti: number;
  togliti: number;
  fermi: number;
  aperte: number;
  motivi: Array<{ sottofase?: string | null; fase?: string | null; motivo: string }>;
  spostate_dall_apertura: Array<{ sottofase: string; prima: unknown; dopo: unknown }>;
}

const cliente = supabase as unknown as {
  rpc: (nome: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
};

const numero = (x: unknown): number | null => (x == null ? null : Number(x));

/** La chiave della riga nella griglia: la sottofase, o la fase quando la misura è della fase. */
export function chiaveLavorazione(l: Pick<LavorazioneDelGiorno, "livello" | "fase_id" | "sottofase_id">): string {
  return l.livello === "fase" ? `fase:${l.fase_id}` : `sottofase:${l.sottofase_id}`;
}

export async function leggiLavorazioniDelGiorno(
  orderId: string,
  origine: OrigineAvanzamento,
  documentoId: string | null,
  /** Il giorno del documento: serve a sapere che cosa hanno già dichiarato gli altri documenti. */
  data?: string | null,
): Promise<LavorazioneDelGiorno[]> {
  const { data: righe, error } = await cliente.rpc("rendiconto_lavorazioni_del_giorno", {
    p_order: orderId, p_origine: origine, p_documento: documentoId, p_data: data ?? null,
  });
  if (error) throw error;
  return ((righe ?? []) as Array<Record<string, unknown>>).map((x) => ({
    fase_id: String(x.fase_id),
    fase: String(x.fase ?? ""),
    sottofase_id: x.sottofase_id == null ? null : String(x.sottofase_id),
    lavorazione: String(x.lavorazione ?? ""),
    livello: x.livello === "fase" ? "fase" : "sottofase",
    modo: (x.modo as ModoAvanzamento) ?? "percentuale",
    unita: (x.unita as string | null) ?? null,
    quantita_contratto: numero(x.quantita_contratto),
    quantita_fatta: numero(x.quantita_fatta),
    percentuale: Number(x.percentuale ?? 0),
    a_movimenti: x.a_movimenti === true,
    quantita_del_giorno: numero(x.quantita_del_giorno),
    percentuale_del_giorno: numero(x.percentuale_del_giorno),
    voce_computo_id: (x.voce_computo_id as string | null) ?? null,
    voci_disponibili: Number(x.voci_disponibili ?? 0),
    altrove_quantita: numero(x.altrove_quantita),
    altrove_percentuale: numero(x.altrove_percentuale),
    altrove_da: (x.altrove_da as OrigineAvanzamento | null) ?? null,
  }));
}

export async function salvaAvanzamentoDelGiorno(p: {
  orderId: string;
  data: string;
  origine: OrigineAvanzamento;
  documentoId: string;
  righe: RigaDelGiorno[];
  verifica?: ReadonlyMap<string, { prima: number; altrove: number }>;
}): Promise<EsitoAvanzamento> {
  const { data, error } = await cliente.rpc("avanzamento_del_giorno_salva", {
    p_order: p.orderId, p_data: p.data, p_origine: p.origine, p_documento: p.documentoId,
    p_righe: p.righe.map((r) => ({
      ...(r.sottofase_id ? { sottofase_id: r.sottofase_id } : {}),
      ...(r.sottofase_id && p.verifica?.has(r.sottofase_id) ? { verifica: p.verifica.get(r.sottofase_id) } : {}),
      ...(r.fase_id ? { fase_id: r.fase_id } : {}),
      ...(r.quantita == null ? {} : { quantita: r.quantita }),
      ...(r.percentuale == null ? {} : { percentuale: r.percentuale }),
    })),
  });
  if (error) throw error;
  return data as EsitoAvanzamento;
}

/** Quanto dice la lavorazione nel modo in cui si misura: il numero che va nel campo della griglia. */
export function valoreDelGiorno(l: LavorazioneDelGiorno): number | null {
  return l.modo === "quantita" ? l.quantita_del_giorno : l.percentuale_del_giorno;
}

/**
 * Quanto risulterebbe fatto, a oggi, se il giorno dichiarasse `valore`.
 *
 * A quantità è una somma col tetto alla quantità di contratto (lo stesso conto del registro);
 * a percentuale vince la più alta fra quella di adesso e quella dichiarata, perché la percentuale
 * di una lavorazione non torna indietro da sé — per farla scendere serve una rettifica dell'ufficio.
 */
export function anteprimaAOggi(l: LavorazioneDelGiorno, valore: number | null): { quantita: number | null; percentuale: number } {
  const v = valore ?? 0;
  if (l.modo === "quantita") {
    const base = l.quantita_contratto ?? 0;
    const giaDichiarato = l.quantita_del_giorno ?? 0;
    const altri = Math.max(0, (l.quantita_fatta ?? 0) - giaDichiarato);
    const totale = base > 0 ? Math.min(altri + v, base) : altri + v;
    const pct = base > 0
      ? (totale <= 0 ? 0 : totale >= base ? 100 : Math.max(1, Math.min(99, Math.round((100 * totale) / base))))
      : 0;
    return { quantita: Number(totale.toFixed(3)), percentuale: pct };
  }
  const giaDichiarata = l.percentuale_del_giorno ?? 0;
  const altre = l.percentuale === giaDichiarata ? 0 : l.percentuale;
  return { quantita: null, percentuale: Math.max(0, Math.min(100, Math.max(altre, Math.round(v)))) };
}

/**
 * Quanto resterebbe da fare, nell'unità del contratto, se il giorno dichiarasse `valore`.
 * Nulla dove non c'è una quantità di contratto: una lavorazione a percentuale non ha un residuo
 * in metri quadri, e scrivere «—» è più onesto che inventare un numero.
 */
export function residuoAOggi(l: LavorazioneDelGiorno, valore: number | null): number | null {
  if (l.modo !== "quantita") return null;
  const base = l.quantita_contratto;
  if (base == null || base <= 0) return null;
  const fatto = anteprimaAOggi(l, valore).quantita ?? 0;
  return Number(Math.max(0, base - fatto).toFixed(3));
}

/** Le righe da mandare al database: solo quelle toccate, con il numero nel modo giusto. */
export function righeDaSalvare(
  lavorazioni: LavorazioneDelGiorno[],
  scritte: Record<string, number | null>,
): RigaDelGiorno[] {
  const out: RigaDelGiorno[] = [];
  for (const l of lavorazioni) {
    const chiave = chiaveLavorazione(l);
    if (!Object.hasOwn(scritte, chiave)) continue;
    const v = scritte[chiave];
    const prima = valoreDelGiorno(l);
    if ((v ?? 0) === (prima ?? 0)) continue;
    const dove = l.livello === "fase" ? { fase_id: l.fase_id } : { sottofase_id: l.sottofase_id as string };
    out.push(l.modo === "quantita"
      ? { ...dove, quantita: v ?? 0 }
      : { ...dove, percentuale: v ?? 0 });
  }
  return out;
}

/**
 * Gli importi delle lavorazioni, per la colonna «Contrattuale €» della griglia.
 *
 * La funzione del database non dà un solo importo di proposito (la griglia deve funzionare anche
 * per chi non ha «Venduto e importi»): i soldi arrivano da qui, dalle viste che li danno solo a chi
 * ne ha il diritto (`order_work_phases_visibili`, `order_work_phase_voci_visibili`; le GET le
 * riscrive il client). Chi non ha il permesso riceve una mappa senza importi e vede «—».
 */
export async function leggiImportiLavorazioni(orderId: string): Promise<Map<string, number>> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabase as any;
  const [fasi, voci] = await Promise.all([
    db.from("order_work_phases").select("id, importo_venduto").eq("order_id", orderId),
    db.from("order_work_phase_voci").select("phase_id, subphase_id, importo").eq("order_id", orderId),
  ]);
  if (fasi.error) throw fasi.error;
  if (voci.error) throw voci.error;
  const per = new Map<string, number>();
  for (const f of (fasi.data ?? []) as Array<{ id: string; importo_venduto: number | null }>) {
    if (f.importo_venduto != null) per.set(`fase:${f.id}`, Number(f.importo_venduto));
  }
  for (const v of (voci.data ?? []) as Array<{ subphase_id: string | null; importo: number | null }>) {
    if (!v.subphase_id || v.importo == null) continue;
    const chiave = `sottofase:${v.subphase_id}`;
    per.set(chiave, (per.get(chiave) ?? 0) + Number(v.importo));
  }
  return per;
}

/**
 * La percentuale per i soldi: non quella arrotondata che si mostra, ma il rapporto esatto fra la
 * quantità fatta e quella di contratto. 7 ml su 55 si scrivono «13%» e valgono 12,7272…%: con
 * l'arrotondamento l'«Eseguito €» della griglia e quello del verbale SAL non tornavano per qualche
 * euro, e due documenti che parlano degli stessi lavori devono dire lo stesso numero.
 */
export function percentualeEsatta(l: LavorazioneDelGiorno, valore: number | null): number {
  const dopo = anteprimaAOggi(l, valore);
  if (l.modo !== "quantita" || !l.quantita_contratto || l.quantita_contratto <= 0) return dopo.percentuale;
  return Math.max(0, Math.min(100, (100 * (dopo.quantita ?? 0)) / l.quantita_contratto));
}

/** Quanto di quell'importo è eseguito, alla percentuale data. */
export function eseguitoAllaPercentuale(contrattuale: number | null | undefined, percentuale: number): number | null {
  if (contrattuale == null) return null;
  return Number(((contrattuale * Math.max(0, Math.min(100, percentuale))) / 100).toFixed(2));
}

/**
 * Le quantità che l'approvazione di un rapportino ha già aggiunto alle lavorazioni, per sottofase.
 * Vuota finché non è approvato, e per la conferma del cliente, che non muove l'avanzamento
 * (stesse condizioni di `campo_rapportino_avanzamento_approvato` nel database).
 */
export function quantitaContateConApprovazione(r: {
  stato?: string | null; lavoro_completato?: boolean | null; firma_cliente_url?: string | null; fasi_lavorate?: unknown;
}): Map<string, number> {
  const per = new Map<string, number>();
  if (r.stato !== "approvato" || r.lavoro_completato || r.firma_cliente_url?.trim() || !Array.isArray(r.fasi_lavorate)) return per;
  for (const f of r.fasi_lavorate as Array<{ sottofasi_avanzate?: unknown } | null>) {
    if (!Array.isArray(f?.sottofasi_avanzate)) continue;
    for (const a of f.sottofasi_avanzate as Array<{ id?: string; quantita?: number | string | null }>) {
      const q = Number(a?.quantita);
      if (a?.id && q > 0) per.set(a.id, (per.get(a.id) ?? 0) + q);
    }
  }
  return per;
}

/** Un altro documento ha già dichiarato questo lavoro, oggi: il numero e da dove. */
export function dichiaratoAltrove(l: LavorazioneDelGiorno): { quanto: number; unita: string | null; da: OrigineAvanzamento } | null {
  if (!l.altrove_da) return null;
  const quanto = l.modo === "quantita" ? l.altrove_quantita : l.altrove_percentuale;
  if (quanto == null || quanto <= 0) return null;
  return { quanto, unita: l.modo === "quantita" ? l.unita : "%", da: l.altrove_da };
}
