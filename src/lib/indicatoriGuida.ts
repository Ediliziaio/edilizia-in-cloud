// ============================================================================
// indicatoriGuida — logica pura per "I numeri che comandano" (Cruscotto)
// ============================================================================
// Gli indicatori-guida di un'impresa edile con le soglie di allarme della
// prassi di settore (giorni di copertura, acconti÷saldi, concentrazione
// clienti, puntualità cantieri, saturazione squadra, margine di sicurezza,
// velocità firma→ordine).
//
// REGOLA FONDANTE: nessun numero inventato. Ogni valutatore accetta solo dati
// reali già registrati in piattaforma; quando l'input manca restituisce stato
// "nd" con l'elenco di COSA manca e DOVE inserirlo — mai un default plausibile.
//
// Le soglie sono costanti documentate qui (un posto solo). L'override per
// azienda arriverà su company_governance_settings quando passeremo dal DB:
// per ora niente colonne nuove, quindi niente personalizzazione.
// ============================================================================

export type StatoIndicatore = "ok" | "attenzione" | "allarme" | "nd";

/** Un dato mancante: cosa serve e dove si inserisce (link interno all'app). */
export interface DatoMancante {
  cosa: string;
  link: string;
  azione: string;
}

export interface Indicatore {
  /** Valore numerico calcolato; null quando lo stato è "nd". */
  valore: number | null;
  stato: StatoIndicatore;
  /** Riga di contesto sotto il valore (sempre riferita a dati reali). */
  dettaglio?: string;
  /** Compilato solo con stato "nd": cosa inserire per accendere il numero. */
  mancanti?: DatoMancante[];
  /** Allarme senza numero che NON è «infinito»: il valore non esiste (es. pareggio non calcolabile). Si mostra «—». */
  valoreAssente?: boolean;
  /** Con stato "nd": il numero c'è, ma chi guarda non ha il permesso sugli importi. Niente da inserire. */
  riservato?: boolean;
}

// ── Soglie (prassi di controllo di gestione edile) ──────────────────────────

export const SOGLIE_INDICATORI = {
  /** Giorni di liquidità a costi fissi correnti: sopra 60 ragioni, sotto 45
   *  è zona rossa, sotto 30 è emergenza permanente. */
  coperturaGiorniEmergenza: 30,
  coperturaGiorniAllarme: 45,
  coperturaGiorniAttenzione: 60,
  /** Acconti incassati ÷ saldi incassati: sopra 1,2 stai vivendo di lavoro futuro. */
  accontiSuSaldiAllarme: 1.2,
  accontiSuSaldiAttenzione: 1.0,
  /** Quota del primo cliente sul fatturato: sopra il 25% è dipendenza. */
  quotaPrimoClienteAllarme: 25,
  quotaPrimoClienteAttenzione: 20,
  /** % cantieri chiusi entro la data promessa: sotto il 70% il problema è di sistema. */
  neiTempiAllarme: 70,
  neiTempiAttenzione: 85,
  /** Ore su commessa ÷ ore contrattuali: sotto il 65% paghi gente per aspettare. */
  saturazioneAllarme: 65,
  saturazioneAttenzione: 75,
  /** (Venduto − break-even) ÷ venduto: sotto il 20% un cantiere perso chiude l'anno in rosso. */
  margineSicurezzaAllarme: 20,
  margineSicurezzaAttenzione: 30,
  /** Mesi di lavoro venduto ancora da fare, al ritmo di vendita degli ultimi 12
   *  mesi: sotto 2 la squadra resta ferma a breve, sotto 4 serve vendere ora. */
  portafoglioMesiAllarme: 2,
  portafoglioMesiAttenzione: 4,
  /** Giorni dall'apertura commessa al primo ordine fornitore: sano entro 5. */
  firmaOrdineGiorniOk: 5,
  firmaOrdineGiorniAllarme: 10,
} as const;

// ── Helpers ─────────────────────────────────────────────────────────────────

export function mediana(valori: number[]): number | null {
  if (valori.length === 0) return null;
  const ordinati = [...valori].sort((a, b) => a - b);
  const mid = Math.floor(ordinati.length / 2);
  return ordinati.length % 2 === 1
    ? ordinati[mid]
    : (ordinati[mid - 1] + ordinati[mid]) / 2;
}

function nd(mancanti: DatoMancante[]): Indicatore {
  return { valore: null, stato: "nd", mancanti };
}

/** Il database ha risposto senza la cifra: chi guarda non può vedere gli importi (24/12/2026). */
export function riservato(): Indicatore {
  return { valore: null, stato: "nd", riservato: true };
}

// ── Valutatori ──────────────────────────────────────────────────────────────

/** Giorni di copertura = saldo di Prima Nota ÷ (costi fissi mensili ÷ 30). */
export function valutaCopertura(
  saldo: number,
  haMovimenti: boolean,
  fissiMensili: number,
): Indicatore {
  const mancanti: DatoMancante[] = [];
  if (!haMovimenti) {
    // Un saldo di cassa con due movimenti in tutto non è la cassa: senza una
    // Prima Nota tenuta il numero sarebbe un falso allarme (la Demo dava «1 gg»).
    mancanti.push({
      cosa: "movimenti di Prima Nota degli ultimi 60 giorni: senza, il saldo non è la cassa vera",
      link: "/azienda/prima-nota",
      azione: "Registra gli incassi e i pagamenti",
    });
  }
  if (fissiMensili <= 0) {
    mancanti.push({
      cosa: "costi fissi mensili (affitti, stipendi, canoni)",
      link: "/azienda/costi",
      azione: "Inserisci i costi fissi ricorrenti",
    });
  }
  if (mancanti.length > 0) return nd(mancanti);

  const giorni = Math.max(0, saldo / (fissiMensili / 30));
  const s = SOGLIE_INDICATORI;
  const stato: StatoIndicatore =
    giorni < s.coperturaGiorniAllarme ? "allarme"
    : giorni < s.coperturaGiorniAttenzione ? "attenzione"
    : "ok";
  // Le tre soglie: sopra 60 puoi ragionare (e dire di no ai lavori sbagliati),
  // sotto 45 ogni decisione è presa sotto pressione, sotto 30 non è più
  // gestione ma emergenza permanente.
  const lettura =
    giorni < s.coperturaGiorniEmergenza
      ? " Sotto i 30 è emergenza: agisci adesso."
      : giorni < s.coperturaGiorniAllarme
        ? " Zona rossa: ogni decisione la prendi sotto pressione."
        : giorni < s.coperturaGiorniAttenzione
          ? " Il margine di manovra si sta assottigliando."
          : " Puoi ragionare, e dire di no a un lavoro sbagliato.";
  return {
    valore: Math.round(giorni),
    stato,
    dettaglio: saldo < 0 ? `Il saldo registrato è negativo (${eur(saldo)}): non copre ulteriori giorni di costi fissi.` : `Con ${eur(fissiMensili)} di fissi al mese, la cassa attuale regge ${Math.round(giorni)} ${Math.round(giorni) === 1 ? "giorno" : "giorni"} senza incassare.${lettura}`,
  };
}

/** Acconti incassati ÷ saldi incassati sul periodo (denaro futuro vs lavoro finito). */
export function valutaAccontiSuSaldi(acconti: number, saldi: number): Indicatore {
  if (acconti <= 0 && saldi <= 0) {
    return nd([{
      cosa: "incassi di rate registrati negli ultimi 90 giorni",
      link: "/azienda/ordini",
      azione: "Segna come pagate le rate incassate delle commesse",
    }]);
  }
  if (saldi <= 0) {
    // Solo acconti, nessun saldo: la definizione stessa dell'allarme.
    return {
      valore: null,
      stato: "allarme",
      dettaglio: `${eur(acconti)} di acconti incassati e nessun saldo: la cassa sta salendo solo con lavoro ancora da fare.`,
    };
  }
  const ratio = acconti / saldi;
  const s = SOGLIE_INDICATORI;
  const stato: StatoIndicatore =
    ratio > s.accontiSuSaldiAllarme ? "allarme"
    : ratio > s.accontiSuSaldiAttenzione ? "attenzione"
    : "ok";
  return {
    valore: Math.round(ratio * 100) / 100,
    stato,
    dettaglio: `${eur(acconti)} di acconti contro ${eur(saldi)} di saldi incassati (90 gg).`,
  };
}

/** Quota del primo cliente sul fatturato degli ultimi 12 mesi. */
export function valutaQuotaPrimoCliente(
  quotaPerc: number | null,
  nomeCliente: string | null,
  fatturato12m: number,
): Indicatore {
  if (quotaPerc === null) {
    return nd([{
      cosa: "fatture emesse negli ultimi 12 mesi",
      link: "/azienda/documenti",
      azione: "Emetti o importa le fatture di vendita",
    }]);
  }
  const s = SOGLIE_INDICATORI;
  const stato: StatoIndicatore =
    quotaPerc > s.quotaPrimoClienteAllarme ? "allarme"
    : quotaPerc > s.quotaPrimoClienteAttenzione ? "attenzione"
    : "ok";
  return {
    valore: Math.round(quotaPerc),
    stato,
    dettaglio: nomeCliente
      ? `${nomeCliente} pesa il ${Math.round(quotaPerc)}% di ${eur(fatturato12m)} fatturati in 12 mesi (IVA esclusa, note di credito tolte).`
      : undefined,
  };
}

/** % cantieri chiusi entro la data promessa (su quelli con entrambe le date). */
export function valutaNeiTempi(
  chiusiTotali: number,
  chiusiNeiTempi: number,
  inRitardoOra: number,
): Indicatore {
  if (chiusiTotali <= 0) {
    return nd([{
      cosa: "commesse chiuse con data promessa e data fine lavori",
      link: "/azienda/ordini",
      azione: "Compila consegna prevista e fine lavori sulle commesse",
    }]);
  }
  const perc = (chiusiNeiTempi / chiusiTotali) * 100;
  const s = SOGLIE_INDICATORI;
  const stato: StatoIndicatore =
    perc < s.neiTempiAllarme ? "allarme"
    : perc < s.neiTempiAttenzione ? "attenzione"
    : "ok";
  return {
    valore: Math.round(perc),
    stato,
    dettaglio: `${chiusiNeiTempi} su ${chiusiTotali} finite entro la data prevista (12 mesi)${inRitardoOra > 0 ? ` · ${inRitardoOra} oltre la data adesso` : ""}.`,
  };
}

/** Saturazione squadra = ore su commessa ÷ ore contrattuali del mese. */
export function valutaSaturazione(
  oreSuCommessa: number,
  oreContrattuali: number,
): Indicatore {
  if (oreContrattuali <= 0) {
    return nd([{
      cosa: "dipendenti attivi con ore contrattuali e stipendio",
      link: "/azienda/personale",
      azione: "Completa l'anagrafica del personale",
    }]);
  }
  if (oreSuCommessa <= 0) {
    // Nessuna ora registrata nel mese vuol dire rapportini non usati, non squadra
    // ferma: lo 0% era un falso allarme.
    return nd([{
      cosa: "ore registrate su commessa questo mese (rapportini dal cantiere)",
      link: "/azienda/rapportini-cantiere",
      azione: "Fai mandare i rapportini dal cantiere",
    }]);
  }
  const perc = (oreSuCommessa / oreContrattuali) * 100;
  const s = SOGLIE_INDICATORI;
  const stato: StatoIndicatore =
    perc < s.saturazioneAllarme ? "allarme"
    : perc < s.saturazioneAttenzione ? "attenzione"
    : "ok";
  return {
    valore: Math.round(perc),
    stato,
    dettaglio: `${fmtOre(oreSuCommessa)} ore su commessa contro ${fmtOre(oreContrattuali)} contrattuali dall'inizio del mese.`,
  };
}

/**
 * Margine di sicurezza = (acquisito medio al mese − punto di pareggio) ÷ acquisito medio.
 *
 * 23/12/2026: gli stessi due numeri del riquadro «Punto di pareggio». Prima era il venduto dei
 * 12 mesi contro il pareggio di un anno: con pochi mesi di commesse usciva un allarme falso
 * accanto a un riquadro che diceva «sopra il punto di pareggio».
 */
export function valutaMargineSicurezza(
  acquisitoMensile: number,
  pareggioMensile: number,
  /** Perché il pareggio c'è o non c'è (`useMarginData().statoPareggio`). */
  pareggio?: "calcolabile" | "margine_non_positivo" | "dati_mancanti",
): Indicatore {
  // 18/12/2026: con margine non positivo il pareggio non esiste. Prima usciva «mancano i
  // costi fissi» a chi i costi fissi li aveva inseriti e perdeva su ogni commessa.
  if (pareggio === "margine_non_positivo") {
    return {
      valore: null,
      stato: "allarme",
      valoreAssente: true,
      dettaglio: "Le commesse con costi registrati non hanno un margine positivo: con questi margini il venduto non copre i costi fissi a nessun volume.",
    };
  }
  const mancanti: DatoMancante[] = [];
  if (pareggioMensile <= 0) {
    mancanti.push({
      cosa: "costi fissi e margini reali per calcolare il break-even",
      link: "/azienda/costi",
      azione: "Inserisci i costi fissi (il break-even si accende da solo)",
    });
  }
  if (acquisitoMensile <= 0) {
    mancanti.push({
      cosa: "commesse degli ultimi 12 mesi",
      link: "/azienda/ordini",
      azione: "Registra le commesse vendute",
    });
  }
  if (mancanti.length > 0) return nd(mancanti);

  const perc = ((acquisitoMensile - pareggioMensile) / acquisitoMensile) * 100;
  const s = SOGLIE_INDICATORI;
  const stato: StatoIndicatore =
    perc < s.margineSicurezzaAllarme ? "allarme"
    : perc < s.margineSicurezzaAttenzione ? "attenzione"
    : "ok";
  return {
    valore: Math.round(perc),
    stato,
    dettaglio: `Acquisito in media ${eur(acquisitoMensile)} al mese contro un pareggio di ${eur(pareggioMensile)} al mese.`,
  };
}

/** Lavoro in portafoglio = venduto ancora da fare ÷ acquisito medio mensile (lo stesso del pareggio). */
export function valutaPortafoglio(
  portafoglio: number,
  commesseAperte: number,
  acquisitoMensile: number,
): Indicatore {
  if (acquisitoMensile <= 0) {
    return nd([{
      cosa: "commesse vendute negli ultimi 12 mesi",
      link: "/azienda/ordini",
      azione: "Registra le commesse vendute",
    }]);
  }
  const mesi = portafoglio / acquisitoMensile;
  const s = SOGLIE_INDICATORI;
  const stato: StatoIndicatore =
    mesi < s.portafoglioMesiAllarme ? "allarme"
    : mesi < s.portafoglioMesiAttenzione ? "attenzione"
    : "ok";
  return {
    valore: Math.round(mesi * 10) / 10,
    stato,
    dettaglio: `${eur(portafoglio)} di lavoro venduto ancora da fare su ${commesseAperte} ${commesseAperte === 1 ? "commessa aperta" : "commesse aperte"}, al ritmo di vendita degli ultimi 12 mesi.`,
  };
}

/** Mediana dei giorni dall'apertura della commessa al primo ordine fornitore. */
export function valutaFirmaOrdine(giorniPerCommessa: number[]): Indicatore {
  const med = mediana(giorniPerCommessa);
  if (med === null) {
    return nd([{
      cosa: "commesse con almeno un ordine d'acquisto collegato",
      link: "/azienda/ordini",
      azione: "Crea gli ordini fornitore dalle commesse",
    }]);
  }
  const s = SOGLIE_INDICATORI;
  const stato: StatoIndicatore =
    med > s.firmaOrdineGiorniAllarme ? "allarme"
    : med > s.firmaOrdineGiorniOk ? "attenzione"
    : "ok";
  return {
    valore: Math.round(med),
    stato,
    dettaglio: `Mediana su ${giorniPerCommessa.length} commesse (6 mesi): l'ordine ai fornitori parte dopo ${Math.round(med)} giorni.`,
  };
}

// ── Formattazione locale (niente dipendenze React) ──────────────────────────

function eur(n: number): string {
  return new Intl.NumberFormat("it-IT", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0, useGrouping: "always" }).format(n);
}

function fmtOre(n: number): string {
  return n.toLocaleString("it-IT", { maximumFractionDigits: 0 });
}
