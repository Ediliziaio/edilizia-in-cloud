import type { NotaPaghe } from "@/lib/paghe/modelloPrimaNota";
import type { SezioneF24 } from "@/lib/paghe/riepilogoF24";
import { formatCurrency } from "@/lib/formatters";

export type Nota = NotaPaghe;
export type Doc = { nota: Nota; hash: string; pdf?: string };
export type Riga = {
  nome: string;
  key: string;
  cent: number;
  codice: string | null;
  natura: string;
};
type Importi = Record<string, number>;
export type Preview = {
  blocchi: string[];
  creditiErario: number;
  residuoCxx: number;
  quotaInailCxx?: number;
  arrotondamentoCxx?: number;
  scarto: number;
  pagamento: null | { stato: string; pagato: number; collegato: boolean };
  voci: Riga[];
  coerente: boolean;
  tributi: Importi | null;
  attesi: Importi;
  /** Le righe dell'F24 che non riguardano le buste del mese: si registrano quando l'F24 si paga. */
  altri?: {
    sezione: SezioneF24;
    codice: string;
    causale: string | null;
    mese: number | null;
    anno: number | null;
    cent: number;
  }[];
  /** I tributi del personale con un importo diverso fra prospetto e F24. */
  diverse?: string[];
};

/** Risposta di `paghe_mese(…, 'prova')`: la conferma vera eseguita e annullata dal server. */
export type Prova = {
  ok: boolean;
  errore?: string;
  giaRegistrata?: boolean;
  documentazioneSimulata?: boolean;
  righe?: { conto: string; descrizione: string; voce: string; dare: number; avere: number }[];
  storno?: null | {
    numero: number;
    righe: { conto: string; descrizione: string; dare: number; avere: number }[] | null;
  };
  saldi?: { conto: string; descrizione: string; prima: number; dopo: number }[];
  contiSimulati?: { catalogo: string; conto: string; descrizione: string }[];
};

/** Risposta della conferma: con `giaRegistrata` era una ripetizione di una conferma già riuscita. */
export type EsitoConferma = { id: string; numero?: number; giaRegistrata?: boolean };

export const euro = (cent: number) => formatCurrency(cent / 100);
export const campo = "rounded-md border bg-background p-2 text-sm";
export const primario =
  "rounded-md bg-primary text-primary-foreground px-4 py-2 disabled:opacity-40";
