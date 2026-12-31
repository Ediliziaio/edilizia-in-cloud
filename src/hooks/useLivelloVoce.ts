import { useCallback, useEffect, useRef } from "react";

/**
 * Quanto forte è la voce, da 0 a 1, letta dall'audio vero (di chi chiama o del
 * microfono). È una funzione e non uno stato: chi disegna la interroga quando
 * vuole, senza ridisegnare la pagina cinque volte al secondo.
 */
export function useLivelloVoce(
  attivo: boolean,
  flusso: () => MediaStream | null | undefined,
) {
  const leggi = useRef<() => number>(() => 0);
  const sorgente = useRef(flusso);
  useEffect(() => {
    sorgente.current = flusso;
  });
  useEffect(() => {
    const stream = attivo ? sorgente.current() : null;
    if (!stream || typeof AudioContext === "undefined") return;
    let contesto: AudioContext | undefined;
    try {
      if (!stream.getAudioTracks().length) return;
      contesto = new AudioContext();
      const analisi = contesto.createAnalyser();
      analisi.fftSize = 512;
      // Non va collegato all'uscita: la voce si sente già dall'elemento audio.
      contesto.createMediaStreamSource(stream).connect(analisi);
      const onda = new Uint8Array(analisi.fftSize);
      leggi.current = () => {
        analisi.getByteTimeDomainData(onda);
        let somma = 0;
        for (const v of onda) somma += ((v - 128) / 128) ** 2;
        return Math.min(1, Math.sqrt(somma / onda.length) * 5);
      };
    } catch {
      /* senza analisi l'anello resta fermo, la chiamata non cambia */
    }
    return () => {
      leggi.current = () => 0;
      void contesto?.close();
    };
  }, [attivo]);
  return useCallback(() => leggi.current(), []);
}
