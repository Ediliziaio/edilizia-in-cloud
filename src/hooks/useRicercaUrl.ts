/**
 * Il campo di ricerca di un elenco, legato all'indirizzo nei due versi (01/12/2026).
 *
 * Il guasto: sulle fatture emesse la ricerca non tornava, mentre le tendine sì. I filtri
 * stanno nell'indirizzo e la memoria dell'elenco (`useOperationalViewMemory`) lo riscrive
 * tornando dall'indirizzo nudo — ma lo fa in un effetto, cioè DOPO il primo disegno. Il
 * campo di ricerca invece era un `useState` inizializzato una volta sola leggendo l'URL al
 * montaggio: quando il ripristino arrivava, nell'indirizzo c'era «?cerca=ACME» e nel campo
 * non c'era niente. Né si riallineava mai, perché l'effetto che scrive la ricerca guarda
 * solo il testo digitato. Risultato: la ricerca ricordata finiva nell'indirizzo e non si
 * vedeva, e l'elenco mostrava tutto.
 *
 * Il testo resta in uno stato locale — la tastiera deve rispondere subito, e una scrittura
 * del router per lettera su un elenco di mille righe si sente — ma vale la regola nei due
 * versi:
 *   · dita ferme (300 ms) → si scrive l'indirizzo;
 *   · l'indirizzo cambia da fuori (ripristino, tasto indietro, «Azzera filtri», un link
 *     con «?cerca=») → si riallinea il campo.
 *
 * Perché non legare il campo direttamente all'indirizzo, come fa l'elenco delle commesse:
 * lì si può perché la ricerca passa comunque da un `useDebounce` prima di filtrare, qui le
 * pagine filtrano sul valore del campo e ogni lettera sarebbe una scrittura del router.
 */

import { useEffect, useRef, useState } from "react";
import { useDebounce } from "@/hooks/useDebounce";

export interface RicercaUrl {
  /** Quello che si vede nel campo: cambia a ogni lettera. */
  testo: string;
  /** Da passare all'`onChange` del campo. */
  scriviTesto: (valore: string) => void;
  /** Il testo già fermo (300 ms), quello su cui filtrare. */
  fermo: string;
}

/**
 * @param valoreUrl il valore che l'indirizzo ha adesso (`filtriUrl.valori.cerca`).
 * @param scrivi come si mette un testo nell'indirizzo (`(t) => filtriUrl.imposta("cerca", t)`).
 *   Viene chiamata col testo già ripulito dagli spazi ai bordi.
 * @param attesa millisecondi di fermo prima di scrivere l'indirizzo.
 */
export function useRicercaUrl(
  valoreUrl: string,
  scrivi: (testo: string) => void,
  attesa = 300,
): RicercaUrl {
  const [testo, scriviTesto] = useState(valoreUrl);
  const fermo = useDebounce(testo, attesa);
  // L'ultimo valore che sappiamo condiviso fra campo e indirizzo: serve a distinguere
  // l'indirizzo che cambia perché l'abbiamo scritto noi da quello che cambia da fuori.
  const allineato = useRef(valoreUrl);
  // L'indirizzo di adesso e come scriverlo, fuori dalle dipendenze: l'effetto che scrive
  // deve scattare quando si ferma la digitazione, non quando cambia l'indirizzo — se no
  // riscriverebbe il campo (vuoto) sopra il ripristino appena arrivato, che è il guasto.
  const valoreUrlRef = useRef(valoreUrl);
  const scriviRef = useRef(scrivi);
  // Si aggiornano in un effetto, non durante il disegno, e questo viene prima dei due
  // sotto: gli effetti dello stesso giro scattano nell'ordine in cui sono scritti, quindi
  // quando l'effetto che scrive guarda `valoreUrlRef` ci trova il valore di adesso.
  useEffect(() => {
    valoreUrlRef.current = valoreUrl;
    scriviRef.current = scrivi;
  });

  // Dita ferme: l'indirizzo segue il campo.
  useEffect(() => {
    const ripulito = fermo.trim();
    if (ripulito === valoreUrlRef.current) return;
    allineato.current = ripulito;
    scriviRef.current(ripulito);
  }, [fermo]);

  // L'indirizzo è cambiato da fuori: il campo segue l'indirizzo.
  useEffect(() => {
    if (valoreUrl === allineato.current) return;
    allineato.current = valoreUrl;
    scriviTesto(valoreUrl);
  }, [valoreUrl]);

  return { testo, scriviTesto, fermo };
}
