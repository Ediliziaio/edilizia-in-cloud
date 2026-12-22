// Richieste di ferie e permessi: nome di chi le ha fatte e sovrapposizioni (01/10/2026).

import { eAssenza } from "./tipiRichiesta";

export interface RichiestaPerElenco {
  id: string;
  tipo?: string;
  profilo_id?: string | null;
  user_id?: string | null;
  stato: string;
  data_inizio: string;
  data_fine: string;
  profilo?: { nome?: string | null; cognome?: string | null } | null;
}

/** «Mario Rossi», o una dicitura chiara: prima la riga restava con un cerchio vuoto e nessun nome. */
export function nomeRichiedente(r: Pick<RichiestaPerElenco, "profilo">): string {
  const nome = [r.profilo?.nome, r.profilo?.cognome].map((x) => String(x ?? "").trim()).filter(Boolean).join(" ");
  return nome || "Dipendente non collegato";
}

export function inizialiRichiedente(r: Pick<RichiestaPerElenco, "profilo">): string {
  const i = `${String(r.profilo?.nome ?? "").trim()[0] ?? ""}${String(r.profilo?.cognome ?? "").trim()[0] ?? ""}`.toUpperCase();
  return i || "?";
}

/** Prima quelle ancora da decidere (la più vicina o già passata in cima), poi le altre dalla più recente. */
export function ordinaRichieste<T extends RichiestaPerElenco>(richieste: T[]): T[] {
  const attesa = richieste.filter((r) => r.stato === "in_attesa").sort((a, b) => a.data_inizio.localeCompare(b.data_inizio));
  return [...attesa, ...richieste.filter((r) => r.stato !== "in_attesa")];
}

/**
 * Chi altro è già assente (richiesta approvata) nei giorni di questa richiesta: serve a chi
 * approva per non lasciare l'azienda senza gente. Esclude chi ha fatto la richiesta.
 * Contano solo le assenze: un rimborso o uno straordinario approvato non toglie nessuno dal lavoro.
 */
export function colleghiGiaAssenti(richiesta: RichiestaPerElenco, tutte: RichiestaPerElenco[]): string[] {
  const nomi = new Set<string>();
  if (richiesta.tipo && !eAssenza(richiesta.tipo)) return [];
  for (const altra of tutte) {
    if (altra.id === richiesta.id || altra.stato !== "approvata" || (altra.tipo && !eAssenza(altra.tipo))) continue;
    const stessaPersona = (richiesta.profilo_id && altra.profilo_id === richiesta.profilo_id)
      || (richiesta.user_id && altra.user_id === richiesta.user_id);
    if (stessaPersona) continue;
    if (altra.data_inizio <= richiesta.data_fine && altra.data_fine >= richiesta.data_inizio) nomi.add(nomeRichiedente(altra));
  }
  return Array.from(nomi).sort((a, b) => a.localeCompare(b, "it"));
}

export type VistaRichieste = "da_decidere" | "approvate" | "chiuse" | "tutte";

export function vistaDi(stato: string): Exclude<VistaRichieste, "tutte"> {
  return stato === "in_attesa" ? "da_decidere" : stato === "approvata" ? "approvate" : "chiuse";
}

/**
 * Le righe di una vista, divise come le legge chi decide: prima quelle con la data già passata,
 * poi le altre; tra le approvate chi manca oggi, chi mancherà e lo storico. I gruppi vuoti non ci sono.
 */
export function gruppiRichieste<T extends RichiestaPerElenco>(vista: VistaRichieste, richieste: T[], oggi: string): { titolo: string; righe: T[] }[] {
  const righe = ordinaRichieste(vista === "tutte" ? richieste : richieste.filter((r) => vistaDi(r.stato) === vista));
  const gruppi = vista === "da_decidere" ? [
    { titolo: "Data già passata", righe: righe.filter((r) => r.data_fine < oggi) },
    { titolo: "Da decidere", righe: righe.filter((r) => r.data_fine >= oggi) },
  ] : vista === "approvate" ? [
    { titolo: "In corso oggi", righe: righe.filter((r) => r.data_inizio <= oggi && r.data_fine >= oggi) },
    { titolo: "Prossime", righe: righe.filter((r) => r.data_inizio > oggi).sort((a, b) => a.data_inizio.localeCompare(b.data_inizio)) },
    { titolo: "Passate", righe: righe.filter((r) => r.data_fine < oggi).sort((a, b) => b.data_inizio.localeCompare(a.data_inizio)) },
  ] : [{ titolo: "", righe }];
  return gruppi.filter((g) => g.righe.length > 0);
}
