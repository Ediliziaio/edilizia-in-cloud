/**
 * Visore dei PDF: miniature a lato, numero di pagina, zoom, rotazione, ricerca nel testo e scarico.
 *
 * L'aspetto e i comandi vengono dal componente «pdf-viewer» di EmbedPDF scelto da Florin il 31/12/2026. Il
 * motore è il pdf.js che l'app usa già: quello di EmbedPDF scarica 4,6 MB da jsdelivr, che la CSP del sito
 * (connect-src) non lascia passare. La rotazione vale solo per guardare: «Scarica» consegna il file com'è.
 *
 * Si disegnano solo le pagine vicine a quella in vista. Il testo sopra le pagine è vero: si seleziona e si copia.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type ComponentProps, type RefObject } from "react";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import type { TextItem } from "pdfjs-dist/types/src/display/api";
import { AlertCircle, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CircleMinus, CirclePlus, Download, ExternalLink, Loader2, PanelLeft, RotateCcw, RotateCw, Search, X, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { apriDocumentoDopoAttesa } from "@/lib/campo/apriDocumento";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { salvaDocumento } from "@/lib/mobile/salvaDocumento";
import { cercaNelTesto, type PezzoTesto, type Trovato } from "@/lib/pdf/cercaTesto";
import { caricaPdfJsBrowser } from "@/lib/pdfjsBrowser";
import { cn } from "@/lib/utils";
import "./pdf-viewer.css";

type Zoom = "auto" | "larghezza" | "pagina" | number;
type Misura = { w: number; h: number };
type Risultato = Trovato & { pagina: number };

const PASSI_ZOOM = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3];
const SPAZIO = 20;
const LARGHEZZA_MINIATURA = 92;
/** Oltre questa scala una pagina A4 riempie lo schermo e si legge a pezzi: all'apertura ci si ferma qui. */
const SCALA_INIZIALE_MASSIMA = 1.35;
const PIXEL_MASSIMI = 14_000_000;

/** Vero finché l'elemento è vicino alla parte che si vede. */
function useVicino(ref: RefObject<HTMLElement | null>, radice: RefObject<HTMLElement | null>, margine: number) {
  const [vicino, setVicino] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined" || !ref.current) return;
    const o = new IntersectionObserver(voci => setVicino(voci[voci.length - 1].isIntersecting), { root: radice.current, rootMargin: `${margine}px 0px` });
    o.observe(ref.current);
    return () => o.disconnect();
  }, [ref, radice, margine]);
  return vicino;
}

/** Disegna su un foglio a parte e lo versa alla fine: durante lo zoom resta a vista quello di prima. */
async function disegna(pagina: PDFPageProxy, canvas: HTMLCanvasElement, scala: number, giro: number, prendi: (annulla: () => void) => void) {
  const base = pagina.getViewport({ scale: scala, rotation: (pagina.rotate + giro) % 360 });
  const densita = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(PIXEL_MASSIMI / Math.max(1, base.width * base.height)));
  const vista = pagina.getViewport({ scale: scala * densita, rotation: (pagina.rotate + giro) % 360 });
  const foglio = document.createElement("canvas");
  foglio.width = Math.max(1, Math.floor(vista.width));
  foglio.height = Math.max(1, Math.floor(vista.height));
  const lavoro = pagina.render({ canvas: foglio, viewport: vista });
  prendi(() => lavoro.cancel());
  await lavoro.promise;
  canvas.width = foglio.width;
  canvas.height = foglio.height;
  canvas.getContext("2d")?.drawImage(foglio, 0, 0);
}

function Pagina({ doc, numero, scala, giro, misura, radice, testi, onTesto }: {
  doc: PDFDocumentProxy; numero: number; scala: number; giro: number; misura: Misura;
  radice: RefObject<HTMLDivElement | null>; testi: Map<number, HTMLElement[]>; onTesto: () => void;
}) {
  const t = useT();
  const foglio = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const testo = useRef<HTMLDivElement>(null);
  const vicino = useVicino(foglio, radice, 700);

  useEffect(() => {
    if (!vicino || scala <= 0) return;
    let finito = false;
    let annulla: () => void = () => undefined;
    const livello = testo.current;
    void (async () => {
      const pagina = await doc.getPage(numero);
      if (finito || !canvas.current) return;
      await disegna(pagina, canvas.current, scala, giro, f => { annulla = f; });
      if (finito || !livello) return;
      const [{ TextLayer }, contenuto] = await Promise.all([import("pdfjs-dist"), pagina.getTextContent()]);
      if (finito) return;
      livello.replaceChildren();
      const strato = new TextLayer({ textContentSource: contenuto, container: livello, viewport: pagina.getViewport({ scale: scala, rotation: (pagina.rotate + giro) % 360 }) });
      annulla = () => strato.cancel();
      await strato.render();
      if (finito) return;
      testi.set(numero, strato.textDivs);
      onTesto();
    })().catch(e => {
      if (!finito && e?.name !== "RenderingCancelledException" && e?.name !== "AbortException") console.error("[visore-pdf] pagina non disegnata", numero, e);
    });
    return () => { finito = true; annulla(); testi.delete(numero); livello?.replaceChildren(); };
  }, [doc, numero, scala, giro, vicino, testi, onTesto]);

  return <div ref={foglio} data-pagina={numero} role="img" aria-label={t("Pagina {n} di {totale}", { n: String(numero), totale: String(doc.numPages) })}
    className="pdf-viewer-foglio mx-auto shrink-0" style={{ width: misura.w * scala, height: misura.h * scala, ["--total-scale-factor" as string]: scala }}>
    {vicino && <canvas ref={canvas} aria-hidden="true" />}
    <div ref={testo} className="pdf-viewer-testo" />
  </div>;
}

function Miniatura({ doc, numero, giro, misura, attiva, radice, onClick }: {
  doc: PDFDocumentProxy; numero: number; giro: number; misura: Misura; attiva: boolean; radice: RefObject<HTMLDivElement | null>; onClick: () => void;
}) {
  const t = useT();
  const bottone = useRef<HTMLButtonElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const vicino = useVicino(bottone, radice, 300);
  useEffect(() => {
    if (!vicino) return;
    let finito = false;
    let annulla: () => void = () => undefined;
    void doc.getPage(numero).then(p => finito || !canvas.current ? undefined : disegna(p, canvas.current, LARGHEZZA_MINIATURA / misura.w, giro, f => { annulla = f; })).catch((): void => undefined);
    return () => { finito = true; annulla(); };
  }, [doc, numero, giro, misura.w, vicino]);
  // La miniatura segue la pagina che si sta leggendo, senza muovere altro che la sua colonna.
  useEffect(() => {
    const el = bottone.current, colonna = radice.current;
    if (!attiva || !el || !colonna) return;
    if (el.offsetTop < colonna.scrollTop || el.offsetTop + el.offsetHeight > colonna.scrollTop + colonna.clientHeight) colonna.scrollTo?.({ top: el.offsetTop - colonna.clientHeight / 3 });
  }, [attiva, radice]);
  return <button ref={bottone} type="button" onClick={onClick} aria-label={t("Pagina {n}", { n: numero })} aria-current={attiva ? "page" : undefined}
    className={cn("tap-compact flex w-full shrink-0 flex-col items-center gap-1 rounded-lg px-2 pb-1 pt-2 text-[11px] tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
      attiva ? "bg-orange-50 font-semibold text-orange-700 dark:bg-orange-500/15 dark:text-orange-300" : "text-muted-foreground hover:bg-muted")}>
    <span className={cn("pdf-viewer-foglio block overflow-hidden", attiva && "outline outline-2 outline-offset-1 outline-orange-500")} style={{ width: LARGHEZZA_MINIATURA, height: LARGHEZZA_MINIATURA * misura.h / misura.w }}>
      {vicino && <canvas ref={canvas} aria-hidden="true" />}
    </span>
    {numero}
  </button>;
}

function Comando({ icona: Icona, nome, className, ...props }: { icona: LucideIcon; nome: string } & ComponentProps<typeof Button>) {
  return <Button type="button" variant="ghost" size="icon" title={nome} aria-label={nome} className={cn("tap-compact h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground aria-pressed:bg-orange-50 aria-pressed:text-orange-700 dark:aria-pressed:bg-orange-500/15 dark:aria-pressed:text-orange-300 max-sm:h-10 max-sm:w-10", className)} {...props}>
    <Icona className="size-4" aria-hidden="true" />
  </Button>;
}
const Stacco = () => <span className="mx-1 h-4 w-px shrink-0 bg-border" aria-hidden="true" />;

export interface PdfViewerProps {
  /** Legge o genera il PDF. Si richiama quando cambia `chiave` e con «Riprova». */
  leggi: () => Promise<Blob>;
  chiave: string;
  nomeFile: string;
  /** Falso dove lo scarico ha già il suo pulsante, con le sue regole. */
  conScarica?: boolean;
  /** Altri comandi, in fondo alla barra. */
  azioni?: ReactNode;
  className?: string;
}

export function PdfViewer({ leggi, chiave, nomeFile, conScarica = true, azioni, className }: PdfViewerProps) {
  const t = useT();
  const radice = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const colonna = useRef<HTMLDivElement>(null);
  const leggiRef = useRef(leggi);
  useEffect(() => { leggiRef.current = leggi; });

  const [tentativo, setTentativo] = useState(0);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [aperto, setAperto] = useState<{ doc: PDFDocumentProxy; misure: Misura[] } | null>(null);
  const [errore, setErrore] = useState<string | null>(null);
  const [spazio, setSpazio] = useState<Misura>({ w: 0, h: 0 });
  const [larghezza, setLarghezza] = useState(0);
  const [zoom, setZoom] = useState<Zoom>("auto");
  const [giri, setGiri] = useState<Record<number, number>>({});
  const [attiva, setAttiva] = useState(1);
  const [bozza, setBozza] = useState<string | null>(null);
  const [colonnaScelta, setColonnaScelta] = useState<boolean | null>(null);

  const doc = aperto?.doc ?? null;
  const pagine = doc?.numPages ?? 0;
  const stretto = larghezza > 0 && larghezza < 640;
  const colonnaAperta = pagine > 0 && (colonnaScelta ?? (pagine > 1 && larghezza >= 820));

  useEffect(() => {
    let finito = false;
    let letto = false;
    let chiudi: () => void = () => undefined;
    void (async () => {
      await Promise.resolve();
      if (finito) return;
      setAperto(null); setErrore(null); setBlob(null); setGiri({}); setAttiva(1);
      const file = await leggiRef.current();
      if (finito) return;
      letto = true;
      setBlob(file);
      const [pdfjs, data] = await Promise.all([caricaPdfJsBrowser(), file.arrayBuffer()]);
      if (finito) return;
      const lavoro = pdfjs.getDocument({ data });
      chiudi = () => { void lavoro.destroy().catch((): void => undefined); };
      const d = await lavoro.promise;
      const misure = await Promise.all(Array.from({ length: d.numPages }, async (_, i) => {
        const v = (await d.getPage(i + 1)).getViewport({ scale: 1 });
        return { w: v.width, h: v.height };
      }));
      if (!finito) setAperto({ doc: d, misure });
    })().catch(e => {
      if (finito) return;
      console.error("[visore-pdf] PDF non aperto", e);
      // I messaggi di chi legge il file sono per l'utente; quelli di pdf.js sono tecnici e in inglese.
      setErrore(!letto && e instanceof Error && e.message ? e.message : "Anteprima non disponibile");
    });
    return () => { finito = true; chiudi(); };
  }, [chiave, tentativo]);

  useEffect(() => {
    const r = radice.current, a = area.current;
    if (!r || !a) return;
    const misura = () => { setLarghezza(r.clientWidth); setSpazio({ w: a.clientWidth, h: a.clientHeight }); };
    misura();
    if (typeof ResizeObserver === "undefined") return;
    const o = new ResizeObserver(misura);
    o.observe(r); o.observe(a);
    return () => o.disconnect();
  }, []);

  const misure = useMemo(() => (aperto?.misure ?? []).map((m, i) => (giri[i + 1] ?? 0) % 180 ? { w: m.h, h: m.w } : m), [aperto, giri]);
  const bordo = stretto ? 8 : SPAZIO;
  const scala = useMemo(() => {
    if (typeof zoom === "number") return zoom;
    const riferimento = aperto?.misure[0];
    if (!riferimento || spazio.w <= bordo * 2) return 0;
    const perLargo = (spazio.w - bordo * 2) / riferimento.w;
    if (zoom === "larghezza") return perLargo;
    if (zoom === "pagina") return Math.min(perLargo, (spazio.h - bordo * 2) / riferimento.h);
    return Math.min(perLargo, SCALA_INIZIALE_MASSIMA);
  }, [zoom, aperto, spazio, bordo]);

  /** Dove comincia ogni pagina, dentro l'area che scorre. */
  const inizi = useMemo(() => {
    const qui: number[] = [];
    misure.forEach((_, i) => qui.push(i ? qui[i - 1] + misure[i - 1].h * scala + SPAZIO : bordo));
    return qui;
  }, [misure, scala, bordo]);

  // Cambiando zoom o larghezza si resta sul punto che si stava leggendo.
  const punto = useRef({ pagina: 1, frazione: 0 });
  const segnaPunto = useCallback(() => {
    const a = area.current;
    if (!a || !inizi.length) return;
    let i = inizi.findIndex((y, n) => a.scrollTop < y + misure[n].h * scala);
    if (i < 0) i = inizi.length - 1;
    punto.current = { pagina: i + 1, frazione: (a.scrollTop - inizi[i]) / Math.max(1, misure[i].h * scala) };
    const centro = a.scrollTop + a.clientHeight * 0.4;
    const inFondo = a.scrollTop > 0 && a.scrollTop + a.clientHeight >= a.scrollHeight - 2;
    let vista = 1;
    inizi.forEach((y, n) => { if (y <= centro) vista = n + 1; });
    setAttiva(inFondo ? inizi.length : vista);
  }, [inizi, misure, scala]);
  useLayoutEffect(() => {
    const a = area.current;
    if (!a || !inizi.length || scala <= 0) return;
    const { pagina, frazione } = punto.current;
    const i = Math.min(inizi.length, pagina) - 1;
    a.scrollTop = pagina === 1 && frazione <= 0 ? 0 : inizi[i] + frazione * misure[i].h * scala;
  }, [inizi, misure, scala]);
  useEffect(() => { punto.current = { pagina: 1, frazione: 0 }; }, [chiave, tentativo]);

  const vaiA = useCallback((pagina: number, y = 0) => {
    const n = Math.min(Math.max(1, pagina), inizi.length);
    if (!area.current || !n) return;
    area.current.scrollTop = Math.max(0, inizi[n - 1] - 12 + y);
    setAttiva(n);
  }, [inizi]);

  const ingrandisci = useCallback((verso: 1 | -1) => {
    const prossimo = verso > 0 ? PASSI_ZOOM.find(p => p > scala + 0.01) : [...PASSI_ZOOM].reverse().find(p => p < scala - 0.01);
    if (prossimo) setZoom(prossimo);
  }, [scala]);
  // Pizzico sul trackpad, o Ctrl e rotella: ingrandisce il documento, non tutta la pagina del browser.
  useEffect(() => {
    const a = area.current;
    if (!a) return;
    const rotella = (e: WheelEvent) => {
      if (!e.ctrlKey || scala <= 0) return;
      e.preventDefault();
      setZoom(Math.min(3, Math.max(0.25, +(scala * Math.exp(-e.deltaY / 200)).toFixed(3))));
    };
    a.addEventListener("wheel", rotella, { passive: false });
    return () => a.removeEventListener("wheel", rotella);
  }, [scala]);
  const ruota = (gradi: number) => setGiri(g => ({ ...g, [attiva]: ((g[attiva] ?? 0) + gradi + 360) % 360 }));

  // — Ricerca —
  const [cercaAperta, setCercaAperta] = useState(false);
  const [frase, setFrase] = useState("");
  const [cercando, setCercando] = useState(false);
  const [risultati, setRisultati] = useState<Risultato[]>([]);
  const [indice, setIndice] = useState(0);
  const [testi] = useState(() => new Map<number, HTMLElement[]>());
  const [giroTesti, setGiroTesti] = useState(0);
  const onTesto = useCallback(() => setGiroTesti(n => n + 1), []);
  const testoPagine = useRef<{ doc: PDFDocumentProxy; pezzi: Promise<PezzoTesto[]>[]; posizioni: number[][][] } | null>(null);

  const mostra = useCallback(async (r: Risultato | undefined) => {
    if (!doc || !r) return;
    const pagina = await doc.getPage(r.pagina);
    const m = testoPagine.current?.posizioni[r.pagina - 1]?.[r.da.pezzo];
    const v = pagina.getViewport({ scale: scala, rotation: (pagina.rotate + (giri[r.pagina] ?? 0)) % 360 });
    const y = m ? v.convertToViewportPoint(m[4], m[5])[1] : 0;
    vaiA(r.pagina, Math.max(0, y - (area.current?.clientHeight ?? 0) * 0.3));
  }, [doc, scala, giri, vaiA]);
  const mostraRef = useRef(mostra);
  useEffect(() => { mostraRef.current = mostra; });

  useEffect(() => {
    if (!doc) return;
    const cercata = cercaAperta ? frase.trim() : "";
    let finito = false;
    const attesa = window.setTimeout(() => {
      if (!cercata) { setRisultati([]); setCercando(false); return; }
      setCercando(true);
      void (async () => {
        if (testoPagine.current?.doc !== doc) {
          const posizioni: number[][][] = [];
          testoPagine.current = { doc, posizioni, pezzi: Array.from({ length: doc.numPages }, async (_, i) => {
            const contenuto = await (await doc.getPage(i + 1)).getTextContent();
            const voci = contenuto.items.filter((v): v is TextItem => "str" in v);
            posizioni[i] = voci.map(v => v.transform as number[]);
            return voci.map(v => ({ testo: v.str, aCapo: v.hasEOL }));
          }) };
        }
        const tutte = await Promise.all(testoPagine.current.pezzi);
        if (finito) return;
        const trovati = tutte.flatMap((p, i) => cercaNelTesto(p, cercata).map(r => ({ ...r, pagina: i + 1 })));
        setRisultati(trovati); setIndice(0); setCercando(false);
        void mostraRef.current(trovati[0]);
      })().catch(() => { if (!finito) { setRisultati([]); setCercando(false); } });
    }, cercata ? 250 : 0);
    return () => { finito = true; window.clearTimeout(attesa); };
  }, [doc, frase, cercaAperta]);

  // L'evidenziazione la disegna il browser sopra il testo; dove non la sa fare resta il salto alla pagina.
  useEffect(() => {
    if (typeof CSS === "undefined" || !("highlights" in CSS) || typeof Highlight === "undefined" || !risultati.length) return;
    const tutti = new Highlight(), scelto = new Highlight();
    risultati.forEach((r, i) => {
      const divs = testi.get(r.pagina);
      const da = divs?.[r.da.pezzo]?.firstChild, fino = divs?.[r.fino.pezzo]?.firstChild;
      if (!da || !fino) return;
      const tratto = document.createRange();
      try {
        tratto.setStart(da, Math.min(r.da.pos, da.textContent?.length ?? 0));
        tratto.setEnd(fino, Math.min(r.fino.pos, fino.textContent?.length ?? 0));
      } catch { return; }
      (i === indice ? scelto : tutti).add(tratto);
    });
    CSS.highlights.set("pdf-trovato", tutti);
    CSS.highlights.set("pdf-trovato-attivo", scelto);
    return () => { CSS.highlights.delete("pdf-trovato"); CSS.highlights.delete("pdf-trovato-attivo"); };
  }, [risultati, indice, giroTesti, testi]);

  const scorriRisultati = (verso: 1 | -1) => {
    if (!risultati.length) return;
    const n = (indice + verso + risultati.length) % risultati.length;
    setIndice(n);
    void mostra(risultati[n]);
  };
  const chiudiRicerca = () => { setCercaAperta(false); setFrase(""); };

  const [occupato, setOccupato] = useState(false);
  const scarica = async () => {
    if (!blob || occupato) return;
    setOccupato(true);
    try { await salvaDocumento(blob, nomeFile); }
    catch { toast.error(t("Impossibile scaricare il PDF. Riprova.")); }
    finally { setOccupato(false); }
  };
  const apri = async () => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    if (!await apriDocumentoDopoAttesa(async () => url, nomeFile)) toast.error(t("Impossibile aprire il PDF. Riprova."));
  };

  const fermo = !doc;
  const confermaPagina = () => {
    const n = Number(bozza);
    if (bozza?.trim() && Number.isInteger(n)) vaiA(n);
    setBozza(null);
  };

  return <div ref={radice} data-slot="pdf-viewer" className={cn("flex h-full min-h-0 w-full flex-col overflow-hidden bg-background", className)}
    onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f" && doc) { e.preventDefault(); setCercaAperta(true); } }}>
    <div role="toolbar" aria-label="PDF" className="flex min-h-11 shrink-0 items-center gap-0.5 overflow-x-auto border-b bg-background px-2 py-1 [scrollbar-width:none]">
      <Comando icona={PanelLeft} nome={t("Pagine")} aria-pressed={colonnaAperta} disabled={fermo} onClick={() => setColonnaScelta(!colonnaAperta)} />
      <div className="flex shrink-0 items-center gap-1 whitespace-nowrap px-1 text-[13px] tabular-nums text-muted-foreground">
        <input aria-label={t("Pagina")} inputMode="numeric" disabled={fermo} value={bozza ?? String(attiva)} style={{ minHeight: 0 }}
          className="h-7 w-10 rounded-md border bg-background px-1 text-center text-[13px] font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          onFocus={e => { setBozza(String(attiva)); e.currentTarget.select(); }} onChange={e => setBozza(e.target.value.replace(/\D/g, ""))}
          onBlur={confermaPagina} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} />
        <span>/ {pagine || "–"}</span>
      </div>
      <span className="min-w-1 flex-1" />
      {!stretto && <Comando icona={RotateCcw} nome={t("Ruota a sinistra")} disabled={fermo} onClick={() => ruota(-90)} />}
      <Comando icona={RotateCw} nome={t("Ruota a destra")} disabled={fermo} onClick={() => ruota(90)} />
      <Stacco />
      {!stretto && <Comando icona={CircleMinus} nome={t("Riduci")} disabled={fermo || scala <= PASSI_ZOOM[0]} onClick={() => ingrandisci(-1)} />}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" size="sm" disabled={fermo} aria-label={t("Zoom")} className="tap-compact h-8 min-w-[4.25rem] shrink-0 gap-1 px-2 text-[13px] font-medium tabular-nums max-sm:h-10">
            {Math.round((scala || 1) * 100)}%<ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setZoom("larghezza")}>{t("Adatta alla larghezza")}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setZoom("pagina")}>{t("Adatta alla pagina")}</DropdownMenuItem>
          <DropdownMenuSeparator />
          {PASSI_ZOOM.slice(1).map(p => <DropdownMenuItem key={p} className="tabular-nums" onSelect={() => setZoom(p)}>{p * 100}%</DropdownMenuItem>)}
        </DropdownMenuContent>
      </DropdownMenu>
      {!stretto && <Comando icona={CirclePlus} nome={t("Ingrandisci")} disabled={fermo || scala >= PASSI_ZOOM[PASSI_ZOOM.length - 1]} onClick={() => ingrandisci(1)} />}
      <Stacco />
      <Comando icona={Search} nome={t("Cerca nel PDF")} aria-pressed={cercaAperta} disabled={fermo} onClick={() => cercaAperta ? chiudiRicerca() : setCercaAperta(true)} />
      <Comando icona={ExternalLink} nome={t("Apri in una scheda")} disabled={!blob} onClick={() => void apri()} />
      {conScarica && <Comando icona={Download} nome={t("Scarica PDF")} disabled={!blob || occupato} onClick={() => void scarica()} />}
      {azioni && <><Stacco />{azioni}</>}
    </div>

    {cercaAperta && <div role="search" className="flex shrink-0 items-center gap-1 border-b bg-muted/40 px-2 py-1.5">
      <input autoFocus data-esc-locale aria-label={t("Cerca nel PDF")} placeholder={t("Cerca nel PDF")} value={frase} onChange={e => setFrase(e.target.value)} style={{ minHeight: 0 }}
        className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:max-w-xs"
        onKeyDown={e => {
          if (e.key === "Escape") chiudiRicerca();
          if (e.key === "Enter") { e.preventDefault(); scorriRisultati(e.shiftKey ? -1 : 1); }
        }} />
      <span role="status" className="min-w-16 shrink-0 px-1 text-center text-xs tabular-nums text-muted-foreground">
        {!frase.trim() ? "" : cercando ? <Loader2 className="mx-auto size-3.5 animate-spin" aria-label={t("Ricerca in corso…")} /> : risultati.length ? `${indice + 1} / ${risultati.length}` : t("Nessun risultato")}
      </span>
      <Comando icona={ChevronUp} nome={t("Precedente")} disabled={!risultati.length} onClick={() => scorriRisultati(-1)} />
      <Comando icona={ChevronDown} nome={t("Successiva")} disabled={!risultati.length} onClick={() => scorriRisultati(1)} />
      <Comando icona={X} nome={t("Chiudi")} onClick={chiudiRicerca} />
    </div>}

    <div className="relative flex min-h-0 flex-1 overflow-hidden bg-slate-100 dark:bg-neutral-950">
      {colonnaAperta && aperto && <div ref={colonna} role="group" aria-label={t("Pagine")}
        className={cn("relative flex w-[132px] shrink-0 flex-col gap-1.5 overflow-y-auto border-r bg-background p-2 [scrollbar-width:thin]", stretto && "absolute inset-y-0 left-0 z-10 shadow-xl")}>
        {misure.map((m, i) => <Miniatura key={i} doc={aperto.doc} numero={i + 1} giro={giri[i + 1] ?? 0} misura={m} attiva={attiva === i + 1} radice={colonna}
          onClick={() => { vaiA(i + 1); if (stretto) setColonnaScelta(false); }} />)}
      </div>}
      <div ref={area} tabIndex={0} aria-label={nomeFile} data-pdf-scroll-container onScroll={segnaPunto} className="min-h-0 min-w-0 flex-1 overflow-auto focus-visible:outline-none">
        {aperto && scala > 0 && <div className="flex w-max min-w-full flex-col" style={{ gap: SPAZIO, padding: bordo }}>
          {misure.map((m, i) => <Pagina key={i} doc={aperto.doc} numero={i + 1} scala={scala} giro={giri[i + 1] ?? 0} misura={m} radice={area} testi={testi} onTesto={onTesto} />)}
        </div>}
      </div>
      {!aperto && !errore && <div role="status" className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden="true" />{t("Caricamento PDF…")}</div>}
      {errore && <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm">
        <AlertCircle className="size-6 text-destructive" aria-hidden="true" />
        <p className="max-w-sm">{t(errore)}</p>
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => setTentativo(n => n + 1)}>{t("Riprova")}</Button>
          {blob && conScarica && <Button type="button" size="sm" variant="outline" onClick={() => void scarica()}>{t("Scarica PDF")}</Button>}
        </div>
      </div>}
      {stretto && pagine > 1 && <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center rounded-full border bg-background/95 shadow-lg">
        <Comando icona={ChevronLeft} nome={t("Pagina precedente")} disabled={attiva <= 1} onClick={() => vaiA(attiva - 1)} />
        <span className="px-1 text-xs tabular-nums">{attiva} / {pagine}</span>
        <Comando icona={ChevronRight} nome={t("Pagina successiva")} disabled={attiva >= pagine} onClick={() => vaiA(attiva + 1)} />
      </div>}
    </div>
  </div>;
}
