/**
 * I campi propri dell'azienda fuori dal rapportino (08/12/2026, Lotto 6 del piano
 * `docs/piano-personalizzazione-rapportini-rendiconti-20261208.md`, lacuna M6): colonne
 * dell'elenco, filtri per valore, totali.
 *
 * Modulo puro: nessun React, nessun Supabase. Lavora su quello che l'elenco ha già in mano —
 * `campo_rapportini.campi_extra` — perché il valore sta nel documento con la sua etichetta e
 * il suo tipo (prima invariante del piano): un modello cambiato non riscrive il passato, e un
 * campo cancellato dal modulo ha ancora i suoi valori nei rapportini di allora.
 *
 * Da qui vengono tre decisioni che vale la pena scrivere:
 *
 * 1. **Le colonne arrivano dal modulo E dai documenti.** Dal modulo, così una colonna esiste
 *    anche prima che qualcuno la compili; dai documenti, così un campo archiviato o togliuto
 *    dal modulo non porta via la colonna di ciò che è già scritto.
 * 2. **Un campo di fase è UNA colonna, non una per fase.** Le fasi cambiano da un rapportino
 *    all'altro: una colonna per campo e per fase ne farebbe decine, vuote su quasi tutte le
 *    righe, e l'elenco cambierebbe forma ogni volta che la commessa guadagna una fase. In
 *    riga i valori stanno insieme, ognuno con la sua fase («12 mq (Fondazioni)»). L'export,
 *    che è una tabella e non una riga da leggere, tiene invece una colonna per campo e fase
 *    come ha sempre fatto.
 * 3. **Più valori, una riga: passa se ne passa uno.** Un filtro «tra 10 e 20» prende il
 *    rapportino che ha 12 mq su una fase, anche se su un'altra ne ha 40. Al contrario
 *    «diverso» e «non contiene» prendono anche chi quel campo non l'ha compilato — come fa
 *    già il «non è» dei filtri dei Contatti, dove «è X» più «non è X» deve fare il totale.
 */
import {
  type CampoModulo,
  type ModuloSchema,
  type Stampa,
  type TipoCampo,
  type ValoreCampo,
  leggiValori,
  valoreInTesto,
} from "../../../supabase/functions/_shared/moduliCantiere";

/** Un campo che l'elenco può mostrare, filtrare e sommare. */
export interface CampoElenco {
  chiave: string;
  etichetta: string;
  tipo: TipoCampo;
  unita?: string;
  opzioni?: string[];
  /**
   * Solo due livelli, non i tre del modulo: i valori di `riga_materiale` stanno dentro
   * `materiali_usati[].campi`, non in `campi_extra`, e qui l'elenco legge solo `campi_extra`.
   * Offrirli darebbe una colonna vuota per sempre (vedi `campiDellElenco`).
   */
  livello: "rapportino" | "fase";
  stampa: Stampa;
  /** Non si compila più, ma i valori scritti restano. */
  archiviato?: boolean;
  /** Non è più nel modulo: esiste solo nei rapportini di allora. */
  fuoriModulo?: boolean;
}

/** Quel poco che serve di un rapportino per i campi propri. */
export interface RigaConCampi {
  campi_extra?: unknown;
}

/** La chiave della colonna nell'elenco: `campo:<chiave>`, distinta dalle colonne fisse. */
export const PREFISSO_COLONNA = "campo:";
export const colonnaDelCampo = (chiave: string): string => `${PREFISSO_COLONNA}${chiave}`;
export const campoDellaColonna = (colonna: string): string | null =>
  colonna.startsWith(PREFISSO_COLONNA) ? colonna.slice(PREFISSO_COLONNA.length) : null;

function dalModulo(c: CampoModulo & { livello: "rapportino" | "fase" }): CampoElenco {
  return {
    chiave: c.chiave,
    etichetta: c.etichetta,
    tipo: c.tipo,
    livello: c.livello,
    stampa: c.stampa,
    ...(c.unita ? { unita: c.unita } : {}),
    ...(c.opzioni?.length ? { opzioni: c.opzioni } : {}),
    ...(c.archiviato ? { archiviato: true } : {}),
  };
}

/**
 * I campi da offrire sull'elenco: prima quelli del modulo nell'ordine in cui l'azienda li ha
 * messi (gli archiviati in coda), poi quelli che esistono solo nei documenti.
 *
 * Di un campo fuori dal modulo si prende etichetta, tipo e unità dal valore più recente: le
 * righe arrivano dal più recente al più vecchio, come le dà l'elenco.
 */
export function campiDellElenco(schema: ModuloSchema | undefined, righe: readonly RigaConCampi[] = []): CampoElenco[] {
  /* I campi sulla riga di materiale (lotto 4) restano fuori: il loro valore vive dentro la riga
     di materiale, non in `campi_extra`, e una colonna qui sarebbe vuota su ogni rapportino.
     Si vedono dove stanno: nel rapportino, nel foglio «Materiali» dell'export e nel PDF. */
  const delModulo = (schema?.campi ?? [])
    .filter((c): c is CampoModulo & { livello: "rapportino" | "fase" } => c.livello !== "riga_materiale")
    .map(dalModulo);
  const vivi = delModulo.filter((c) => !c.archiviato);
  const archiviati = delModulo.filter((c) => c.archiviato);
  const conosciute = new Set(delModulo.map((c) => c.chiave));

  const fuori = new Map<string, CampoElenco>();
  for (const r of righe) {
    for (const v of leggiValori(r.campi_extra)) {
      if (conosciute.has(v.chiave)) continue;
      const gia = fuori.get(v.chiave);
      if (gia) {
        // Un campo di fase si riconosce dal primo valore che ha una fase.
        if (v.phase_id) gia.livello = "fase";
        continue;
      }
      fuori.set(v.chiave, {
        chiave: v.chiave,
        etichetta: v.etichetta || v.chiave,
        tipo: v.tipo,
        livello: v.phase_id ? "fase" : "rapportino",
        stampa: v.stampa,
        ...(v.unita ? { unita: v.unita } : {}),
        fuoriModulo: true,
      });
    }
  }
  return [...vivi, ...archiviati, ...fuori.values()];
}

/** I valori di un campo in un rapportino: più di uno quando il campo è per fase. */
export function valoriDelCampo(r: RigaConCampi, chiave: string): ValoreCampo[] {
  return leggiValori(r.campi_extra).filter((v) => v.chiave === chiave);
}

/** Tutti i valori di un rapportino, per chiave: una lettura sola quando le colonne sono molte. */
export function valoriPerChiave(r: RigaConCampi): Map<string, ValoreCampo[]> {
  const out = new Map<string, ValoreCampo[]>();
  for (const v of leggiValori(r.campi_extra)) {
    const gia = out.get(v.chiave);
    if (gia) gia.push(v);
    else out.set(v.chiave, [v]);
  }
  return out;
}

/** Il testo della cella: i valori uno dopo l'altro, ognuno con la sua fase quando c'è. */
export function testoCampo(valori: readonly ValoreCampo[]): string {
  return valori
    .map((v) => {
      const testo = valoreInTesto(v);
      return v.fase_nome ? `${testo} (${v.fase_nome})` : testo;
    })
    .join(" · ");
}

/**
 * Come si ordina la colonna: un numero somma le fasi (ordinare per «mq posati» vuol dire
 * ordinare per quanti mq in tutto), un sì/no conta i sì, il resto è il testo della cella.
 */
export function ordinabileCampo(valori: readonly ValoreCampo[], tipo: TipoCampo): number | string | null {
  if (valori.length === 0) return null;
  if (tipo === "number") {
    const numeri = valori.map((v) => (typeof v.valore === "number" ? v.valore : NaN)).filter((n) => Number.isFinite(n));
    return numeri.length ? numeri.reduce((a, b) => a + b, 0) : null;
  }
  if (tipo === "boolean") return valori.filter((v) => v.valore === true).length;
  return testoCampo(valori);
}

// ── Filtri ─────────────────────────────────────────────────────────────────────

/**
 * Gli operatori, come li chiede il piano: uguale/diverso per le scelte e i sì/no, contiene
 * per il testo, intervallo per i numeri e le date. I nomi seguono i filtri dei Contatti nel
 * significato («diverso» prende anche chi il dato non ce l'ha), non nelle parole: lì i
 * confronti li fa il database, qui le righe sono già tutte in mano all'elenco.
 */
export type OperatoreCampo = "uguale" | "diverso" | "contiene" | "non_contiene" | "tra" | "vuoto" | "non_vuoto";

const SENZA_VALORE: ReadonlySet<OperatoreCampo> = new Set<OperatoreCampo>(["vuoto", "non_vuoto"]);
export const operatoreSenzaValore = (o: OperatoreCampo): boolean => SENZA_VALORE.has(o);

const TESTO: OperatoreCampo[] = ["contiene", "non_contiene", "vuoto", "non_vuoto"];
const SCELTA: OperatoreCampo[] = ["uguale", "diverso", "vuoto", "non_vuoto"];
const SI_NO: OperatoreCampo[] = ["uguale", "diverso"];
const INTERVALLO: OperatoreCampo[] = ["tra", "vuoto", "non_vuoto"];

export function operatoriDelTipo(tipo: TipoCampo): OperatoreCampo[] {
  switch (tipo) {
    case "number":
    case "date":
      return INTERVALLO;
    case "boolean":
      return SI_NO;
    case "select":
    case "multiselect":
      return SCELTA;
    default:
      return TESTO;
  }
}

export const ETICHETTA_OPERATORE: Record<OperatoreCampo, string> = {
  uguale: "è",
  diverso: "non è",
  contiene: "contiene",
  non_contiene: "non contiene",
  tra: "tra",
  vuoto: "non compilato",
  non_vuoto: "compilato",
};

/** Una regola del pannello: `da`/`a` servono solo all'intervallo. */
export interface RegolaCampo {
  chiave: string;
  operatore: OperatoreCampo;
  valore: string;
  /** Il secondo estremo dell'intervallo. */
  valore2?: string;
}

export const regolaVuota = (chiave: string, tipo: TipoCampo): RegolaCampo => ({
  chiave,
  operatore: operatoriDelTipo(tipo)[0],
  valore: "",
  valore2: "",
});

const numero = (s: string | undefined): number | null => {
  const v = (s ?? "").trim().replace(",", ".");
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const giorno = (s: string | undefined): string | null => {
  const v = (s ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
};

/**
 * Una regola si può applicare? Senza questo controllo una regola a metà conterebbe fra i
 * filtri attivi e l'elenco direbbe «filtrato» senza filtrare niente — lo stesso difetto
 * corretto sui Contatti.
 */
export function regolaCampoCompleta(regola: RegolaCampo, tipo: TipoCampo): boolean {
  if (!regola.chiave) return false;
  if (!operatoriDelTipo(tipo).includes(regola.operatore)) return false;
  if (operatoreSenzaValore(regola.operatore)) return true;
  if (regola.operatore === "tra") {
    const estremi = tipo === "date" ? [giorno(regola.valore), giorno(regola.valore2)] : [numero(regola.valore), numero(regola.valore2)];
    // Un estremo basta: «da 10» e «fino al 31/12» sono intervalli buoni.
    return estremi.some((e) => e !== null);
  }
  return regola.valore.trim().length > 0;
}

export const regoleCampoComplete = (
  regole: readonly RegolaCampo[],
  tipoDi: (chiave: string) => TipoCampo | undefined,
): RegolaCampo[] => regole.filter((r) => {
  const tipo = tipoDi(r.chiave);
  return !!tipo && regolaCampoCompleta(r, tipo);
});

const confrontabile = (v: ValoreCampo): string =>
  Array.isArray(v.valore) ? v.valore.join("\u0000") : typeof v.valore === "boolean" ? (v.valore ? "si" : "no") : String(v.valore);

const minuscolo = (s: string) => s.toLocaleLowerCase("it");

/** Vero se ALMENO un valore soddisfa la condizione positiva della regola. */
function qualcunoSoddisfa(valori: readonly ValoreCampo[], regola: RegolaCampo, tipo: TipoCampo): boolean {
  const atteso = regola.valore.trim();
  switch (regola.operatore) {
    case "uguale":
    case "diverso":
      if (tipo === "multiselect") {
        return valori.some((v) => (Array.isArray(v.valore) ? v.valore : []).some((x) => minuscolo(x) === minuscolo(atteso)));
      }
      return valori.some((v) => minuscolo(confrontabile(v)) === minuscolo(atteso));
    case "contiene":
    case "non_contiene": {
      const parole = minuscolo(atteso).split(/\s+/).filter(Boolean);
      return valori.some((v) => {
        // eslint-disable-next-line no-control-regex -- separatore voluto fra i valori multiselect in `confrontabile`, non un refuso
        const testo = minuscolo(confrontabile(v).replace(/\u0000/g, " "));
        return parole.every((p) => testo.includes(p));
      });
    }
    case "tra": {
      if (tipo === "date") {
        const da = giorno(regola.valore);
        const a = giorno(regola.valore2);
        return valori.some((v) => {
          const g = giorno(typeof v.valore === "string" ? v.valore.slice(0, 10) : undefined);
          return !!g && (!da || g >= da) && (!a || g <= a);
        });
      }
      const da = numero(regola.valore);
      const a = numero(regola.valore2);
      return valori.some((v) => {
        const n = typeof v.valore === "number" ? v.valore : numero(String(v.valore));
        return n !== null && (da === null || n >= da) && (a === null || n <= a);
      });
    }
    default:
      return false;
  }
}

/** Vero se il rapportino passa la regola. */
export function valoriPassanoRegola(valori: readonly ValoreCampo[], regola: RegolaCampo, tipo: TipoCampo): boolean {
  if (regola.operatore === "vuoto") return valori.length === 0;
  if (regola.operatore === "non_vuoto") return valori.length > 0;
  const soddisfa = qualcunoSoddisfa(valori, regola, tipo);
  // «non è» e «non contiene» prendono anche chi quel campo non l'ha compilato.
  return regola.operatore === "diverso" || regola.operatore === "non_contiene" ? !soddisfa : soddisfa;
}

/** Il rapportino passa tutte le regole (una regola incompleta è già stata tolta). */
export function rigaPassaRegole(
  r: RigaConCampi,
  regole: readonly RegolaCampo[],
  tipoDi: (chiave: string) => TipoCampo | undefined,
): boolean {
  if (regole.length === 0) return true;
  const valori = valoriPerChiave(r);
  return regole.every((regola) => {
    const tipo = tipoDi(regola.chiave);
    if (!tipo) return true;
    return valoriPassanoRegola(valori.get(regola.chiave) ?? [], regola, tipo);
  });
}

// ── Totali ─────────────────────────────────────────────────────────────────────

export interface TotaleCampo {
  chiave: string;
  etichetta: string;
  tipo: "number" | "boolean";
  unita?: string;
  /** Quanti rapportini hanno portato un valore. */
  documenti: number;
  totale: number;
}

/**
 * Il totale dei campi numero e dei sì/no sulle righe date: un numero si somma (tutte le fasi
 * insieme), un sì/no conta i sì. Gli altri tipi non si sommano e non compaiono.
 *
 * Gli stati contano come li contava `rapportini_campi_totali` dal 13/11/2026: i rapportini
 * mandati e quelli approvati, non le bozze. La funzione SQL resta dov'è e fa gli stessi
 * numeri; qui si sommano le righe che l'elenco ha già, così «nel periodo» risponde ai filtri
 * della schermata senza un altro giro di rete e senza due verità sullo stesso numero.
 */
export function totaliCampi(
  righe: readonly (RigaConCampi & { stato?: string | null; annullato_at?: string | null })[],
  campi: readonly CampoElenco[],
): TotaleCampo[] {
  const sommabili = campi.filter((c) => c.tipo === "number" || c.tipo === "boolean");
  if (sommabili.length === 0) return [];
  const per = new Map<string, TotaleCampo>();
  for (const r of righe) {
    if (r.annullato_at) continue;
    if (r.stato !== "inviato" && r.stato !== "approvato") continue;
    const valori = valoriPerChiave(r);
    for (const c of sommabili) {
      const suoi = valori.get(c.chiave) ?? [];
      if (suoi.length === 0) continue;
      const quanto = c.tipo === "number"
        ? suoi.reduce((a, v) => a + (typeof v.valore === "number" ? v.valore : 0), 0)
        : suoi.filter((v) => v.valore === true).length;
      const gia = per.get(c.chiave);
      if (gia) {
        gia.documenti += 1;
        gia.totale += quanto;
      } else {
        per.set(c.chiave, {
          chiave: c.chiave,
          etichetta: c.etichetta,
          tipo: c.tipo as "number" | "boolean",
          ...(c.unita ? { unita: c.unita } : {}),
          documenti: 1,
          totale: quanto,
        });
      }
    }
  }
  return sommabili.map((c) => per.get(c.chiave)).filter((t): t is TotaleCampo => !!t);
}
