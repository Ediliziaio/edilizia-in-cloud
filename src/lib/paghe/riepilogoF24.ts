/**
 * L'F24 del consulente letto dal PDF, messo in forma di riepilogo: le righe nell'ordine del modello,
 * il totale di ogni sezione, il saldo. Serve alla scheda e al PDF di riepilogo, che devono dire le
 * stesse cose con le stesse parole.
 */
export type SezioneF24 = "erario" | "inps" | "regioni" | "locali" | "inail";

export interface RigaF24 {
  id: string; sezione: SezioneF24; codice: string; causale: string | null; ente: string | null;
  mese: number | null; anno: number | null; debito: number; credito: number;
}

export const ORDINE_SEZIONI: SezioneF24[] = ["erario", "inps", "regioni", "locali", "inail"];
export const NOME_SEZIONE: Record<SezioneF24, string> = { erario: "Erario", inps: "INPS", regioni: "Regione", locali: "Tributi locali", inail: "INAIL" };

// Solo i codici di cui si è certi: gli altri restano col solo numero, senza inventare una descrizione.
const CODICI: Record<string, string> = {
  "1001": "Ritenute su redditi di lavoro dipendente", "3802": "Addizionale regionale IRPEF trattenuta",
  "3847": "Addizionale comunale IRPEF · acconto", "3848": "Addizionale comunale IRPEF · saldo",
  "1002": "Ritenute su emolumenti arretrati", "1012": "Ritenute su indennità di fine rapporto",
  "1040": "Ritenute su redditi di lavoro autonomo",
  "1627": "Eccedenza di ritenute su lavoro dipendente", "1628": "Eccedenza di ritenute su lavoro autonomo",
  "1630": "Interessi sulle rate del 730", "1631": "Imposte rimborsate ai dipendenti con il 730",
  "1712": "Imposta sulla rivalutazione del TFR · acconto", "1713": "Imposta sulla rivalutazione del TFR · saldo",
  "3796": "Addizionale regionale rimborsata con il 730", "3797": "Addizionale comunale rimborsata con il 730",
  "3803": "Addizionale regionale del 730", "3845": "Addizionale comunale del 730 · acconto", "3846": "Addizionale comunale del 730 · saldo",
  "4730": "IRPEF del 730 · acconto", "4731": "IRPEF del 730 · saldo",
  "2001": "IRES · acconto, prima rata", "2002": "IRES · acconto, seconda rata", "2003": "IRES · saldo",
  "3800": "IRAP · saldo", "3812": "IRAP · acconto, prima rata", "3813": "IRAP · acconto, seconda rata",
  "3918": "IMU · altri fabbricati",
  ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String(6001 + i), "IVA mensile"])),
};

const periodo = (r: RigaF24) => (r.mese && r.anno ? `${String(r.mese).padStart(2, "0")}/${r.anno}` : r.anno ? String(r.anno) : null);

export function descrizioneRiga(r: RigaF24): string {
  if (r.sezione === "inps") {
    const base = r.causale === "DM10" ? "Contributi INPS dei dipendenti (denuncia DM10), quota dipendente e datore" : r.causale === "CXX" ? "Contributi INPS dei collaboratori (gestione separata)" : null;
    return [base, periodo(r) && `periodo ${periodo(r)}`].filter(Boolean).join(" · ");
  }
  if (r.sezione === "inail") return ["Premi INAIL", r.ente && `sede ${r.ente}`, r.anno ? `anno ${r.anno}` : null, r.credito && !r.debito ? "credito compensato" : null].filter(Boolean).join(" · ");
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

const DEL_PERSONALE = new Set([
  "1001", "1002", "1012", "1066", "1075", "4201", "1655", "1701", "1702", "1703", "1704", "3802", "3847", "3848",
  "1630", "1631", "1633", "1634", "1845", "1846", "3796", "3797", "3803", "3845", "3846", "4730", "4731",
]);
/** Crediti che nel modello hanno solo l'anno d'imposta: rimborsi del 730 ed eccedenze di ritenute. */
export const CREDITI_ERARIO = new Set(["1627", "1628", "1631", "1669", "1671", "3796", "3797", "6781", "6782"]);
const STESSO_PERIODO = new Set(["1001", "1002", "1012", "1075", "1655", "1701", "1702", "1703", "1704", "3847", "4730"]);

/** Il codice con cui una riga si confronta col prospetto: per l'INPS la causale, e C10 è la stessa contribuzione di CXX. */
export const codiceTributo = (r: Pick<RigaF24, "sezione" | "codice" | "causale">) =>
  r.sezione === "inps" ? (r.causale === "C10" ? "CXX" : r.causale || r.codice) : r.codice;

/**
 * Le righe di un F24 da confrontare col prospetto paghe del mese e quelle che non c'entrano (IVA, ritenute dei
 * professionisti, INAIL, periodi diversi). È la regola di `private.paghe_f24_del_mese`: se cambia lì, cambia qui.
 */
export function righeDelleBuste<R extends Pick<RigaF24, "sezione" | "codice" | "causale" | "mese" | "anno">>(righe: R[], anno: number, mese: number, attesi: Record<string, number>): { paghe: { codice: string; riga: R }[]; altri: R[] } {
  const paghe: { codice: string; riga: R }[] = [];
  const altri: R[] = [];
  for (const riga of righe) {
    const codice = codiceTributo(riga);
    const personale = riga.sezione === "inps" ? codice === "DM10" || codice === "CXX" : DEL_PERSONALE.has(codice);
    const [a, m] = [riga.anno, riga.mese];
    const delMese = a != null && (
      codice === "1712" || codice === "1713" ? a === anno || a === anno - 1
        : CREDITI_ERARIO.has(codice) || codice === "1633" || codice === "1634" ? (m ?? mese) === mese && a <= anno
          : riga.sezione === "inps" || STESSO_PERIODO.has(codice) ? m === mese && a === anno
            : m === mese && (a === anno || a === anno - 1));
    if ((personale || Object.hasOwn(attesi, codice)) && delMese) paghe.push({ codice, riga });
    else altri.push(riga);
  }
  return { paghe, altri };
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
