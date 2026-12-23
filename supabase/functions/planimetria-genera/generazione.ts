// Ciò che la generazione sa e il documento della pianta non tiene: come è
// stata fissata la scala, cosa controllare, lo sfondo DXF da ricalcare. Esce
// accanto alla pianta (modello della fase 1, shared/planimetrie/modello.ts).

import type { Planimetria, Punto } from "../../../shared/planimetrie/modello.ts";
import type { StatoDiFatto } from "../../../shared/planimetrie/statoDiFatto.ts";

export type IngressoGenerazione =
  | "documento"      // PDF/immagine di una pianta (catastale, geometra)
  | "schizzo"        // foto di uno schizzo a mano con misure
  | "descrizione"    // descrizione a parole
  | "sopralluogo"    // elenco stanze del sopralluogo
  | "rilievo"        // sopralluogo: misure dettate o scritte, foto delle stanze, schizzo facoltativo
  | "dxf";           // DXF come sfondo da ricalcare

/** Come è stata fissata la scala del disegno. */
export interface ScalaPianta {
  /** quota_letta: da una quota scritta sul documento; superficie_letta: dai mq scritti;
   *  porte: provvisoria, dalle porte larghe 80 cm; misura_utente: confermata da una persona;
   *  in_metri: il modello ha lavorato direttamente in metri (schizzo, descrizione, sopralluogo). */
  metodo: "quota_letta" | "superficie_letta" | "porte" | "misura_utente" | "in_metri";
  /** Centimetri per pixel dell'immagine; 1 con in_metri. */
  cm_per_unita: number;
  /** Vero finché una persona non ha confermato almeno una misura. */
  da_confermare: boolean;
}

export interface SfondoDxf {
  path: string;
  unita: "mm" | "cm" | "m" | "sconosciuta";
  /** Fattore per portare le coordinate del DXF in cm. */
  cm_per_unita: number;
  estensione: { min: Punto; max: Punto } | null;
}

export interface InfoGenerazione {
  ingresso: IngressoGenerazione;
  scala: ScalaPianta | null;
  /** Frasi semplici per l'utente: cosa controllare. */
  avvisi: string[];
  /** Aperture leggibili ma fuori dai muri o sovrapposte: da correggere in una seconda lettura. */
  aperture_da_rivedere?: number;
  /** Catene di quote del foglio che non fanno la larghezza o la profondità disegnata. */
  catene_da_rivedere?: string[];
  /** Segmenti sul documento originale, prima di scala e aggancio ai muri. Solo per il controllo visivo. */
  aperture_sorgente?: Array<{ id: string; tipo: string; da: [number, number]; a: [number, number]; sistema: "immagine" | "metri"; larghezzaScrittaCm?: number }>;
  /** Oggetti letti da una lettera sola («D.»): escono dal disegno e diventano una domanda, con il loro posto. */
  sigle_da_chiarire?: Array<{ id: string; scritta: string; possibili: string[] }>;
  verifica_aperture?: { controllate: boolean; confermate: number; escluse: number; dubbie: number };
  /** Contorni che non tornano con i metri quadri scritti nella stanza. */
  superfici_da_rivedere?: Array<{ locale_id: string; nome: string; scritta: number; calcolata: number }>;
  /** Controllore della disposizione: quanti giri del modello e quanti difetti sono rimasti. */
  controllo_disposizione?: { giri: number; rimasti: number };
  sorgente_path: string | null;
  sfondo_dxf: SfondoDxf | null;
  /** Superficie scritta sul documento per locale (id → mq), per il confronto. */
  superfici_scritte: Record<string, number>;
  /** Rilievo con le foto: ciò che si vede oggi nei locali (sanitari, calorifero, rivestimento…). Sempre stimato. */
  stato_di_fatto?: StatoDiFatto;
}

export interface PiantaGenerata {
  planimetria: Planimetria;
  generazione: InfoGenerazione;
}

/** Origine della versione salvata (planimetrie_versioni.origine). */
export function origineVersione(ingresso: IngressoGenerazione, mime: string | null): string {
  if (ingresso === "documento") return mime === "application/pdf" ? "ai_pdf" : "ai_foto";
  if (ingresso === "schizzo") return "ai_schizzo";
  if (ingresso === "descrizione") return "ai_testo";
  if (ingresso === "sopralluogo" || ingresso === "rilievo") return "sopralluogo";
  return "importazione";
}
