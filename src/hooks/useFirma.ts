/**
 * Il tratto di tutte le firme (signature_pad): curve continue al posto dei segmenti, spessore che segue la velocità
 * del dito, palmo appoggiato ignorato. Chi lo usa tiene il proprio riquadro, i propri pulsanti e il proprio PNG:
 * la misura in pixel della tela resta quella scritta sul <canvas>, salvo `adatta`, che segue la misura a schermo.
 */
import { useCallback, useEffect, useRef } from "react";
import SignaturePad from "signature_pad";

interface OpzioniFirma {
  colore: string;
  /** Senza, il PNG ha lo sfondo trasparente. */
  sfondo?: string;
  /** La tela segue lo schermo (rotazione, tastiera) e la firma già fatta resta, ridotta in proporzione se serve. */
  adatta?: boolean;
  /** Un tratto vero, non un tocco solo. */
  onTratto?: () => void;
  /** Fine di ogni tratto, quando la firma c'è: qui la tela è completa. */
  onFine?: (tela: HTMLCanvasElement) => void;
}

export function useFirma(opzioni: OpzioniFirma) {
  const attuali = useRef(opzioni);
  useEffect(() => { attuali.current = opzioni; });
  const tela = useRef<HTMLCanvasElement | null>(null);
  const firmata = useRef(false);
  const pulisci = useRef<() => void>(() => {});
  const stacca = useRef<() => void>(() => {});

  // Ref a funzione: in alcune pagine il riquadro compare solo al passo della firma.
  const riquadro = useCallback((c: HTMLCanvasElement | null) => {
    stacca.current();
    stacca.current = () => {};
    pulisci.current = () => {};
    tela.current = c;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const { colore, sfondo, adatta } = attuali.current;
    const pad = new SignaturePad(c, { penColor: colore, backgroundColor: sfondo, minWidth: 0.7, maxWidth: 1.7, throttle: 0 });
    firmata.current = false;

    // signature_pad ragiona in pixel dello schermo, la tela in pixel propri.
    const inScala = () => {
      const r = c.getBoundingClientRect();
      if (r.width && r.height) ctx.setTransform(c.width / r.width, 0, 0, c.height / r.height, 0, 0);
    };
    const svuota = () => { ctx.setTransform(1, 0, 0, 1, 0, 0); pad.clear(); };
    pulisci.current = () => { svuota(); firmata.current = false; };

    const inizio = () => inScala();
    const tratto = () => {
      if (firmata.current || !pad.toData().some((t) => t.points.length > 1)) return;
      firmata.current = true;
      attuali.current.onTratto?.();
    };
    const fine = () => { if (firmata.current) attuali.current.onFine?.(c); };
    pad.addEventListener("beginStroke", inizio);
    pad.addEventListener("afterUpdateStroke", tratto);
    pad.addEventListener("endStroke", fine);

    let osservatore: ResizeObserver | undefined;
    if (adatta) {
      // `intera` è il riquadro in cui la firma è nata: girando il telefono e tornando indietro riprende la sua misura.
      let prima = { w: 0, h: 0 };
      let intera = prima;
      let ridotta = 1;
      const misura = () => {
        const { width: w, height: h } = c.getBoundingClientRect();
        if (!w || !h || (w === prima.w && h === prima.h)) return;
        const dati = pad.toData();
        const punti = dati.flatMap((t) => t.points);
        if (!punti.length) { intera = { w, h }; ridotta = 1; }
        // Mai oltre il bordo: con il telefono girato si può aver firmato più in là.
        const k = Math.min(
          Math.min(1, w / intera.w, h / intera.h) / ridotta,
          ...punti.map((p) => Math.min((w - 2) / Math.max(p.x, 1), (h - 2) / Math.max(p.y, 1))),
        );
        ridotta *= k;
        prima = { w, h };
        const densita = window.devicePixelRatio || 1;
        c.width = Math.round(w * densita);
        c.height = Math.round(h * densita);
        svuota();
        inScala();
        pad.fromData(dati.map((t) => ({ ...t, points: t.points.map((p) => ({ ...p, x: p.x * k, y: p.y * k })) })), { clear: false });
      };
      misura();
      if (typeof ResizeObserver !== "undefined") {
        osservatore = new ResizeObserver(misura);
        osservatore.observe(c);
      }
    }

    stacca.current = () => { osservatore?.disconnect(); pad.off(); };
  }, []);

  const cancella = useCallback(() => pulisci.current(), []);
  return { riquadro, tela, cancella };
}
