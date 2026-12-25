import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { BarraScorrimentoOrizzontale } from "@/components/common/BarraScorrimentoOrizzontale";
import { cn } from "@/lib/utils";

/** Il riquadro che scorre: chi disegna solo le righe in vista (`RigheAFinestra`) deve sapere quale guardare. */
const Riquadro = createContext<HTMLDivElement | null>(null);

/** Dove si era arrivati a scorrere, per tabella: aprendo un conto e tornando indietro si riparte da lì. */
const POSIZIONI = new Map<string, number>();

export function TabellaContabile({ children, alta, posizione }: {
  children: ReactNode;
  /** Tabella lunga: scorre nel suo riquadro, con la testata e la riga dei totali sempre in vista. */
  alta?: boolean;
  /** Nome della tabella coi suoi filtri: a parità di nome si ritrova il punto di prima. */
  posizione?: string;
}) {
  const [contenitore, setContenitore] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!contenitore || !posizione) return;
    contenitore.scrollTo?.(contenitore.scrollLeft, POSIZIONI.get(posizione) ?? 0);
    const segna = () => { POSIZIONI.set(posizione, contenitore.scrollTop); };
    contenitore.addEventListener("scroll", segna, { passive: true });
    return () => contenitore.removeEventListener("scroll", segna);
  }, [contenitore, posizione]);
  return (
    <div className="min-w-0 overflow-hidden rounded-xl border bg-card">
      <BarraScorrimentoOrizzontale contenitore={contenitore} />
      <div ref={setContenitore} className={cn(
        "overflow-x-auto [&_th]:whitespace-nowrap [&_.tabular-nums]:whitespace-nowrap [&_th]:font-medium [&_tbody_tr:hover]:bg-muted/40",
        alta && "max-h-[max(20rem,calc(100dvh-25rem))] overflow-y-auto overscroll-y-contain [&_tfoot_td]:sticky [&_tfoot_td]:-bottom-px [&_tfoot_td]:z-10 [&_tfoot_td]:bg-muted [&_thead_th]:sticky [&_thead_th]:-top-px [&_thead_th]:z-10",
      )}>
        <Riquadro.Provider value={contenitore}>{children}</Riquadro.Provider>
      </div>
    </div>
  );
}

const ALTEZZA_RIGA = 37;
/** Righe in più sopra e sotto a quelle in vista: scorrendo in fretta non si vede il bianco. */
const MARGINE = 20;

/**
 * Il corpo di una tabella con migliaia di righe: si disegnano solo quelle in vista, le altre sono spazio vuoto.
 * Le colonne vanno a larghezza fissa (`table-fixed`), altrimenti cambierebbero misura scorrendo.
 */
export function RigheAFinestra<T>({ righe, colonne, riga, vuoto }: {
  righe: readonly T[];
  colonne: number;
  riga: (dato: T, indice: number) => ReactNode;
  vuoto?: ReactNode;
}) {
  const riquadro = useContext(Riquadro);
  const corpo = useRef<HTMLTableSectionElement>(null);
  const [vista, setVista] = useState({ da: 0, a: 80 });
  const [altezza, setAltezza] = useState(ALTEZZA_RIGA);
  const n = righe.length;
  useEffect(() => {
    if (!riquadro) return;
    let frame = 0;
    const misura = () => {
      frame = 0;
      const vera = corpo.current?.querySelector<HTMLElement>("tr[data-riga]")?.offsetHeight || ALTEZZA_RIGA;
      setAltezza((h) => (Math.abs(h - vera) > 1 ? vera : h));
      const da = Math.max(0, Math.floor(riquadro.scrollTop / vera) - MARGINE);
      const a = Math.ceil((riquadro.scrollTop + riquadro.clientHeight) / vera) + MARGINE;
      setVista((v) => (v.da === da && v.a === a ? v : { da, a }));
    };
    const chiedi = () => { frame ||= requestAnimationFrame(misura); };
    misura();
    riquadro.addEventListener("scroll", chiedi, { passive: true });
    const cambia = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(chiedi);
    cambia?.observe(riquadro);
    return () => { cancelAnimationFrame(frame); riquadro.removeEventListener("scroll", chiedi); cambia?.disconnect(); };
  }, [riquadro, n]);
  if (n === 0) return <tbody>{vuoto}</tbody>;
  // Filtrando, l'elenco si accorcia prima che la finestra si rimisuri: non deve restare fuori da tutto.
  const a = Math.min(n, Math.max(vista.a, 80));
  const da = Math.min(vista.da, Math.max(0, a - 80));
  return (
    <tbody ref={corpo}>
      {da > 0 && <tr aria-hidden="true"><td colSpan={colonne} style={{ height: da * altezza, padding: 0 }} /></tr>}
      {righe.slice(da, a).map((dato, i) => riga(dato, da + i))}
      {a < n && <tr aria-hidden="true"><td colSpan={colonne} style={{ height: (n - a) * altezza, padding: 0 }} /></tr>}
    </tbody>
  );
}
