/**
 * L'anteprima live dei preventivi a computo (gli otto moduli edili: Bagni,
 * Climatizzazione, Elettrico, Pavimenti, Piscine, Ristrutturazione, Termoidraulico,
 * Tetti): dalle voci del computo al contratto `AnteprimaPreventivo`.
 *
 * Funzione PURA, una sola per tutti. Non calcola niente di nuovo: i totali e gli
 * importi di riga li dà il `calcoli` del modulo (`calcTotaliComputo`,
 * `calcRigaImporto`), lo stesso che usano lo step Economia, l'elenco e il PDF.
 * Chi la chiama passa il proprio, così un cambio di regola in un modulo si vede
 * subito anche qui.
 *
 * Regola del margine (la stessa dei moduli): con una voce venduta senza costo il
 * margine non si conosce e resta `null` («—»), non il 100%.
 */
import { moltiplicatoreProgressivo, voceProgressivaInclusa, type ProgressioneVoce } from "@/lib/preventivi/progressioneVoce";
import { calcolaQuoteIva, leggiIvaMista } from "@/lib/orders/ivaMista";
import { calcDetraibile, superaMassimale } from "@/lib/preventivi/incentivi";
import { leggiEsigenze } from "@/lib/preventivatore/esigenze";
import { numeroPercentuale } from "@/lib/preventivi/percentuale";
import { descrizioneBreve, testoDelListino } from "@/lib/moduli/testoProdotto";
import {
  type AnteprimaPreventivo,
  type GruppoAnteprima,
  type RigaAnteprima,
  type VoceTotale,
  dataEstesa,
  formattaEuro,
} from "@/lib/preventivatore/anteprima";

/** Una voce del computo, ridotta ai campi che hanno in comune gli otto moduli. */
export interface VoceComputoAnteprima {
  progressione_dati?: ProgressioneVoce | null;
  id: string;
  capitolo_nome: string;
  descrizione: string;
  unita_misura: string;
  quantita: number;
  prezzo_unitario: number;
  sconto_pct: number;
  costo_materiali: number;
  costo_manodopera: number;
  /** Il vano in cui si lavora. */
  ambiente?: string | null;
  /** Proposta al cliente ma non inclusa nel totale. */
  opzionale?: boolean | null;
  /** Se la voce è un prodotto del listino prodotti: la sua foto e la sua descrizione (copiate alla scelta). */
  immagine_url?: string | null;
  descrizione_estesa?: string | null;
}

interface RigaCalcolo {
  capitolo_nome: string;
  quantita: number;
  prezzo_unitario: number;
  sconto_pct: number;
  costo_materiali: number;
  costo_manodopera: number;
}

interface TotaliComputo {
  imponibile: number;
  iva: number;
  totale: number;
  costoTot: number;
  margineEur: number | null;
  marginePct: number | null;
  imponibileLordo: number;
  sommaVoci: number;
  prezzoManuale: boolean;
  costiCompleti: boolean;
  righeSenzaCosto: number;
  perCapitolo: Array<{ nome: string; imponibile: number; costo: number; voci: number }>;
}

/** Il `lib/<modulo>/calcoli` del modulo: ne servono due funzioni. */
export interface CalcoliComputo {
  calcRigaImporto: (r: { quantita: number; prezzo_unitario: number; sconto_pct: number }) => number;
  calcTotaliComputo: (
    righe: RigaCalcolo[],
    opts: { sconto_pct: number; iva_pct: number; prezzo_manuale?: number | null; prezzo_manuale_iva_mista?: unknown },
  ) => TotaliComputo;
}

/** I campi del progetto che l'anteprima legge: quelli del form, che vincono sul salvato. */
export interface ProgettoAnteprimaComputo {
  code?: string | null;
  cliente_nome?: string | null;
  cliente_cognome?: string | null;
  cliente_email?: string | null;
  cliente_telefono?: string | null;
  cantiere_indirizzo?: string | null;
  cantiere_cap?: string | null;
  cantiere_citta?: string | null;
  cantiere_provincia?: string | null;
  sconto_pct?: number | null;
  iva_pct?: number | null;
  detrazione_pct?: number | null;
  massimale_detrazione?: number | null;
  prezzo_manuale?: number | null;
  /** IVA mista 10%/22% scritta a mano sul prezzo manuale (jsonb, vedi lib/orders/ivaMista.ts). */
  prezzo_manuale_iva_mista?: unknown;
  /** Le esigenze del cliente scelte per questo preventivo (jsonb [{titolo, descrizione}]). */
  esigenze?: unknown;
}

export interface OpzioniAnteprimaComputo {
  /** Il nome dell'azienda che emette il preventivo. */
  emittente?: string | null;
  /** Sopra la tabella: il nome dell'intervento. Vuoto = «Computo metrico». */
  titolo?: string | null;
  /** L'IVA di riserva del modulo: la colonna `iva_pct` del suo database (22, o 10 per bagni e tetti). */
  ivaDefault: number;
  /**
   * Conto Termico e Casa Full Electric hanno gli incentivi nei loro dati: la
   * detrazione generica non c'entra e non si mostra.
   */
  senzaDetrazione?: boolean;
  /** Falso a chi non può vedere costi e margini: il blocco impresa non si prepara. */
  conImpresa?: boolean;
  /** Per i test: la data di oggi. */
  oggi?: Date;
}

const compatta = (...parti: Array<string | null | undefined>) =>
  parti.map((p) => p?.trim()).filter(Boolean).join(" ");
const compattaIndirizzo = (...parti: Array<string | null | undefined>) =>
  parti.map((p) => p?.trim()).filter(Boolean).join(", ");

const numero = (x: unknown): number => {
  const v = Number(x);
  return Number.isFinite(v) ? v : 0;
};

// «7,5», «7,25»: la virgola e i decimali che servono, mai uno di meno dell'importo calcolato sopra.
const percentuale = (p: number) => numeroPercentuale(p);

export function anteprimaComputo(
  voci: VoceComputoAnteprima[],
  progetto: ProgettoAnteprimaComputo,
  calcoli: CalcoliComputo,
  opzioni: OpzioniAnteprimaComputo,
): AnteprimaPreventivo {
  const oggi = opzioni.oggi ?? new Date();
  const scontoPct = numero(progetto.sconto_pct);
  const ivaPct = numero(progetto.iva_pct ?? opzioni.ivaDefault);
  const prezzoManuale = progetto.prezzo_manuale ?? null;

  const totali = calcoli.calcTotaliComputo(
    voci,
    { sconto_pct: scontoPct, iva_pct: ivaPct, prezzo_manuale: prezzoManuale, prezzo_manuale_iva_mista: progetto.prezzo_manuale_iva_mista ?? null },
  );

  // I capitoli come li mostra l'editor: nell'ordine in cui compaiono.
  const ordine: string[] = [];
  const perCapitolo = new Map<string, RigaAnteprima[]>();
  for (const v of voci) {
    const capitolo = v.capitolo_nome || "Generale";
    if (!perCapitolo.has(capitolo)) { perCapitolo.set(capitolo, []); ordine.push(capitolo); }
    const costoUnitario = Math.max(0, numero(v.costo_materiali)) + Math.max(0, numero(v.costo_manodopera));
    const costoRiga = costoUnitario * (v.progressione_dati?.basePrezzo === "corpo"
      ? moltiplicatoreProgressivo(v.quantita, "corpo") ?? 1 : Math.max(0, numero(v.quantita)));
    const trattamento = v.progressione_dati?.trattamento;
    const stato = v.opzionale || !voceProgressivaInclusa(v.progressione_dati) ? "opzionale, non nel totale"
      : trattamento === "compreso" ? "già compresa" : trattamento === "omaggio" ? "omaggio"
      : v.progressione_dati?.basePrezzo === "corpo" ? "a corpo" : null;
    perCapitolo.get(capitolo)!.push({
      id: v.id,
      titolo: v.descrizione?.trim() || "Voce senza descrizione",
      dettaglio: [v.ambiente?.trim(), stato, numero(v.sconto_pct) > 0 ? `sconto ${percentuale(numero(v.sconto_pct))}%` : null]
        .filter(Boolean).join(" · ") || null,
      quantita: numero(v.quantita),
      unita: v.unita_misura,
      // Il prodotto del listino ha foto e descrizione; la voce libera o di lavorazione no, e non si inventa niente.
      immagineUrl: testoDelListino(v.immagine_url),
      descrizione: descrizioneBreve(v.descrizione_estesa, 200),
      prezzoUnitario: v.prezzo_unitario ?? null,
      totale: calcoli.calcRigaImporto(v),
      costo: opzioni.conImpresa !== false && costoRiga > 0 ? costoRiga : null,
    });
  }
  const gruppi: GruppoAnteprima[] = ordine.map((capitolo) => ({
    id: `capitolo:${capitolo}`,
    titolo: capitolo,
    righe: perCapitolo.get(capitolo) ?? [],
  }));

  const riepilogo: VoceTotale[] = [];
  const note: string[] = [];
  if (voci.length > 0 || totali.prezzoManuale) {
    riepilogo.push({
      id: "lordo",
      etichetta: totali.prezzoManuale ? "Prezzo concordato" : "Totale voci",
      importo: totali.imponibileLordo,
    });
    const sconto = totali.imponibileLordo - totali.imponibile;
    if (sconto > 0.005) {
      riepilogo.push({ id: "sconto", etichetta: `Sconto ${percentuale(scontoPct)}%`, importo: sconto, negativo: true });
      riepilogo.push({ id: "netto", etichetta: "Imponibile", importo: totali.imponibile });
    }
    // Prezzo a corpo con l'IVA divisa fra 10% e 22%: una riga per aliquota. Prima si leggeva «IVA 22%» accanto
    // alla somma delle due. Gli importi sono gli stessi: se le quote non tornano col totale, resta la riga unica.
    const quote = totali.prezzoManuale ? leggiIvaMista(progetto.prezzo_manuale_iva_mista) : null;
    const righeIva = quote ? calcolaQuoteIva(quote).rows.filter((r) => r.net > 0).map((r) => ({ ...r, iva: r.vat + r.rounding })) : [];
    const torna = Math.abs(righeIva.reduce((s, r) => s + r.iva, 0) - totali.iva) < 0.005;
    if (righeIva.length > 1 && torna) {
      for (const r of righeIva) riepilogo.push({ id: `iva${r.rate}`, etichetta: `IVA ${r.rate}% su ${formattaEuro(r.net)}`, importo: r.iva });
    } else {
      riepilogo.push({ id: "iva", etichetta: `IVA ${percentuale(righeIva.length === 1 && torna ? righeIva[0].rate : ivaPct)}%`, importo: totali.iva });
    }
    riepilogo.push({ id: "totale", etichetta: "Totale", importo: totali.totale, forte: true });
  }
  if (totali.prezzoManuale) {
    note.push(`Prezzo scritto a mano: prende il posto della somma delle voci (${formattaEuro(totali.sommaVoci)}).`);
  }

  const detrazionePct = numero(progetto.detrazione_pct);
  const massimale = progetto.massimale_detrazione ?? null;
  const detrazione = !opzioni.senzaDetrazione && detrazionePct > 0 && riepilogo.length > 0
    ? {
        pct: detrazionePct,
        importo: calcDetraibile(totali.imponibile, detrazionePct, massimale),
        massimale,
        oltreMassimale: superaMassimale(totali.imponibile, massimale),
      }
    : null;

  const cantiere = compattaIndirizzo(
    progetto.cantiere_indirizzo,
    compatta(progetto.cantiere_cap, progetto.cantiere_citta),
    progetto.cantiere_provincia,
  );
  const esigenze = leggiEsigenze(progetto.esigenze);

  return {
    emittente: opzioni.emittente ?? null,
    codice: progetto.code ?? null,
    dataEtichetta: dataEstesa(oggi),
    titolo: opzioni.titolo?.trim() || "Computo metrico",
    cliente: {
      nome: compatta(progetto.cliente_nome, progetto.cliente_cognome) || null,
      righe: [compatta(progetto.cliente_telefono), compatta(progetto.cliente_email)].filter(Boolean),
    },
    cantiere: cantiere || null,
    ...(esigenze.length > 0 ? { esigenze: { titolo: "Da dove partiamo", voci: esigenze.map((e) => e.titolo) } } : {}),
    gruppi,
    totali: riepilogo,
    totaleDocumento: riepilogo.length > 0 ? totali.totale : null,
    prezzoACorpo: totali.prezzoManuale,
    avvisi: [],
    note,
    impresa: opzioni.conImpresa === false
      ? null
      : {
          costi: totali.costoTot,
          margine: totali.margineEur,
          marginePct: totali.marginePct,
          costiCompleti: totali.costiCompleti,
          righeSenzaCosto: totali.righeSenzaCosto,
        },
    detrazione,
  };
}
