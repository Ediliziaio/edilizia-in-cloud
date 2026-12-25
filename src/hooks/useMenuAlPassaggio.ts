/**
 * Il menu laterale «a scomparsa»: stretto con le sole icone, si apre quando ci si passa sopra col mouse e si richiude da solo.
 *
 * - Si apre dopo 120 ms (chi attraversa la colonna per andare altrove non lo apre), si chiude 250 ms dopo l'uscita.
 * - Resta aperto finché dentro c'è una tendina aperta, una ricerca o il fuoco della tastiera.
 * - Scelta una pagina si chiude, e sotto il mouse fermo non si riapre: serve uscire, o spostarsi davvero.
 * - Col dito non c'è passaggio: un tocco su una sezione (non su una pagina) lo apre, un tocco fuori lo chiude.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type MouseEvent, type PointerEvent, type MutableRefObject } from "react";

export const ATTESA_APERTURA = 120;
export const ATTESA_CHIUSURA = 250;
/** Dopo una scelta: quanti pixel deve fare il mouse, restando sul menu, per volerlo di nuovo. */
const SPOSTAMENTO_VERO = 40;

export interface Punto { x: number; y: number }
const CASELLA = "input, textarea, [contenteditable]";
const TENDINA_APERTA = '[aria-haspopup][aria-expanded="true"]';

export function useMenuAlPassaggio({ attivo, pagina, fermoRef }: {
  /** Falso quando il menu è fisso o è un pannello: allora qui non si apre niente. */
  attivo: boolean;
  /** Quando cambia, il menu si chiude: vale anche per i pulsanti che portano a una pagina. */
  pagina?: string;
  /** Dov'era il mouse all'ultima chiusura. Sta fuori perché certe pagine cambiano il menu intero (superadmin → impostazioni). */
  fermoRef: MutableRefObject<Punto | null>;
}) {
  const [aperto, setAperto] = useState(false);
  const pannello = useRef<HTMLDivElement>(null);
  const timer = useRef<number | null>(null);
  const dentro = useRef(false);
  const punto = useRef<Punto>({ x: 0, y: 0 });
  const daTastiera = useRef(false);
  const fuoco = useRef(false);

  const annulla = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current); // vale anche per setInterval
    timer.current = null;
  }, []);
  const apri = useCallback(() => { annulla(); setAperto(true); }, [annulla]);
  const chiudi = useCallback(() => {
    annulla();
    if (dentro.current) fermoRef.current = punto.current;
    fuoco.current = false;
    setAperto(false);
  }, [annulla, fermoRef]);
  const tendinaAperta = () => !!pannello.current?.querySelector(TENDINA_APERTA);
  const chiudiFraPoco = useCallback(() => {
    annulla();
    // Con una tendina o la tastiera ancora dentro si riprova, finché non si può chiudere.
    timer.current = window.setInterval(() => {
      if (dentro.current) annulla();
      // Una riga tolta dai preferiti si porta via il fuoco senza dirlo: si guarda dov'è davvero.
      else if (!(fuoco.current && pannello.current?.contains(document.activeElement)) && !tendinaAperta()) chiudi();
    }, ATTESA_CHIUSURA);
  }, [annulla, chiudi]);

  useEffect(() => annulla, [annulla]);

  // Da fisso a scomparsa col mouse (o il fuoco) ancora sul menu: resta aperto finché non si esce.
  useLayoutEffect(() => {
    annulla();
    setAperto(attivo && ((dentro.current && !fermoRef.current) || fuoco.current));
  }, [attivo, annulla, fermoRef]);

  const ultimaPagina = useRef(pagina);
  useEffect(() => {
    if (ultimaPagina.current === pagina) return;
    ultimaPagina.current = pagina;
    chiudi();
  }, [pagina, chiudi]);

  // Solo chi si sposta con Tab apre il menu. Non chi torna da un'altra finestra: il browser ridà il fuoco all'ultima voce
  // cliccata, e il menu si aprirebbe da solo.
  useEffect(() => {
    const tasto = (e: KeyboardEvent) => { if (e.key === "Tab" && !e.metaKey && !e.ctrlKey && !e.altKey) daTastiera.current = true; };
    const mouse = () => { daTastiera.current = false; };
    window.addEventListener("blur", mouse);
    document.addEventListener("keydown", tasto, true);
    document.addEventListener("pointerdown", mouse, true);
    return () => {
      document.removeEventListener("keydown", tasto, true);
      document.removeEventListener("pointerdown", mouse, true);
      window.removeEventListener("blur", mouse);
    };
  }, []);

  useEffect(() => {
    if (!aperto) return;
    const fuori = (e: Event) => !pannello.current?.contains(e.target as Node);
    // Le tendine del menu sono disegnate altrove nella pagina: chi ci passa sopra è fuori dal pannello, e le tiene aperte lui.
    const sopra = (e: globalThis.PointerEvent) => {
      if (e.pointerType === "touch" || !fuori(e) || !dentro.current) return;
      dentro.current = false;
      chiudiFraPoco();
    };
    const premuto = (e: Event) => { if (fuori(e) && !tendinaAperta()) chiudi(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented && !tendinaAperta()) chiudi(); };
    document.addEventListener("pointerover", sopra);
    document.addEventListener("pointerdown", premuto);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerover", sopra);
      document.removeEventListener("pointerdown", premuto);
      document.removeEventListener("keydown", esc);
    };
  }, [aperto, chiudi, chiudiFraPoco]);

  // React porta qui anche gli eventi delle tendine, che stanno fuori dal pannello.
  const nelPannello = (nodo: EventTarget | null) => nodo instanceof Node && !!pannello.current?.contains(nodo);

  const arriva = (e: PointerEvent) => {
    if (e.pointerType === "touch" || !nelPannello(e.target)) return;
    punto.current = { x: e.clientX, y: e.clientY };
    dentro.current = true;
    const da = fermoRef.current;
    if (da && Math.hypot(e.clientX - da.x, e.clientY - da.y) < SPOSTAMENTO_VERO) return;
    fermoRef.current = null;
    if (!attivo) return;
    if (aperto) annulla();
    // Col tasto premuto si sta trascinando qualcosa della pagina, o selezionando un testo.
    else if (e.buttons === 0 && timer.current === null) timer.current = window.setTimeout(apri, ATTESA_APERTURA);
  };

  const eventi = {
    onPointerEnter: arriva,
    onPointerMove: arriva,
    onPointerLeave: (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      dentro.current = false;
      fermoRef.current = null;
      annulla();
      if (aperto) chiudiFraPoco();
    },
    onFocus: (e: FocusEvent) => {
      if (!nelPannello(e.target) || !(daTastiera.current || (e.target as Element).matches(CASELLA))) return;
      fuoco.current = true;
      if (attivo) apri();
    },
    onBlur: (e: FocusEvent) => {
      if (nelPannello(e.relatedTarget)) return;
      fuoco.current = false;
      if (aperto && !dentro.current) chiudiFraPoco();
    },
    /** Stretto: un clic su ciò che non è una pagina apre il menu. Una sezione già aperta resta aperta: ora se ne leggono le voci. */
    onClickCapture: (e: MouseEvent) => {
      if (!attivo || aperto || !nelPannello(e.target)) return;
      const cosa = (e.target as Element).closest("a[href], button");
      if (cosa?.matches("a[href]")) return;
      if (cosa?.matches('[aria-expanded="true"]:not([aria-haspopup])')) e.stopPropagation();
      apri();
    },
    onClick: (e: MouseEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || !(e.target as Element).closest("a[href]")) return;
      // Anche da fisso: se la pagina scelta richiude il menu da sé, sotto il mouse fermo non deve riaprirsi.
      chiudi();
    },
  };

  return { aperto: attivo && aperto, pannello, eventi };
}
