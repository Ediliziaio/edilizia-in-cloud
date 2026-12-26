/** La risposta di una ditta a una richiesta d'offerta: dal link personale (/preventivo-ditta/…) o dal portale. */
import { supabase } from "@/integrations/supabase/client";
import type { RichiestaDaLavorazioni, RigaRichiesta } from "./richiesteDaLavorazioni";

export type RichiestaPerDitta = Pick<RichiestaDaLavorazioni, "id" | "commessa" | "luogo" | "istruzioni" | "scadenza" | "attivita"> & {
  dal?: string | null; al?: string | null;
  righe: Array<Pick<RigaRichiesta, "id" | "descrizione" | "fase" | "unita" | "quantita" | "comprende">>;
};
export type AllegatoDitta = { percorso: string; nome: string };
export type RispostaDitta =
  | { rifiuto: true; messaggio?: string }
  | { prezzi: Record<string, number>; note: Record<string, string>; escluse: string[]; messaggio?: string; allegato?: AllegatoDitta };

export type StatoLink = "aperta" | "rifiutata" | "risposta" | "annullata" | "scaduta" | "chiusa";
export interface PaginaDitta {
  stato: StatoLink;
  ditta: string;
  impresa: { nome: string; logo: string | null; telefono: string | null; email: string | null } | null;
  richiesta?: RichiestaPerDitta;
  risposta?: { il: string; messaggio?: string; prezzi: Record<string, number>; note: Record<string, string>; escluse: string[]; allegato?: { nome: string } };
}

export async function chiamaPreventivoDitta<T>(corpo: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("preventivo-ditta", { body: corpo });
  if (error) {
    const dettaglio = await (error.context as Response | undefined)?.json?.().catch((): null => null) as { error?: string } | null | undefined;
    throw new Error(dettaglio?.error || "Connessione non riuscita. Riprovate.");
  }
  return data as T;
}

/** Il file va dritto nell'archivio con un permesso valido solo per lui; la risposta porta solo il suo percorso. */
export async function caricaAllegatoDitta(token: string, file: File): Promise<AllegatoDitta> {
  const permesso = await chiamaPreventivoDitta<{ percorso: string; token: string }>({ token, azione: "allegato", tipo: file.type, peso: file.size });
  const { error } = await supabase.storage.from("preventivi-ditte").uploadToSignedUrl(permesso.percorso, permesso.token, file, { contentType: file.type });
  if (error) throw new Error("Caricamento non riuscito. Riprovate.");
  return { percorso: permesso.percorso, nome: file.name };
}

/** Ufficio: un link nuovo per la ditta. `null` se il database non li sa ancora creare. */
export async function creaLinkDitta(azienda: string, commessa: string, richiesta: string): Promise<string | null> {
  const db = supabase as unknown as { rpc(nome: "link_preventivo", p: Record<string, string>): PromiseLike<{ data: string | null; error: { code: string; message: string } | null }> };
  const { data, error } = await db.rpc("link_preventivo", { p_azienda: azienda, p_commessa: commessa, p_id: richiesta });
  if (error?.code === "PGRST202") return null;
  if (error || !data) throw new Error(error?.message ?? "Non riesco a creare il link per la ditta.");
  return `${window.location.origin}/preventivo-ditta/${data}`;
}
