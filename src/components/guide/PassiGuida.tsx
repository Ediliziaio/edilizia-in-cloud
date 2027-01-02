import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowLeft, ArrowRight, Check, Maximize2, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useSchermate } from "./useSchermate";
import { useIndirizzoVideo } from "./VideoGuida";
import type { DettaglioGuida, FonteSchermata } from "@/lib/guide/archivio";
import { cn } from "@/lib/utils";

// Mantiene il numero del passo e il riferimento alla schermata anche nei testi lunghi.
function testoLeggibile(testo: string) {
  return testo.length <= 220 ? testo : testo.replace(/([.!?]) +(?=Apri |Premi |Se |Verifica |Controlla |Torna |Scegli |Annota |Per esempio|Confronta |Lascia |Salva |Attendi |In |Non |Poi |Nel |Dopo )/g, "$1\n");
}

type Momento = NonNullable<DettaglioGuida["schermate"]>[number];

/** Quanto si ingrandisce attorno al punto da premere, dove la schermata intera sarebbe illeggibile. */
const INGRANDITA = 2.2;
/** Lo spostamento che porta il punto al centro, senza uscire dai bordi. */
const sposta = (punto: number) => `${Math.max(100 - INGRANDITA * 100, Math.min(0, 50 - punto * INGRANDITA * 100))}%`;

/** La schermata, con un cerchio sul punto da premere: il cerchio è vuoto, sotto si legge tutto. */
function Schermata({ src, momento, alt, grande }: { src: string; momento: Momento; alt: string; grande?: boolean }) {
  const [forma, misura] = useState<number>();
  const segnato = momento?.length === 3;
  // Sul telefono e nel pannello stretto si vede da vicino il punto da premere; con un tocco si apre tutta.
  const vicina = segnato && !grande && (forma ?? 1.6) > 1;
  return (
    <span className={vicina ? "relative block w-full overflow-hidden rounded-lg border" : "relative mx-auto block w-fit max-w-full"} style={vicina ? { aspectRatio: forma ?? 1.6 } : undefined}>
      <span className={vicina ? "absolute left-[var(--da-x)] top-[var(--da-y)] block w-[220%] [@container(min-width:36rem)]:left-0 [@container(min-width:36rem)]:top-0 [@container(min-width:36rem)]:w-full" : "relative block"}
        style={vicina ? { "--da-x": sposta(momento[1]!), "--da-y": sposta(momento[2]!) } as CSSProperties : undefined}>
        <img src={src} alt={alt} onLoad={e => { const i = e.currentTarget; if (i.naturalHeight) misura(i.naturalWidth / i.naturalHeight); }}
          className={grande ? "max-h-[72vh] max-w-full" : vicina ? "block w-full" : "max-h-[34rem] max-w-full rounded-lg border"} />
        {segnato && <span aria-hidden className="pointer-events-none absolute aspect-square w-[max(3.6%,1.75rem)] -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-orange-500 shadow-[0_0_0_2px_white]"
          style={{ left: `${momento[1]! * 100}%`, top: `${momento[2]! * 100}%` }} />}
      </span>
    </span>
  );
}

// I video delle guide collegate si caricano solo avvicinandosi al passo.
function ImmagineIntegrativa({ fonte, alt, grande, apri }: {
  fonte: FonteSchermata; alt: string; grande?: boolean; apri?: () => void;
}) {
  const nodo = useRef<HTMLDivElement>(null);
  const [vicina, mostra] = useState(!!grande || typeof IntersectionObserver === "undefined");
  const file = typeof fonte === "string" ? undefined : fonte[1];
  useEffect(() => {
    if (!file || vicina || !nodo.current) return;
    const osservatore = new IntersectionObserver(voci => {
      if (voci.some(v => v.isIntersecting)) mostra(true);
    }, { rootMargin: "240px" });
    osservatore.observe(nodo.current);
    return () => osservatore.disconnect();
  }, [vicina, file]);
  const video = useIndirizzoVideo(vicina ? file : undefined);
  const tempi = useMemo<DettaglioGuida["schermate"]>(() => typeof fonte === "string" ? undefined : [[fonte[2]]], [fonte]);
  const { foto, errore } = useSchermate(video.url, tempi, file);
  const src = typeof fonte === "string" ? "/guide/schermate/" + fonte + ".jpg" : foto[0];
  const immagine = src && <Schermata src={src} momento={null} alt={alt} grande={grande} />;
  return <div ref={nodo} className="space-y-1">
    {immagine ? <>
      {apri ? <button type="button" className="block w-full cursor-zoom-in" aria-label={"Ingrandisci " + alt.toLowerCase()} onClick={apri}>{immagine}</button> : immagine}
      <p className="text-center text-xs text-muted-foreground">{file ? "Dalla guida collegata" : "Esempio con dati dimostrativi"}</p>
    </> : video.errore || errore ? <button type="button" className="text-sm underline" onClick={video.riprova}>Riprova a caricare la schermata</button>
      : <div className="aspect-video rounded-lg bg-muted" aria-label="Caricamento schermata" />}
  </div>;
}

function leggiFatti(chiave: string): number[] {
  try {
    const valori: unknown = JSON.parse(localStorage.getItem(chiave) ?? "[]");
    return Array.isArray(valori) ? [...new Set(valori.filter((i): i is number => Number.isInteger(i) && i >= 0))] : [];
  } catch { return []; }
}

function Riferimento({ indice, testo, fonte, src, momento, grande }: {
  indice: number; testo: string; fonte?: FonteSchermata; src?: string; momento: Momento; grande: boolean;
}) {
  const [aperto, imposta] = useState(false);
  const alt = `Schermata del passo ${indice + 1}`;
  return <div className="space-y-2 pl-9">
    <button type="button" aria-expanded={aperto} onClick={() => imposta(!aperto)}
      className="min-h-9 text-sm font-medium text-primary underline underline-offset-4">
      {aperto ? "Nascondi" : "Vedi"} la schermata del passo {indice + 1}
    </button>
    {aperto && <>
      <p className="text-sm text-muted-foreground">Passo {indice + 1} · {testoLeggibile(testo)}</p>
      {fonte ? <ImmagineIntegrativa fonte={fonte} alt={alt} grande={grande} />
        : src && <Schermata src={src} momento={momento} alt={alt} grande={grande} />}
    </>}
  </div>;
}

/** I passi spuntati restano su questo dispositivo: chi chiude la guida a metà riparte da dove era. */
export function PassiGuida({ passi, momenti, foto, chiave, vaiAlVideo, immagini, noteSchermate, erroreFoto }: {
  noteSchermate?: DettaglioGuida["noteSchermate"];
  immagini?: DettaglioGuida["immagini"]; erroreFoto?: boolean;
  passi: string[]; momenti?: Momento[]; foto: Record<number, string>; chiave: string; vaiAlVideo?: (secondo: number) => void;
}) {
  const [visibili, mostra] = useState(true);
  const [aperta, apri] = useState<number>();
  const [fatti, imposta] = useState(() => leggiFatti(chiave).filter(i => i < passi.length));
  function segna(nuovi: number[]) {
    imposta(nuovi);
    try { localStorage.setItem(chiave, JSON.stringify(nuovi)); } catch { /* memoria piena o spenta */ }
  }
  /** Fatto e avanti: a schermo intero si arriva in fondo senza chiudere. */
  function avanti() {
    if (aperta === undefined) return;
    if (!fatti.includes(aperta)) segna([...fatti, aperta]);
    apri(aperta + 1 < passi.length ? aperta + 1 : undefined);
  }
  function riferimento(i: number, grande = false) {
    if (immagini?.[i] || momenti?.[i] || foto[i]) return null;
    // A parità di distanza mostra prima il passo precedente.
    const j = passi.map((_, n) => n).filter(n => immagini?.[n] || foto[n])
      .sort((a, b) => Math.abs(a - i) - Math.abs(b - i))[0];
    return j === undefined ? null : <Riferimento key={i + "-" + j} indice={j} testo={passi[j]}
      fonte={immagini?.[j]} src={foto[j]} momento={momenti?.[j] ?? null} grande={grande} />;
  }
  const primo = passi.findIndex((_, i) => !fatti.includes(i));
  return (
    <section aria-label="Come si fa" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">Come si fa</h4>
        {fatti.length === 0 ? <p className="text-xs text-muted-foreground">Premi il numero quando hai fatto un passo</p>
          : <p className="text-xs text-muted-foreground" role="status">{fatti.length} di {passi.length} fatti · <button type="button" className="underline" onClick={() => segna([])}>Ricomincia</button></p>}
        {(momenti?.some(Boolean) || Object.keys(immagini ?? {}).length > 0) &&
          <button type="button" className="text-xs font-medium text-primary underline" onClick={() => mostra(!visibili)}>
            {visibili ? "Nascondi schermate" : "Mostra schermate"}
          </button>}
        {passi.length > 1 && (
          <Button type="button" size="sm" variant="outline" onClick={() => apri(Math.max(0, primo))}><Maximize2 aria-hidden className="mr-1.5 h-3.5 w-3.5" />Un passo alla volta</Button>
        )}
      </div>
      <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div className="h-full bg-emerald-600" style={{width: (100*fatti.length/Math.max(1,passi.length))+"%"}} />
      </div>
      <ol className="space-y-4">
        {passi.map((testo, i) => {
          const fatto = fatti.includes(i);
          const momento = momenti?.[i];
          const extra = immagini?.[i];
          const ripetuta = i > 0 && momento && foto[i-1] && !immagini?.[i-1] && !fatti.includes(i-1)
            && JSON.stringify(momento) === JSON.stringify(momenti?.[i-1]);
          return (
            <li key={i} data-dove={`passo-${i}`} className="scroll-mt-24 space-y-2 rounded-lg data-[trovato=si]:ring-2 data-[trovato=si]:ring-orange-500 data-[trovato=si]:ring-offset-4">
              <div className="flex gap-2.5">
                <button type="button" aria-pressed={fatto} aria-label={`Passo ${i + 1} fatto`} onClick={() => segna(fatto ? fatti.filter(n => n !== i) : [...fatti, i])}
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white ${fatto ? "bg-emerald-600" : "bg-primary"}`}>
                  {fatto ? <Check aria-hidden className="h-4 w-4" /> : i + 1}
                </button>
                <div className="min-w-0 flex-1 pt-1">
                  <p className={cn("whitespace-pre-line", fatto && "text-muted-foreground")}>{testoLeggibile(testo)}</p>
                  {momento && vaiAlVideo && !fatto && (
                    <button type="button" className="mt-1 inline-flex min-h-8 items-center gap-1 text-xs font-medium text-primary" onClick={() => vaiAlVideo(momento[0])}>
                      <Play aria-hidden className="h-3.5 w-3.5" />Guarda nel video
                    </button>
                  )}
                </div>
              </div>
              {/* Un passo fatto si richiude: per rivedere la schermata basta togliere la spunta. */}
              {visibili && !fatto && (extra ? <ImmagineIntegrativa fonte={extra} alt={`Schermata del passo ${i+1}`} apri={() => apri(i)} /> : ripetuta ? (
                <button type="button" className="text-sm text-primary underline" onClick={() => apri(i-1)}>Rivedi la schermata del passo {i}</button>
              ) : foto[i] ? (
                <button type="button" className="block w-full cursor-zoom-in" aria-label={`Ingrandisci la schermata del passo ${i + 1}`} onClick={() => apri(i)}>
                  <Schermata src={foto[i]} momento={momento ?? null} alt={`Schermata del passo ${i + 1}`} />
                </button>
              ) : momento && !erroreFoto && <span aria-hidden className="block aspect-video w-full rounded-lg bg-muted" />)}
              {visibili && !fatto && noteSchermate?.[i] && (extra || foto[i]) &&
                <p className="text-center text-sm text-muted-foreground">{noteSchermate[i]}</p>}
              {visibili && !fatto && riferimento(i)}
            </li>
          );
        })}
      </ol>
      <Dialog open={aperta !== undefined} onOpenChange={si => !si && apri(undefined)}>
        <DialogContent aria-describedby={undefined} className="flex max-h-[96vh] w-[96vw] max-w-[96vw] flex-col gap-3 overflow-y-auto p-4"
          onKeyDown={e => {
            if (aperta === undefined) return;
            if (e.key === "ArrowRight" && aperta + 1 < passi.length) apri(aperta + 1);
            if (e.key === "ArrowLeft" && aperta > 0) apri(aperta - 1);
          }}>
          {aperta !== undefined && <>
            <div className="flex items-start gap-3 pr-8">
              <span aria-hidden className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white", fatti.includes(aperta) ? "bg-emerald-600" : "bg-primary")}>{aperta + 1}</span>
              <DialogTitle className="whitespace-pre-line pt-1 text-base font-medium leading-snug">{testoLeggibile(passi[aperta])}</DialogTitle>
            </div>
            {noteSchermate?.[aperta] && <p className="text-sm text-muted-foreground">{noteSchermate[aperta]}</p>}
            {riferimento(aperta, true)}
            {immagini?.[aperta] && <ImmagineIntegrativa key={aperta} fonte={immagini[aperta]} grande alt={`Schermata del passo ${aperta+1}`} />}
            {foto[aperta] && <div className="flex min-h-0 flex-1 items-center justify-center">
              <Schermata key={aperta} grande src={foto[aperta]} momento={momenti?.[aperta] ?? null} alt={`Schermata del passo ${aperta + 1}`} />
            </div>}
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" disabled={aperta === 0} onClick={() => apri(aperta - 1)}><ArrowLeft aria-hidden className="mr-1.5 h-4 w-4" />Indietro</Button>
              <p className="flex-1 text-center text-sm text-muted-foreground">Passo {aperta + 1} di {passi.length}</p>
              <Button type="button" onClick={avanti}>{aperta + 1 < passi.length ? "Fatto, avanti" : "Fatto, finisci"}<ArrowRight aria-hidden className="ml-1.5 h-4 w-4" /></Button>
            </div>
          </>}
        </DialogContent>
      </Dialog>
    </section>
  );
}
