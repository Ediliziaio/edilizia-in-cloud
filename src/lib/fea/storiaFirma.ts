import { toValidFirmaDate } from "@/lib/fea/firmaElettronicaHub";

type Tono = "ok" | "errore" | "neutro";
/** Gli eventi del registro della firma con le parole di chi lavora in ufficio (l'elenco è il vincolo di fea_audit_log). */
export const EVENTI_FIRMA: Record<string, { testo: string; tono: Tono }> = {
  sessione_creata: { testo: "Richiesta creata", tono: "neutro" },
  link_inviato: { testo: "Link inviato al firmatario", tono: "neutro" },
  link_aperto: { testo: "Link aperto", tono: "neutro" },
  documento_visualizzato: { testo: "Documento visualizzato", tono: "neutro" },
  otp_inviato: { testo: "Codice richiesto", tono: "neutro" },
  otp_verificato: { testo: "Codice corretto", tono: "ok" },
  otp_fallito: { testo: "Codice sbagliato", tono: "errore" },
  tentativi_esauriti: { testo: "Tentativi esauriti", tono: "errore" },
  recesso_accettato: { testo: "Diritto di recesso accettato", tono: "neutro" },
  clausola_approvata: { testo: "Clausole approvate", tono: "neutro" },
  identita_registrata: { testo: "Identità registrata", tono: "neutro" },
  dichiarazione_accettata: { testo: "Condizioni della firma avanzata accettate", tono: "neutro" },
  documento_congelato: { testo: "Documento bloccato per la firma", tono: "neutro" },
  firma_completata: { testo: "Documento firmato", tono: "ok" },
  firma_rifiutata: { testo: "Documento rifiutato", tono: "errore" },
  certificato_generato: { testo: "PDF firmato pronto", tono: "ok" },
  prove_conservate: { testo: "Prove della firma archiviate", tono: "ok" },
  email_copia_inviata: { testo: "Copia inviata via email", tono: "neutro" },
  sessione_scaduta: { testo: "Richiesta scaduta", tono: "errore" },
};

export interface EventoFirma { id: string; evento: string; created_at: string }
/** Lo stesso evento ripetuto di fila (dieci aperture del link) è una riga sola, con quante volte e l'ultima data. */
export function storiaCompatta(eventi: EventoFirma[]) {
  const righe: Array<EventoFirma & { volte: number }> = [];
  for (const e of eventi) {
    const ultima = righe.at(-1);
    if (ultima?.evento === e.evento) { ultima.volte += 1; ultima.created_at = e.created_at; } else righe.push({ ...e, volte: 1 });
  }
  return righe;
}

/** Giorni di calendario passati da una data (0 = oggi); null se la data non c'è. */
export function giorniDa(iso: unknown, adesso = new Date()): number | null {
  const data = toValidFirmaDate(iso);
  if (!data) return null;
  const giorno = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.max(0, Math.round((giorno(adesso) - giorno(data)) / 86_400_000));
}

/** Prima chi deve ancora firmare (chi scade prima in cima), poi il resto nell'ordine in cui arriva. */
export function primaChiDeveFirmare<T extends { expires_at: string | null }>(righe: T[], daFirmare: (r: T) => boolean): T[] {
  const scade = (r: T) => toValidFirmaDate(r.expires_at)?.getTime() ?? Infinity;
  const aperte = righe.filter(daFirmare).sort((a, b) => (scade(a) === scade(b) ? 0 : scade(a) - scade(b)));
  return [...aperte, ...righe.filter((r) => !daFirmare(r))];
}

/** Il promemoria per il cliente: in italiano, con il link dentro (prima diceva di cercarlo nell'email vecchia). */
export function testoSollecito({ nome, documento, link, scadenza }: { nome?: string | null; documento: string; link: string; scadenza?: string | null }) {
  const data = toValidFirmaDate(scadenza)?.toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" });
  return [
    nome?.trim() ? `Buongiorno ${nome.trim()},` : "Buongiorno,", "",
    `le ricordiamo che il documento «${documento}» aspetta la sua firma.`,
    "Può leggerlo e firmarlo da qui:", link,
    ...(data ? ["", `Il link vale fino al ${data}.`] : []),
    "", "Grazie.",
  ].join("\n");
}
