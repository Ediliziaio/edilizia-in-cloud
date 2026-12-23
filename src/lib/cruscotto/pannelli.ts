/**
 * I riquadri e i numeri delle quattro aree del Cruscotto (23/12/2026): quali sono, quanto sono larghi,
 * in che ordine stanno di partenza. Chi le usa li sposta, li toglie e li mette in una dashboard sua;
 * come si leggono e si salvano sta in `blocchi`, il disegno in `components/dashboard/Blocchi`.
 */
export type IdScheda = "economico" | "operativo" | "marketing" | "call-center";

export interface DefPannello {
  id: string;
  nome: string;
  /** Prende tutta la riga: le tabelle. */
  largo?: boolean;
  /** Accanto a un altro che si adatta, i due hanno la stessa altezza. */
  stira?: boolean;
  /** Un elenco lungo: accanto ne stanno due, uno sotto l'altro. */
  alto?: boolean;
  /** Poche righe: ne sta un altro sopra o sotto, prima di pareggiare quello accanto. */
  basso?: boolean;
  /** Dal telefono non c'è: si legge dalla scrivania. */
  soloComputer?: boolean;
  /** Non c'è di partenza: si aggiunge da «Modifica». */
  spento?: boolean;
  /** Il periodo scelto non lo cambia: è di oggi, o degli ultimi dodici mesi. */
  aOggi?: boolean;
}

/** Un numero solo, da mettere in un riquadro di numeri. */
export interface DefNumero {
  id: string;
  nome: string;
  /** Sta nel riquadro «In sintesi» di partenza della sua area. */
  sintesi?: boolean;
  /** Il periodo scelto non lo cambia. */
  aOggi?: boolean;
  /** Un importo con l'IVA dentro: lo dice una volta sola il titolo del riquadro. */
  ivato?: boolean;
}

export const NUMERI: Record<IdScheda, readonly DefNumero[]> = {
  economico: [
    { id: "acquisito", nome: "Acquisito", sintesi: true, ivato: true },
    { id: "incassato", nome: "Incassato", sintesi: true, ivato: true },
    { id: "scaduto", nome: "Scaduto da incassare", sintesi: true, ivato: true, aOggi: true },
    { id: "margine", nome: "Margine cantieri", sintesi: true, aOggi: true },
    { id: "entrate-30", nome: "Da incassare entro 30 giorni", ivato: true, aOggi: true },
    { id: "uscite-30", nome: "Da pagare entro 30 giorni", ivato: true, aOggi: true },
    { id: "saldo-30", nome: "Saldo previsto a 30 giorni", ivato: true, aOggi: true },
    { id: "uscite-scadute", nome: "Pagamenti scaduti", ivato: true, aOggi: true },
    { id: "fatturato", nome: "Fatturato del mese", aOggi: true },
  ],
  operativo: [
    { id: "lavori", nome: "Lavori in programma", sintesi: true, aOggi: true },
    { id: "consegne", nome: "Consegne in arrivo", sintesi: true, aOggi: true },
    { id: "appuntamenti", nome: "Appuntamenti", sintesi: true, aOggi: true },
    { id: "ritardi", nome: "Cantieri in ritardo", sintesi: true, aOggi: true },
    { id: "approvazioni", nome: "Da approvare dal cantiere", aOggi: true },
    { id: "ordini-ritardo", nome: "Ordini fornitore in ritardo", aOggi: true },
    { id: "assistenze", nome: "Assistenze aperte", aOggi: true },
  ],
  marketing: [
    { id: "lead", nome: "Lead nuovi", sintesi: true },
    { id: "appuntamenti", nome: "Appuntamenti", sintesi: true },
    { id: "contratti", nome: "Contratti firmati", sintesi: true },
    { id: "opportunita", nome: "Opportunità aperte", sintesi: true, aOggi: true },
    { id: "valore-contratti", nome: "Valore dei contratti" },
    { id: "valore-aperte", nome: "Valore delle opportunità", aOggi: true },
    { id: "da-contattare", nome: "Lead mai contattati", aOggi: true },
    { id: "preventivi", nome: "Preventivi in attesa", aOggi: true },
    { id: "primo-contatto", nome: "Primo contatto" },
  ],
  "call-center": [
    { id: "chiamate", nome: "Chiamate", sintesi: true },
    { id: "raggiunti", nome: "Contatti raggiunti", sintesi: true },
    { id: "appuntamenti", nome: "Appuntamenti fissati", sintesi: true },
    { id: "presenti", nome: "Clienti presenti", sintesi: true },
    { id: "da-chiamare", nome: "Da chiamare adesso", aOggi: true },
    { id: "ricevuti", nome: "Lead ricevuti" },
    { id: "prima-chiamata", nome: "Prima chiamata" },
  ],
};

export const PANNELLI: Record<IdScheda, readonly DefPannello[]> = {
  economico: [
    { id: "sintesi", nome: "In sintesi", stira: true },
    { id: "andamento", nome: "Andamento", stira: true, soloComputer: true, aOggi: true },
    { id: "da-guardare", nome: "Da guardare oggi", basso: true, aOggi: true },
    { id: "soldi", nome: "Soldi in arrivo e in uscita", soloComputer: true, aOggi: true },
    { id: "margini", nome: "Margine per commessa", aOggi: true },
    { id: "scaduto", nome: "Scaduto per età", aOggi: true },
    { id: "indicatori", nome: "I numeri che comandano", soloComputer: true, aOggi: true },
    { id: "pareggio", nome: "Punto di pareggio", soloComputer: true, aOggi: true },
    { id: "generali", nome: "Portafoglio contratti", largo: true, soloComputer: true, aOggi: true },
    { id: "sedi", nome: "Conto per sede", largo: true, soloComputer: true },
  ],
  operativo: [
    { id: "sintesi", nome: "In sintesi" },
    { id: "programma", nome: "Il programma", alto: true, aOggi: true },
    { id: "da-fare", nome: "Da fare adesso", aOggi: true },
    { id: "commesse", nome: "Commesse da seguire", largo: true, aOggi: true },
  ],
  marketing: [
    { id: "sintesi", nome: "In sintesi", stira: true },
    { id: "percorso", nome: "Dal lead al contratto", stira: true },
    { id: "da-fare", nome: "Da fare adesso", aOggi: true },
    { id: "canali", nome: "Da dove arrivano i lead" },
    { id: "fasi", nome: "Opportunità aperte per fase", soloComputer: true, aOggi: true },
    { id: "andamento", nome: "Andamento", soloComputer: true, aOggi: true },
    { id: "persone", nome: "I commerciali", largo: true },
    { id: "confronto", nome: "Confronto canali commerciali", largo: true, soloComputer: true, spento: true },
  ],
  "call-center": [
    { id: "coda", nome: "Da chiamare adesso", alto: true, aOggi: true },
    { id: "sintesi", nome: "In sintesi" },
    { id: "percorso", nome: "Dal lead all'appuntamento", soloComputer: true },
    { id: "appuntamenti", nome: "Appuntamenti in arrivo", aOggi: true },
    { id: "operatori", nome: "Gli operatori", largo: true, soloComputer: true },
  ],
};

export interface BandaPannelli {
  tipo: "largo" | "pari" | "colonne";
  sinistra: DefPannello[];
  destra: DefPannello[];
}

const quanto = (d: DefPannello) => (d.alto ? 2 : d.basso ? 0.5 : 1);
const ingombro = (colonna: readonly DefPannello[]) => colonna.reduce((somma, d) => somma + quanto(d), 0);

/** L'ultimo rimasto spaiato lascerebbe un vuoto a fianco: prende tutta la riga, sotto gli altri. */
function pareggia(banda: BandaPannelli, ultimo: DefPannello): BandaPannelli[] {
  const { sinistra, destra } = banda;
  // Uno basso accanto a uno solo più alto resterebbe mezzo vuoto: uno per riga.
  if (sinistra.length === 1 && destra.length === 1 && !!sinistra[0].basso !== !!destra[0].basso) {
    return [...sinistra, ...destra].map((d): BandaPannelli => ({ tipo: "largo", sinistra: [d], destra: [] }));
  }
  const colonna = sinistra.includes(ultimo) ? sinistra : destra;
  const altra = colonna === sinistra ? destra : sinistra;
  if (banda.tipo !== "colonne" || altra.length === 0 || ingombro(colonna) - quanto(ultimo) !== ingombro(altra)) return [banda];
  colonna.pop();
  return [banda, { tipo: "largo", sinistra: [ultimo], destra: [] }];
}

/**
 * Dalla fila ordinata alle righe della pagina: due riquadri che si adattano stanno alla pari, uno
 * largo prende la riga, gli altri riempiono due colonne indipendenti (così nessuno ha vuoti sotto).
 */
export function disponiPannelli(visibili: readonly DefPannello[]): BandaPannelli[] {
  const bande: BandaPannelli[] = [];
  for (let i = 0; i < visibili.length; i++) {
    const uno = visibili[i];
    const ultima = bande[bande.length - 1];
    const prossimo = visibili[i + 1];
    const allaPari = (a: DefPannello | undefined, b: DefPannello | undefined) => !!a?.stira && !a.largo && !!b?.stira && !b.largo;
    if (uno.largo) {
      bande.push({ tipo: "largo", sinistra: [uno], destra: [] });
    } else if (allaPari(uno, prossimo)) {
      bande.push({ tipo: "pari", sinistra: [uno], destra: [prossimo] });
      i++;
    } else if (ultima?.tipo === "colonne") {
      (ingombro(ultima.sinistra) > ingombro(ultima.destra) ? ultima.destra : ultima.sinistra).push(uno);
    } else {
      bande.push({ tipo: "colonne", sinistra: [uno], destra: [] });
    }
    const chiude = !prossimo || prossimo.largo || allaPari(prossimo, visibili[i + 2]);
    if (chiude && bande[bande.length - 1].tipo === "colonne") bande.push(...pareggia(bande.pop()!, uno));
  }
  return bande;
}
