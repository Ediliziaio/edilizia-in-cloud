/** Andamento mensile del cliente: somme dell'anno e confronto onesto con l'anno prima. Modulo puro. */
import { variazione } from "@/lib/periodoReport";

export interface MeseCliente {
  mese: string; emesse: number; emesse_imponibile: number; emesse_iva: number;
  ricevute: number; ricevute_imponibile: number; ricevute_iva: number; da_contabilizzare: number; chiuso: boolean;
}
export interface RigaScaduto { id: string; verso: "entrata" | "uscita"; descrizione: string | null; scadenza: string; residuo: number; quante: number; totale: number }

type Campo = "emesse" | "emesse_imponibile" | "emesse_iva" | "ricevute" | "ricevute_imponibile" | "ricevute_iva" | "da_contabilizzare";

export function annoCliente(righe: MeseCliente[], anno: number, oggi = new Date()) {
  const mesi = righe.filter((r) => r.mese.startsWith(String(anno)));
  const prima = righe.filter((r) => r.mese.startsWith(String(anno - 1)));
  // Un mese a metà non si confronta con un mese intero: contano solo i mesi finiti.
  const finiti = anno < oggi.getFullYear() ? 12 : anno > oggi.getFullYear() ? 0 : oggi.getMonth();
  const somma = (elenco: MeseCliente[], campo: Campo) => Math.round(elenco.reduce((t, r) => t + Number(r[campo]), 0) * 100) / 100;
  return {
    mesi, prima, finiti,
    totale: (campo: Campo) => somma(mesi, campo),
    /** «+12% sui primi 11 mesi del 2025», o null quando non c'è con cosa confrontare. */
    confronto: (campo: Campo): string | null => {
      const d = variazione(somma(mesi.slice(0, finiti), campo), somma(prima.slice(0, finiti), campo));
      if (d === null || finiti === 0) return null;
      const quando = finiti === 12 ? `sul ${anno - 1}` : finiti === 1 ? `su gennaio ${anno - 1}` : `sui primi ${finiti} mesi del ${anno - 1}`;
      return `${d > 0 ? "+" : ""}${d}% ${quando}`;
    },
  };
}

/** Le pagine del gestionale che servono allo studio. */
export const PAGINE_CLIENTE = [
  { label: "Fatture emesse", pagina: "/azienda/documenti" },
  { label: "Fatture ricevute", pagina: "/azienda/documenti/fatture-ricevute" },
  { label: "Registri e liquidazione IVA", pagina: "/azienda/documenti?tab=fiscalita&sezione=iva" },
  { label: "Prima nota", pagina: "/azienda/prima-nota" },
  { label: "Contabilità generale", pagina: "/azienda/contabilita-generale" },
  { label: "Scadenzario", pagina: "/azienda/scadenzario" },
  { label: "Tesoreria", pagina: "/azienda/tesoreria" },
  { label: "Controllo di gestione", pagina: "/azienda/controllo-gestione" },
] as const;
