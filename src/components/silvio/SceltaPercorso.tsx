import { useCallback, useEffect, useState, type ReactNode } from "react";
import { GraduationCap, MessageCircle, MousePointerClick, X } from "lucide-react";
import * as Popover from "@radix-ui/react-popover";
import { bersaglio } from "@/lib/silvio/bersaglio";
import type { PassoVisivo } from "@/lib/silvio/controlliPagina";

const nomi: Record<string,string> = {
  "nuova-commessa": "Aprire una nuova commessa", cliente: "Compilare la commessa",
  "scrivi-rapportini": "Scrivere un rapportino", "nuovo-documento": "Creare una fattura",
  "fattura-cliente": "Compilare la fattura", attivita: "Creare un’attività",
  "titolo-confronto": "Confrontare i documenti",
};

type Props = {
  titolo?: string; dedicato?: string; guide?: ReactNode; risorse?: ReactNode;
  trova: () => PassoVisivo[]; avvia: (passi?: PassoVisivo[]) => void;
};

export function SceltaPercorso({ titolo, dedicato, guide, risorse, trova, avvia }: Props) {
  const [aperto, apri] = useState(false);
  const [opzioni, elenca] = useState<PassoVisivo[]>([]);
  const [disponibile, abilita] = useState(false);
  const rileggi = useCallback(() => {
    const nuovi = trova();
    elenca(prima => prima.length === nuovi.length && prima.every((p,i) =>
      p[0] === nuovi[i][0] && p[1] === nuovi[i][1] && p[2] === nuovi[i][2]) ? prima : nuovi);
    abilita(!!dedicato && !!bersaglio(dedicato));
  }, [trova, dedicato]);
  useEffect(() => {
    if (!aperto) return;
    let timer: number | undefined;
    const aggiorna = () => {
      if (timer !== undefined) return;
      timer = window.setTimeout(() => { timer = undefined; rileggi(); }, 100);
    };
    // Le schede e le righe arrivano anche dopo l’apertura. Ignora la guida stessa.
    const observer = new MutationObserver(records => {
      if (records.some(r => !(r.target instanceof Element && r.target.closest("[data-silvio-ui]")))) aggiorna();
    });
    observer.observe(document.body, {subtree:true, childList:true, attributes:true,
      attributeFilter:["hidden","disabled","aria-disabled","aria-hidden","aria-selected","open","class","data-state"]});
    window.addEventListener("resize", aggiorna);
    aggiorna();
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
      window.removeEventListener("resize", aggiorna);
    };
  }, [aperto, rileggi]);
  function inizia(passi?: PassoVisivo[]) {
    apri(false);
    avvia(passi);
  }
  const riga = "flex w-full items-center gap-2 rounded-lg bg-muted/60 px-3 py-2.5 text-left font-medium hover:bg-muted";
  return <Popover.Root open={aperto} onOpenChange={v => {
    if (v) rileggi();
    apri(v);
  }}>
    <Popover.Trigger data-silvio-avvio="" title="Guida interattiva" aria-label="Guida interattiva"
      className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full border bg-background px-3 text-sm font-medium hover:bg-muted">
      <GraduationCap className="size-5 text-primary" aria-hidden /><span className="hidden lg:inline">Guida interattiva</span>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content data-silvio-ui aria-label="Come posso aiutarti?" align="end" sideOffset={10} collisionPadding={12}
        className="z-[80] flex max-h-[min(80dvh,var(--radix-popover-content-available-height))] w-[min(25rem,92vw)] flex-col rounded-2xl border bg-background text-sm shadow-xl">
        <header className="flex items-start justify-between border-b p-4">
          <div><h2 className="text-lg font-semibold">Come posso aiutarti?</h2>
            {titolo && <p className="text-xs text-muted-foreground">{titolo}</p>}</div>
          <Popover.Close aria-label="Chiudi" className="rounded-full p-2 hover:bg-muted"><X className="size-4" /></Popover.Close>
        </header>
        <div className="min-h-0 space-y-3 overflow-y-auto p-4">
          <h3 className="flex items-center gap-2 font-semibold"><MousePointerClick className="size-4 text-orange-600" />Guidami passo passo</h3>
          {dedicato && disponibile && <button type="button" className={riga} onClick={() => inizia()}>{nomi[dedicato] ?? "Segui i passaggi"}</button>}
          {opzioni.length > 0 && <button type="button" className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl bg-[#183c65] px-3 py-2 text-left font-semibold text-white" onClick={() => { const attuali = trova(); if (attuali.length) inizia(attuali); else rileggi(); }}>
            Esplora la pagina <span className="shrink-0 text-xs">{opzioni.length === 1 ? "1 passo" : opzioni.length + " passi"}</span>
          </button>}
          {risorse}
          {!!opzioni.length && <details open={!risorse} className="space-y-2 border-t pt-3">
            <summary className="cursor-pointer font-medium">Mostra i comandi della pagina</summary>
            {opzioni.map((passo,i) => <button key={i} type="button" className={riga} onClick={() => inizia([passo])}>{passo[1]}</button>)}
          </details>}
          {!disponibile && !opzioni.length && <p>Non ci sono comandi disponibili in questa vista.</p>}
        </div>
        {guide && <footer className="flex flex-wrap items-center justify-between gap-2 border-t p-3">
          <div onClick={() => apri(false)}>{guide}</div>
          {risorse && <button type="button" className="flex items-center gap-2 rounded-full bg-primary px-3 py-2 text-primary-foreground"
            onClick={() => { apri(false); window.dispatchEvent(new CustomEvent("silvio:open-chat")); }}>
            <MessageCircle className="size-4" />Chiedi a Silvio
          </button>}
        </footer>}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}
