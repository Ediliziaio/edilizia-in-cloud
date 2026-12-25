/** Clienti, trattative e appuntamenti sul telefono: i conti che servono alle schermate, senza disegno. */
import { spostaGiorno } from "@/lib/programmazione/giornata";

/** Il numero da comporre: solo cifre e «+». Null se non c'è niente da comporre. */
export function numeroDaChiamare(telefono: string | null | undefined): string | null {
  const n = (telefono ?? "").replace(/[^\d+]/g, "");
  return n.replace(/\D/g, "").length >= 5 ? n : null;
}

/** Il percorso su Google Maps. Serve una via o un punto: con la sola città si arriverebbe in piazza. */
export function linkNaviga(dove: { via?: string | null; citta?: string | null; cap?: string | null; provincia?: string | null; intero?: string | null; lat?: number | null; lng?: number | null }): string | null {
  const scritto = dove.intero?.trim() || (dove.via?.trim() ? [dove.via, [dove.cap, dove.citta].filter(Boolean).join(" "), dove.provincia].map((x) => x?.trim()).filter(Boolean).join(", ") : "");
  const meta = dove.lat != null && dove.lng != null ? `${Number(dove.lat).toFixed(6)},${Number(dove.lng).toFixed(6)}` : scritto;
  return meta ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(meta)}` : null;
}

/** Quando va fatta la prossima azione, rispetto a oggi (date «AAAA-MM-GG»). */
export function quandoAzione(data: string | null | undefined, oggi: string): "ritardo" | "oggi" | "domani" | "dopo" | null {
  const g = data?.slice(0, 10);
  if (!g) return null;
  return g < oggi ? "ritardo" : g === oggi ? "oggi" : g === spostaGiorno(oggi, 1) ? "domani" : "dopo";
}

/** «Lavoro — Cliente» sul telefono si tagliava: il nome del cliente sta già sotto. */
export function titoloTrattativa(nome: string, cliente: string): string {
  return cliente && nome.includes(" — ") && nome.toLocaleLowerCase("it-IT").endsWith(cliente.toLocaleLowerCase("it-IT")) ? nome.slice(0, nome.lastIndexOf(" — ")) : nome;
}

const minuti = (o: string) => Number(o.slice(0, 2)) * 60 + Number(o.slice(3, 5));
const ore = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** Le mezz'ore da toccare, dalle 8 alle 19:30. L'ora già scelta fuori da queste resta visibile. */
export function mezzore(scelta?: string | null): string[] {
  const tutte = Array.from({ length: 24 }, (_, n) => ore(480 + n * 30));
  return scelta && !tutte.includes(scelta) ? [...tutte, scelta].sort() : tutte;
}

/** Quali mezz'ore sono già prese da un altro impegno del giorno. */
export function orePrese(impegni: { inizio: string | null; fine: string | null }[]): Set<string> {
  const prese = new Set<string>();
  for (const { inizio, fine } of impegni) {
    if (!inizio) continue;
    const da = minuti(inizio), a = fine && minuti(fine) > da ? minuti(fine) : da + 30;
    for (const m of mezzore()) if (minuti(m) < a && minuti(m) + 30 > da) prese.add(m);
  }
  return prese;
}
