/**
 * Previsione a finire della commessa: budget, consuntivo ad oggi, a finire,
 * finale previsto e scostamento, con la scala dei margini sulle stesse basi.
 *
 * Tre insiemi che non si sovrappongono, per ogni voce di costo:
 * - C (maturato): lavoro eseguito e materiali impiegati;
 * - I (coperto): residuo già ordinato o già acquisito per il lavoro futuro;
 * - L (libero): quello che resta ancora da coprire. `null` = stima mancante,
 *   che NON è zero: il finale di quella voce non si può dire.
 *
 * A finire = I + L. Finale = C + I + L. La struttura entra solo nel passaggio
 * al margine dopo struttura. Tutti i conti sono in centesimi interi.
 *
 * Solo funzioni pure: nessuna lettura, nessuna scrittura.
 */

const cent = (v: number | null | undefined) => Math.round((Number(v) || 0) * 100);
const euro = (c: number) => c / 100;
const pct2 = (v: number, su: number) => (su > 0 ? Math.round((v / su) * 10000) / 100 : null);

export interface VocePrevisione {
  key: string;
  label: string;
  /** Budget approvato; null = voce senza budget (diverso da budget zero approvato). */
  budget: number | null;
  maturato: number;
  coperto: number;
  /** null = stima del fabbisogno libero mancante. */
  libero: number | null;
}

export interface ColonnePrevisione {
  budget: number | null;
  consuntivo: number | null;
  aFinire: number | null;
  finale: number | null;
  /** Finale − budget. Sui costi un valore positivo è sfavorevole. */
  delta: number | null;
}

export interface RigaPrevisione extends ColonnePrevisione {
  key: string;
  label: string;
  coperto: number;
  libero: number | null;
  /** Costo senza budget: il suo finale è tutto scostamento. */
  fuoriBudget: boolean;
}

export interface CausaScostamento {
  key: string;
  label: string;
  /** Effetto sul margine dopo struttura, in euro: negativo = margine perso. */
  impatto: number;
}

export interface PrevisioneAFinire {
  ricavi: ColonnePrevisione;
  voci: RigaPrevisione[];
  costiDiretti: ColonnePrevisione;
  margineDiretto: ColonnePrevisione;
  struttura: ColonnePrevisione;
  margineDopoStruttura: ColonnePrevisione;
  /** Margine dopo struttura / ricavi della stessa colonna; delta in punti percentuali. */
  marginePct: ColonnePrevisione;
  /** Tutte le voci hanno una stima del libero e la struttura futura è nota. */
  stimaCompleta: boolean;
  vociDaStimare: string[];
  /** Costi finali già certi: maturato + coperto + le sole stime presenti. Con stime mancanti è un minimo. */
  costiFinaliNoti: number;
  /** Ricavi finali − costi già certi: con stime mancanti il margine diretto non può essere più alto di così. */
  margineDirettoMassimo: number;
  /** Lo stesso limite tolta la quota di struttura; null = struttura finale non nota. */
  margineDopoStrutturaMassimo: number | null;
  /** Tutte le variazioni, ordinate per impatto assoluto sul margine. */
  cause: CausaScostamento[];
}

export interface InputPrevisione {
  /** Senza un piano attendibile non si misura lo scostamento contro zero. */
  budgetIncompleto?: boolean;
  ricavi: {
    budget: number;
    /** null = ricavo maturato da confermare (SAL assente): il margine ad oggi resta sospeso. */
    maturati: number | null;
    finali: number;
  };
  voci: VocePrevisione[];
  struttura: {
    budget: number | null;
    maturata: number | null;
    /** Quote future fino alla fine lavori aggiornata; null = non calcolabile. */
    futura: number | null;
  };
}

const somma = (a: number | null, b: number | null) => (a == null || b == null ? null : a + b);
const meno = (a: number | null, b: number | null) => (a == null || b == null ? null : a - b);
const colonne = (c: { budget: number | null; consuntivo: number | null; aFinire: number | null; finale: number | null }): ColonnePrevisione => ({
  budget: c.budget == null ? null : euro(c.budget),
  consuntivo: c.consuntivo == null ? null : euro(c.consuntivo),
  aFinire: c.aFinire == null ? null : euro(c.aFinire),
  finale: c.finale == null ? null : euro(c.finale),
  delta: c.finale == null || c.budget == null ? null : euro(c.finale - c.budget),
});

export function previsioneAFinire(input: InputPrevisione): PrevisioneAFinire {
  const rB = cent(input.ricavi.budget);
  const rC = input.ricavi.maturati == null ? null : cent(input.ricavi.maturati);
  const rF = cent(input.ricavi.finali);
  const ricavi = { budget: rB, consuntivo: rC, aFinire: meno(rF, rC), finale: rF };

  const vociDaStimare: string[] = [];
  let cB = 0, cC = 0, cA: number | null = 0, haBudget = false, noti = 0;
  const sforiCerti = new Map<string, number>();
  const voci: RigaPrevisione[] = input.voci.map((v) => {
    const b = v.budget == null ? null : cent(v.budget);
    const c = cent(v.maturato);
    const i = cent(v.coperto);
    const l = v.libero == null ? null : cent(v.libero);
    if (l == null) vociDaStimare.push(v.label);
    const aFinire = l == null ? null : i + l;
    if (b != null) { cB += b; haBudget = true; }
    cC += c;
    cA = somma(cA, aFinire);
    noti += c + i + (l ?? 0);
    // Senza stima del libero, lo sforamento certo è solo quello che maturato e coperto già superano.
    if (l == null && !input.budgetIncompleto) sforiCerti.set(v.key, Math.max(0, c + i - (b ?? 0)));
    const riga = colonne({ budget: b, consuntivo: c, aFinire, finale: somma(c, aFinire) });
    return {
      key: v.key, label: v.label, coperto: euro(i), libero: l == null ? null : euro(l),
      fuoriBudget: !input.budgetIncompleto && b == null && c + i + (l ?? 0) !== 0,
      ...riga,
      // Senza budget il confronto è con zero: tutto il finale è scostamento.
      delta: input.budgetIncompleto || riga.finale == null ? null : euro(cent(riga.finale) - cent(riga.budget)),
    };
  });
  const costi = { budget: haBudget ? cB : null, consuntivo: cC, aFinire: cA, finale: somma(cC, cA) };
  const diretto = {
    budget: meno(ricavi.budget, costi.budget),
    consuntivo: meno(ricavi.consuntivo, costi.consuntivo),
    aFinire: meno(ricavi.aFinire, costi.aFinire),
    finale: meno(ricavi.finale, costi.finale),
  };

  const sB = input.struttura.budget == null ? null : cent(input.struttura.budget);
  const sC = input.struttura.maturata == null ? null : cent(input.struttura.maturata);
  // Senza la quota maturata anche il «da finire» resta vuoto: uno zero accanto a un trattino sembrerebbe un dato.
  const sA = sC == null || input.struttura.futura == null ? null : cent(input.struttura.futura);
  const strutt = { budget: sB, consuntivo: sC, aFinire: sA, finale: somma(sC, sA) };
  const dopo = {
    budget: meno(diretto.budget, strutt.budget),
    consuntivo: meno(diretto.consuntivo, strutt.consuntivo),
    aFinire: meno(diretto.aFinire, strutt.aFinire),
    finale: meno(diretto.finale, strutt.finale),
  };
  const p = (m: number | null, r: number | null) => (m == null || r == null ? null : pct2(m, r));
  const pB = p(dopo.budget, ricavi.budget), pF = p(dopo.finale, ricavi.finale);
  const marginePct: ColonnePrevisione = {
    budget: pB, consuntivo: p(dopo.consuntivo, ricavi.consuntivo), aFinire: p(dopo.aFinire, ricavi.aFinire), finale: pF,
    delta: pB == null || pF == null ? null : Math.round((pF - pB) * 100) / 100,
  };

  // Perché è cambiato il margine: solo cause con un dato dietro. Segno = effetto sul margine.
  const tutte: CausaScostamento[] = [];
  if (rF !== rB) tutte.push({ key: "ricavi", label: "Ricavi", impatto: euro(rF - rB) });
  for (const v of voci) {
    const d = v.delta != null ? cent(v.delta) : sforiCerti.get(v.key) ?? 0;
    if (d !== 0) tutte.push({ key: v.key === "struttura" ? "struttura-diretta" : v.key, label: v.label, impatto: euro(-d) });
  }
  if (strutt.finale != null && sB != null && strutt.finale !== sB) tutte.push({ key: "struttura", label: "Quota struttura", impatto: euro(sB - strutt.finale) });
  tutte.sort((a, b) => Math.abs(b.impatto) - Math.abs(a.impatto));
  return {
    ricavi: colonne(ricavi), voci, costiDiretti: colonne(costi), margineDiretto: colonne(diretto),
    struttura: colonne(strutt), margineDopoStruttura: colonne(dopo), marginePct,
    stimaCompleta: vociDaStimare.length === 0 && sA != null && sC != null && dopo.finale != null,
    vociDaStimare, cause: input.budgetIncompleto ? [] : tutte,
    costiFinaliNoti: euro(noti), margineDirettoMassimo: euro(rF - noti),
    margineDopoStrutturaMassimo: strutt.finale == null ? null : euro(rF - noti - strutt.finale),
  };
}

/**
 * Dal vecchio totale «costi e impegni» al solo maturato: gli impegni aperti già
 * dentro quel totale si scorporano una volta, così non finiscono anche nel coperto.
 */
export function maturatoDaTotaleConImpegni(costiEImpegni: number, impegniInclusi: number): number {
  return euro(cent(costiEImpegni) - Math.max(0, cent(impegniInclusi)));
}

/**
 * Un ordine d'acquisto visto nei tre insiemi. La prestazione eseguita e validata
 * conta come maturato anche se non è ancora fatturata (quota provvisoria); una
 * fattura che arriva dopo sostituisce la stima senza cambiare il totale. Un
 * acconto fatturato senza esecuzione validata non prova lavoro fatto. I
 * pagamenti qui non entrano: sono un flusso finanziario.
 */
export function ordineNeiTreInsiemi(o: { ordinato: number; eseguitoValidato: number | null; fatturato: number }) {
  const ord = cent(o.ordinato), fat = cent(o.fatturato);
  const maturato = o.eseguitoValidato == null ? fat : cent(o.eseguitoValidato);
  return {
    maturato: euro(maturato),
    provvisorio: euro(Math.max(0, maturato - fat)),
    coperto: euro(Math.max(0, ord - maturato)),
  };
}

/** «Se finiamo N mesi dopo»: solo struttura in più, il piano ufficiale non cambia. */
export function simulaRitardo(input: InputPrevisione, mesi: number, quotaMensile: number): PrevisioneAFinire {
  return previsioneAFinire({
    ...input,
    struttura: { ...input.struttura, futura: input.struttura.futura == null ? null : input.struttura.futura + mesi * quotaMensile },
  });
}

/**
 * Dalle righe del conto economico ai tre insiemi, senza numeri nuovi.
 * - `impegniInclusi`: impegni aperti che il consuntivo della voce contiene già
 *   (gli ODA dentro «Materiali»): si tolgono dal maturato e passano al coperto.
 * - `impegniAggiuntivi`: residuo già contrattualizzato che il consuntivo non
 *   contiene (subappalti ancora da maturare): solo coperto.
 * - `stime`: fabbisogno libero indicato a mano, per voce.
 * Senza stima: le voci commerciali non hanno residuo; le altre prendono il
 * residuo del budget, segnalato come approssimato; senza budget restano da stimare.
 * Anche quando lo speso ha già raggiunto il budget e i lavori sono in corso: il residuo
 * zero direbbe «finito» proprio dove si sta sforando. Un ordine ancora aperto non basta,
 * dice quanto è impegnato e non quanto manca. Se invece a coprire il budget sono gli
 * ordini e lo speso è sotto, il residuo libero è davvero zero.
 */
export function vociDaConto(
  righe: Array<{ key: string; label: string; gruppo: "diretti" | "commerciali"; preventivo: number | null; consuntivo: number }>,
  opzioni: {
    lavoriTerminati?: boolean;
    impegniInclusi?: Record<string, number>;
    impegniAggiuntivi?: Record<string, { label: string; importo: number }>;
    stime?: Record<string, number | undefined>;
  } = {},
): { voci: VocePrevisione[]; approssimate: string[] } {
  const inclusi = opzioni.impegniInclusi ?? {}, aggiuntivi = opzioni.impegniAggiuntivi ?? {}, stime = opzioni.stime ?? {};
  const tutte = [...righe];
  for (const [key, a] of Object.entries(aggiuntivi)) {
    if (cent(a.importo) > 0 && !tutte.some((r) => r.key === key)) tutte.push({ key, label: a.label, gruppo: "diretti", preventivo: null, consuntivo: 0 });
  }
  const approssimate: string[] = [];
  const voci = tutte.map((r): VocePrevisione => {
    // Una nota di credito può rendere il maturato negativo senza ridurre l’ordine aperto.
    const incluso = Math.max(0, cent(inclusi[r.key]));
    const c = cent(r.consuntivo) - incluso;
    const i = incluso + Math.max(0, cent(aggiuntivi[r.key]?.importo));
    const b = r.preventivo == null ? null : cent(r.preventivo);
    const stima = stime[r.key];
    let l: number | null;
    if (stima != null && Number.isFinite(stima)) l = Math.max(0, cent(stima));
    // A chiusura il risparmio non è spesa futura. Restano impegni, stime esplicite
    // e voci senza budget per le quali manca ancora una valutazione.
    else if (r.gruppo === "commerciali" || (opzioni.lavoriTerminati && b != null)) l = 0;
    // Una voce a zero mai usata (b e c a zero) non ha niente da stimare.
    else if (b != null && c > 0 && c >= b) l = null;
    else if (b != null) { l = Math.max(0, b - c - i); approssimate.push(r.key); }
    else l = null;
    return { key: r.key, label: r.label, budget: b == null ? null : euro(b), maturato: euro(c), coperto: euro(i), libero: l == null ? null : euro(l) };
  });
  return { voci, approssimate };
}
