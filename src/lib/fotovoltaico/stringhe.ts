/**
 * stringhe — dimensionamento base delle stringhe FV e verifica della finestra
 * di tensione dell'inverter (progettazione elettrica). Gap vs Reonic/Autarc:
 * loro fanno string planning con verifica live di tensione/temperatura; noi
 * non avevamo nulla. Qui un calcolo minimo ma corretto:
 *
 *  - n° MAX moduli/stringa = limite di sovratensione a FREDDO (Voc sale col gelo)
 *  - n° MIN moduli/stringa = mantenere il Vmp a CALDO sopra la soglia MPPT
 *  - scelta della lunghezza stringa che distribuisce meglio i moduli
 *  - capacità inverter (n° stringhe ≤ MPPT × stringhe/MPPT)
 *
 * Puro, con specifiche di default (in attesa di un catalogo prodotti reale).
 */

export interface SpecModulo {
  /** Tensione a circuito aperto Voc @STC (V). */
  voc: number;
  /** Tensione al punto di massima potenza Vmp @STC (V). */
  vmp: number;
  /** Coeff. temperatura Voc (%/°C, negativo, es. -0.25). */
  tempCoeffVocPctC: number;
  /** Coeff. temperatura Vmp (%/°C, negativo). Default = tempCoeffVocPctC. */
  tempCoeffVmpPctC?: number;
  /** Corrente di corto circuito e di lavoro @STC (A): senza, il controllo guarda solo le tensioni. */
  isc?: number;
  imp?: number;
}

export interface SpecInverter {
  /** Tensione DC massima ammessa in ingresso (V). */
  vMaxDc: number;
  /** Soglia minima della finestra MPPT (V). */
  vMpptMin: number;
  /** Soglia massima utile MPPT (V). Default = vMaxDc × 0.9. */
  vMpptMax?: number;
  /** Numero di inseguitori MPPT. */
  nMppt: number;
  /** Stringhe collegabili per MPPT (default 2). */
  maxStringhePerMppt?: number;
  /** Corrente di lavoro e di corto circuito ammesse da ogni ingresso MPPT (A). */
  iMax?: number;
  iscMax?: number;
}

export interface OpzioniTemperatura {
  /** Temperatura cella minima (°C, default -10). */
  tCellaFreddo?: number;
  /** Temperatura cella massima (°C, default 70). */
  tCellaCaldo?: number;
}

export interface RisultatoStringhe {
  moduli_min_stringa: number;
  moduli_max_stringa: number;
  moduli_per_stringa: number;
  numero_stringhe: number;
  moduli_collegati: number;
  moduli_non_assegnati: number;
  /** Voc della stringa a freddo (V) — deve restare ≤ vMaxDc. */
  voc_stringa_freddo_v: number;
  /** Vmp della stringa a caldo (V) — deve restare ≥ vMpptMin. */
  vmp_stringa_caldo_v: number;
  valido: boolean;
  warnings: string[];
}

/** Modulo standard ~540 Wp (valori tipici, in attesa del catalogo reale). */
export const MODULO_DEFAULT_540: SpecModulo = {
  voc: 49.5,
  vmp: 41.7,
  tempCoeffVocPctC: -0.25,
  tempCoeffVmpPctC: -0.29,
};

/** Inverter residenziale generico (stringa, 2 MPPT). */
export const INVERTER_DEFAULT: SpecInverter = {
  vMaxDc: 1000,
  vMpptMin: 160,
  vMpptMax: 850,
  nMppt: 2,
  maxStringhePerMppt: 2,
};

/** Tensione a una temperatura cella data, dato il coeff. %/°C (rispetto a 25°C STC). */
function tensioneATemp(vStc: number, coeffPctC: number, tCella: number): number {
  return vStc * (1 + (coeffPctC / 100) * (tCella - 25));
}

/** Sceglie la stringa più LUNGA in [min,max] che divide esattamente num; altrimenti il max fattibile. */
function scegliModuliPerStringa(num: number, min: number, max: number): number {
  if (max < min || num < min) return 0;
  const top = Math.min(max, num);
  for (let k = top; k >= min; k--) {
    if (num % k === 0) return k;
  }
  return top; // nessun divisore esatto: stringa più lunga possibile (resto gestito a parte)
}

export function dimensionaStringhe(
  numeroModuli: number,
  modulo: SpecModulo = MODULO_DEFAULT_540,
  inverter: SpecInverter = INVERTER_DEFAULT,
  opts: OpzioniTemperatura = {},
): RisultatoStringhe {
  const tFreddo = opts.tCellaFreddo ?? -10;
  const tCaldo = opts.tCellaCaldo ?? 70;
  const coeffVmp = modulo.tempCoeffVmpPctC ?? modulo.tempCoeffVocPctC;
  const vMpptMax = inverter.vMpptMax ?? inverter.vMaxDc * 0.9;
  const maxStringhePerMppt = inverter.maxStringhePerMppt ?? 2;

  const warnings: string[] = [];

  // Voc per modulo a freddo (sale) e Vmp per modulo a caldo (scende).
  const vocFreddoMod = tensioneATemp(modulo.voc, modulo.tempCoeffVocPctC, tFreddo);
  const vmpCaldoMod = tensioneATemp(modulo.vmp, coeffVmp, tCaldo);

  // Limiti di lunghezza stringa.
  const maxStringa = Math.floor(inverter.vMaxDc / vocFreddoMod);
  const minStringa = Math.max(1, Math.ceil(inverter.vMpptMin / vmpCaldoMod));

  if (minStringa > maxStringa) {
    warnings.push(
      `Finestra inverter incompatibile: servono ≥${minStringa} moduli/stringa per il MPPT ma max ${maxStringa} per la sovratensione a freddo.`,
    );
  }
  if (numeroModuli < minStringa) {
    warnings.push(`Troppo pochi moduli (${numeroModuli}) per una stringa valida (min ${minStringa}).`);
  }

  const moduliPerStringa = scegliModuliPerStringa(numeroModuli, minStringa, maxStringa);
  const numeroStringhe = moduliPerStringa > 0 ? Math.floor(numeroModuli / moduliPerStringa) : 0;
  const moduliCollegati = moduliPerStringa * numeroStringhe;
  const moduliNonAssegnati = numeroModuli - moduliCollegati;

  const vocStringaFreddo = vocFreddoMod * moduliPerStringa;
  const vmpStringaCaldo = vmpCaldoMod * moduliPerStringa;

  const maxStringheTotali = inverter.nMppt * maxStringhePerMppt;
  if (numeroStringhe > maxStringheTotali) {
    warnings.push(
      `Servono ${numeroStringhe} stringhe ma l'inverter ne supporta ${maxStringheTotali} (${inverter.nMppt} MPPT × ${maxStringhePerMppt}). Valuta un inverter più grande.`,
    );
  }
  if (moduliNonAssegnati > 0) {
    warnings.push(`${moduliNonAssegnati} moduli non assegnati: lunghezza stringa non divide il totale.`);
  }
  if (vocStringaFreddo > inverter.vMaxDc) {
    warnings.push(
      `Tensione stringa a freddo ${Math.round(vocStringaFreddo)} V oltre il limite inverter ${inverter.vMaxDc} V.`,
    );
  }
  if (moduliPerStringa > 0 && vmpStringaCaldo < inverter.vMpptMin) {
    warnings.push(
      `Tensione stringa a caldo ${Math.round(vmpStringaCaldo)} V sotto la soglia MPPT ${inverter.vMpptMin} V.`,
    );
  }

  const valido =
    moduliPerStringa > 0 &&
    minStringa <= maxStringa &&
    vocStringaFreddo <= inverter.vMaxDc &&
    vmpStringaCaldo >= inverter.vMpptMin &&
    numeroStringhe > 0 &&
    numeroStringhe <= maxStringheTotali &&
    numeroModuli >= minStringa;

  const r1 = (n: number) => Math.round(n * 10) / 10;

  return {
    moduli_min_stringa: minStringa,
    moduli_max_stringa: maxStringa,
    moduli_per_stringa: moduliPerStringa,
    numero_stringhe: numeroStringhe,
    moduli_collegati: moduliCollegati,
    moduli_non_assegnati: moduliNonAssegnati,
    voc_stringa_freddo_v: r1(vocStringaFreddo),
    vmp_stringa_caldo_v: r1(vmpStringaCaldo),
    valido,
    warnings,
  };
}

/** I pannelli di una falda: stessa esposizione, quindi possono stare sulla stessa stringa. */
export interface GruppoPannelli {
  nome: string;
  pannelli: number;
}

export interface StringaProposta {
  falda: string;
  pannelli: number;
  /** Tensione massima col gelo e tensione di lavoro col caldo (V). */
  vocFreddo: number;
  vmpCaldo: number;
}

/** Cosa non torna nei collegamenti: chi mostra il risultato ha una frase per ognuno. */
export type ProblemaStringhe =
  | { tipo: "finestra" }
  | { tipo: "pochi"; falda: string; pannelli: number; minimo: number }
  /** Oltre il limite di corto si rischia il guasto; oltre quello di lavoro si perde produzione. */
  | { tipo: "corto"; pannello: number; limite: number }
  | { tipo: "corrente"; pannello: number; limite: number }
  | { tipo: "ingressi"; servono: number; disponibili: number }
  | { tipo: "piccolo" | "grande"; rapporto: number };

export interface ProgettoStringhe {
  stringhe: StringaProposta[];
  minimo: number;
  massimo: number;
  /** File uguali che possono stare in parallelo sullo stesso ingresso, coi limiti di corrente. */
  perIngresso: number;
  /** Ingressi indipendenti dell'inverter usati e disponibili (tutti gli inverter insieme). */
  ingressiUsati: number;
  ingressiDisponibili: number;
  /** Potenza dei pannelli diviso potenza dell'inverter. `null` se la potenza dell'inverter non si sa. */
  rapportoPotenza: number | null;
  problemi: ProblemaStringhe[];
}

/**
 * Inverter tipico quando il listino non dice i dati elettrici: monofase da casa fino a
 * 6 kW, trifase sopra. Chi compila li vede scritti e li corregge dalla scheda.
 */
export function inverterTipico(kw: number | null | undefined): SpecInverter {
  const p = Number(kw);
  if (Number.isFinite(p) && p > 0 && p <= 6) return { vMaxDc: 600, vMpptMin: 90, nMppt: 2, maxStringhePerMppt: 1, iMax: 16, iscMax: 20 };
  if (Number.isFinite(p) && p > 30) return { vMaxDc: 1100, vMpptMin: 200, nMppt: Math.max(3, Math.ceil(p / 15)), maxStringhePerMppt: 2, iMax: 32, iscMax: 40 };
  return { vMaxDc: 1000, vMpptMin: 160, nMppt: 2, maxStringhePerMppt: 2, iMax: 32, iscMax: 40 };
}

/**
 * Collegamenti dal disegno: ogni falda ha le sue stringhe, perché pannelli che guardano
 * da parti diverse sulla stessa stringa si frenano a vicenda. Sullo stesso ingresso
 * vanno in parallelo solo stringhe uguali della stessa falda.
 */
export function progettaStringhe(
  gruppi: GruppoPannelli[],
  modulo: SpecModulo,
  inverter: SpecInverter,
  opzioni: OpzioniTemperatura & { numeroInverter?: number; kwInverter?: number | null; kwp?: number } = {},
): ProgettoStringhe {
  const n = Math.max(1, Math.trunc(opzioni.numeroInverter ?? 1));
  const voc = tensioneATemp(modulo.voc, modulo.tempCoeffVocPctC, opzioni.tCellaFreddo ?? -10);
  const vmp = tensioneATemp(modulo.vmp, modulo.tempCoeffVmpPctC ?? modulo.tempCoeffVocPctC, opzioni.tCellaCaldo ?? 70);
  const massimo = Math.floor(inverter.vMaxDc / voc), minimo = Math.max(1, Math.ceil(inverter.vMpptMin / vmp));
  // Col caldo la corrente sale appena (0,05% per grado): si conta sul pannello a 70 °C.
  const caldo = 1 + .0005 * ((opzioni.tCellaCaldo ?? 70) - 25), isc = (modulo.isc ?? 0) * caldo, imp = (modulo.imp ?? 0) * caldo;
  const quanteCiStanno = (limite: number | undefined, corrente: number) => limite && corrente > 0 ? Math.floor(limite / corrente + 1e-9) : Infinity;
  const corto = quanteCiStanno(inverter.iscMax, isc), lavoro = quanteCiStanno(inverter.iMax, imp);
  const perIngresso = Math.max(1, Math.min(inverter.maxStringhePerMppt ?? 2, corto, lavoro));
  const problemi: ProblemaStringhe[] = [], stringhe: StringaProposta[] = [];
  let ingressiUsati = 0;
  if (minimo > massimo || massimo < 1) problemi.push({ tipo: "finestra" });
  else {
    for (const g of gruppi.filter((g) => g.pannelli > 0)) {
      if (g.pannelli < minimo) problemi.push({ tipo: "pochi", falda: g.nome, pannelli: g.pannelli, minimo });
      // Il minor numero di stringhe che stanno sotto il limite di tensione, il più possibile uguali.
      const quante = Math.ceil(g.pannelli / massimo), base = Math.floor(g.pannelli / quante), lunghe = g.pannelli % quante;
      if (quante > 1 && base < minimo) problemi.push({ tipo: "pochi", falda: g.nome, pannelli: base, minimo });
      const r1 = (v: number) => Math.round(v * 10) / 10;
      for (let i = 0; i < quante; i++) {
        const pannelli = base + (i < lunghe ? 1 : 0);
        stringhe.push({ falda: g.nome, pannelli, vocFreddo: r1(voc * pannelli), vmpCaldo: r1(vmp * pannelli) });
      }
      ingressiUsati += Math.ceil(lunghe / perIngresso) + Math.ceil((quante - lunghe) / perIngresso);
    }
  }
  if (stringhe.length && corto < 1) problemi.push({ tipo: "corto", pannello: Math.round(isc * 10) / 10, limite: inverter.iscMax! });
  else if (stringhe.length && lavoro < 1) problemi.push({ tipo: "corrente", pannello: Math.round(imp * 10) / 10, limite: inverter.iMax! });
  const ingressiDisponibili = inverter.nMppt * n;
  if (ingressiUsati > ingressiDisponibili) problemi.push({ tipo: "ingressi", servono: ingressiUsati, disponibili: ingressiDisponibili });
  const kw = Number(opzioni.kwInverter) * n;
  const rapportoPotenza = kw > 0 && Number(opzioni.kwp) > 0 ? Math.round(Number(opzioni.kwp) / kw * 100) / 100 : null;
  if (rapportoPotenza !== null && rapportoPotenza > 1.5) problemi.push({ tipo: "piccolo", rapporto: rapportoPotenza });
  if (rapportoPotenza !== null && rapportoPotenza < .6) problemi.push({ tipo: "grande", rapporto: rapportoPotenza });
  return { stringhe, minimo, massimo, perIngresso, ingressiUsati, ingressiDisponibili, rapportoPotenza, problemi };
}
