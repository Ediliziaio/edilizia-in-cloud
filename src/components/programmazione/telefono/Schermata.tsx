/** Una domanda per schermata, a tutto telefono: freccia e titolo in alto, l'elenco in mezzo, il pulsante sempre in fondo. */
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, X } from "lucide-react";
import { TestataAParte } from "@/components/shared/TestataTelefono";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function Schermata({ titolo, passo, di, onIndietro, onChiudi, fondo, children }: {
  titolo: string;
  /** A che punto si è: 1, 2, 3… Senza, è una schermata sola. */
  passo?: number;
  di?: number;
  onIndietro: () => void;
  onChiudi?: () => void;
  fondo?: ReactNode;
  children: ReactNode;
}) {
  const t = useT();
  const testo = useRef<HTMLHeadingElement>(null), corpo = useRef<HTMLDivElement>(null);
  // A ogni domanda nuova si riparte dall'inizio, anche per chi ascolta lo schermo.
  useEffect(() => { corpo.current?.scrollTo?.(0, 0); testo.current?.focus({ preventScroll: true }); }, [titolo]);
  const bottone = "flex size-11 shrink-0 items-center justify-center rounded-full text-foreground active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return createPortal(
    <section role="dialog" aria-modal="true" aria-label={titolo} data-schermata-telefono=""
      className="fixed inset-0 z-[45] flex h-dvh flex-col bg-background motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150">
      <header className="shrink-0 px-1.5 pt-[env(safe-area-inset-top)]">
        <div className="flex h-14 items-center gap-1">
          <button type="button" className={bottone} aria-label={t("Torna indietro")} onClick={onIndietro}><ArrowLeft className="size-5" aria-hidden="true" /></button>
          <h1 ref={testo} tabIndex={-1} className="min-w-0 flex-1 truncate text-[17px] font-bold outline-none">{titolo}</h1>
          {passo && di && <span className="shrink-0 px-1 text-[13px] tabular-nums text-muted-foreground" aria-label={t("Passo {n} di {di}", { n: passo, di })}>{passo}/{di}</span>}
          {onChiudi && <button type="button" className={bottone} aria-label={t("Chiudi")} onClick={onChiudi}><X className="size-5" aria-hidden="true" /></button>}
        </div>
        {passo && di && <div className="mx-2.5 flex gap-1" aria-hidden="true">
          {Array.from({ length: di }, (_, n) => <span key={n} className={n < passo ? "h-1 flex-1 rounded-full bg-primary" : "h-1 flex-1 rounded-full bg-muted"} />)}
        </div>}
      </header>
      <div ref={corpo} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4"><TestataAParte>{children}</TestataAParte></div>
      {fondo && <footer className="shrink-0 border-t bg-background px-4 pb-[max(.75rem,env(safe-area-inset-bottom))] pt-3">{fondo}</footer>}
    </section>, document.body);
}

export const TITOLETTO = "mb-2 mt-5 text-[13px] font-semibold text-muted-foreground";
/** Una riga da toccare: alta almeno 56 px, larga tutta. */
export const RIGA = "flex min-h-14 w-full items-center gap-3 rounded-xl border bg-card px-3 py-2 text-left active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";
export const RIGA_SCELTA = "border-primary bg-primary/5";
export const PULSANTE_FONDO = "h-12 w-full text-base font-semibold";
