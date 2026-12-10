/**
 * Il registro delle ritenute bancarie sui bonifici parlanti, da stampare (30/11/2026).
 *
 * La scheda esportava già il CSV delle righe filtrate, ma non c'era il foglio da portare allo
 * studio insieme alle certificazioni della banca. Stessa testata degli altri documenti
 * contabili; il foglio dice da sé che non è un credito fiscale già utilizzabile.
 */
import { htmlDocumentoContabile, type AziendaIntestazione } from "./documentoContabile";
import { dataIt } from "./registroF24";

export interface RigaRitenutaBonifico {
  data_accredito: string;
  numero_fattura?: string | null;
  banca?: string | null;
  riferimento?: string | null;
  lordo: number | string;
  ritenuta: number | string;
  commissioni: number | string;
  netto: number | string;
  stato: string;
  certificazione?: string | null;
}

const euro = (n: number | string): string =>
  new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" } as Intl.NumberFormatOptions).format(Number(n) || 0);
const cent = (n: number | string) => Math.round((Number(n) || 0) * 100);

const STATI: Record<string, string> = {
  verificata: "Da certificare", certificata: "Certificata", stornata: "Stornata",
};
export const statoRitenuta = (s: string): string => STATI[s] ?? s;

export function totaliRitenuteBonifici(righe: readonly RigaRitenutaBonifico[]) {
  const somma = (f: (r: RigaRitenutaBonifico) => number | string, filtro: (r: RigaRitenutaBonifico) => boolean = () => true) =>
    righe.filter(filtro).reduce((t, r) => t + cent(f(r)), 0) / 100;
  const attive = (r: RigaRitenutaBonifico) => r.stato !== "stornata";
  return {
    righe: righe.length,
    lordo: somma((r) => r.lordo, attive),
    ritenuta: somma((r) => r.ritenuta, attive),
    certificata: somma((r) => r.ritenuta, (r) => r.stato === "certificata"),
    netto: somma((r) => r.netto, attive),
  };
}

export function htmlRitenuteBonifici(d: {
  azienda: AziendaIntestazione;
  periodo: string;
  righe: readonly RigaRitenutaBonifico[];
  filtrato?: boolean;
}): string {
  const t = totaliRitenuteBonifici(d.righe);
  return htmlDocumentoContabile<RigaRitenutaBonifico>({
    titolo: "Ritenute bancarie sui bonifici parlanti",
    periodo: d.periodo,
    sottotitolo: [
      "Ritenute d'acconto trattenute dalla banca sugli incassi del periodo, per data di accredito. Da riscontrare con le certificazioni bancarie: non sono un credito fiscale già utilizzabile.",
      d.filtrato ? "Elenco filtrato: non comprende tutte le righe del periodo." : "",
    ].filter(Boolean).join(" "),
    azienda: d.azienda,
    orientamento: "orizzontale",
    riepilogo: [
      { etichetta: "Righe", valore: String(t.righe) },
      { etichetta: "Ritenute del periodo", valore: euro(t.ritenuta) },
      { etichetta: "Con certificazione", valore: euro(t.certificata) },
    ],
    colonne: [
      { intestazione: "Accredito", valore: (r) => dataIt(r.data_accredito), compatta: true, larghezza: "10%" },
      { intestazione: "Fattura", valore: (r) => String(r.numero_fattura ?? ""), larghezza: "14%" },
      { intestazione: "Banca", valore: (r) => String(r.banca ?? ""), larghezza: "16%" },
      { intestazione: "TRN/CRO", valore: (r) => String(r.riferimento ?? ""), larghezza: "14%" },
      { intestazione: "Lordo saldato", valore: (r) => euro(r.lordo), allinea: "destra", compatta: true, larghezza: "11%" },
      { intestazione: "Ritenuta", valore: (r) => euro(r.ritenuta), allinea: "destra", compatta: true, larghezza: "10%" },
      { intestazione: "Commissioni", valore: (r) => euro(r.commissioni), allinea: "destra", compatta: true, larghezza: "9%" },
      { intestazione: "Netto banca", valore: (r) => euro(r.netto), allinea: "destra", compatta: true, larghezza: "10%" },
      { intestazione: "Stato", valore: (r) => statoRitenuta(r.stato), larghezza: "6%" },
    ],
    righe: d.righe,
    totali: [
      { etichetta: "Lordo saldato", valore: euro(t.lordo) },
      { etichetta: "Netto accreditato", valore: euro(t.netto) },
      { etichetta: "Totale ritenute del periodo", valore: euro(t.ritenuta), forte: true },
    ],
    vuoto: "Nessuna ritenuta bancaria nel periodo.",
  });
}
