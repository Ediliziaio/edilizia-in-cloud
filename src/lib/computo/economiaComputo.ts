import { riepilogoProgressivo } from "@/lib/preventivi/progressioneVoce";
/**
 * L'economia del preventivo con computo (29/10/2026, passo «Economia»): il
 * piano dei pagamenti (acconto, SAL, saldo), i margini sul costo stimato delle
 * voci e il flusso di cassa del cantiere sul cronoprogramma.
 *
 * Il flusso è una stima per decidere le condizioni, non contabilità: i costi
 * si spendono mentre la fase che li contiene è in corso (una fase si lega a un
 * capitolo dal nome; quello che non si lega si spalma su tutto il cantiere),
 * gli incassi arrivano quando scatta la rata. La CASSA è al netto dell'IVA, che
 * non è dell'impresa; le RATE invece si leggono sul totale che paga il cliente,
 * IVA inclusa, come in tutti gli altri preventivatori (11/11/2026).
 *
 * Dall'11/11/2026 una rata può essere A MISURA: si paga quello che risulta dal
 * SAL, e al preventivo l'importo non si conosce. Il piano allora non deve fare
 * 100% di rate fisse: le percentuali fisse non possono superare 100, e quello
 * che resta è la quota che i SAL si divideranno sull'avanzamento vero.
 */
import { arrotondaDecimale, calcolaVoce, numeroEditor, type BozzaComputo } from "./editorNativo";
import { durataTotale, normalizzaFasi } from "./cronoprogramma";
import { calcolaIvaComputo } from "./ivaComputo";
import { economiaAnalisiComputo } from "@/lib/preventivi/analisiCostiEditor";
import { analisiVuota, analizzaPreventivo, centesimiCosto, quoteCostiComuni, ripartisciCosto, soldi, type AnalisiCosti } from "@/lib/preventivi/analisiCosti";

export {
  MOMENTI_RATA, MOMENTI_SAL, TERMINI_RATA, pianoPagamentiSchema, rataSchema, ritenutaSchema, testoTermine,
  type MomentoRata, type Rata, type RitenutaGaranzia,
} from "./pagamentiSchema";
import { MOMENTI_RATA, MOMENTI_SAL, type MomentoRata, type Rata, type RitenutaGaranzia } from "./pagamentiSchema";

const rata = (descrizione: string, percentuale: string, evento: MomentoRata, extra: Partial<Rata> = {}): Rata =>
  ({ id: crypto.randomUUID(), descrizione, percentuale, base: "percentuale", evento, numero: null, soglia: null,
    fasi: [], giorno: null, termineGiorni: 0, termineFineMese: false, ...extra });

/** Una rata nuova, da riempire: il momento più comune è un SAL. */
export const rataVuota = (descrizione: string): Rata => rata(descrizione, "", "accordo");

/** Una rata a misura: nessuna percentuale, l'importo lo dice il SAL. */
const salAMisura = (descrizione: string, numero: number): Rata =>
  rata(descrizione, "", "sal_numero", { base: "avanzamento", numero });

/** Piani di partenza: i più usati dalle imprese, da correggere. `durata` = giorni lavorativi del cantiere. */
export function pianiPredefiniti(durata: number): { nome: string; rate: () => Rata[] }[] {
  const d = Math.max(3, durata || 20);
  return [
    { nome: "30 · 40 · 30", rate: () => [rata("Acconto", "30", "firma_contratto"),
      rata("A metà lavori", "40", "sal_percentuale", { soglia: 50 }), rata("Saldo", "30", "fine_lavori")] },
    { nome: "Acconto + 2 SAL + saldo", rate: () => [rata("Acconto", "20", "firma_contratto"),
      salAMisura("1° SAL", 1), salAMisura("2° SAL", 2), rata("Saldo", "20", "fine_lavori")] },
    { nome: "SAL mensili", rate: () => {
      const mesi = Math.max(1, Math.min(12, Math.ceil(d / 20)));
      return [rata("Acconto", "10", "firma_contratto"),
        ...Array.from({ length: mesi }, (_, k) => salAMisura(`${k + 1}° SAL mensile`, k + 1)),
        rata("Saldo", "10", "fine_lavori")];
    } },
    { nome: "Tutto a fine lavori", rate: () => [rata("Saldo", "100", "fine_lavori")] },
  ];
}

/**
 * I momenti dei modelli di pagamento dell'azienda (`lib/orders/rateEventi`) in quelli che il
 * computo sa disegnare. Quello che il computo non distingue si avvicina al momento più simile.
 */
const EVENTI_DAL_MODELLO: Record<string, MomentoRata> = {
  firma_contratto: "firma_contratto", accettazione_preventivo: "firma_contratto",
  merce_magazzino: "merce_magazzino", consegna_cantiere: "merce_magazzino",
  inizio_lavori: "inizio_lavori", data_posa: "inizio_lavori",
  sal_numero: "sal_numero", sal_percentuale: "sal_percentuale", fase_completata: "fase_completata",
  fine_lavori: "fine_lavori", collaudo: "collaudo",
  fattura_acconto: "firma_contratto", fattura_saldo: "fine_lavori", data_fissa: "fine_lavori",
};

const testoNumero = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",");

/**
 * Un modello di pagamento dell'azienda diventa le rate di questo preventivo (copiate, non collegate).
 * Dal 18/12/2026 il modello dice anche importi fissi, rate a misura, «al X% dei lavori», le fasi e il
 * collaudo: arrivano interi. Il saldo «il resto» diventa la percentuale che manca alle rate in
 * percentuale; se ci sono importi fissi e si conosce il totale del cliente, conta anche quelli.
 */
export function rateDaModelloPagamento(
  righe: readonly { nome: string; percent: number; evento: string; numero?: number | null;
    base?: string; importo?: number | null; soglia?: number | null; fase?: string | null }[],
  totaleCliente: number | null = null,
): Rata[] {
  const scelte = righe.slice(0, 24);
  const percentuali = scelte.reduce((s, r) => s + ((r.base ?? "percentuale") === "percentuale" ? Number(r.percent) || 0 : 0), 0);
  const importi = scelte.reduce((s, r) => s + (r.base === "importo" ? Number(r.importo) || 0 : 0), 0);
  const quotaImporti = importi > 0 && totaleCliente ? importi / totaleCliente * 100 : 0;
  return scelte.map(r => {
    const evento = EVENTI_DAL_MODELLO[r.evento] ?? "fine_lavori";
    const momento: Partial<Rata> =
      evento === "sal_numero" ? { numero: r.numero ?? null }
      : evento === "sal_percentuale" ? { soglia: r.soglia ?? null }
      : evento === "fase_completata" ? { fasi: r.fase?.trim() ? [r.fase.trim()] : [] }
      : {};
    switch (r.base) {
      case "importo": return rata(r.nome || "Rata", "", evento, { ...momento, base: "importo", importo: testoNumero(Number(r.importo) || 0) });
      case "misura": return rata(r.nome || "Rata", "", evento, { ...momento, base: "avanzamento" });
      case "resto": return rata(r.nome || "Saldo", testoNumero(Math.max(0, 100 - percentuali - quotaImporti)), evento, momento);
      default: return rata(r.nome || "Rata", testoNumero(Number(r.percent) || 0), evento, momento);
    }
  });
}

const perc = (s: string) => { const n = numeroEditor(s); return n == null || n < 0 || n > 100 ? null : n; };

/** Il numero del SAL di una rata: quello scritto, o la sua posizione fra le rate a SAL. */
export function numeroSal(rate: readonly Rata[], r: Rata): number {
  if (r.numero != null) return r.numero;
  return rate.filter(x => MOMENTI_SAL.includes(x.evento)).indexOf(r) + 1 || 1;
}

/**
 * Il giorno di cantiere in cui l'impresa INCASSA la rata (0 = prima di iniziare).
 * `salTotali` serve a spalmare i SAL numerati lungo il cantiere: senza, undici SAL mensili
 * cadevano tutti a metà lavori e il flusso di cassa diventava una favola.
 */
export function giornoIncasso(r: Rata, durata: number, fasi: { nome: string; inizio: number; durata: number }[] = [], salTotali = 0): number {
  const fine = durata || 1;
  let base: number;
  switch (r.evento) {
    case "firma_contratto": base = 0; break;
    case "inizio_lavori": case "merce_magazzino": base = 1; break;
    case "sal_percentuale": base = Math.max(1, Math.min(fine, Math.round(fine * (r.soglia ?? 50) / 100))); break;
    case "fase_completata": {
      const scelte = fasi.filter(f => r.fasi.some(n => n.trim().toLowerCase() === f.nome.trim().toLowerCase()));
      base = scelte.length ? Math.min(fine, Math.max(...scelte.map(f => f.inizio + f.durata - 1))) : Math.ceil(fine / 2);
      break;
    }
    case "sal_numero": {
      if (r.giorno != null) { base = Math.min(fine, r.giorno); break; }
      // Il SAL n di N si colloca a n/(N+1) del cantiere: l'ultimo resta prima della fine lavori.
      const n = r.numero ?? 1;
      base = salTotali > 0 ? Math.max(1, Math.min(fine, Math.round(fine * n / (salTotali + 1)))) : Math.ceil(fine / 2);
      break;
    }
    default: base = fine; // fine_lavori, collaudo
  }
  // I giorni di pagamento sono solari: circa 5 lavorativi ogni 7. Il «fine mese» qui non si stima.
  return base + Math.round(r.termineGiorni * 5 / 7);
}

/** Come si legge il momento della rata in un documento: «Al SAL 2», «Al raggiungimento del 30% dei lavori». */
export function testoQuando(r: Rata, rate: readonly Rata[]): string {
  switch (r.evento) {
    case "accordo": return r.condizione?.trim() || "Come concordato tra le parti";
    case "sal_numero": return `Al SAL ${numeroSal(rate, r)}`;
    case "sal_percentuale": return r.soglia != null ? `Al raggiungimento del ${r.soglia.toLocaleString("it-IT")}% dei lavori` : "Al raggiungimento della percentuale di lavori concordata";
    case "fase_completata": return r.fasi.length ? `A completamento di: ${r.fasi.join(", ")}` : "A completamento della fase concordata";
    default: return MOMENTI_RATA[r.evento];
  }
}

/**
 * Il momento della rata nella lingua delle commesse (`lib/orders/rateEventi`). Dal 12/11/2026 la
 * condizione scritta nel contratto arriva intera: «al 30% dei lavori» porta la sua soglia e
 * matura al SAL che la raggiunge, «a completamento di una fase» porta il nome della fase, il
 * collaudo resta il collaudo. Il database conosce i momenti (vincolo e `data_attesa_rata`) e le
 * due funzioni che scrivono le rate sanno dove metterli.
 */
export function eventoPerCommessa(r: Rata, rate: readonly Rata[]): {
  evento: string; numero: number | null; soglia: number | null; fase: string | null;
} {
  const vuoto: { numero: number | null; soglia: number | null; fase: string | null } = { numero: null, soglia: null, fase: null };
  switch (r.evento) {
    case "accordo": return { ...vuoto, evento: "data_fissa" };
    case "sal_numero": return { ...vuoto, evento: "sal_numero", numero: numeroSal(rate, r) };
    case "sal_percentuale": return { ...vuoto, evento: "sal_percentuale", soglia: r.soglia ?? null };
    case "fase_completata": return { ...vuoto, evento: "fase_completata", fase: r.fasi[0]?.trim() || null };
    default: return { ...vuoto, evento: r.evento };
  }
}

export type RataCalcolata = {
  rata: Rata;
  percentuale: number | null;
  /** Quello che il cliente paga, IVA inclusa quando l'IVA è decisa. Nullo per una rata a misura. */
  importo: number | null;
  /** Lo stesso importo al netto dell'IVA: è quello che entra in cassa all'impresa. */
  importoNetto: number;
  /** Quota trattenuta a garanzia su questa rata, e quello che resta davvero in cassa. */
  trattenuta: number;
  /**
   * Per una rata a misura: quanto le toccherebbe se l'avanzamento fosse regolare, IVA inclusa.
   * È una previsione, non un importo del contratto: serve alla cassa e alla commessa, mai al PDF
   * come cifra da pagare.
   */
  stima: number | null;
  giorno: number;
};

export type AnalisiEconomia = {
  progressivo: ReturnType<typeof riepilogoProgressivo>;
  totaleLavori: number; sconto: number; netto: number;
  /** Il totale che paga il cliente (IVA inclusa). Nullo se l'IVA è ancora da definire. */
  totaleCliente: number | null;
  costo: number; vociSenzaCosto: number; margine: number | null; marginePerc: number | null;
  perCapitolo: Map<string, { costo: number; ricavo: number; senzaCosto: number; completo: boolean }>;
  rate: RataCalcolata[];
  sommaPercentuali: number; errorePiano: string;
  /** Quota del contratto lasciata alle rate a misura (100 meno le percentuali fisse). */
  quotaAMisura: number;
  /** La ritenuta a garanzia: quanto si trattiene in tutto e il giorno in cui torna. */
  ritenuta: { percentuale: number; totale: number; giornoSvincolo: number } | null;
  cassa: { giorno: number; saldo: number }[] | null;
  esposizioneMassima: number; giornoEsposizione: number | null; accontoConsigliato: number | null;
  rischi: { livello: "alto" | "medio"; testo: string }[];
};

/**
 * Il piano con l'acconto alla firma portato alla percentuale data: le altre rate in percentuale si riproporzionano,
 * quelle a misura restano com'erano. L'acconto già scritto tiene nome e termine di pagamento.
 */
export function pianoConAcconto(rate: readonly Rata[], acconto: number, quotaAMisura = 0): Rata[] {
  const firma = rate.find(r => r.evento === "firma_contratto" && r.base === "percentuale");
  const altre = rate.filter(r => r !== firma && r.base === "percentuale");
  const resto = altre.reduce((t, r) => t + (perc(r.percentuale) ?? 0), 0);
  const daDividere = Math.max(0, 100 - acconto - quotaAMisura);
  // I centesimi di arrotondamento vanno all'ultima rata che ha una quota: una rata a zero resta a zero.
  const ultimaConQuota = altre.reduce((k, r, i) => (perc(r.percentuale) ?? 0) > 0 ? i : k, altre.length - 1);
  const scrivi = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",");
  const quote = altre.map(r => resto > 0 ? Math.round((perc(r.percentuale) ?? 0) * daDividere / resto * 100) / 100 : 0);
  if (altre.length) quote[ultimaConQuota] = daDividere - quote.reduce((t, q, k) => k === ultimaConQuota ? t : t + q, 0);
  const nuove = new Map(altre.map((r, k) => [r.id, scrivi(quote[k])] as const));
  const scritte = rate.map(r => r === firma ? { ...r, percentuale: scrivi(acconto) } : nuove.has(r.id) ? { ...r, percentuale: nuove.get(r.id)! } : r);
  return firma ? scritte : [{ ...rataVuota("Acconto"), percentuale: scrivi(acconto), evento: "firma_contratto" }, ...scritte];
}

export function analizzaEconomia(bozza: BozzaComputo, analisiCosti: AnalisiCosti = analisiVuota()): AnalisiEconomia {
  // Il passo Economia mantiene il computo intero; l’esclusione di capitoli riguarda il documento cliente.
  const economia = economiaAnalisiComputo({ ...bozza, capitoliEsclusiPdf: [] });
  const calcolo = analizzaPreventivo(analisiCosti, economia.voci, economia.imponibile);
  const quote = quoteCostiComuni(calcolo);
  const incluse = calcolo.righe.filter(r => r.voce.inclusa);
  const totaleLavori = incluse.reduce((somma, r) => somma + (r.voce.venditaLorda ?? 0), 0);
  const netto = economia.imponibile;
  const sconto = arrotondaDecimale(totaleLavori - netto);
  const costo = soldi(calcolo.costo);
  const perCapitolo = new Map<string, { costo: number; ricavo: number; senzaCosto: number; completo: boolean }>();
  const originali = new Map(bozza.voci.map(v => [v.id, v]));
  const venditaIndicativa = (id: string) => {
    const p = originali.get(id)?.progressione_dati;
    return p?.vendita.stato === "indicativo" || (p?.basePrezzo !== "corpo" && p?.quantita.stato === "indicativo");
  };
  let vociSenzaCosto = 0;
  for (const r of incluse) {
    const quota = quote.get(r.voce.id);
    const senzaCosto = r.incompleto || !!quota?.parziale;
    const c = perCapitolo.get(r.voce.fase) ?? { costo: 0, ricavo: 0, senzaCosto: 0, completo: true };
    c.costo = arrotondaDecimale(c.costo + soldi((r.costo ?? 0) + (quota?.fase ?? 0) + (quota?.preventivo ?? 0)));
    c.ricavo = arrotondaDecimale(c.ricavo + (r.voce.vendita ?? 0));
    c.completo &&= !senzaCosto && r.voce.vendita !== null && !venditaIndicativa(r.voce.id) &&
      !(r.voce.costoIndicativo && !r.dettaglio.righe.length);
    if (senzaCosto) { vociSenzaCosto++; c.senzaCosto++; }
    perCapitolo.set(r.voce.fase, c);
  }
  const incluseIds = new Set(incluse.map(r => r.voce.id));
  const commerciale = riepilogoProgressivo(bozza.voci.filter(v => incluseIds.has(v.id)).map(v => ({
    id: v.id, quantita: calcolaVoce(v).quantita, prezzo: calcolaVoce(v).prezzo,
    progressione: v.progressione_dati, detrazione: v.detrazione,
  })), totaleLavori > 0 ? sconto / totaleLavori * 100 : 0);
  const definite = incluse.filter(r => !r.incompleto && !quote.get(r.voce.id)?.parziale &&
    r.voce.vendita !== null && !venditaIndicativa(r.voce.id) && !(r.voce.costoIndicativo && !r.dettaglio.righe.length));
  const margineCompleto = incluse.length > 0 && commerciale.totaleCompleto && !economia.errore && calcolo.margine !== null;
  const progressivo = {
    ...commerciale, costiConosciuti: costo, vociCostoAperto: vociSenzaCosto,
    costiIndicativi: incluse.filter(r => r.voce.costoIndicativo && !r.dettaglio.righe.length).length,
    margineCompleto,
    margineParziale: definite.length ? arrotondaDecimale(definite.reduce((somma, r) => {
      const quota = quote.get(r.voce.id);
      return somma + r.voce.vendita! - soldi((r.costo ?? 0) + (quota?.fase ?? 0) + (quota?.preventivo ?? 0));
    }, 0)) : null,
    ricavoParziale: arrotondaDecimale(definite.reduce((somma, r) => somma + r.voce.vendita!, 0)),
    vociParziali: definite.length,
  };
  const margine = margineCompleto ? soldi(calcolo.margine!) : null;
  const marginePerc = margine !== null && netto > 0 ? margine / netto * 100 : null;
  // Le rate si leggono sul totale che paga il cliente. Con l'IVA «da definire» quel totale non esiste
  // ancora: restano le percentuali, e gli importi si diranno quando l'IVA sarà decisa.
  const fiscale = calcolaIvaComputo(netto, bozza);
  const totaleCliente = economia.errore || fiscale.errore || !progressivo.totaleCompleto ? null : fiscale.totale;

  const fasi = normalizzaFasi(bozza.cronoprogramma.fasi);
  const durata = durataTotale({ fasi });
  const pianoRate = bozza.pianoPagamenti.rate;
  // Difensivo: una bozza composta a mano (test, vecchi salvataggi) può non avere la ritenuta.
  const ritenutaPiano: RitenutaGaranzia = bozza.pianoPagamenti.ritenuta ?? { percentuale: "", su: "sal", svincolo: "collaudo", mesi: 12 };
  const ritenutaInvalida = !!ritenutaPiano.percentuale.trim() && perc(ritenutaPiano.percentuale) == null;
  const ritenutaPerc = perc(ritenutaPiano.percentuale) ?? 0;
  const quantiSal = pianoRate.filter(r => r.evento === "sal_numero").length;
  // Dove si trattiene la ritenuta: su tutte le rate, o solo su quelle a SAL. Una regola sola, scritta qui.
  const siTrattiene = (r: Rata) => ritenutaPerc > 0 && (ritenutaPiano.su === "tutte" || MOMENTI_SAL.includes(r.evento));
  const rate: RataCalcolata[] = pianoRate.map(r => {
    const aMisura = r.base === "avanzamento";
    const cifra = r.base === "importo" ? numeroEditor(r.importo ?? "") : null;
    const importoFisso = cifra != null && cifra >= 0 ? arrotondaDecimale(cifra) : null;
    const p = aMisura ? null : r.base === "importo"
      ? importoFisso != null && totaleCliente != null && totaleCliente > 0 ? importoFisso / totaleCliente * 100 : null
      : perc(r.percentuale);
    const importo = r.base === "importo" ? importoFisso : p == null || totaleCliente == null ? null : arrotondaDecimale(totaleCliente * p / 100);
    const importoNetto = p == null ? 0 : arrotondaDecimale(netto * p / 100);
    const trattenuta = siTrattiene(r) ? arrotondaDecimale(importoNetto * ritenutaPerc / 100) : 0;
    const calcolata: RataCalcolata = { rata: r, percentuale: p, importo, importoNetto, trattenuta, stima: null,
      giorno: giornoIncasso(r, durata, fasi, quantiSal) };
    return calcolata;
  });
  const sommaPercentuali = arrotondaDecimale(rate.reduce((s, r) => s + (r.percentuale ?? 0), 0), 2);
  const aMisura = rate.filter(r => r.rata.base === "avanzamento");
  const quotaAMisura = arrotondaDecimale(Math.max(0, 100 - sommaPercentuali), 2);
  const errorePiano = ritenutaInvalida ? "Scrivi una ritenuta valida tra 0 e 100%."
    : !pianoRate.length ? ""
    : rate.some(r => r.rata.base === "importo" && r.importo == null) ? "Scrivi un importo concordato valido, pari o superiore a zero."
    : rate.some(r => r.rata.base === "percentuale" && r.percentuale == null) ? "Scrivi la percentuale di ogni rata che non è a misura, tra 0 e 100%."
    : totaleCliente != null && rate.every(r => r.rata.base === "importo") && Math.abs(rate.reduce((s, r) => s + (r.importo ?? 0), 0) - totaleCliente) > 0.004 ? "Gli importi del piano devono corrispondere al totale: completa o correggi le rate, senza cambiare gli importi concordati."
    : sommaPercentuali - 100 > 0.01 ? `Le rate fisse sommano il ${sommaPercentuali.toLocaleString("it-IT")}%: non possono superare il 100%.`
    : !aMisura.length && Math.abs(sommaPercentuali - 100) > 0.01 ? `Le rate sommano il ${sommaPercentuali.toLocaleString("it-IT")}%: devono fare 100%.`
    : aMisura.length && quotaAMisura <= 0 ? "Le rate fisse si prendono tutto il contratto: alle rate a misura non resta niente."
    : "";

  const fisse = rate.filter(r => r.rata.base !== "avanzamento");
  // Mantiene il conguaglio sulla rata finale positiva, senza attribuire denaro a
  // una rata allo 0%. Se i centesimi la renderebbero negativa, si ripartisce tutto.
  const conguaglia = (totale: number, leggi: (r: RataCalcolata) => number, scrivi: (r: RataCalcolata, n: number) => void, preservaImporti = false) => {
    const somma = fisse.reduce((t, r) => t + centesimiCosto(leggi(r)), 0);
    const ultima = fisse.filter(r => (!preservaImporti || r.rata.base === "percentuale") && (r.percentuale ?? 0) > 0).at(-1);
    const residuo = centesimiCosto(totale) - somma;
    if (!aMisura.length && ultima && centesimiCosto(leggi(ultima)) + residuo >= 0) {
      scrivi(ultima, soldi(centesimiCosto(leggi(ultima)) + residuo));
    } else if ((!aMisura.length && ultima) || residuo < 0) {
      const quote = ripartisciCosto(centesimiCosto(totale), [...fisse.map(r => r.percentuale ?? 0), ...(aMisura.length ? [quotaAMisura] : [])]);
      fisse.forEach((r, i) => scrivi(r, soldi(quote[i])));
    }
  };
  if (!errorePiano && rate.length) {
    conguaglia(netto, r => r.importoNetto, (r, n) => { r.importoNetto = n; });
    if (totaleCliente != null) conguaglia(totaleCliente, r => r.importo ?? 0, (r, n) => { r.importo = n; }, true);
  }

  // I SAL si dividono il residuo in centesimi: arrotondarli tutti alla stessa quota
  // perdeva o aggiungeva centesimi, sia nella previsione cliente sia nella cassa.
  const quoteNette = ripartisciCosto(centesimiCosto(netto) - fisse.reduce((t, r) => t + centesimiCosto(r.importoNetto), 0), aMisura.map(() => 1));
  const quoteCliente = totaleCliente == null ? [] : ripartisciCosto(centesimiCosto(totaleCliente) - fisse.reduce((t, r) => t + centesimiCosto(r.importo ?? 0), 0), aMisura.map(() => 1));
  const nettoAMisura = new Map(aMisura.map((r, i) => [r, soldi(quoteNette[i])]));
  for (const [i, r] of aMisura.entries()) r.stima = totaleCliente == null || errorePiano ? null : soldi(quoteCliente[i]);
  // La ritenuta usa gli stessi importi dopo il conguaglio, incluso lo svincolo.
  // Quella dei SAL resta una previsione interna: la rata contrattuale non è ancora nota.
  const trattenuteAMisura = new Map(aMisura.map(r => [r, siTrattiene(r.rata)
    ? arrotondaDecimale(nettoAMisura.get(r)! * ritenutaPerc / 100) : 0]));
  for (const r of fisse) r.trattenuta = siTrattiene(r.rata) ? arrotondaDecimale(r.importoNetto * ritenutaPerc / 100) : 0;
  const trattenutoTotale = arrotondaDecimale(rate.reduce((t, r) => t + r.trattenuta, 0)
    + [...trattenuteAMisura.values()].reduce((t, n) => t + n, 0));
  const giornoSvincolo = ritenutaPiano.svincolo === "mesi"
    ? (durata || 1) + Math.round(ritenutaPiano.mesi * 21) : (durata || 1) + 21;
  const ritenuta = ritenutaPerc > 0 ? { percentuale: ritenutaPerc, totale: trattenutoTotale, giornoSvincolo } : null;

  // Flusso di cassa: solo con cronoprogramma, piano valido e costi stimati. Tutto al netto dell'IVA.
  let cassa: AnalisiEconomia["cassa"] = null, esposizioneMassima = 0, giornoEsposizione: number | null = null, accontoConsigliato: number | null = null;
  if (margineCompleto && durata > 0 && pianoRate.length && !errorePiano && costo > 0) {
    const spesaGiorno = new Array(durata + 1).fill(0);
    let legato = 0;
    for (const [nome, c] of perCapitolo) {
      if (!c.costo) continue;
      const fase = fasi.find(f => f.nome.trim().toLowerCase() === nome.toLowerCase()) ?? fasi.find(f => f.nome.toLowerCase().includes(nome.toLowerCase()) || nome.toLowerCase().includes(f.nome.toLowerCase()));
      if (!fase) continue;
      legato += c.costo;
      for (let g = fase.inizio; g < fase.inizio + fase.durata && g <= durata; g++) spesaGiorno[g] += c.costo / fase.durata;
    }
    for (let g = 1; g <= durata; g++) spesaGiorno[g] += (costo - legato) / durata;
    // Una rata a misura incassa, in media, la sua parte della quota lasciata ai SAL.
    const ultimo = Math.max(durata, ...rate.map(r => r.giorno), ritenuta?.giornoSvincolo ?? 0);
    const incassoGiorno = new Array(ultimo + 1).fill(0);
    for (const r of rate) {
      const lordo = r.rata.base === "avanzamento" ? nettoAMisura.get(r)! : r.importoNetto;
      incassoGiorno[r.giorno] += lordo - (r.rata.base === "avanzamento" ? trattenuteAMisura.get(r)! : r.trattenuta);
    }
    // La ritenuta non è persa: torna allo svincolo, e fino ad allora è cassa che l'impresa non ha.
    if (ritenuta) incassoGiorno[ritenuta.giornoSvincolo] += ritenuta.totale;
    let saldo = 0;
    cassa = [];
    for (let g = 0; g <= ultimo; g++) {
      saldo += (incassoGiorno[g] ?? 0) - (spesaGiorno[g] ?? 0);
      cassa.push({ giorno: g, saldo: arrotondaDecimale(saldo) || 0 });
      if (saldo < esposizioneMassima) { esposizioneMassima = arrotondaDecimale(saldo); giornoEsposizione = g; }
    }
    // L'acconto più basso (a passi del 5%) con cui la cassa non va mai sotto zero, partendo da quello già scritto.
    // Si rifà il conto della cassa, perché alzare l'acconto abbassa le rate dopo. Con rate a importo concordato non si tocca niente.
    if (esposizioneMassima < 0 && netto > 0 && !rate.some(r => r.rata.base === "importo")) {
      const firma = rate.find(r => r.rata.evento === "firma_contratto" && r.rata.base === "percentuale");
      const attuale = firma?.percentuale ?? 0;
      const resto = rate.reduce((t, r) => t + (r !== firma && r.rata.base === "percentuale" ? r.percentuale ?? 0 : 0), 0);
      const tetto = resto > 0 ? 100 - quotaAMisura : 100;
      for (let prova = Math.floor(attuale / 5) * 5 + 5; prova <= tetto; prova += 5) {
        const scalaPerc = resto > 0 ? (tetto - prova) / resto : 1;
        const scalaMisura = resto > 0 || !quotaAMisura ? 1 : (100 - prova) / quotaAMisura;
        const incassi = new Array(ultimo + 1).fill(0);
        const incassa = (giorno: number, lordo: number, trattenuta: number) => {
          incassi[giorno] += lordo - trattenuta;
          if (ritenuta) incassi[ritenuta.giornoSvincolo] += trattenuta;
        };
        incassa(firma?.giorno ?? 0, netto * prova / 100, ritenutaPiano.su === "tutte" ? netto * prova / 100 * ritenutaPerc / 100 : 0);
        for (const r of rate) {
          if (r === firma) continue;
          if (r.rata.base === "avanzamento") incassa(r.giorno, nettoAMisura.get(r)! * scalaMisura, trattenuteAMisura.get(r)! * scalaMisura);
          else incassa(r.giorno, r.importoNetto * scalaPerc, r.trattenuta * scalaPerc);
        }
        let cassaProva = 0, minimo = 0;
        for (let g = 0; g <= ultimo; g++) { cassaProva += incassi[g] - (spesaGiorno[g] ?? 0); minimo = Math.min(minimo, cassaProva); }
        if (minimo > -0.01) { accontoConsigliato = prova; break; }
      }
    }
  }

  const rischi: AnalisiEconomia["rischi"] = [];
  if (marginePerc != null && marginePerc < 10) rischi.push({ livello: "alto", testo: `Margine del ${marginePerc.toLocaleString("it-IT", { maximumFractionDigits: 1 })}%: con un imprevisto il lavoro va in perdita.` });
  else if (marginePerc != null && marginePerc < 20) rischi.push({ livello: "medio", testo: `Margine del ${marginePerc.toLocaleString("it-IT", { maximumFractionDigits: 1 })}%: poco spazio per lavori extra e ritardi.` });
  if (vociSenzaCosto) rischi.push({ livello: "medio", testo: `${vociSenzaCosto} ${vociSenzaCosto === 1 ? "voce senza costo stimato" : "voci senza costo stimato"}: completa i costi per conoscere il margine.` });
  if (sconto > 0 && costo > 0 && margine > 0) rischi.push({ livello: "medio", testo: `Lo sconto vale il ${(sconto / (margine + sconto) * 100).toLocaleString("it-IT", { maximumFractionDigits: 0 })}% del margine che avevi.` });
  if (esposizioneMassima < 0 && netto > 0 && -esposizioneMassima / netto > 0.15) rischi.push({ livello: "alto", testo: `Anticipi fino a ${Math.round(-esposizioneMassima).toLocaleString("it-IT")} € di tasca tua${accontoConsigliato ? `: con un acconto del ${accontoConsigliato}% il cantiere si finanzia da solo` : ""}.` });
  if (ritenuta && ritenuta.totale > 0) rischi.push({ livello: ritenuta.totale / Math.max(1, netto) > 0.04 ? "alto" : "medio",
    testo: `Ritenuta a garanzia del ${ritenuta.percentuale.toLocaleString("it-IT")}%: ${Math.round(ritenuta.totale).toLocaleString("it-IT")} € restano fermi fino allo svincolo.` });
  const ultimaRata = rate.reduce((max, r) => Math.max(max, r.percentuale != null && (r.rata.evento === "fine_lavori" || r.rata.evento === "collaudo") ? r.percentuale : 0), 0);
  if (ultimaRata > 40) rischi.push({ livello: "medio", testo: `Il ${ultimaRata}% arriva a fine lavori: è la parte che si incassa con più fatica.` });

  return { totaleLavori, sconto, netto, totaleCliente, costo, progressivo, vociSenzaCosto, margine, marginePerc, perCapitolo, rate,
    sommaPercentuali, errorePiano, quotaAMisura, ritenuta, cassa, esposizioneMassima, giornoEsposizione, accontoConsigliato, rischi };
}

export { totaleElencoComputo } from "./totaleComputo";
