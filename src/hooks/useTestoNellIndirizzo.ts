import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Un campo di ricerca che finisce nell'indirizzo della pagina. Il testo vive nel campo, l'indirizzo lo segue quando
 * ci si ferma: legato direttamente all'indirizzo, che si aggiorna in ritardo, il campo perdeva le lettere mentre si
 * scriveva («Laura Conti» diventava «aura Conti»). Se l'indirizzo cambia da fuori (azzera filtri, indietro) il campo lo segue.
 */
export function useTestoNellIndirizzo(nellIndirizzo: string, scrivi: (testo: string) => void, attesa = 300) {
  const [testo, setTesto] = useState(nellIndirizzo);
  const scriviRef = useRef(scrivi);
  useEffect(() => { scriviRef.current = scrivi; });
  // Quello che abbiamo scritto noi: quando torna dall'indirizzo non è una novità.
  const inviati = useRef<string[]>([]);
  const visto = useRef(nellIndirizzo);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    if (visto.current === nellIndirizzo) return;
    visto.current = nellIndirizzo;
    const nostro = inviati.current.lastIndexOf(nellIndirizzo);
    if (nostro >= 0) { inviati.current = inviati.current.slice(nostro + 1); return; }
    clearTimeout(timer.current);
    inviati.current = [];
    setTesto(nellIndirizzo);
  }, [nellIndirizzo]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const cambia = useCallback((v: string) => {
    setTesto(v);
    clearTimeout(timer.current);
    const manda = () => { if (v !== visto.current || inviati.current.length) { inviati.current.push(v); scriviRef.current(v); } };
    // Svuotare è un gesto finito (la crocetta, «Azzera filtri»): subito.
    if (!v) manda(); else timer.current = setTimeout(manda, attesa);
  }, [attesa]);

  return [testo, cambia] as const;
}
