/**
 * Conto economico della commessa per macro-voci, come in controllo di gestione:
 * PREVENTIVO (quanto doveva costare) e CONSUNTIVO (quanto è costato finora), con
 * l'incidenza di ogni voce sui ricavi, il previsto ad oggi secondo l'avanzamento
 * dei lavori, lo scostamento, la quota di struttura e il margine netto.
 *
 * Nessun numero nuovo:
 * - consuntivo = v_ordine_marginalita (useOrderEconomicsBase.actual): la somma
 *   delle voci è sempre il «consuntivo» della vista. Le voci che la vista tiene
 *   insieme si dividono qui: manodopera = persone (order_employees) + ditte
 *   (il resto); costi diretti per voce dal CONTO DI COSTO (dal 18/12/2026,
 *   vociCantierePerConto: scelta dell'azienda, mappa di serie, tipo del fornitore;
 *   senza niente di questo «Costi da classificare», una riga sua). Quello che la
 *   vista conta e la lettura per voce non trova resta da classificare,
 *   così il totale torna.
 * - preventivo = il costo previsto delle lavorazioni (economiaFasi, lo stesso
 *   della scheda Lavorazioni): materiali, manodopera, ditte. Le altre voci non
 *   hanno un preventivo: restano vuote, non zero.
 * - struttura = quota mensile dei costi generali per cantiere attivo
 *   (useCompanyStructure) × mesi: previsti dalla durata dei lavori, maturati
 *   dall'inizio a oggi.
 */

export type VoceConto =
  | "materiali" | "manodopera" | "subappalti" | "professionisti" | "noleggi" | "cantiere"
  | "struttura" | "da_classificare"
  | "provvigioni" | "rimborsi" | "errori";

export interface ConsuntivoCommessa {
  /** Acquisti impegnati (ODA) e materiali da scorta. */
  acquisti: number;
  /**
   * Gli stessi acquisti divisi per voce col tipo del fornitore (acquistiPerVoce). Sposta soltanto:
   * quello che non sta in noleggi, subappalti o professionisti resta in Materiali. Assente = tutto lì.
   */
  acquistiPerVoce?: Partial<Record<VoceConto, number>>;
  magazzino: number;
  /** Manodopera totale della vista (persone + ditte, senza IVA). */
  manodopera: number;
  /** Solo le persone interne (order_employees.total_cost). */
  persone: number;
  provvigioni: number;
  rimborsi: number;
  errori: number;
  /** Costi diretti della vista (company_costs senza ODA né ditta, quote ripartite incluse). */
  diretti: number;
  /** Quota di diretti già maturata sui SAL, oltre alle fatture e alle squadre. */
  salIncluso?: number;
  /** Gli stessi costi diretti per tipo del fornitore (suppliers.tipo, «nessuno» se manca). */
  direttiPerTipo: Record<string, number>;
  /**
   * Gli stessi costi diretti già divisi per voce dal conto di costo (vociCantierePerConto:
   * scelta dell'azienda → mappa di serie → tipo del fornitore → «da classificare»). Quando c'è,
   * vale questo e direttiPerTipo resta solo per il dettaglio. Il totale non cambia: quello che
   * non arriva qui (costi che la vista conta e la lettura no) resta negli oneri di cantiere.
   */
  direttiPerVoce?: Partial<Record<VoceConto, number>>;
}

export interface PrevistoCommessa {
  provvigioni?: number;
  materiali: number;
  manodopera: number;
  ditte: number;
}

export interface StrutturaCommessa {
  /** Totale già preventivato, senza moltiplicarlo per la durata della commessa. */
  budgetPreventivo?: number | null;
  quotaStorica?: number | null;
  /** Quota mensile della struttura per cantiere attivo; null se non calcolabile. */
  mensile: number | null;
  mesiPrevisti: number | null;
  mesiMaturati: number | null;
}

export interface RigaConto {
  key: VoceConto;
  label: string;
  gruppo: "diretti" | "commerciali";
  preventivo: number | null;
  consuntivo: number;
  /** % sui ricavi totali (preventivo) e sul ricavo maturato (consuntivo). */
  incidenzaPreventivo: number | null;
  incidenzaConsuntivo: number | null;
  /** Preventivo × avanzamento: quanto avrebbe dovuto costare a questo punto. */
  previstoAOggi: number | null;
  /** Consuntivo − previsto ad oggi: sopra zero si spende più del previsto. */
  scostamento: number | null;
}

export interface ContoEconomico {
  ricavi: number;
  ricaviBudget?: number;
  /** Ricavi × avanzamento: il valore dei lavori fatti finora. */
  ricavoMaturato: number;
  avanzamento: number | null;
  righe: RigaConto[];
  costiPreventivo: number;
  costiConsuntivo: number;
  /**
   * Risorse dedicate dell'azienda consumate da questa commessa: oggi la
   * manodopera interna (le ditte sono un costo variabile, non una risorsa
   * nostra). I mezzi entreranno qui quando avranno una tariffa a consumo.
   */
  risorseDedicate: { preventivo: number | null; consuntivo: number };
  /** Primo gradino: ricavi meno i costi variabili, prima della propria squadra. */
  margineContribuzione: { preventivo: number | null; maturato: number };
  marginePreventivo: number;
  margineConsuntivo: number;
  /** Sul ricavo maturato: margine di quello che è stato fatto. */
  margineMaturato: number;
  struttura: { preventivo: number | null; consuntivo: number | null };
  margineNettoPreventivo: number | null;
  margineNettoMaturato: number | null;
  /** Ci sono voci con preventivo: il confronto ha senso. */
  haPreventivo: boolean;
}

const LABEL: Record<VoceConto, string> = {
  materiali: "Materiali e articoli",
  manodopera: "Manodopera interna (operai)",
  subappalti: "Subappalti e ditte",
  professionisti: "Professionisti e tecnici",
  noleggi: "Noleggi e mezzi",
  cantiere: "Oneri e costi di cantiere",
  struttura: "Costi di struttura sulla commessa",
  da_classificare: "Costi da classificare",
  provvigioni: "Provvigioni",
  rimborsi: "Rimborsi km",
  errori: "Errori e rilavorazioni",
};

const f = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const c = (v: number) => Math.round(v * 100) / 100;
const perc = (v: number, su: number) => (su > 0 ? Math.round((v / su) * 1000) / 10 : null);

/** Tipo del fornitore → macro-voce. Generali, enti, agenti e nessun fornitore: costi di cantiere. */
export function voceDaTipoFornitore(tipo: string | null | undefined): VoceConto {
  switch (tipo) {
    case "materiali": return "materiali";
    case "subappalto": return "subappalti";
    case "professionisti": return "professionisti";
    case "noli_servizi":
    case "mezzi": return "noleggi";
    default: return "cantiere";
  }
}

/** Le voci in cui un ordine d'acquisto può andare, oltre a Materiali. */
const VOCI_ORDINE = ["subappalti", "professionisti", "noleggi"] as const;

/**
 * Voce di un ordine d'acquisto: l'ordine non ha una categoria sua, il dato certo è il tipo del
 * fornitore. Senza tipo, o con un tipo che non dice cosa si compra (generali, enti, agenti): Materiali.
 */
export function voceOrdineAcquisto(tipoFornitore: string | null | undefined): VoceConto {
  const voce = voceDaTipoFornitore(tipoFornitore);
  return (VOCI_ORDINE as readonly VoceConto[]).includes(voce) ? voce : "materiali";
}

/**
 * Gli ordini della commessa (useImpegniAcquisti.dettaglio) divisi per voce. Una regola sola per
 * il consuntivo («tutto»), per gli impegni aperti e per il solo registrato.
 */
export function acquistiPerVoce(
  ordini: readonly { registrato: number; impegno: number; suppliers?: { tipo?: string | null } | null }[],
  parte: "tutto" | "registrato" | "impegno" = "tutto",
): Partial<Record<VoceConto, number>> {
  const voci: Partial<Record<VoceConto, number>> = {};
  for (const o of ordini) {
    const importo = (parte === "impegno" ? 0 : f(o.registrato)) + (parte === "registrato" ? 0 : f(o.impegno));
    if (importo === 0) continue;
    const voce = voceOrdineAcquisto(o.suppliers?.tipo);
    voci[voce] = c((voci[voce] ?? 0) + importo);
  }
  return voci;
}

const daSpostare = (k?: Partial<Record<VoceConto, number>>) => VOCI_ORDINE.map((voce) => c(f(k?.[voce])));
/** La divisione regge se non sposta più di quanto la vista conta come acquisti. */
const divisioneCoerente = (acquisti: number, k?: Partial<Record<VoceConto, number>>) => {
  const importi = daSpostare(k);
  return importi.every((v) => v >= 0) && c(importi.reduce((s, v) => s + v, 0)) <= c(f(acquisti));
};

/**
 * Le tre divisioni che servono alla scheda della commessa, coerenti fra loro: se quella del
 * consuntivo non regge sul totale della vista, anche impegni e registrato restano in Materiali.
 */
export function dividiAcquisti(ordini: Parameters<typeof acquistiPerVoce>[0], acquistiVista: number) {
  const tutto = acquistiPerVoce(ordini);
  const divisi = divisioneCoerente(acquistiVista, tutto);
  const parte = (quale: "tutto" | "registrato" | "impegno"): Partial<Record<VoceConto, number>> => {
    const voci = acquistiPerVoce(ordini, quale);
    return divisi ? voci : { materiali: c(Object.values(voci).reduce((s, v) => s + v, 0)) };
  };
  return { tutto: parte("tutto"), registrato: parte("registrato"), impegno: parte("impegno") };
}

export function contoEconomicoCommessa(input: {
  ricavi: number;
  ricaviBudget?: number;
  salConfermato?: number | null;
  avanzamentoPct: number | null;
  consuntivo: ConsuntivoCommessa;
  previsto: PrevistoCommessa | null;
  struttura: StrutturaCommessa;
}): ContoEconomico {
  const ricavi = f(input.ricavi);
  const ricaviBudget = c(input.ricaviBudget == null ? ricavi : f(input.ricaviBudget));
  const av = input.avanzamentoPct == null ? null : Math.min(100, Math.max(0, f(input.avanzamentoPct)));
  const k = input.consuntivo;

  // Costi diretti per macro-voce; quello che resta va ai costi di cantiere, così il totale è quello della vista.
  const diretti: Record<VoceConto, number> = { materiali: 0, manodopera: 0, subappalti: 0, professionisti: 0, noleggi: 0, cantiere: 0, struttura: 0, da_classificare: 0, provvigioni: 0, rimborsi: 0, errori: 0 };
  let attribuiti = 0;
  if (k.direttiPerVoce) {
    for (const [voce, importo] of Object.entries(k.direttiPerVoce) as Array<[VoceConto, number | undefined]>) {
      const v = f(importo);
      // Provvigioni, rimborsi ed errori hanno le loro fonti: una voce che non è dei costi diretti
      // non si indovina. «manodopera» qui è un costo registrato (stipendi, buste paga) sulla
      // commessa: si somma alle persone, perché l'azienda l'ha detto suo.
      const dove: VoceConto = voce in diretti && !["provvigioni", "rimborsi", "errori"].includes(voce) ? voce : "da_classificare";
      diretti[dove] += v;
      attribuiti += v;
    }
  } else {
    for (const [tipo, importo] of Object.entries(k.direttiPerTipo)) {
      const v = f(importo);
      diretti[voceDaTipoFornitore(tipo === "nessuno" ? null : tipo)] += v;
      attribuiti += v;
    }
  }
  // Nel percorso per voce non trasformare anomalie di quadratura in oneri reali.
  const salIncluso = f(k.salIncluso);
  if (k.direttiPerVoce && salIncluso > 0 && c(f(k.diretti) - attribuiti) === salIncluso) {
    diretti.subappalti += salIncluso;
    attribuiti += salIncluso;
  }
  const deltaDiretti = c(f(k.diretti) - attribuiti);
  if (k.direttiPerVoce) diretti.da_classificare += deltaDiretti;
  else diretti.cantiere += deltaDiretti;

  // Gli ordini di noleggio, posa e professionisti escono da Materiali per la stessa cifra: il totale
  // non cambia. Se la divisione supera gli acquisti della vista le due letture non sono allineate: niente si sposta.
  const [subappalti, professionisti, noleggi] = divisioneCoerente(k.acquisti, k.acquistiPerVoce) ? daSpostare(k.acquistiPerVoce) : [0, 0, 0];
  const ordini = { subappalti, professionisti, noleggi };
  const acquistiMateriali = f(k.acquisti) - ordini.subappalti - ordini.professionisti - ordini.noleggi;

  const persone = Math.min(f(k.persone), f(k.manodopera));
  const consuntivo: Record<VoceConto, number> = {
    materiali: acquistiMateriali + f(k.magazzino) + diretti.materiali,
    manodopera: persone + diretti.manodopera,
    subappalti: f(k.manodopera) - persone + diretti.subappalti + ordini.subappalti,
    professionisti: diretti.professionisti + ordini.professionisti,
    noleggi: diretti.noleggi + ordini.noleggi,
    cantiere: diretti.cantiere,
    struttura: diretti.struttura,
    da_classificare: diretti.da_classificare,
    provvigioni: f(k.provvigioni),
    rimborsi: f(k.rimborsi),
    errori: f(k.errori),
  };
  const p = input.previsto;
  const preventivo: Partial<Record<VoceConto, number>> = p
    ? { materiali: f(p.materiali), manodopera: f(p.manodopera), subappalti: f(p.ditte), provvigioni: f(p.provvigioni ?? 0) }
    : {};
  const haPreventivo = Object.values(preventivo).some((v) => (v ?? 0) > 0);

  const ricavoMaturato = input.salConfermato === undefined ? (av == null ? ricavi : ricavi * av / 100) : input.salConfermato ?? 0;
  const ordine: VoceConto[] = ["materiali", "manodopera", "subappalti", "professionisti", "noleggi", "cantiere", "struttura", "da_classificare", "provvigioni", "rimborsi", "errori"];
  const righe: RigaConto[] = ordine
    .map((key) => {
      const prev = haPreventivo && preventivo[key] != null && (key !== "provvigioni" || p?.provvigioni != null) ? c(preventivo[key]!) : null;
      const cons = c(consuntivo[key]);
      const aOggi = prev != null && av != null ? c(prev * av / 100) : null;
      return {
        key, label: key === "da_classificare" && k.direttiPerVoce && deltaDiretti !== 0 ? LABEL[key] + " · differenza " + deltaDiretti.toLocaleString("it-IT", {style:"currency",currency:"EUR"}) : LABEL[key],
        gruppo: key === "provvigioni" || key === "rimborsi" || key === "errori" ? "commerciali" as const : "diretti" as const,
        preventivo: prev, consuntivo: cons,
        incidenzaPreventivo: prev == null ? null : perc(prev, ricaviBudget),
        incidenzaConsuntivo: perc(cons, ricavoMaturato),
        previstoAOggi: aOggi,
        scostamento: aOggi == null ? null : c(cons - aOggi),
      };
    })
    // Le voci senza costi né preventivo non dicono niente: via.
    .filter((r) => r.consuntivo !== 0 || r.preventivo != null || r.key === "materiali" || r.key === "manodopera");

  const costiPreventivo = c(righe.reduce((s, r) => s + (r.preventivo ?? 0), 0));
  const costiConsuntivo = c(righe.reduce((s, r) => s + r.consuntivo, 0));
  const s = input.struttura;
  const strutturaPrev = s.budgetPreventivo != null ? c(s.budgetPreventivo) : s.mensile != null && s.mesiPrevisti != null ? c(s.mensile * Math.max(0, s.mesiPrevisti)) : null;
  const strutturaCons = s.quotaStorica !== undefined ? s.quotaStorica : s.mensile != null && s.mesiMaturati != null ? c(s.mensile * Math.max(0, s.mesiMaturati)) : null;
  const marginePreventivo = c(ricaviBudget - costiPreventivo);
  const margineMaturato = c(ricavoMaturato - costiConsuntivo);
  // La scala dei margini: ricavi − variabili = contribuzione; − la propria
  // squadra = margine di commessa; − struttura = margine netto. Nessun numero
  // nuovo: la squadra comprende solo le persone interne, escluse le fatture di terzi.
  const squadraCons = c(persone);
  const squadraPrev = haPreventivo && preventivo.manodopera != null ? c(preventivo.manodopera) : null;

  return {
    ricavi: c(ricavi),
    ricaviBudget,
    ricavoMaturato: c(ricavoMaturato),
    avanzamento: av,
    righe,
    costiPreventivo,
    costiConsuntivo,
    risorseDedicate: { preventivo: squadraPrev, consuntivo: squadraCons },
    margineContribuzione: {
      preventivo: haPreventivo ? c(ricaviBudget - (costiPreventivo - (squadraPrev ?? 0))) : null,
      maturato: c(ricavoMaturato - (costiConsuntivo - squadraCons)),
    },
    marginePreventivo,
    margineConsuntivo: c(ricavi - costiConsuntivo),
    margineMaturato,
    struttura: { preventivo: strutturaPrev, consuntivo: strutturaCons },
    margineNettoPreventivo: haPreventivo && strutturaPrev != null ? c(marginePreventivo - strutturaPrev) : null,
    margineNettoMaturato: strutturaCons != null ? c(margineMaturato - strutturaCons) : null,
    haPreventivo,
  };
}

export const pctIt = (v: number | null | undefined) =>
  v == null ? "—" : `${v.toLocaleString("it-IT", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
