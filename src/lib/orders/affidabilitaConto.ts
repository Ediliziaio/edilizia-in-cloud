/**
 * Affidabilità del conto economico di una commessa: «cosa manca perché questi
 * numeri siano veri». Il conto (contoEconomicoCommessa) somma costi da più
 * fonti e non sa dire quando una è incompleta: un costo senza fase, una
 * fattura mai collegata, ore senza costo. Qui ogni buco diventa una riga con
 * l'importo in gioco e l'azione per chiuderlo.
 *
 * Funzione pura: riceve dati già letti e non ne inventa. Quello che non è
 * arrivato (fonte `null`) non produce un controllo: finisce in `nonControllati`,
 * così «Numeri completi» non si dice mai su una lettura mancata.
 *
 * Gravità:
 * - `margine`: il costo vero della commessa può essere diverso da quello
 *   mostrato (manca del tutto, o è contato a metà);
 * - `dettaglio`: il totale torna, ma è nella voce sbagliata, senza fase, o
 *   senza un previsto con cui confrontarlo.
 */

export type CodiceControllo =
  | "fatture_fornitore_non_collegate"
  | "ore_senza_costo"
  | "subappalto_senza_maturato"
  | "ripartizione_non_100"
  | "oda_ricevuti_senza_fattura"
  | "costi_senza_conto"
  | "costi_senza_fase"
  | "lavorazioni_senza_previsto";

export type GravitaControllo = "margine" | "dettaglio";
export type TipoRiga = "costo" | "ordine_acquisto" | "fattura_ricevuta" | "rapportino" | "assegnazione" | "contratto_subappalto" | "fase";

export interface ControlloFallito {
  codice: CodiceControllo;
  gravita: GravitaControllo;
  /** Frase per il titolare, in italiano, con segnaposto {n}: si traduce con t(frase, parametri). */
  frase: string;
  parametri: Record<string, number>;
  /** Perché conta e cosa fare, una riga. */
  spiegazione: string;
  /** Etichetta del pulsante e dove porta. */
  azione: string;
  percorso: string;
  righe: number;
  /** Imponibile coinvolto; null quando non si può dire (ore senza nessuna tariffa da cui stimare). */
  importo: number | null;
  /** L'importo è una stima (ore × tariffa media della commessa), non un dato scritto. */
  importoStimato: boolean;
  tipoRighe: TipoRiga;
  /** Le righe da aprire. Per `ore_senza_costo` rapportini e assegnazioni insieme: vedi `idsPerTipo`. */
  ids: string[];
  idsPerTipo?: Partial<Record<TipoRiga, string[]>>;
}

export interface CostoAffidabilita {
  id: string;
  order_id: string | null;
  amount: number | null;
  /** [{ order_id, pct }] quando il costo è diviso fra più commesse. */
  allocations: unknown;
  purchase_order_id: string | null;
  order_external_team_id: string | null;
  conto_generale_id: string | null;
  /** Categoria storica: vale come conto per le aziende senza piano dei conti. */
  category: string | null;
  order_work_phase_id: string | null;
  /** Il costo non ha una fase sua, ma ogni riga del suo ordine è di un articolo che ce l'ha. */
  fase_da_articoli?: boolean;
  annullato_il?: string | null;
}

export interface OrdineAcquistoAffidabilita {
  id: string;
  status: string;
  subtotal: number | null;
  supplier_id: string | null;
  /** C'è almeno una fattura o un costo agganciato a questo ordine. */
  fatturato: boolean;
}

export interface FatturaFornitoreAffidabilita {
  id: string;
  fornitore_id: string | null;
  imponibile_totale: number | null;
  tipo_documento: string | null;
  stato: string | null;
  purchase_order_id: string | null;
  /** Quote su ordini d'acquisto (fattura_ricevuta_ordini). */
  quoteOrdini: number;
  protocollo_commessa_id: string | null;
  protocollo_spese_generali: boolean | null;
  /** Il costo nato dalla fattura, se c'è. */
  costo: Pick<CostoAffidabilita, "order_id" | "allocations" | "purchase_order_id"> | null;
}

export interface OreAffidabilita {
  id: string;
  origine: "rapportino" | "assegnazione";
  ore: number | null;
  costo: number | null;
}

export interface SubappaltoAffidabilita {
  origine_tipo: string;
  origine_id: string;
  contratto: number | null;
  maturato_lordo: number | null;
}

export interface LavorazioneAffidabilita {
  id: string;
  costoPrevisto: number;
  costoIncompleto: boolean;
  /** Venduto della lavorazione, se c'è: è l'importo che resta senza confronto. */
  venduto: number | null;
}

/** Ogni fonte è `null` quando non è stata letta (permesso mancante, errore): quel controllo non si fa. */
export interface DatiAffidabilita {
  orderId: string;
  /** La commessa ha lavorazioni: un costo senza fase è un buco solo in questo caso. */
  lavoraAFasi: boolean;
  costi: CostoAffidabilita[] | null;
  ordini: OrdineAcquistoAffidabilita[] | null;
  fattureFornitore: FatturaFornitoreAffidabilita[] | null;
  ore: OreAffidabilita[] | null;
  subappalti: SubappaltoAffidabilita[] | null;
  lavorazioni: LavorazioneAffidabilita[] | null;
}

export interface EsitoAffidabilita {
  controlli: ControlloFallito[];
  /** Quante cose da sistemare (un controllo = una cosa). */
  daSistemare: number;
  /** Somma degli importi dei soli controlli che cambiano il margine. */
  inDubbio: number;
  /** Almeno un controllo che cambia il margine non ha un importo: `inDubbio` è per difetto. */
  inDubbioPerDifetto: boolean;
  /** I controlli saltati perché la fonte non è arrivata. */
  nonControllati: CodiceControllo[];
  /** Nessun controllo fallito E nessuno saltato. */
  completo: boolean;
}

const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const c = (v: number) => Math.round(v * 100) / 100;

interface Quota { order_id: string | null; pct: number }

/** Le quote scritte sul costo; [] se non è ripartito. Una percentuale non numerica vale 0, come nella vista. */
export function quoteRipartizione(allocations: unknown): Quota[] {
  if (!Array.isArray(allocations)) return [];
  return allocations.map((a) => {
    const riga = (a ?? {}) as { order_id?: unknown; pct?: unknown };
    const raw = String(riga.pct ?? "");
    return {
      order_id: typeof riga.order_id === "string" ? riga.order_id : null,
      pct: /^[0-9]+(\.[0-9]+)?$/.test(raw) ? Number(raw) : 0,
    };
  });
}

/**
 * La parte del costo che è di questa commessa: ripartito → la sua percentuale;
 * non ripartito → tutto, se il costo è suo. A differenza di quotaCostoDiretto
 * non scarta i costi nati da un ordine d'acquisto o da una ditta: anche quelli
 * hanno bisogno di un conto.
 */
export function quotaDellaCommessa(costo: Pick<CostoAffidabilita, "order_id" | "amount" | "allocations">, orderId: string): number {
  const quote = quoteRipartizione(costo.allocations);
  const importo = n(costo.amount);
  if (quote.length > 0) {
    const pct = quote.filter((q) => q.order_id === orderId).reduce((s, q) => s + q.pct, 0);
    return (importo * pct) / 100;
  }
  return costo.order_id === orderId ? importo : 0;
}

/** Le ore del rapportino: la somma delle presenze quando ci sono, altrimenti quelle scritte in testa. */
export function oreRapportino(r: { ore_lavorate: number | null; ore_straordinario: number | null; presenze: unknown }): number {
  if (Array.isArray(r.presenze) && r.presenze.length > 0) {
    return r.presenze.reduce((s: number, p) => s + n((p as { ore?: unknown } | null)?.ore), 0);
  }
  return n(r.ore_lavorate) + n(r.ore_straordinario);
}

const ORDINE_ARRIVATO = new Set(["ricevuto", "parziale"]);
const ORDINE_VIVO = new Set(["inviato", "confermato", "parziale", "ricevuto"]);
const FATTURA_MORTA = new Set(["annullata", "annullato", "rifiutata", "scartata", "duplicata"]);
const NOTA_DI_CREDITO = new Set(["TD04", "passive_credit_note"]);
const senzaCategoria = (v: string | null) => !v || !v.trim() || v.trim().toLowerCase() === "altro";

/** La fattura non porta a nessuna commessa: né ordine, né protocollo, né un costo con una commessa. */
function fatturaSenzaCommessa(f: FatturaFornitoreAffidabilita): boolean {
  if (f.purchase_order_id || f.quoteOrdini > 0 || f.protocollo_commessa_id) return false;
  // «Spese generali» è una scelta dell'ufficio: non è una fattura dimenticata.
  if (f.protocollo_spese_generali) return false;
  if (!f.costo) return true;
  return !f.costo.order_id && !f.costo.purchase_order_id && quoteRipartizione(f.costo.allocations).length === 0;
}

export function affidabilitaConto(dati: DatiAffidabilita): EsitoAffidabilita {
  const { orderId } = dati;
  const base = `/azienda/ordini/${orderId}`;
  const controlli: ControlloFallito[] = [];
  const nonControllati: CodiceControllo[] = [];
  const plurale = (quanti: number, uno: string, molti: string) => (quanti === 1 ? uno : molti);

  // ── Costi: conto, fase, ripartizione ────────────────────────────────────────
  if (dati.costi == null) {
    nonControllati.push("ripartizione_non_100", "costi_senza_conto");
    if (dati.lavoraAFasi) nonControllati.push("costi_senza_fase");
  } else {
    const vivi = dati.costi.filter((k) => !k.annullato_il);
    const miei = vivi.map((k) => ({ k, quota: quotaDellaCommessa(k, orderId) }));

    // Percentuali che non fanno 100: la parte che manca non è di nessuna commessa
    // (o quella in più è contata due volte). Tocca questa commessa se è fra le
    // quote o se il costo è suo.
    const storti = vivi.flatMap((k) => {
      const quote = quoteRipartizione(k.allocations);
      if (quote.length === 0) return [];
      if (k.order_id !== orderId && !quote.some((q) => q.order_id === orderId)) return [];
      const somma = quote.reduce((s, q) => s + q.pct, 0);
      const scarto = Math.abs(100 - somma);
      return scarto > 0.01 ? [{ id: k.id, importo: (n(k.amount) * scarto) / 100 }] : [];
    });
    if (storti.length > 0) {
      controlli.push({
        codice: "ripartizione_non_100", gravita: "margine",
        frase: plurale(storti.length, "{n} costo ripartito con percentuali che non fanno 100", "{n} costi ripartiti con percentuali che non fanno 100"),
        parametri: { n: storti.length },
        spiegazione: "Una parte dell'importo non è su nessuna commessa, oppure è contata due volte.",
        azione: "Correggi la ripartizione", percorso: `${base}?tab=costi&vista_costi=tutte`,
        righe: storti.length, importo: c(storti.reduce((s, r) => s + r.importo, 0)), importoStimato: false,
        tipoRighe: "costo", ids: storti.map((r) => r.id),
      });
    }

    const senzaConto = miei.filter(({ k, quota }) => quota !== 0 && !k.conto_generale_id && senzaCategoria(k.category));
    if (senzaConto.length > 0) {
      controlli.push({
        codice: "costi_senza_conto", gravita: "dettaglio",
        frase: plurale(senzaConto.length, "{n} costo senza conto di costo", "{n} costi senza conto di costo"),
        parametri: { n: senzaConto.length },
        spiegazione: "Il totale è giusto, ma non si sa in quale voce metterli.",
        azione: "Assegna il conto", percorso: `${base}?tab=costi&vista_costi=tutte`,
        righe: senzaConto.length, importo: c(senzaConto.reduce((s, r) => s + r.quota, 0)), importoStimato: false,
        tipoRighe: "costo", ids: senzaConto.map((r) => r.k.id),
      });
    }

    if (dati.lavoraAFasi) {
      const senzaFase = miei.filter(({ k, quota }) => quota !== 0 && !k.order_work_phase_id && !k.fase_da_articoli);
      if (senzaFase.length > 0) {
        controlli.push({
          codice: "costi_senza_fase", gravita: "dettaglio",
          frase: plurale(senzaFase.length, "{n} costo senza fase di lavoro", "{n} costi senza fase di lavoro"),
          parametri: { n: senzaFase.length },
          spiegazione: "Sono nel totale della commessa, ma nessuna lavorazione li vede: il margine per fase è più alto del vero.",
          azione: "Assegna la fase", percorso: `${base}?tab=costi&vista_costi=tutte`,
          righe: senzaFase.length, importo: c(senzaFase.reduce((s, r) => s + r.quota, 0)), importoStimato: false,
          tipoRighe: "costo", ids: senzaFase.map((r) => r.k.id),
        });
      }
    }
  }

  // ── Ordini d'acquisto arrivati e mai fatturati ──────────────────────────────
  if (dati.ordini == null) {
    nonControllati.push("oda_ricevuti_senza_fattura", "fatture_fornitore_non_collegate");
  } else {
    const senzaFattura = dati.ordini.filter((o) => ORDINE_ARRIVATO.has(o.status) && !o.fatturato);
    if (senzaFattura.length > 0) {
      controlli.push({
        codice: "oda_ricevuti_senza_fattura", gravita: "dettaglio",
        frase: plurale(senzaFattura.length, "{n} ordine d'acquisto ricevuto senza fattura", "{n} ordini d'acquisto ricevuti senza fattura"),
        parametri: { n: senzaFattura.length },
        spiegazione: "Il costo è contato al valore dell'ordine: quello vero arriva con la fattura, e il debito non è ancora in scadenzario.",
        azione: "Apri gli ordini", percorso: `${base}?tab=acquisti`,
        righe: senzaFattura.length, importo: c(senzaFattura.reduce((s, o) => s + n(o.subtotal), 0)), importoStimato: false,
        tipoRighe: "ordine_acquisto", ids: senzaFattura.map((o) => o.id),
      });
    }

    // Fatture di un fornitore che ha ordini su questa commessa, ferme senza commessa.
    if (dati.fattureFornitore == null) {
      if (dati.ordini.some((o) => ORDINE_VIVO.has(o.status) && o.supplier_id)) nonControllati.push("fatture_fornitore_non_collegate");
    } else {
      const fornitori = new Set(dati.ordini.filter((o) => ORDINE_VIVO.has(o.status) && o.supplier_id).map((o) => o.supplier_id as string));
      const sciolte = dati.fattureFornitore.filter((f) =>
        !!f.fornitore_id && fornitori.has(f.fornitore_id)
        && !FATTURA_MORTA.has((f.stato ?? "").toLowerCase())
        && !NOTA_DI_CREDITO.has(f.tipo_documento ?? "")
        && fatturaSenzaCommessa(f));
      if (sciolte.length > 0) {
        controlli.push({
          codice: "fatture_fornitore_non_collegate", gravita: "margine",
          frase: plurale(sciolte.length,
            "{n} fattura di un fornitore di questa commessa non è collegata a nessuna commessa",
            "{n} fatture di fornitori di questa commessa non sono collegate a nessuna commessa"),
          parametri: { n: sciolte.length },
          spiegazione: "Il fornitore ha ordini su questa commessa: se la fattura è sua, il costo qui manca.",
          azione: "Apri le fatture ricevute", percorso: "/azienda/documenti/fatture-ricevute",
          righe: sciolte.length, importo: c(sciolte.reduce((s, f) => s + n(f.imponibile_totale), 0)), importoStimato: false,
          tipoRighe: "fattura_ricevuta", ids: sciolte.map((f) => f.id),
        });
      }
    }
  }

  // ── Ore senza costo ─────────────────────────────────────────────────────────
  if (dati.ore == null) {
    nonControllati.push("ore_senza_costo");
  } else {
    const conOre = dati.ore.filter((r) => n(r.ore) > 0);
    const vuote = conOre.filter((r) => n(r.costo) <= 0);
    if (vuote.length > 0) {
      const valorizzate = conOre.filter((r) => n(r.costo) > 0);
      const oreValorizzate = valorizzate.reduce((s, r) => s + n(r.ore), 0);
      // Tariffa media delle ore già valorizzate su questa commessa: una stima, e lo si dice.
      const tariffa = oreValorizzate > 0 ? valorizzate.reduce((s, r) => s + n(r.costo), 0) / oreValorizzate : null;
      const ore = c(vuote.reduce((s, r) => s + n(r.ore), 0));
      const rapportini = vuote.filter((r) => r.origine === "rapportino").map((r) => r.id);
      const assegnazioni = vuote.filter((r) => r.origine === "assegnazione").map((r) => r.id);
      controlli.push({
        codice: "ore_senza_costo", gravita: "margine",
        frase: plurale(ore, "{n} ora lavorata senza costo", "{n} ore lavorate senza costo"),
        parametri: { n: ore },
        spiegazione: "Rapportini non ancora approvati o persone senza costo orario: la manodopera è più bassa del vero.",
        azione: "Apri ore e persone", percorso: `${base}?tab=costi&vista_costi=manodopera`,
        righe: vuote.length, importo: tariffa == null ? null : c(ore * tariffa), importoStimato: tariffa != null,
        tipoRighe: rapportini.length >= assegnazioni.length ? "rapportino" : "assegnazione",
        ids: vuote.map((r) => r.id),
        idsPerTipo: { rapportino: rapportini, assegnazione: assegnazioni },
      });
    }
  }

  // ── Subappalti a contratto senza maturato ───────────────────────────────────
  if (dati.subappalti == null) {
    nonControllati.push("subappalto_senza_maturato");
  } else {
    const fermi = dati.subappalti.filter((u) => u.origine_tipo === "subappalto" && n(u.contratto) > 0 && n(u.maturato_lordo) <= 0);
    if (fermi.length > 0) {
      controlli.push({
        codice: "subappalto_senza_maturato", gravita: "margine",
        frase: plurale(fermi.length, "{n} subappalto a contratto senza nessun SAL", "{n} subappalti a contratto senza nessun SAL"),
        parametri: { n: fermi.length },
        spiegazione: "Il contratto è firmato ma niente è maturato: nel conto vale zero finché non arriva un SAL.",
        azione: "Apri i subappaltatori", percorso: `${base}?tab=costi&vista_costi=subappaltatori`,
        righe: fermi.length, importo: c(fermi.reduce((s, u) => s + n(u.contratto), 0)), importoStimato: false,
        tipoRighe: "contratto_subappalto", ids: fermi.map((u) => u.origine_id),
      });
    }
  }

  // ── Lavorazioni senza costo previsto ────────────────────────────────────────
  if (dati.lavorazioni == null) {
    if (dati.lavoraAFasi) nonControllati.push("lavorazioni_senza_previsto");
  } else {
    const scoperte = dati.lavorazioni.filter((f) => f.costoPrevisto <= 0 || f.costoIncompleto);
    if (scoperte.length > 0) {
      const venduto = c(scoperte.reduce((s, f) => s + n(f.venduto), 0));
      controlli.push({
        codice: "lavorazioni_senza_previsto", gravita: "dettaglio",
        frase: plurale(scoperte.length, "{n} lavorazione senza costo previsto", "{n} lavorazioni senza costo previsto"),
        parametri: { n: scoperte.length },
        spiegazione: "Senza un previsto il consuntivo non ha un confronto: non si sa se si sta spendendo troppo.",
        azione: "Completa le lavorazioni", percorso: `${base}?tab=lavorazioni`,
        righe: scoperte.length, importo: venduto > 0 ? venduto : null, importoStimato: false,
        tipoRighe: "fase", ids: scoperte.map((f) => f.id),
      });
    }
  }

  // Prima quello che cambia il margine, poi per importo.
  controlli.sort((a, b) =>
    (a.gravita === b.gravita ? 0 : a.gravita === "margine" ? -1 : 1) || (b.importo ?? 0) - (a.importo ?? 0));
  const sulMargine = controlli.filter((k) => k.gravita === "margine");
  return {
    controlli,
    daSistemare: controlli.length,
    inDubbio: c(sulMargine.reduce((s, k) => s + (k.importo ?? 0), 0)),
    inDubbioPerDifetto: sulMargine.some((k) => k.importo == null),
    nonControllati,
    completo: controlli.length === 0 && nonControllati.length === 0,
  };
}
