/**
 * Modelli di adempimenti ricorrenti che lo studio aggiunge ai clienti per un anno intero: diventano scadenze dello
 * studio con una chiave stabile («adempimento:modello:<codice>:<periodo>»), quindi riapplicare un modello non crea
 * doppioni. Date ordinarie di legge, spostate al primo giorno lavorativo; le proroghe dell'anno non ci sono: chi le
 * conosce corregge la data sulla singola scadenza. Modulo puro.
 */
import { feriale } from "./quadroStudio";

export interface ModelloAdempimento { codice: string; titolo: string; descrizione: string }
export interface ScadenzaModello { chiave: string; titolo: string; scadenza: string }

const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

export const MODELLI_ADEMPIMENTI: ModelloAdempimento[] = [
  { codice: "ritenute", titolo: "Ritenute e contributi dei dipendenti", descrizione: "F24 il 16 di ogni mese, per il mese prima (il 20 ad agosto)" },
  { codice: "cu", titolo: "Certificazione Unica", descrizione: "Invio entro il 16 marzo" },
  { codice: "dichiarazione-iva", titolo: "Dichiarazione IVA annuale", descrizione: "Entro il 30 aprile, per l'anno prima" },
  { codice: "770", titolo: "Modello 770", descrizione: "Entro il 31 ottobre, per l'anno prima" },
  { codice: "inail", titolo: "Autoliquidazione INAIL", descrizione: "Entro il 16 febbraio" },
  { codice: "inps-fissi", titolo: "Contributi INPS fissi (artigiani e commercianti)", descrizione: "16 febbraio, 16 maggio, 20 agosto, 16 novembre" },
  { codice: "imposte", titolo: "Saldo e acconti delle imposte", descrizione: "Saldo e primo acconto il 30 giugno, secondo acconto il 30 novembre" },
  { codice: "diritto-camerale", titolo: "Diritto camerale", descrizione: "Con il saldo delle imposte, il 30 giugno" },
  { codice: "bilancio", titolo: "Deposito del bilancio", descrizione: "Di norma il 30 maggio (30 giorni dall'approvazione entro il 30 aprile)" },
];

/** Le scadenze di un modello in un anno solare. Un codice sconosciuto non produce niente. */
export function scadenzeModello(codice: string, anno: number): ScadenzaModello[] {
  const k = (periodo: string) => `adempimento:modello:${codice}:${periodo}`;
  const voce = (periodo: string, titolo: string, mese: number, giorno: number): ScadenzaModello => ({ chiave: k(periodo), titolo, scadenza: feriale(anno, mese, giorno) });
  switch (codice) {
    case "ritenute":
      return Array.from({ length: 12 }, (_, m) => {
        const mese = (m + 11) % 12, annoRif = m === 0 ? anno - 1 : anno;
        return voce(`${annoRif}-${String(mese + 1).padStart(2, "0")}`, `Ritenute e contributi di ${MESI[mese]}`, m, m === 7 ? 20 : 16);
      });
    case "cu": return [voce(`${anno - 1}`, `Certificazione Unica ${anno - 1}`, 2, 16)];
    case "dichiarazione-iva": return [voce(`${anno - 1}`, `Dichiarazione IVA ${anno - 1}`, 3, 30)];
    case "770": return [voce(`${anno - 1}`, `Modello 770 ${anno - 1}`, 9, 31)];
    case "inail": return [voce(`${anno}`, `Autoliquidazione INAIL ${anno}`, 1, 16)];
    case "inps-fissi":
      return [voce(`${anno - 1}-r4`, `INPS fissi: 4ª rata ${anno - 1}`, 1, 16), voce(`${anno}-r1`, `INPS fissi: 1ª rata ${anno}`, 4, 16),
        voce(`${anno}-r2`, `INPS fissi: 2ª rata ${anno}`, 7, 20), voce(`${anno}-r3`, `INPS fissi: 3ª rata ${anno}`, 10, 16)];
    case "imposte":
      return [voce(`${anno}-saldo`, `Saldo ${anno - 1} e primo acconto ${anno} delle imposte`, 5, 30), voce(`${anno}-acconto2`, `Secondo acconto ${anno} delle imposte`, 10, 30)];
    case "diritto-camerale": return [voce(`${anno}`, `Diritto camerale ${anno}`, 5, 30)];
    case "bilancio": return [voce(`${anno - 1}`, `Deposito del bilancio ${anno - 1}`, 4, 30)];
    default: return [];
  }
}

/**
 * Le voci da mandare a studio_segna_scadenze per i clienti e i modelli scelti, senza quelle che lo studio ha già
 * (`esistenti`: «<azienda>|<chiave>»): così riapplicare non tocca stato, incaricato e note di ciò che c'è.
 */
export function vociDaModelli(aziende: string[], codici: string[], anno: number, esistenti: ReadonlySet<string>) {
  const scadenze = codici.flatMap((c) => scadenzeModello(c, anno));
  return aziende.flatMap((azienda) => scadenze.filter((s) => !esistenti.has(`${azienda}|${s.chiave}`)).map((s) => ({ azienda, ...s })));
}

/** Una chiave nata da un modello: non è «superata» se non compare nel calendario calcolato. */
export const daModello = (chiave: string | null) => !!chiave?.startsWith("adempimento:modello:");
