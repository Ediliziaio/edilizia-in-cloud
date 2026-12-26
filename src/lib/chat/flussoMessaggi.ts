/**
 * Come si leggono i messaggi in colonna: giorni, messaggi vicini della stessa persona, punto a cui si era arrivati.
 * Solo calcolo, senza schermo: lo provano i test.
 */
interface MessaggioBase { id: string; sender_id: string; created_at: string }

/** Oltre questa pausa il nome e l'ora tornano, anche se scrive la stessa persona. */
export const PAUSA_GRUPPO_MS = 5 * 60_000;

export interface RigaFlusso<M> {
  msg: M;
  /** Primo messaggio del giorno: sopra va la data. */
  nuovoGiorno: boolean;
  /** Sopra va «Nuovi messaggi». */
  primoNonLetto: boolean;
  /** Primo del gruppo: porta nome, foto e ora. */
  primoDelGruppo: boolean;
}

const stessoGiorno = (a: string, b: string) => new Date(a).toDateString() === new Date(b).toDateString();

/** Il primo messaggio di un collega dopo l'ultima lettura. `undefined` = non si sa, quindi nessun segno. */
export function primoNonLetto<M extends MessaggioBase>(messaggi: M[], ultimaLettura: string | null | undefined, io: string | undefined): string | null {
  if (ultimaLettura === undefined) return null;
  return messaggi.find((m) => m.sender_id !== io && dopoDi(m.created_at, ultimaLettura))?.id ?? null;
}

function microsecondi(iso: string): number {
  const cifre = /\.(\d+)/.exec(iso)?.[1] ?? "";
  return Number(cifre.padEnd(6, "0").slice(0, 6));
}

export function componiFlusso<M extends MessaggioBase>(messaggi: M[], idPrimoNonLetto: string | null): RigaFlusso<M>[] {
  return messaggi.map((msg, i) => {
    const prima = messaggi[i - 1];
    const nuovoGiorno = !prima || !stessoGiorno(prima.created_at, msg.created_at);
    const segno = msg.id === idPrimoNonLetto;
    const primoDelGruppo = nuovoGiorno || segno || prima.sender_id !== msg.sender_id
      || Date.parse(msg.created_at) - Date.parse(prima.created_at) > PAUSA_GRUPPO_MS;
    return { msg, nuovoGiorno, primoNonLetto: segno, primoDelGruppo };
  });
}

export type PezzoTesto = { tipo: "testo" | "menzione" | "link"; testo: string };

/** Divide un testo in parole normali, collegamenti e nomi citati. Un nome vale solo se è di una persona della chat. */
export function pezziDiTesto(testo: string, nomi: string[]): PezzoTesto[] {
  const scappa = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const validi = Array.from(new Set(nomi.map((n) => n.trim()).filter(Boolean))).sort((a, b) => b.length - a.length);
  const menzioni = validi.length ? `|@(?:${validi.map(scappa).join("|")})(?![\\p{L}\\p{N}])` : "";
  const cerca = new RegExp(`https?://[^\\s<>"]*[^\\s<>".,;:!?)\\]'»]${menzioni}`, "giu");
  const pezzi: PezzoTesto[] = [];
  let da = 0;
  for (const trovato of testo.matchAll(cerca)) {
    if (trovato.index > da) pezzi.push({ tipo: "testo", testo: testo.slice(da, trovato.index) });
    pezzi.push({ tipo: trovato[0].startsWith("@") ? "menzione" : "link", testo: trovato[0] });
    da = trovato.index + trovato[0].length;
  }
  if (da < testo.length) pezzi.push({ tipo: "testo", testo: testo.slice(da) });
  return pezzi;
}

/** Vero se `a` è dopo `b`, contando anche i milionesimi di secondo che `Date.parse` butta via. */
export function dopoDi(a: string, b: string | null | undefined): boolean {
  if (!b) return true;
  const differenza = Date.parse(a) - Date.parse(b);
  return differenza !== 0 ? differenza > 0 : microsecondi(a) > microsecondi(b);
}

/**
 * Chi è citato con @. Vale il nome intero o il solo nome, anche con gli accenti e con altro testo dopo: prima «@Giulia puoi
 * passare» non avvisava nessuno, perché cercava una persona che si chiamasse «Giulia puoi».
 */
export function personeCitate(testo: string, persone: { id: string; first_name?: string | null; last_name?: string | null }[]): string[] {
  const nomiDi = (p: { first_name?: string | null; last_name?: string | null }) => [`${p.first_name ?? ""} ${p.last_name ?? ""}`.trim(), (p.first_name ?? "").trim()];
  const trovati = new Set(pezziDiTesto(testo, persone.flatMap(nomiDi)).filter((x) => x.tipo === "menzione").map((x) => x.testo.slice(1).toLowerCase()));
  return persone.filter((p) => nomiDi(p).some((n) => n && trovati.has(n.toLowerCase()))).map((p) => p.id);
}
