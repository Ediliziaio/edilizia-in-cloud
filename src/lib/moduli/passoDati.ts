/**
 * Il passo 2 degli otto preventivatori edili («Dati bagno», «Dati piscina»…): che cosa si chiede per ogni lavoro
 * e quando il passo si può dire completo. (22/12/2026)
 *
 * Prima ogni modulo chiedeva anno e piani dell'immobile a tutti, anche per un giardino o una piscina, e il segno
 * verde compariva appena si sceglieva il tipo di immobile. Le regole stanno qui, in un posto solo: le leggono i
 * passi (`StepImmobile`), i segni verdi (`*Wizard/helpers.ts`) e la scheda per Silvio (`schedaLavoroAi.ts`).
 *
 * Una domanda tolta sparisce solo se è vuota: un preventivo che ha già il valore continua a mostrarlo.
 */
import { isSport } from "@/lib/moduli-vendita/sportCatalog";
import { specializzazione } from "@/lib/moduli-vendita/settori";
import type { NativeComputoModule } from "@/lib/preventivi/wizardAiDraft";

type IdModello = string | null | undefined;
const uno = (id: IdModello, ...elenco: string[]) => id != null && elenco.includes(id);

/* ─── Ristrutturazione: qui convivono lavori molto diversi (casa, facciata, tenda, campo da padel…) ─── */

/** Come si chiama la superficie, a seconda del lavoro. Sono frasi del dizionario: passano da `tr()`. */
export const ETICHETTE_SUPERFICIE = {
  immobile: "Superficie (m²)",
  facciata: "Superficie della facciata (m²)",
  rivestire: "Superficie da rivestire (m²)",
  trattare: "Superficie da trattare (m²)",
  coprire: "Superficie da coprire (m²)",
  intervento: "Superficie dell'intervento (m²)",
} as const;

export interface DomandeRistrutturazione {
  immobile: boolean;
  superficie: keyof typeof ETICHETTE_SUPERFICIE | null;
  /** I vani portano con sé il calcolatore delle superfici, che parte dai m² di pavimento. */
  vani: boolean;
  altezza: boolean;
  anno: boolean;
  piani: boolean;
}

const NIENTE: DomandeRistrutturazione = { immobile: true, superficie: null, vani: false, altezza: false, anno: false, piani: false };
const CASA: DomandeRistrutturazione = { immobile: true, superficie: "immobile", vani: true, altezza: true, anno: true, piani: true };

const RISTRUTTURAZIONE: Record<string, DomandeRistrutturazione> = {
  cucina: { ...NIENTE, superficie: "immobile", altezza: true },
  sottotetto: { ...CASA, piani: false },
  "aperture-portanti": { ...NIENTE, anno: true, piani: true },
  condominio: { ...NIENTE, superficie: "intervento", anno: true, piani: true },
  montascale: { ...NIENTE, piani: true },
  // Pareti e soffitti
  "tinteggiatura-interna": { ...CASA, anno: false, piani: false },
  "carta-da-parati": { ...NIENTE, superficie: "rivestire" },
  decorativi: { ...NIENTE, superficie: "rivestire" },
  cartongesso: { ...NIENTE, superficie: "intervento", altezza: true },
  controsoffitti: { ...NIENTE, superficie: "intervento", altezza: true },
  acustica: { ...NIENTE, superficie: "trattare" },
  umidita: { ...NIENTE, superficie: "trattare", anno: true },
  // Pergole e tende. Tende e vetrate si misurano in larghezza e sporgenza/altezza: non c'è una colonna, quindi non si chiede.
  "pergola-bioclimatica": { ...NIENTE, superficie: "coprire" },
  "pergola-telo": { ...NIENTE, superficie: "coprire" },
  carport: { ...NIENTE, superficie: "coprire" },
  "tende-sole": NIENTE,
  vetrate: NIENTE,
  // Facciate: i piani dicono quanto ponteggio serve.
  cappotto: { ...NIENTE, superficie: "facciata", anno: true, piani: true },
  ventilata: { ...NIENTE, superficie: "facciata", anno: true, piani: true },
  rifacimento: { ...NIENTE, superficie: "facciata", anno: true, piani: true },
  tinteggiatura: { ...NIENTE, superficie: "facciata", piani: true },
  pietra: { ...NIENTE, superficie: "facciata", piani: true },
  pulizia: { ...NIENTE, superficie: "facciata", piani: true },
  riparazioni: { ...NIENTE, superficie: "facciata", piani: true },
  balconi: { ...NIENTE, superficie: "intervento", piani: true },
  interno: { ...NIENTE, superficie: "rivestire", anno: true },
};

export function domandeRistrutturazione(modello: IdModello): DomandeRistrutturazione {
  const spec = specializzazione(modello);
  if (spec) return { ...NIENTE, immobile: false, superficie: spec.unit === "mq" ? "intervento" : null };
  if (isSport(modello)) return { ...NIENTE, immobile: false, superficie: "immobile" };
  return (modello && RISTRUTTURAZIONE[modello]) || CASA;
}

/* ─── Anno e piani dell'immobile, in tutti i moduli ─── */

export function chiedeAnnoEPiani(modulo: NativeComputoModule, modello?: IdModello, tipoIntervento?: string | null): { anno: boolean; piani: boolean } {
  switch (modulo) {
    // Bagno, pavimento, giardino e piscina si contano sul loro spazio: l'età e i piani della casa non cambiano niente.
    // (Nelle piscine `immobile_piani` è la profondità media in cm.)
    case "bagni":
    case "pavimenti":
    case "piscine":
      return { anno: false, piani: false };
    // I piani dicono l'altezza di lavoro; l'anno fa sospettare amianto e solai vecchi.
    case "tetti":
      return { anno: !uno(modello, "linea-vita", "lattoneria", "lucernari"), piani: true };
    // I piani dicono quanto sono lunghe tubazioni e scarichi; l'anno quanto disperde la casa.
    case "climatizzazione": {
      const soloManutenzione = uno(modello, "manutenzione") || (!modello && uno(tipoIntervento, "manutenzione_ordinaria"));
      return { anno: !soloManutenzione, piani: !soloManutenzione };
    }
    case "termoidraulico": {
      const senzaCasa = uno(modello, "manutenzione", "acqua-calda", "trattamento-acqua");
      return { anno: !senzaCasa && !uno(modello, "idrico", "solare-termico"), piani: !senzaCasa };
    }
    // L'anno dice quanto è vecchio l'impianto da mettere a norma; i piani quante dorsali servono.
    case "elettrico":
      return {
        anno: !modello || uno(modello, "completo", "adeguamento", "quadro"),
        piani: !uno(modello, "quadro", "punti", "illuminazione"),
      };
    case "ristrutturazione": {
      const { anno, piani } = domandeRistrutturazione(modello);
      return { anno, piani };
    }
  }
}

/* ─── Anno di costruzione ─── */

export const ANNO_MINIMO = 1000;
/** Qualche anno avanti: si preventiva anche una casa ancora in costruzione. */
export const annoMassimo = (oggi = new Date()) => oggi.getFullYear() + 3;
export const annoValido = (anno: number, oggi = new Date()) =>
  Number.isInteger(anno) && anno >= ANNO_MINIMO && anno <= annoMassimo(oggi);

/* ─── Il passo è completo? ─── */

/** Ogni gruppo vuole almeno un dato pieno. Senza modello, un tipo di intervento che ha il suo modello segue le stesse regole. */
type Gruppi = string[][];
const SUPERFICIE = "immobile_superficie_mq";

const TIPO_COME_MODELLO: Partial<Record<NativeComputoModule, Record<string, string>>> = {
  bagni: { sostituzione_sanitari: "sanitari", vasca_in_doccia: "vasca-doccia", abbattimento_barriere: "accessibilita" },
  tetti: { lattoneria: "lattoneria", linee_vita: "linea-vita" },
  climatizzazione: { manutenzione_ordinaria: "manutenzione" },
  piscine: { nuova_costruzione: "nuova", impianto_trattamento: "impianti", copertura: "accessori", manutenzione: "manutenzione" },
  ristrutturazione: { ristrutturazione_cucina: "cucina" },
};

function datiCheServono(modulo: NativeComputoModule, id: IdModello): Gruppi {
  switch (modulo) {
    case "bagni":
      return uno(id, "sanitari", "vasca-doccia", "doccia", "accessibilita") ? [[SUPERFICIE, "numero_bagni"]] : [[SUPERFICIE]];
    case "tetti":
      if (uno(id, "lattoneria")) return [["perimetro_ml"]];
      if (uno(id, "linea-vita", "lucernari", "riparazioni")) return [[SUPERFICIE, "superficie_pianta_mq", "numero_falde", "perimetro_ml"]];
      return [[SUPERFICIE, "superficie_pianta_mq"]];
    case "climatizzazione":
      return uno(id, "vmc") ? [[SUPERFICIE]] : [["numero_unita_interne", SUPERFICIE]];
    case "elettrico":
      return uno(id, "quadro", "videocitofonia", "ricarica", "automazioni", "antifurto", "rete-dati")
        ? [["immobile_tipo", SUPERFICIE, "numero_punti"]]
        : [["numero_punti", SUPERFICIE]];
    case "termoidraulico":
      if (uno(id, "terminali")) return [["numero_terminali"]];
      if (uno(id, "manutenzione", "acqua-calda", "trattamento-acqua", "idrico", "solare-termico"))
        return [["immobile_tipo", "tipo_generatore", SUPERFICIE, "numero_terminali"]];
      return [[SUPERFICIE, "numero_terminali"]];
    case "pavimenti":
      // Recinzioni e scale non si misurano a m², e la loro misura non ha una colonna.
      return uno(id, "recinzioni", "scale") ? [[SUPERFICIE, "numero_ambienti", "immobile_tipo"]] : [[SUPERFICIE]];
    case "piscine":
      if (uno(id, "nuova")) return [[SUPERFICIE], ["immobile_piani"]];
      if (uno(id, "impianti", "accessori", "manutenzione")) return [[SUPERFICIE, "tipo_piscina"]];
      return [[SUPERFICIE]];
    case "ristrutturazione": {
      const d = domandeRistrutturazione(id);
      if (d.superficie) return [[SUPERFICIE]];
      if (d.piani) return [["immobile_piani"]];
      // Tende e vetrate; per i lavori specialistici a ore, a corpo o a pezzo il passo chiede solo le note.
      return d.immobile ? [["immobile_tipo"]] : [["note"]];
    }
  }
}

const pieno = (v: unknown) => (typeof v === "number" ? v > 0 : typeof v === "string" ? v.trim() !== "" : false);

/** Solo per il segno verde sul passo: non blocca mai l'avanzamento. */
export function passoDatiCompleto(modulo: NativeComputoModule, progetto: object | null | undefined): boolean {
  const p = (progetto ?? {}) as Record<string, unknown>;
  const modello = (p.modello_snapshot as { modelId?: string } | null | undefined)?.modelId;
  const tipo = typeof p.tipo_intervento === "string" ? p.tipo_intervento : null;
  // Senza modello il tipo di intervento si sceglie qui, quindi serve anche quello.
  if (!modello && !tipo) return false;
  const id = modello ?? (tipo ? TIPO_COME_MODELLO[modulo]?.[tipo] : undefined);
  return datiCheServono(modulo, id).every((gruppo) => gruppo.some((campo) => pieno(p[campo])));
}
