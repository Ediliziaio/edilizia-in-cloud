/**
 * Un preventivo già mandato al cliente che viene modificato torna in bozza (18/12/2026): col vecchio link il
 * cliente firmerebbe il documento superato, mentre la commessa nascerebbe dalle voci nuove. `quote-sign` e
 * `fea-completa-firma` accettano solo un'offerta «inviata»: riportarla in bozza spegne il link finché non si rimanda.
 *
 * Conta solo ciò che il cliente vede: aprire il preventivo, risalvarlo uguale o correggere costi e margini interni
 * non lo tocca. Si chiama PRIMA di salvare: se il salvataggio poi fallisce resta un preventivo da rimandare, mai
 * un link che fa firmare il documento sbagliato.
 */
import { supabase } from "@/integrations/supabase/client";
import { normalizzaStatoPreventivo } from "../../../supabase/functions/_shared/statoPreventivo";

/** Colonne interne o derivate: cambiano senza che cambi l'offerta. */
const INTERNE = /costo|margin|ricarico|provvigion|^stato|^pdf|pdf_(url|path|gener)|_at$|_il$|^inviat|^firma|consulente|venditore|salesperson|assegnat|opportunita|^cliente_id$|template_id|modello_snapshot|^note_intern|ordine_id|^totale|^id$|company_id|progetto_id|analisi_riga_id|listino_voce_id|famiglia_id|^render/;

/** Lo stesso valore scritto in due modi («10,00» del database e 10 del form, vuoto e assente) è lo stesso valore. */
function canonico(v: unknown): unknown {
  if (v == null || v === "" || v === false) return null;
  if (typeof v === "string") {
    const s = v.trim();
    if (s === "") return null;
    return /^-?\d+(\.\d+)?$/.test(s) ? canonico(Number(s)) : s;
  }
  if (typeof v === "number") return v === 0 ? null : Math.round(v * 1e6) / 1e6;
  if (Array.isArray(v)) return v.length ? v.map(canonico) : null;
  if (typeof v === "object") {
    const campi = Object.entries(v as Record<string, unknown>).filter(([k]) => !INTERNE.test(k))
      .map(([k, x]) => [k, canonico(x)] as const).filter(([, x]) => x !== null).sort(([a], [b]) => (a < b ? -1 : 1));
    return campi.length ? Object.fromEntries(campi) : null;
  }
  return v;
}

/** Le due versioni sono la stessa offerta per il cliente? */
export const stessaOfferta = (prima: unknown, dopo: unknown) => JSON.stringify(canonico(prima)) === JSON.stringify(canonico(dopo));

/** I soli campi del patch cambiano qualcosa della riga salvata? */
export function cambiaCampi(prima: Record<string, unknown> | null | undefined, patch: Record<string, unknown>): boolean {
  if (!prima) return false;
  return Object.keys(patch).some((k) => patch[k] !== undefined
    // La versione delle condizioni la fissa il database all'invio: il wizard aperto da prima ha ancora null, e non è una modifica.
    && !(k === "condizioni_origine" && patch[k] == null) && !INTERNE.test(k) && !stessaOfferta(prima[k], patch[k]));
}

/** Le voci, nell'ordine in cui si leggono: conta la sequenza, non il numero d'ordine scritto. */
export function cambianoVoci(prima: Record<string, unknown>[], dopo: Record<string, unknown>[]): boolean {
  const pulite = (righe: Record<string, unknown>[], campi: string[]) => [...righe]
    .sort((a, b) => (Number(a.ordine) || 0) - (Number(b.ordine) || 0))
    .map((r) => Object.fromEntries(campi.map((c) => [c, r[c]])));
  if (prima.length !== dopo.length) return true;
  if (!dopo.length) return false;
  const campi = Object.keys(dopo[0]).filter((c) => c !== "ordine" && c in prima[0]);
  return !stessaOfferta(pulite(prima, campi), pulite(dopo, campi));
}

/** `cambiato` si valuta solo se c'è davvero un'offerta in mano al cliente. Restituisce true se è tornata in bozza. */
export async function ritiraOffertaSeCambia(
  companyId: string, moduleKey: string, progettoId: string, cambiato: () => boolean | Promise<boolean>,
  /** Cosa dire se il preventivo è già vinto: senza, un vinto si lascia modificare (chi salva ha già i suoi controlli). */
  seVinto?: string,
): Promise<boolean> {
  const { data, error } = await supabase.from("quotes").select("id, status")
    .eq("company_id", companyId).eq("source", `modulo:${moduleKey}:${progettoId}`).maybeSingle();
  if (error) throw new Error("Non riesco a controllare se il cliente ha già il preventivo: riprova.");
  const stato = normalizzaStatoPreventivo(data?.status);
  if (data && seVinto && (stato === "accettata" || stato === "convertita") && (await cambiato())) throw new Error(seVinto);
  if (!data || (stato !== "inviata" && stato !== "scaduta")) return false;
  if (!(await cambiato())) return false;
  const { data: ritirata, error: errore } = await supabase.from("quotes").update({ status: "bozza" })
    .eq("id", data.id).eq("status", data.status).select("id");
  // Nel frattempo firmato o accettato: non si riscrive ciò che il cliente ha appena deciso.
  if (errore || !ritirata?.length) {
    throw new Error("Il cliente ha già questo preventivo e non riesco a ritirarlo: ricarica la pagina prima di modificarlo.");
  }
  return true;
}

/** Per i preventivatori edili: confronta la riga del progetto o le voci salvate con quelle in arrivo. */
export function ritiraSeCambiaProgetto(companyId: string, moduleKey: string, prefisso: string, progettoId: string,
  nuovo: { campi: Record<string, unknown> } | { voci: Record<string, unknown>[] }): Promise<boolean> {
  return ritiraOffertaSeCambia(companyId, moduleKey, progettoId, async () => {
    // La tabella si sceglie dal prefisso: i tipi generati non lo esprimono.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data, error } = "campi" in nuovo
      ? await db.from(`${prefisso}_progetti`).select("*").eq("id", progettoId).eq("company_id", companyId).maybeSingle()
      : await db.from(`${prefisso}_computo_voci`).select("*").eq("progetto_id", progettoId).eq("company_id", companyId);
    if (error) throw new Error("Non riesco a confrontare le modifiche con il preventivo inviato: riprova.");
    return "campi" in nuovo ? cambiaCampi(data, nuovo.campi) : cambianoVoci(data ?? [], nuovo.voci);
  });
}
