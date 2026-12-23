/**
 * Le condizioni che stampa chi fa preventivi (22/12/2026), lette con `condizioni_per_preventivo`.
 *
 * Le tabelle dell'archivio le legge solo chi ha il permesso «Contratti e condizioni». Un commerciale senza quel
 * permesso riceveva zero righe, senza errore, e il suo PDF usciva col testo vecchio del modulo: un altro
 * contratto. La funzione restituisce solo i testi dei preventivi, che al cliente vanno comunque.
 */
import { supabase } from "@/integrations/supabase/client";
import type { ModelloCondizioni } from "@/lib/condizioni/archivio";
import { versioneFissata, type ModelloArchivio } from "../../../supabase/functions/_shared/condizioniArchivio";

export interface CondizioniPreventivo { modelli: ModelloCondizioni[]; fissata: ModelloArchivio | null }

/** Null se la funzione non c'è o chi legge non fa preventivi: allora vale la lettura di prima. */
export async function leggiCondizioniPreventivo(companyId: string, origine?: unknown): Promise<CondizioniPreventivo | null> {
  // La funzione non è nei tipi generati finché non si rigenerano.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabase as any;
  if (typeof db?.rpc !== "function") return null;
  const v = versioneFissata(origine);
  const { data, error } = await db.rpc("condizioni_per_preventivo", {
    p_company: companyId, p_modello: v?.modello_id ?? null, p_versione: v?.versione ?? null,
  });
  if (error) {
    if (["PGRST202", "42883", "42501"].includes(String(error.code))) return null;
    // Meglio nessun PDF che un PDF con altre condizioni.
    throw new Error("Le condizioni contrattuali non si leggono in questo momento: riprova.");
  }
  if (!data || !Array.isArray(data.modelli)) return null;
  const f = data.fissata as { modello_id: string; versione: number; nome: string; clausole: ModelloArchivio["clausole"] } | null;
  return {
    modelli: data.modelli as ModelloCondizioni[],
    fissata: f ? { id: f.modello_id, nome: f.nome, ambito: "preventivo", versione: f.versione, attivo: true, clausole: f.clausole } : null,
  };
}

/** Vero se le condizioni di questo preventivo possono avere campi {{contratto.…}}. Nel dubbio dice sì. */
export async function contrattoConCampi(p: { company_id: string; condizioni_testo?: string | null; condizioni_origine?: unknown }): Promise<boolean> {
  const campi = (testo: unknown) => /\{\{\s*contratto\./.test(String(testo ?? ""));
  if (p.condizioni_testo?.trim()) return campi(p.condizioni_testo);
  const lette = await leggiCondizioniPreventivo(p.company_id, p.condizioni_origine);
  if (!lette) return false;
  return campi(JSON.stringify(lette.fissata ? lette.fissata.clausole : lette.modelli.map((m) => m.clausole)));
}
