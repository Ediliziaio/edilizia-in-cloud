/**
 * L'F24 del consulente letto dal PDF, messo in forma di riepilogo: le righe nell'ordine del modello,
 * il totale di ogni sezione, il saldo. Serve alla scheda e al PDF di riepilogo, che devono dire le
 * stesse cose con le stesse parole.
 */
export type SezioneF24 = "erario" | "inps" | "regioni" | "locali";

export interface RigaF24 {
  id: string; sezione: SezioneF24; codice: string; causale: string | null; ente: string | null;
  mese: number | null; anno: number | null; debito: number; credito: number;
}

export const ORDINE_SEZIONI: SezioneF24[] = ["erario", "inps", "regioni", "locali"];
export const NOME_SEZIONE: Record<SezioneF24, string> = { erario: "Erario", inps: "INPS", regioni: "Regione", locali: "Tributi locali" };

// Solo i codici di cui si è certi: gli altri restano col solo numero, senza inventare una descrizione.
const CODICI: Record<string, string> = {
  "1001": "Ritenute su redditi di lavoro dipendente", "3802": "Addizionale regionale IRPEF trattenuta",
  "3847": "Addizionale comunale IRPEF · acconto", "3848": "Addizionale comunale IRPEF · saldo",
};

const periodo = (r: RigaF24) => (r.mese && r.anno ? `${String(r.mese).padStart(2, "0")}/${r.anno}` : r.anno ? String(r.anno) : null);

export function descrizioneRiga(r: RigaF24): string {
  if (r.sezione === "inps") {
    const base = r.causale === "DM10" ? "Contributi INPS dei dipendenti (denuncia DM10), quota dipendente e datore" : r.causale === "CXX" ? "Contributi INPS dei collaboratori (gestione separata)" : null;
    return [base, periodo(r) && `periodo ${periodo(r)}`].filter(Boolean).join(" · ");
  }
  return [CODICI[r.codice], r.ente && (r.sezione === "locali" ? `comune ${r.ente}` : `regione ${r.ente}`), r.anno ? `anno ${r.anno}` : null, r.credito && !r.debito ? "credito compensato" : null].filter(Boolean).join(" · ");
}

export interface GruppoF24 { sezione: SezioneF24; nome: string; righe: RigaF24[]; debito: number; credito: number }

const cent = (n: number) => Math.round(n * 100) / 100;

/** Le sezioni che hanno righe, nell'ordine del modello, con i loro totali (arrotondati al centesimo). */
export function gruppiF24(righe: RigaF24[]): GruppoF24[] {
  return ORDINE_SEZIONI.flatMap((sezione) => {
    const rs = righe.filter((r) => r.sezione === sezione);
    if (!rs.length) return [];
    return [{ sezione, nome: NOME_SEZIONE[sezione], righe: rs, debito: cent(rs.reduce((x, r) => x + Number(r.debito || 0), 0)), credito: cent(rs.reduce((x, r) => x + Number(r.credito || 0), 0)) }];
  });
}

/** Rifiuta riepiloghi incompleti anche quando mancano debiti e crediti di pari importo. */
export function verificaRigheF24(righe: RigaF24[], v: { totale_debiti: number; totale_crediti: number; saldo: number }) {
  const cents = (n: number) => Math.round(Number(n) * 100);
  if (!righe.length || new Set(righe.map(r => r.id)).size !== righe.length ||
      righe.some(r => !ORDINE_SEZIONI.includes(r.sezione) || r.debito == null || r.credito == null)) return false;
  const debiti = righe.reduce((s, r) => s + cents(r.debito), 0);
  const crediti = righe.reduce((s, r) => s + cents(r.credito), 0);
  return debiti === cents(v.totale_debiti) && crediti === cents(v.totale_crediti) && debiti - crediti === cents(v.saldo);
}
