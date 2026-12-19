import { moltiplicatoreProgressivo, importoProgressivo, voceProgressivaInclusa, riepilogoProgressivo, type ProgressioneVoce } from "./progressioneVoce";
import { calcolaQuoteIva, type IvaMistaSalvata, type QuoteIvaMista } from "@/lib/orders/ivaMista";
import { formatDecimalIT } from "@/lib/parseDecimalIT";
/**
 * Il calcolo del computo, UNO per tutti i preventivatori edili (27/10/2026).
 *
 * Prima ogni modulo (bagni, climatizzazione, elettrico, termoidraulico, pavimenti, piscine, ristrutturazione,
 * tetti) aveva la sua copia di questo file: identiche in cinque, con piccole aggiunte in tre. Una correzione ai
 * conti andava fatta otto volte e una dimenticata faceva divergere i totali di un centesimo. Ora i conti stanno
 * qui; i moduli li rimandano (`lib/<modulo>/calcoli.ts`) e tengono solo le loro formule di misura.
 *
 * Tutto in centesimi interi (lib/preventivi/arrotondamento): ogni riga è arrotondata e il resto è somma e
 * differenza di centesimi, così i numeri del PDF si sommano. I beni significativi (solo ristrutturazione: `bene_significativo`
 * sulle righe e `iva_beni_significativi` nelle opzioni) dividono l'IVA tra 10% e 22%; senza righe segnate
 * il conto è quello di tutti gli altri moduli.
 */
import { centesimi, euroDaCentesimi } from "@/lib/preventivi/arrotondamento";
const n = (x: unknown) => { const v = Number(x); return Number.isFinite(v) ? v : 0; };

/** Quantità × prezzo − sconto di riga, in euro e senza arrotondare. */
const importoGrezzo = (r: { quantita: number; prezzo_unitario: number; sconto_pct: number }) =>
  Math.max(0, n(r.quantita)) * Math.max(0, n(r.prezzo_unitario)) * (1 - Math.min(100, Math.max(0, n(r.sconto_pct))) / 100);

/**
 * Importo della riga al centesimo, come si stampa (06/10/2026): quantità × prezzo − sconto
 * di riga, arrotondato. Subtotali, imponibile, IVA e totale sono somme di questi centesimi, e
 * il PDF si somma riga per riga (vedi lib/preventivi/arrotondamento).
 */
export function calcRigaImporto(r: { quantita: number; prezzo_unitario: number; sconto_pct: number; progressione_dati?: ProgressioneVoce | null }): number | null {
  if(r.progressione_dati) return importoProgressivo({quantita:r.quantita,prezzo:r.prezzo_unitario,scontoPct:r.sconto_pct,progressione:r.progressione_dati});
  return euroDaCentesimi(centesimi(importoGrezzo(r)));
}
/**
 * Una voce di listino «ha i costi» se materiali + manodopera superano zero: solo allora il prezzo si calcola
 * dai costi. Un costo null (mai indicato) vale come zero (18/12/2026).
 */
export function voceHaCosti(v: { costo_materiali?: number | null; costo_manodopera?: number | null }): boolean {
  return Math.max(0, n(v.costo_materiali)) + Math.max(0, n(v.costo_manodopera)) > 0;
}

export function calcPrezzoVoce(v: { costo_materiali: number | null; costo_manodopera: number | null; ricarico_pct: number; prezzo_unitario?: number | null }): number {
  const costo = Math.max(0, n(v.costo_materiali)) + Math.max(0, n(v.costo_manodopera));
  // Un prezzo importato/manuale è distinto dal costo aziendale ancora da completare.
  // Il salvataggio della descrizione non deve azzerarlo; appena arrivano i costi,
  // torna la formula del listino. Senza prezzo esplicito il comportamento resta invariato.
  if (costo === 0 && typeof v.prezzo_unitario === "number" && Number.isFinite(v.prezzo_unitario) && v.prezzo_unitario >= 0) return v.prezzo_unitario;
  return costo * (1 + Math.max(0, n(v.ricarico_pct)) / 100);
}

export interface ComputoRigaInput {
  id?: string;
  progressione_dati?: ProgressioneVoce | null;
  capitolo_nome: string; quantita: number; prezzo_unitario: number; sconto_pct: number;
  costo_materiali: number; costo_manodopera: number;
  /** Voce proposta ma non inclusa nel totale (alternativa o extra a scelta del cliente). */
  opzionale?: boolean | null;
  /** Bene significativo (DM 29/12/1999): infissi, caldaie, sanitari e rubinetteria, climatizzatori… */
  bene_significativo?: boolean | null;
}

/**
 * IVA con i beni significativi (art. 7 L. 488/1999, DM 29/12/1999): nella
 * manutenzione al 10% il bene significativo gode del 10% solo fino al valore
 * del resto della prestazione (manodopera, altri materiali, opere); quello che
 * avanza va al 22%. Gli importi sono già scontati.
 */
export interface IvaRipartita {
  beniSignificativi: number;
  imponibile10: number;
  imponibile22: number;
  iva10: number;
  iva22: number;
}

/** Costo per unità della riga: materiali + manodopera, mai negativo. */
const costoUnitario = (r: { costo_materiali: number; costo_manodopera: number }) =>
  Math.max(0, n(r.costo_materiali)) + Math.max(0, n(r.costo_manodopera));

/**
 * Margine di una riga: importo − costo per unità × quantità. Una riga venduta
 * senza costo non ha margine (null), non il 100% (05/10/2026); senza importo
 * non c'è la percentuale.
 */
export function calcMargineRiga(r: Omit<ComputoRigaInput, "capitolo_nome">): {
  margineEur: number | null;
  marginePct: number | null;
} {
  const importo = calcRigaImporto(r);
  const costo = costoUnitario(r);
  if(importo === null || (r.progressione_dati?.costo && r.progressione_dati.costo.stato!=="confermato")) return {margineEur:null,marginePct:null};
  if (importo > 0 && costo <= 0 && r.progressione_dati?.costo?.stato!=="confermato") return { margineEur: null, marginePct: null };
  const margineEur = importo - costo * (r.progressione_dati?.basePrezzo==="corpo"?(moltiplicatoreProgressivo(r.quantita,"corpo") ?? 1):Math.max(0, n(r.quantita)));
  return { margineEur, marginePct: importo > 0 ? (margineEur / importo) * 100 : null };
}

/**
 * Totali del preventivo. `prezzo_manuale`: il prezzo pieno scritto a mano in
 * Economia, IVA esclusa — prende il posto della somma delle righe, e sopra
 * lavorano sconto e IVA come sempre. Serve a chi usa il preventivatore per il
 * documento ma non carica i prezzi: le righe restano a 0 €. Vuoto o 0 = somma
 * delle righe. Il margine resta prezzo meno i costi di tutte le righe.
 *
 * Costi incompleti (05/10/2026): se una riga venduta non ha costo — col prezzo
 * scritto a mano, una riga qualsiasi con una quantità — il margine non si
 * conosce e `margineEur`/`marginePct` sono null, come nel fotovoltaico e nei
 * serramenti. Prima quella riga contava a costo zero e il margine saliva fino
 * al 100%. `righeSenzaCosto` dice quante sono; null anche senza costi del tutto.
 */
/** Legge una quota IVA mista salvata (numeri) come il draft di `calcolaQuoteIva` (stringhe). */
function draftDaIvaMistaSalvata(v: IvaMistaSalvata): QuoteIvaMista {
  return { mode: v.input_mode, amount10: formatDecimalIT(v.quota_10), amount22: formatDecimalIT(v.quota_22) };
}

export function calcTotaliComputo(
  righe: ComputoRigaInput[],
  opts: { sconto_pct: number; iva_pct: number; prezzo_manuale?: number | null; iva_beni_significativi?: boolean | null; prezzo_manuale_iva_mista?: IvaMistaSalvata | null },
) {
  // I conti sono in centesimi interi (06/10/2026): ogni riga arrotondata, poi somme e differenze.
  // Prima restavano in virgola mobile e i numeri stampati nel PDF non tornavano di un centesimo.
  const byCap = new Map<string, { nome: string; imponibileC: number; costo: number; voci: number }>();
  const manuale = n(opts.prezzo_manuale);
  const prezzoManuale = manuale > 0;
  let sommaC = 0, costoTot = 0, righeSenzaCosto = 0, beniC = 0;
  for (const r of righe) {
    if (r.opzionale === true || !voceProgressivaInclusa(r.progressione_dati)) continue; // proposta al cliente, non nel totale
    const importo = calcRigaImporto(r);
    const impC = importo === null ? 0 : centesimi(importo);
    if (r.bene_significativo) beniC += impC;
    const costoUnit = costoUnitario(r);
    const costoRiga = costoUnit * (r.progressione_dati?.basePrezzo === "corpo" ? (moltiplicatoreProgressivo(r.quantita,"corpo") ?? 1) : Math.max(0, n(r.quantita)));
    if ((impC > 0 || (prezzoManuale && n(r.quantita) > 0)) && costoUnit <= 0 && !(costoUnit===0&&r.progressione_dati?.costo?.stato==="confermato")) righeSenzaCosto += 1;
    sommaC += impC; costoTot += costoRiga;
    const k = r.capitolo_nome || "Generale";
    const cur = byCap.get(k) ?? { nome: k, imponibileC: 0, costo: 0, voci: 0 };
    cur.imponibileC += impC; cur.costo += costoRiga; cur.voci += 1; byCap.set(k, cur);
  }
  // Prezzo pieno prima dello sconto globale: la somma delle righe o il prezzo scritto.
  const lordoC = prezzoManuale ? centesimi(manuale) : sommaC;
  const scontoGlobale = Math.min(100, Math.max(0, n(opts.sconto_pct))) / 100;
  // L'imponibile netto è il lordo scontato, arrotondato; il totale è lo stesso importo con l'IVA, arrotondato:
  // ogni cifra di totale si può raggiungere (lo «sconto veloce» arriva a una cifra tonda), mentre l'IVA è la
  // differenza e resta sempre entro 1 centesimo da aliquota × imponibile (la tolleranza dello SDI); senza sconto
  // coincide con quella stretta. Così imponibile + IVA = totale, e lordo − sconto = imponibile, a centesimi esatti.
  const nettoEsatto = euroDaCentesimi(lordoC) * (1 - scontoGlobale);
  const nettoC = centesimi(nettoEsatto);
  // Beni significativi: solo con l'IVA al 10%, l'opzione accesa e almeno una riga segnata.
  // La quota dei beni sul netto è quella che hanno nella somma delle righe (anche col prezzo a mano).
  let ivaRipartita: IvaRipartita | null = null;
  let ivaMista: { imponibile10: number; imponibile22: number; iva10: number; iva22: number } | null = null;
  let totaleC = centesimi(nettoEsatto * (1 + Math.max(0, n(opts.iva_pct)) / 100));
  // IVA mista 10%/22% scritta a mano sul prezzo manuale (come la commessa): le quote sono
  // l'imponibile per aliquota prima dello sconto globale, che scala solo l'IVA finale — lo
  // sconto non cambia come il titolare ha diviso il prezzo tra le due aliquote.
  if (prezzoManuale && opts.prezzo_manuale_iva_mista) {
    const mista = calcolaQuoteIva(draftDaIvaMistaSalvata(opts.prezzo_manuale_iva_mista));
    if (!mista.error && mista.net > 0) {
      const imp10C = centesimi(mista.rows[0].net);
      const imp22C = centesimi(mista.rows[1].net);
      const iva10C = centesimi(mista.rows[0].net * mista.rows[0].rate / 100 * (1 - scontoGlobale));
      const iva22C = centesimi(mista.rows[1].net * mista.rows[1].rate / 100 * (1 - scontoGlobale));
      totaleC = nettoC + iva10C + iva22C;
      ivaMista = {
        imponibile10: euroDaCentesimi(imp10C), imponibile22: euroDaCentesimi(imp22C),
        iva10: euroDaCentesimi(iva10C), iva22: euroDaCentesimi(iva22C),
      };
    }
  } else if (opts.iva_beni_significativi && n(opts.iva_pct) === 10 && beniC > 0 && sommaC > 0) {
    const beni = nettoEsatto * (beniC / sommaC);
    const altre = nettoEsatto - beni;
    const eccedenza = Math.max(0, beni - altre);
    const imp22C = centesimi(eccedenza);
    const imp10C = nettoC - imp22C;
    const iva10C = centesimi(euroDaCentesimi(imp10C) * 0.10);
    const iva22C = centesimi(euroDaCentesimi(imp22C) * 0.22);
    totaleC = nettoC + iva10C + iva22C;
    ivaRipartita = {
      beniSignificativi: euroDaCentesimi(centesimi(beni)),
      imponibile10: euroDaCentesimi(imp10C),
      imponibile22: euroDaCentesimi(imp22C),
      iva10: euroDaCentesimi(iva10C),
      iva22: euroDaCentesimi(iva22C),
    };
  }
  const ivaC = totaleC - nettoC;
  const imponibileLordo = euroDaCentesimi(lordoC);
  const imponibile = euroDaCentesimi(nettoC);
  const iva = euroDaCentesimi(ivaC);
  const totale = euroDaCentesimi(totaleC);
  const sommaVoci = euroDaCentesimi(sommaC);
  const progressivo = riepilogoProgressivo(righe.filter(r=>!r.opzionale).map((r,i)=>({id:r.id??String(i),quantita:r.quantita,prezzo:r.prezzo_unitario,scontoPct:r.sconto_pct,
    costoUnitario:r.costo_materiali == null || r.costo_manodopera == null ? null : costoUnitario(r),progressione:r.progressione_dati})), n(opts.sconto_pct));
  const costiCompleti = righeSenzaCosto === 0 && (costoTot > 0 || righe.some(r=>r.progressione_dati?.costo?.stato==="confermato")) && progressivo.totaleCompleto && (!righe.some(r=>r.progressione_dati) || progressivo.margineCompleto);
  const margineEur: number | null = costiCompleti ? imponibile - costoTot : null;
  const marginePct: number | null = margineEur != null && imponibile > 0 ? (margineEur / imponibile) * 100 : null;
  return {
    imponibile, iva, totale, costoTot, margineEur, marginePct, progressivo,
    perCapitolo: [...byCap.values()].map((c) => ({ nome: c.nome, imponibile: euroDaCentesimi(c.imponibileC), costo: c.costo, voci: c.voci })),
    imponibileLordo, sommaVoci, prezzoManuale, costiCompleti, righeSenzaCosto,
    // Solo quando l'IVA è davvero divisa: gli altri moduli danno gli stessi campi, campo per campo.
    ...(ivaRipartita ? { ivaRipartita } : {}),
    ...(ivaMista ? { ivaMista } : {}),
  } as {
    imponibile: number; iva: number; totale: number; costoTot: number;
    margineEur: number | null; marginePct: number | null;
    perCapitolo: Array<{ nome: string; imponibile: number; costo: number; voci: number }>;
    imponibileLordo: number; sommaVoci: number; prezzoManuale: boolean; costiCompleti: boolean;
    progressivo: ReturnType<typeof riepilogoProgressivo>;
    righeSenzaCosto: number; ivaRipartita?: IvaRipartita;
    ivaMista?: { imponibile10: number; imponibile22: number; iva10: number; iva22: number };
  };
}
