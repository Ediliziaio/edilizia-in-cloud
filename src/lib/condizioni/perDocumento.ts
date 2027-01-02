/**
 * Le condizioni di ordini ai fornitori, manutenzioni e contratti di lavoro (22/12/2026), lette da chi quei documenti
 * li fa: `condizioni_per_documento` controlla il permesso del documento, non quello dell'archivio. Prima chi non
 * vedeva «Contratti e condizioni» avrebbe mandato, senza saperlo, un ordine diverso da quello del titolare.
 */
import { supabase } from "@/integrations/supabase/client";
import { testoDelModello, type ModelloCondizioni } from "@/lib/condizioni/archivio";
import type { AziendaDocumento, DocumentoOperativo } from "@/lib/documentiOperativi/modello";
import { conRigheVuote, riempiAutomatici, type DatiAutomatici } from "@/lib/condizioni/campi";

export type AmbitoDocumento = "acquisto" | "manutenzione" | "lavoro";

/** I modelli attivi, il predefinito per primo. Vuoto se l'azienda non ne ha scritti o non si possono leggere. */
export async function leggiModelliPerDocumento(companyId: string, ambito: AmbitoDocumento): Promise<ModelloCondizioni[]> {
  // La funzione non è nei tipi generati finché non si rigenerano.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabase as any;
  if (typeof db?.rpc !== "function") return [];
  const esito = await db.rpc("condizioni_per_documento", { p_company: companyId, p_ambito: ambito });
  const { data, error } = esito ?? {};
  if (error) {
    if (["PGRST202", "42883", "42501"].includes(String(error.code))) return [];
    throw new Error("Le condizioni contrattuali non si leggono in questo momento: riprova.");
  }
  return Array.isArray(data) ? data as ModelloCondizioni[] : [];
}

/** Le condizioni generali d'acquisto, in testo semplice, per l'ordine o la richiesta d'offerta. Null se non ce ne sono. */
export async function condizioniAcquisto(companyId: string, dati: DatiAutomatici): Promise<string | null> {
  const modello = (await leggiModelliPerDocumento(companyId, "acquisto")).find((m) => m.predefinito);
  const testo = testoDelModello(modello ?? null).trim();
  if (!modello || !testo) return null;
  const aParte = modello.clausole.filter((c) => c.vessatoria && c.titolo.trim()).map((c) => c.titolo.trim());
  return conRigheVuote(riempiAutomatici(testo, dati))
    + (aParte.length ? `\n\nAi sensi degli artt. 1341 e 1342 c.c. il fornitore approva specificamente: ${aParte.join("; ")}.\nFirma del fornitore ______________________________` : "");
}

/** Le condizioni di QUESTO ordine o richiesta d'offerta; rapportini, trasporti e rendiconti non ne hanno. */
export async function condizioniDellOrdine(d: DocumentoOperativo, a: AziendaDocumento): Promise<string | null> {
  if (!["materiali", "richiesta", "servizi"].includes(d.tipo)) return null;
  // La richiesta d'offerta a una ditta per dei lavori non compra merce: le condizioni stanno nel contratto di subappalto.
  if (d.tipo === "richiesta" && d.riguardaLavori) return null;
  return condizioniAcquisto(a.id, {
    quote: { quote_number: d.numero, created_at: d.data ?? undefined, indirizzo_lavori: d.indirizzoCantiere ?? d.luogo ?? undefined },
    company: a as unknown as Record<string, unknown>,
  });
}
