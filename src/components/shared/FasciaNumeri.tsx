/**
 * La fascia dei numeri: l'aspetto unico di «questi sono dati» (25/12/2026), per azienda e superadmin.
 * Sempre una riga sola, col nome sopra e la cifra sotto; nei riquadri stretti (telefono) una griglia senza orfani.
 * Le pagine di solito passano da `OperationalSummary`, `NumeriPagina`, `KpiMobili` o `NumeriSezione`, che la usano tutti.
 * L'aspetto sta in `styles/fascia-dati.css`.
 */
import { useLayoutEffect, useRef, useState, type ElementType, type MouseEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Info } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import "@/styles/fascia-dati.css";

/** Stringe la fascia solo quanto serve (`data-stretta`), poi lascia scorrere e segna da che lato c'è altro. */
function useRigaSola() {
  const voci = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const riga = voci.current, fascia = riga?.closest<HTMLElement>(".fascia-dati");
    if (!riga || !fascia || typeof ResizeObserver === "undefined") return;
    const nonCiSta = () => riga.scrollWidth > riga.clientWidth + 1
      || Array.from(riga.querySelectorAll(".dato, .dato-cifra")).some((d) => d.scrollWidth > d.clientWidth + 1);
    const bordi = () => {
      const prima = riga.scrollLeft > 2, dopo = riga.scrollLeft + riga.clientWidth < riga.scrollWidth - 2;
      riga.dataset.altro = prima && dopo ? "tutti" : dopo ? "destra" : prima ? "sinistra" : "";
      // Chi usa la tastiera deve poter arrivare ai numeri fuori vista.
      if (prima || dopo) riga.tabIndex = 0; else riga.removeAttribute("tabindex");
    };
    const misura = () => {
      if (!riga.clientWidth) return;
      // Prima si stringe; se non basta, il periodo a destra scende sotto e lascia la riga ai numeri.
      const stringi = () => { for (let i = 0; i <= 4; i++) { fascia.dataset.stretta = String(i); if (!nonCiSta()) return true; } return false; };
      delete fascia.dataset.sotto;
      if (!stringi() && fascia.querySelector(".fascia-dati-destra")) { fascia.dataset.sotto = ""; stringi(); }
      bordi();
    };
    misura();
    // Cambiare il numero di colonne modifica l’altezza osservata. Misuriamo solo
    // quando cambia la larghezza e fuori dalla consegna di ResizeObserver.
    let frame = 0, ultimaLarghezza = -1;
    const larghezza = new ResizeObserver(([entry]) => {
      if (!entry || entry.contentRect.width === ultimaLarghezza) return;
      ultimaLarghezza = entry.contentRect.width;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(misura);
    });
    const testo = new MutationObserver(misura);
    larghezza.observe(fascia);
    testo.observe(riga, { childList: true, characterData: true, subtree: true });
    riga.addEventListener("scroll", bordi, { passive: true });
    void document.fonts?.ready.then(misura);
    return () => { cancelAnimationFrame(frame); larghezza.disconnect(); testo.disconnect(); riga.removeEventListener("scroll", bordi); };
  }, []);
  return voci;
}

function Voci({ children }: { children: ReactNode }) {
  return <div ref={useRigaSola()} className="fascia-dati-voci">{children}</div>;
}

export function FasciaNumeri({ label, titolo, icona: Icona, prima, destra, nota, errore, className, children }: {
  /** Il nome per i lettori di schermo. Senza, la fascia è un semplice contenitore. */
  label?: string;
  titolo?: ReactNode;
  icona?: ElementType;
  /** Davanti alle voci: una barra di avanzamento. */
  prima?: ReactNode;
  /** In fondo a destra: periodo, aggiornamento, «da sistemare». */
  destra?: ReactNode;
  nota?: ReactNode;
  /** Al posto dei numeri. */
  errore?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  const suggerimento = typeof nota === "string" ? nota : typeof titolo === "string" ? titolo : undefined;
  return (
    <section aria-label={label} data-stretta="0" className={cn("fascia-dati", className)}>
      <div className="fascia-dati-dentro">
        {(titolo || Icona) && <h2 className="fascia-dati-titolo" title={suggerimento}>
          {Icona && <span className="fascia-dati-segno"><Icona aria-hidden="true" /></span>}
          {titolo && <span>{titolo}</span>}
        </h2>}
        {prima && <div className="fascia-dati-prima">{prima}</div>}
        {errore ?? <Voci>{children}</Voci>}
        {destra && <div className="fascia-dati-destra">{destra}</div>}
      </div>
      {nota && <div className={typeof nota === "string" ? "sr-only" : "px-3 pb-2 text-xs text-muted-foreground"}>{nota}</div>}
    </section>
  );
}

/** Il tono dal colore che le pagine passano come classe: rosso = urgente, arancio = da fare, il resto non è un avviso. */
export function tonoDaClasse(classe?: string): "fare" | "urgente" | undefined {
  if (!classe) return undefined;
  return /-(red|rose)-|destructive/.test(classe) ? "urgente" : /-(orange|allerta|amber|yellow)-/.test(classe) ? "fare" : undefined;
}

export interface DatoProps {
  nome: ReactNode;
  valore: ReactNode;
  /** La spiegazione: al passaggio del mouse e per i lettori di schermo. */
  spiega?: ReactNode;
  /** Una spiegazione lunga, dietro la «i» accanto al nome. */
  info?: ReactNode;
  /** Accanto alla cifra, piccolo: una variazione. */
  extra?: ReactNode;
  /** Come `extra`, ma solo dove la fascia ha spazio: chi lo passa lo ripete in `spiega`. */
  dettaglio?: ReactNode;
  /** Una riga piccola sotto la cifra. */
  nota?: ReactNode;
  /** `fare` = arancio, `urgente` = rosso. Solo per ciò che va guardato. */
  tono?: "fare" | "urgente";
  icona?: ElementType;
  inAttesa?: boolean;
  attivo?: boolean;
  onClick?: () => void;
  to?: string;
  className?: string;
}

const testo = (x: ReactNode) => (typeof x === "string" || typeof x === "number" ? String(x) : "");
/** Uno zero non chiede niente: resta blu anche dove di solito si interviene. Uno 0% invece è un risultato, e il tono lo decide la pagina. */
const nullo = (v: ReactNode) => v === 0 || /^[-−]?0(,0+)?(\s*€)?$/.test(testo(v).trim());

function Nota({ nome, children }: { nome: string; children: ReactNode }) {
  const t = useT();
  const [aperta, setAperta] = useState(false);
  return (
    <TooltipProvider><Tooltip open={aperta} onOpenChange={setAperta}>
      <TooltipTrigger asChild>
        <button type="button" onClick={() => setAperta((a) => !a)} aria-label={t("Note su {titolo}", { titolo: nome })} className="dato-info tap-compact"><Info aria-hidden="true" /></button>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-72 text-xs font-normal leading-5">{children}</TooltipContent>
    </Tooltip></TooltipProvider>
  );
}

const nomeIntero = (e: MouseEvent<HTMLSpanElement>) => {
  const s = e.currentTarget;
  if (s.scrollWidth > s.clientWidth) s.title = (s.textContent ?? "").trim(); else s.removeAttribute("title");
};

export function Dato({ nome, valore, spiega, info, extra, dettaglio, nota, tono, icona: Icona, inAttesa, attivo, onClick, to, className }: DatoProps) {
  const t = useT();
  const comuni = {
    className: cn("dato", className),
    "data-tono": !inAttesa && !nullo(valore) ? tono : undefined,
    "data-attivo": attivo || undefined,
    "aria-busy": !!inAttesa,
    // Solo se dice qualcosa in più: il nome da solo, ripetuto, copriva la cifra. Il nome accorciato si legge intero da `nomeIntero`.
    title: testo(spiega) ? [testo(nome), testo(spiega)].filter(Boolean).join(" · ") : undefined,
  };
  const dentro = <>
    <span className="dato-nome">{Icona && <Icona aria-hidden="true" />}<span onMouseEnter={testo(spiega) ? undefined : nomeIntero}>{nome}{" "}</span>{info && !inAttesa && <Nota nome={testo(nome)}>{info}</Nota>}</span>
    <span className="dato-cifra">
      {inAttesa
        ? <span role="status" aria-label={t("Caricamento {nome}", { nome: testo(nome) || t("indicatore") })} className="dato-attesa animate-pulse" />
        : <><span>{valore}</span>{extra && <span className="dato-extra">{extra}</span>}{dettaglio && <span className="dato-extra" data-solo-largo="">{dettaglio}</span>}</>}
    </span>
    {nota && <span className="dato-nota" title={testo(nota) || undefined}>{nota}</span>}
    {/* Già scritta nella nota: detta una volta sola. */}
    {spiega && !(testo(spiega) && testo(spiega) === testo(nota)) && <span className="sr-only">{spiega}</span>}
  </>;
  if (onClick) return (
    <button {...comuni} type="button" onClick={onClick} aria-pressed={attivo === undefined ? undefined : attivo} disabled={!!inAttesa}
      aria-label={testo(nome) && testo(valore) ? `${testo(nome)} ${inAttesa ? t("in caricamento") : testo(valore)}` : undefined}>{dentro}</button>
  );
  return to ? <Link {...comuni} to={to}>{dentro}</Link> : <div {...comuni}>{dentro}</div>;
}
