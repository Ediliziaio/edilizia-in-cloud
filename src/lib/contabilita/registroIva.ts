/**
 * I registri IVA da stampare (09/11/2026).
 *
 * La pagina mostra vendite e acquisti e li esporta in CSV. Da stampare non
 * c'era niente: chi deve portare il registro del trimestre al commercialista
 * si trovava un file di numeri senza intestazione né totali.
 *
 * Gli importi arrivano in centesimi, come nel resto della fatturazione: qui si
 * dividono una volta sola, all'ultimo momento, per non perdere centesimi per
 * strada.
 */
import {
  htmlDocumentoContabile,
  type AziendaIntestazione,
} from "./documentoContabile";
import { periodoInLettere } from "./registroPrimaNota";
import { titoloInapplicabilita, type OpzioniTitolo, type TitoloRiga } from "./titoloInapplicabilita";

export interface RigaIva {
  documentId?: string;
  protocol?: string;
  section?: string;
  sectionId?: string;
  registrationDate?: string;
  date: string;
  periodDate: string;
  number: string;
  counterparty: string;
  side: "vendite" | "acquisti";
  /** In centesimi, come li tiene la fatturazione. */
  base: number | null;
  tax: number | null;
  rate: string | null;
  nature: string;
  /** Proiezione del reverse charge: non è una registrazione. */
  synthetic?: boolean;
  /** Cosa resta da verificare sulla riga (dal prospetto documentale). */
  issues?: readonly string[];
}

export interface TotaliIva {
  imponibile: number;
  imposta: number;
  documenti: number;
}

export interface GruppoAliquota {
  /** «22%», «10%», oppure la natura quando l'aliquota non c'è («N6.7»). */
  chiave: string;
  imponibile: number;
  imposta: number;
  righe: number;
}

const inEuro = (centesimi: number | null): number =>
  centesimi === null ? 0 : Math.round(centesimi) / 100;

/** Somma imponibile e imposta, e conta i documenti distinti (non le righe). */
export function totaliIva(tutte: readonly RigaIva[]): TotaliIva {
  // Come la pagina: le proiezioni (reverse charge presunto) non sono documenti.
  const righe = tutte.filter((r) => !r.synthetic);
  let imponibile = 0;
  let imposta = 0;
  for (const r of righe) {
    imponibile += inEuro(r.base);
    imposta += inEuro(r.tax);
  }
  return {
    imponibile: Math.round(imponibile * 100) / 100,
    imposta: Math.round(imposta * 100) / 100,
    documenti: new Set(righe.map((r) => `${r.side}|${r.documentId ?? `${r.number}|${r.date}|${r.counterparty}`}`)).size,
  };
}

function aliquotaONatura(r: RigaIva): string {
  const rate = r.rate && /^\d+(?:\.\d+)?$/.test(r.rate) ? String(Number(r.rate)) : r.rate;
  if (!rate || (r.nature && Number(rate) === 0)) return r.nature;
  return r.nature ? `${rate}% · ${r.nature}` : `${rate}%`;
}

/**
 * Il riepilogo per aliquota, che è la parte che il commercialista guarda per
 * prima. Dove l'aliquota manca comanda la natura: un'operazione esente non è
 * «0%», è N4, e tenerle insieme nasconderebbe il motivo.
 */
export function perAliquota(tutte: readonly RigaIva[]): GruppoAliquota[] {
  const righe = tutte.filter((r) => !r.synthetic);
  const mappa = new Map<string, GruppoAliquota>();
  for (const r of righe) {
    const chiave = aliquotaONatura(r) || "Senza aliquota";
    const g = mappa.get(chiave) ?? { chiave, imponibile: 0, imposta: 0, righe: 0 };
    g.imponibile = Math.round((g.imponibile + inEuro(r.base)) * 100) / 100;
    g.imposta = Math.round((g.imposta + inEuro(r.tax)) * 100) / 100;
    g.righe += 1;
    mappa.set(chiave, g);
  }
  // Prima le aliquote dalla più alta, poi le nature in ordine alfabetico.
  return [...mappa.values()].sort((a, b) => {
    const na = Number.parseFloat(a.chiave), nb = Number.parseFloat(b.chiave);
    const aNum = Number.isFinite(na), bNum = Number.isFinite(nb);
    if (aNum && bNum) return nb - na || a.chiave.localeCompare(b.chiave, "it");
    if (aNum) return -1;
    if (bNum) return 1;
    return a.chiave.localeCompare(b.chiave, "it");
  });
}

const euro = (n: number): string =>
  new Intl.NumberFormat("it-IT", {
    style: "currency",
    currency: "EUR",
    useGrouping: "always",
  }).format(n);

const dataIT = (iso: string): string => {
  const [a, m, g] = (iso ?? "").slice(0, 10).split("-");
  return g && m && a ? `${g}/${m}/${a}` : iso;
};

const TITOLI: Record<string, string> = {
  vendite: "Registro IVA vendite",
  acquisti: "Registro IVA acquisti",
  tutti: "Registro IVA — tutti i documenti",
};

/**
 * Nel registro vendite conta la data di emissione; negli acquisti la data da
 * cui l'IVA si detrae, che può essere di un mese diverso da quello della
 * fattura. Sono due colonne, e sul foglio si vedono tutt'e due.
 */
export function htmlRegistroIva(d: {
  azienda: AziendaIntestazione;
  righe: readonly RigaIva[];
  lato: "vendite" | "acquisti" | "tutti";
  dal: string;
  al: string;
  sezionale?: string;
  /**
   * I codici IVA dell'azienda, per la norma del titolo di inapplicabilità
   * (artt. 23 c. 3 e 25 c. 1 DPR 633/72). Assenti = l'insieme standard.
   */
  codici?: OpzioniTitolo["codici"];
  normaAllaData?: OpzioniTitolo["normaAllaData"];
}): string {
  const righe = [...d.righe].sort(
    (a, b) =>
      (a.registrationDate || a.periodDate).localeCompare(b.registrationDate || b.periodDate) ||
      a.number.localeCompare(b.number, "it", { numeric: true }),
  );
  // Vendite e acquisti insieme non si sommano: l'IVA dei due registri ha segno opposto nella liquidazione.
  const lati = (d.lato === "tutti" ? (["vendite", "acquisti"] as const) : [d.lato]).map((lato) => {
    const sue = d.lato === "tutti" ? righe.filter((r) => r.side === lato) : righe;
    return { nome: d.lato === "tutti" ? ` ${lato}` : "", totali: totaliIva(sue), gruppi: perAliquota(sue) };
  });
  const rcDaConfermare = righe.filter((r) => !r.synthetic && r.issues?.some((x) => x.startsWith("Reverse charge: aliquota di integrazione non confermata")));
  const proiezioni = righe.filter((r) => r.synthetic).length;
  // Il titolo di inapplicabilità (L17, 30/11/2026): la natura SDI non è un titolo
  // di legge. La colonna c'è quando almeno una riga ne ha uno o lo deve avere.
  const titoli = new Map<RigaIva, TitoloRiga>(
    righe.map((r) => [r, titoloInapplicabilita(r, { codici: d.codici, normaAllaData: d.normaAllaData })]),
  );
  const conTitolo = righe.some((r) => !r.synthetic && titoli.get(r)!.testo);
  const senzaTitolo = righe.filter((r) => titoli.get(r)!.obbligatorio && titoli.get(r)!.manca === "titolo");
  const senzaNorma = righe.filter((r) => !r.synthetic && titoli.get(r)!.titolo && titoli.get(r)!.manca === "norma");

  return htmlDocumentoContabile<RigaIva>({
    titolo: [TITOLI[d.lato] ?? TITOLI.tutti, d.sezionale].filter(Boolean).join(" · "),
    periodo: periodoInLettere(d.dal, d.al),
    sottotitolo:
      d.lato === "acquisti"
        ? "Ordinato per data di detrazione: è quella che decide in che periodo l'IVA si porta in detrazione, e può cadere in un mese diverso da quello della fattura."
        : d.lato === "vendite"
          ? "Ordinato per data di emissione. Le note di credito abbassano imponibile e imposta."
          : "Vendite e acquisti insieme, ordinati per data di periodo.",
    azienda: d.azienda,
    riepilogo: [
      { etichetta: "Documenti", valore: String(lati.reduce((s, l) => s + l.totali.documenti, 0)) },
      ...lati.flatMap((l) => [
        { etichetta: `Imponibile${l.nome}`, valore: euro(l.totali.imponibile) },
        { etichetta: `Imposta${l.nome}`, valore: euro(l.totali.imposta) },
      ]),
    ],
    colonne: [
      { intestazione: "Protocollo", valore: (r) => r.synthetic ? "Proiezione RC" : r.protocol || "Non assegnato", larghezza: conTitolo ? "10%" : "12%" },
      { intestazione: "Data reg.", valore: (r) => r.registrationDate ? dataIT(r.registrationDate) : "—", compatta: true, larghezza: conTitolo ? "8%" : "9%" },
      { intestazione: "Data doc.", valore: (r) => dataIT(r.date), compatta: true, larghezza: conTitolo ? "8%" : "9%" },
      { intestazione: d.lato === "acquisti" ? "Detrazione" : "Periodo", valore: (r) => dataIT(r.periodDate), compatta: true, larghezza: conTitolo ? "8%" : "9%" },
      { intestazione: "Numero", valore: (r) => r.number, compatta: true, larghezza: conTitolo ? "9%" : "11%" },
      { intestazione: d.lato === "acquisti" ? "Fornitore" : "Cliente", valore: (r) => r.counterparty, larghezza: conTitolo ? "19%" : "27%" },
      ...(d.lato === "tutti" ? [{ intestazione: "Registro", valore: (r: RigaIva) => (r.side === "vendite" ? "Vendite" : "Acquisti"), larghezza: "9%" }] : []),
      { intestazione: "Imponibile", valore: (r) => euro(inEuro(r.base)), allinea: "destra" as const, compatta: true, larghezza: "12%" },
      { intestazione: "Imposta", valore: (r) => euro(inEuro(r.tax)), allinea: "destra" as const, compatta: true, larghezza: "11%" },
      { intestazione: "Aliq./Nat.", valore: aliquotaONatura, compatta: true, larghezza: conTitolo ? "6%" : "8%" },
      // In luogo dell'imposta, il titolo con la norma (artt. 23 c. 3 e 25 c. 1).
      ...(conTitolo
        ? [{ intestazione: "Titolo di inapplicabilità", valore: (r: RigaIva) => (r.synthetic ? "" : titoli.get(r)!.testo), larghezza: "13%" }]
        : []),
    ],
    righe,
    totali: [
      ...lati.flatMap((l) => [
        ...l.gruppi.map((g) => ({
          etichetta: `${l.nome ? `${l.nome.trim().replace(/^./, (x) => x.toUpperCase())} · ` : ""}${g.chiave} — imponibile ${euro(g.imponibile)}`,
          valore: euro(g.imposta),
        })),
        { etichetta: `Totale imponibile${l.nome} (${l.totali.documenti} documenti)`, valore: euro(l.totali.imponibile) },
        { etichetta: `Totale imposta${l.nome}`, valore: euro(l.totali.imposta), forte: true },
      ]),
      // Nessuna riga senza imposta esce senza titolo in silenzio: se manca, si dice.
      ...(senzaTitolo.length
        ? [{
            etichetta: `Senza imposta e senza titolo di inapplicabilità: ${senzaTitolo.length} ${senzaTitolo.length === 1 ? "riga" : "righe"} (manca la natura o il codice IVA) — imponibile`,
            valore: euro(senzaTitolo.reduce((s, r) => s + inEuro(r.base), 0)),
          }]
        : []),
      ...(senzaNorma.length
        ? [{
            etichetta: `Titolo senza norma di riferimento: ${senzaNorma.length} ${senzaNorma.length === 1 ? "riga" : "righe"} — completare la norma del codice IVA (${[...new Set(senzaNorma.map((r) => titoli.get(r)!.codice ?? r.nature))].join(", ")})`,
            valore: "",
          }]
        : []),
      // Reverse charge senza integrazione confermata (24/11/2026): la loro IVA non è in questo registro,
      // ma la liquidazione la conta (aliquota presunta). Sul foglio va detto, sennò i due numeri non tornano.
      ...(rcDaConfermare.length
        ? [{
            etichetta: `Reverse charge senza integrazione confermata: ${rcDaConfermare.length} ${rcDaConfermare.length === 1 ? "riga" : "righe"}, imposta non inclusa sopra — imponibile`,
            valore: euro(rcDaConfermare.reduce((s, r) => s + inEuro(r.base), 0)),
          }]
        : []),
    ],
    vuoto: "Nessun documento in questo periodo.",
    // Con la colonna del titolo sono dieci colonne: in verticale i titoli vanno a capo parola per parola.
    ...(conTitolo ? { orientamento: "orizzontale" as const } : {}),
    ...(proiezioni
      ? {
          // Le proiezioni del reverse charge non sono registrazioni: si dicono.
          evidenzia: (r: RigaIva) => !!r.synthetic,
        }
      : {}),
  });
}

/** Le righe del foglio Excel: importi in euro, non in centesimi. */
export function righeExcelIva(righe: readonly RigaIva[], opzioni: OpzioniTitolo = {}) {
  return righe.map((r) => {
    const t = r.synthetic ? null : titoloInapplicabilita(r, opzioni);
    return {
    data: dataIT(r.date),
    periodo: dataIT(r.periodDate),
    numero: r.number,
    protocollo: r.protocol ?? "",
    sezionale: r.section ?? "",
    registrazione: r.registrationDate ? dataIT(r.registrationDate) : "",
    controparte: r.counterparty,
    registro: r.side === "vendite" ? "Vendite" : "Acquisti",
    imponibile: inEuro(r.base),
    imposta: inEuro(r.tax),
    aliquota: r.rate ? `${r.rate}%` : "",
    natura: r.nature,
    titolo_inapplicabilita: t?.titolo ?? (t?.obbligatorio ? "Da indicare" : ""),
    norma: t?.norma ?? "",
    nota: r.synthetic ? "Proiezione reverse charge, non registrazione" : "",
    };
  });
}
