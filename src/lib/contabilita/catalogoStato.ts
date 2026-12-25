import type { ContoContabile } from "./libroGiornale";

export type VoceCatalogo = Pick<ContoContabile, "codice" | "descrizione" | "natura"> & {
  sezione: string;
  voce: string;
  mastro: string | null;
  // Calcolato dal database (contabilita_catalogo_stato), con la stessa regola che usa per creare.
  stato:
    | "in_piano"
    | "equivalente"
    | "disattivato"
    | "codice_occupato"
    | "mastro"
    | "aggiungibile";
  codice_conto?: string;
  descrizione_conto?: string;
  codice_libero?: string | null;
};

// Che cosa dice la riga, e quale scelta manda al server se la si spunta.
export function rigaCatalogo(m: VoceCatalogo): {
  testo: string;
  scelta?: string;
  selezionabile: boolean;
} {
  switch (m.stato) {
    case "in_piano":
      return { testo: "Nel piano", selezionabile: false };
    case "equivalente":
      return {
        testo: `Già nel piano come ${m.codice_conto} · ${m.descrizione_conto}`,
        selezionabile: false,
      };
    case "disattivato":
      return {
        testo: `Riattiva ${m.codice_conto} · ${m.descrizione_conto}`,
        scelta: "riattiva",
        selezionabile: true,
      };
    case "codice_occupato":
      return m.codice_libero
        ? {
            testo: `${m.codice} è di «${m.descrizione_conto}»: crea come ${m.codice_libero}`,
            scelta: m.codice_libero,
            selezionabile: true,
          }
        : { testo: "Codice occupato", selezionabile: false };
    case "mastro":
      return { testo: `Manca il mastro ${m.mastro}`, selezionabile: false };
    default:
      return { testo: "", selezionabile: true };
  }
}
