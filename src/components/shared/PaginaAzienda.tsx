/**
 * La cornice di una pagina dell'area azienda (23/12/2026, «voglio la stessa uniformità quando mi sposto da una
 * pagina all'altra»). Icona, titolo, pulsanti e schede stanno qui, quindi sono nello stesso punto dappertutto:
 *
 * 1. icona e titolo a sinistra, eventuali sotto-sezioni accanto; a destra i pulsanti e un solo «Nuovo» arancione;
 * 2. la barra di vetro con le schede, se la pagina ne ha più di una;
 * 3. il contenuto: numeri (`OperationalSummary fascia`), filtri (`BarraElenco`), elenco. Sempre a 12px l'uno dall'altro.
 *
 * Il contenuto di una scheda mette i suoi pulsanti in testata con `<ComandiPagina …/>` e le sue sotto-sezioni accanto
 * al titolo con `<AccantoPagina>` (da telefono sotto la barra), da qualunque profondità.
 */
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ElementType, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { TestataConSezioni, TestataScheda, type VoceAltre } from "@/components/orders/TestataScheda";
import { AccantoPagina, PostoAccanto, type DatiNuovo } from "@/components/shared/TestataTelefono";
import { Tabs } from "@/components/ui/tabs";
import { WorkspaceTabs, type MenuSchede } from "@/components/ui/workspace-tabs";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { fermaAltezza, ripartiSottoLaBarra } from "@/lib/ui/paginaFerma";

export { AccantoPagina };

type Comandi = {
  azioni?: ReactNode;
  altre?: VoceAltre[];
  nuovo?: DatiNuovo | ReactNode;
  /** Periodo, anno, conteggi: restano in vista. Da computer e tablet prima dei pulsanti, da telefono sotto la barra. */
  filtri?: ReactNode;
};

export interface SchedePagina {
  /** Nome della barra per i lettori di schermo. */
  label: string;
  voci: readonly { id: string; label: string; shortLabel?: string; icon: LucideIcon; disabled?: boolean; title?: string; badge?: ReactNode }[];
  scelta: string;
  onCambia: (id: string) => void;
  /** Tante voci: sul tablet perde le icone e resta su una riga. */
  fitta?: boolean;
  /** Le schede che non ci stanno, dietro «Altro» in fondo alla barra. */
  menu?: MenuSchede;
}

/** I pulsanti della scheda aperta, portati in alto a destra accanto al titolo. */
export function ComandiPagina({ azioni, altre, nuovo, filtri }: Comandi) {
  return <TestataScheda azioni={azioni} altre={altre} nuovo={nuovo} filtri={filtri} />;
}

/** Sotto-sezioni e avvisi in fila sulla stessa riga, anche se li mandano pezzi diversi della scheda. */
const ACCANTO = "flex min-w-0 max-w-full flex-wrap items-center gap-x-4 gap-y-1";

const DentroUnAltra = createContext(false);

/** Una pagina intera mostrata come scheda di un'altra: titolo e barra restano quelli di fuori, i suoi pulsanti salgono in testata. */
export function PaginaIncorporata({ children }: { children: ReactNode }) {
  return <DentroUnAltra.Provider value>{children}</DentroUnAltra.Provider>;
}

type DatiPagina = Comandi & {
  titolo: ReactNode;
  icona: ElementType;
  /** Sotto-sezioni accanto al titolo (`VisteElenco`): da telefono scendono sulla riga dopo. */
  accanto?: ReactNode;
  schede?: SchedePagina;
  className?: string;
  children: ReactNode;
};

export function PaginaAzienda(props: DatiPagina) {
  if (!useContext(DentroUnAltra)) return <Cornice {...props} />;
  const { azioni, altre, nuovo, filtri, children } = props;
  return <><ComandiPagina azioni={azioni} altre={altre} nuovo={nuovo} filtri={filtri} />{children}</>;
}

function Cornice({ titolo, icona, accanto, schede, azioni, altre, nuovo, filtri, className, children }: DatiPagina) {
  const pagina = useRef<HTMLDivElement>(null);
  const [nodoAccanto, setNodoAccanto] = useState<HTMLElement | null>(null);
  const [quantiAccanto, setQuantiAccanto] = useState(0);
  const posto = useMemo(() => ({ nodo: nodoAccanto, conta: (n: 1 | -1) => setQuantiAccanto((q) => q + n) }), [nodoAccanto]);
  // Da telefono e tablet le sotto-sezioni di una scheda stanno SOTTO la barra: accanto al titolo manderebbero a capo
  // i comandi e spingerebbero giù la barra a ogni cambio di scheda.
  const stretto = useIsMobile(1024);
  // Da telefono accanto al titolo non c'è posto per niente: tutto scende sotto, barra o non barra.
  const telefono = useIsMobile();
  const sottoLaBarra = telefono || (stretto && !accanto && (schede?.voci.length ?? 0) > 1);
  const sotto = telefono
    ? (accanto || quantiAccanto > 0) && <div className={cn(ACCANTO, "riga-accanto")}>{accanto}<div ref={setNodoAccanto} className="contents" /></div>
    : sottoLaBarra && quantiAccanto > 0 && <div ref={setNodoAccanto} className={ACCANTO} />;
  const scelta = schede?.scelta;
  const prima = useRef(scelta);
  useEffect(() => (pagina.current ? fermaAltezza(pagina.current) : undefined), []);
  // Prima che si disegni, altrimenti si vede il salto; in coda al giro perché Radix riempie il pannello subito dopo.
  useLayoutEffect(() => {
    if (prima.current === scelta) return;
    prima.current = scelta;
    queueMicrotask(() => pagina.current && ripartiSottoLaBarra(pagina.current));
  }, [scelta]);

  return (
    <PostoAccanto.Provider value={posto}>
    <div ref={pagina} className={cn("eic-workspace eic-pagina space-y-3", className)}>
      <TestataConSezioni pagina titolo={titolo} icona={icona} sezioni={telefono ? undefined : accanto ?? (quantiAccanto > 0 && !sottoLaBarra ? <div ref={setNodoAccanto} className={ACCANTO} /> : undefined)}>
        {(azioni || altre?.length || nuovo || filtri) ? <ComandiPagina azioni={azioni} altre={altre} nuovo={nuovo} filtri={filtri} /> : null}
        {schede ? (
          <Tabs value={schede.scelta} onValueChange={schede.onCambia} className="space-y-3">
            {schede.voci.length > 1 && (
              <div className={cn("eic-barra-fissa print:hidden", schede.fitta && "eic-barra-fitta")}>
                <WorkspaceTabs label={schede.label} items={schede.voci} selected={schede.scelta} menu={schede.menu} onCambia={schede.onCambia} />
              </div>
            )}
            {sotto}
            {children}
          </Tabs>
        ) : <>{sotto}{children}</>}
      </TestataConSezioni>
    </div>
    </PostoAccanto.Provider>
  );
}
