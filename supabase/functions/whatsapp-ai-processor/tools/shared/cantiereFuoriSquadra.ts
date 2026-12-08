// Cantieri non assegnati (07/12/2026): l'operaio o il capo nomina un cantiere su cui
// nessuno l'ha messo in squadra. Se l'azienda lo permette (Impostazioni → Rapportini e
// presenze → «Cantieri non assegnati»), il bot cerca SOLO il cantiere nominato tra le
// commesse aperte dell'azienda — mai un elenco di quelle degli altri — e propone di
// aggiungere la persona per quel giorno. La regola vera sta nel database
// (campo_puo_autoassegnarsi / campo_autoassegna_cantiere).

import { cercaCommesseUfficio, type CommessaAperta } from "./cantieriAperti.ts";
import type { ToolCtx } from "./types.ts";

const normalizza = (v: string) => v.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, " ").trim();
const PAROLE_VUOTE = new Set(["cantiere", "cliente", "commessa", "viale", "piazza", "corso", "lavoro", "lavorato", "oggi", "ieri", "presso", "dalla", "dallo", "dove", "sono", "stato"]);

export type PermessoAutoassegnazione = "si" | "solo_capi" | "solo_ufficio";

export async function permessoAutoassegnazione(ctx: ToolCtx): Promise<PermessoAutoassegnazione> {
  if (ctx.kind !== "operaio" || !ctx.user_id) return "solo_ufficio";
  const { data, error } = await ctx.supabase.rpc("campo_puo_autoassegnarsi", {
    p_company_id: ctx.company_id, p_user_id: ctx.user_id,
  });
  if (error) return "solo_ufficio";
  return data === "si" || data === "solo_capi" ? data : "solo_ufficio";
}

export function etichettaCommessa(c: Pick<CommessaAperta, "order_code" | "client_name" | "description" | "indirizzo_lavori">): string {
  return [c.order_code, c.client_name || c.description, c.indirizzo_lavori].filter(Boolean).join(" · ").slice(0, 140);
}

/** Le commesse aperte dell'azienda che corrispondono al nome detto (anche con un refuso). */
export async function cercaCantiereNominato(ctx: ToolCtx, testo: string): Promise<CommessaAperta[]> {
  const t = testo.trim().slice(0, 120);
  if (t.length < 3) return [];
  const diretti = await cercaCommesseUfficio(ctx, t).catch((): CommessaAperta[] => []);
  if (diretti.length === 1) return diretti;
  // Frase intera («Marchetti viale Europa 22 Bergamo»): si cerca parola per parola e vince la
  // commessa che ne contiene di più; a pari merito nessuna scelta automatica.
  const parole = [...new Set(normalizza(t).split(" ").filter((p) => p.length >= 4 && !PAROLE_VUOTE.has(p)))].slice(0, 5);
  if (parole.length > 1) {
    const perParola = await Promise.all(parole.map((p) => cercaCommesseUfficio(ctx, p).catch((): CommessaAperta[] => [])));
    const tutte = new Map([...diretti, ...perParola.flat()].map((c) => [c.id, c]));
    const punteggi = [...tutte.values()].map((c) => {
      const testo = " " + normalizza([c.order_code, c.client_name, c.description, c.indirizzo_lavori].filter(Boolean).join(" ")) + " ";
      return { c, punti: parole.filter((p) => testo.includes(p)).length };
    }).sort((a, b) => b.punti - a.punti);
    if (punteggi.length && punteggi[0].punti >= 2) return punteggi.filter((x) => x.punti === punteggi[0].punti).map((x) => x.c).slice(0, 5);
  }
  if (diretti.length) return diretti.slice(0, 5);
  const { data } = await ctx.supabase.rpc("search_cantieri_by_trigram", {
    p_company_id: ctx.company_id, p_query: t, p_limit: 3,
  });
  const buoni = ((data ?? []) as Array<{ id: string; similarity: number }>).filter(m => m.similarity > 0.35);
  if (!buoni.length) return [];
  const { data: righe } = await ctx.supabase.from("orders")
    .select("id, order_code, description, client_name, indirizzo_lavori, status, work_start_date, work_end_date, updated_at")
    .eq("company_id", ctx.company_id).is("deleted_at", null).in("id", buoni.map(m => m.id));
  return ((righe ?? []) as CommessaAperta[]).filter(o => !["completato", "chiuso", "annullato", "archiviato"]
    .includes(String(o.status ?? "").toLowerCase()));
}

/**
 * Testo per chi ha nominato un cantiere non suo. Null se l'azienda non lo permette:
 * allora vale il messaggio di sempre («chiedi all'ufficio l'assegnazione»).
 */
export async function propostaFuoriSquadra(ctx: ToolCtx, hint: string | undefined): Promise<string | null> {
  const permesso = await permessoAutoassegnazione(ctx);
  if (permesso === "solo_ufficio") return null;
  if (permesso === "solo_capi") {
    return "Non sei in squadra su quel cantiere. Nella tua azienda solo i capisquadra possono aggiungersi da soli: chiedi al capo o all’ufficio.";
  }
  if (!hint?.trim()) {
    return "Non hai cantieri assegnati per oggi. Dimmi in quale cantiere sei (indirizzo, cliente o codice) e ti aggiungo.";
  }
  const trovati = await cercaCantiereNominato(ctx, hint);
  if (trovati.length === 1) {
    return `NON_IN_SQUADRA: non sei in squadra sul cantiere ${etichettaCommessa(trovati[0])} (id ${trovati[0].id}). ` +
      "Proponi con chiedi_conferma di aggiungerlo per oggi (azione aggiungimi_al_cantiere, cantiere_id = quell'id), poi riprendi la sua richiesta.";
  }
  if (trovati.length > 1) {
    return "Quale cantiere intendi?\n" + trovati.map(c => "• " + etichettaCommessa(c)).join("\n") +
      "\nRispondi con il codice o l’indirizzo.";
  }
  return `Non trovo nessun cantiere aperto che corrisponda a «${hint.trim().slice(0, 60)}». Indica l’indirizzo, il cliente o il codice della commessa.`;
}

/**
 * Per la conferma congelata: il solo cantiere nominato, aperto, non tra i suoi, e solo
 * se l'azienda lascia aggiungersi da sé questa persona. Altrimenti null (vale il flusso di sempre).
 */
export async function cantiereFuoriSquadraUnico(ctx: ToolCtx, hint: string, suoi: string[]):
  Promise<{ id: string; titolo: string; dettaglio: string } | null> {
  if (hint.trim().length < 3 || await permessoAutoassegnazione(ctx) !== "si") return null;
  const tutti = await cercaCantiereNominato(ctx, hint);
  // Se tra i migliori c'è anche un suo cantiere, il nome non indica un cantiere «altro».
  if (tutti.some((c) => suoi.includes(c.id))) return null;
  const trovati = tutti;
  if (trovati.length !== 1) return null;
  const c = trovati[0];
  return { id: c.id, titolo: (c.order_code || c.client_name || c.description || "Cantiere").slice(0, 24),
    dettaglio: [c.client_name || c.description, c.indirizzo_lavori].filter(Boolean).join(" · ").slice(0, 72) };
}
