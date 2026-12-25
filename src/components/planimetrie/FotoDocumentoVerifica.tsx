import { UniformSelect } from "@/components/ui/uniform-select";
import { useState, type MouseEvent } from "react";
import { Maximize2, ScanLine, ZoomIn, ZoomOut } from "lucide-react";
import type { VerificaLettura, ZonaFotoDocumento } from "../../../shared/planimetrie/letturaTipi.ts";
import type { Pianta } from "./editor/adattatore";
import { MiniPiantaVerifica } from "./editor/EvidenzaVerificaPianta";
import { useBlobRef } from "./useBlobRef";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  file?: Blob; url?: string; verifiche: VerificaLettura[]; attiva?: VerificaLettura; pianta: Pianta;
  onSeleziona: (v: VerificaLettura) => void; onZone: (id: string, zone: ZonaFotoDocumento[]) => void; solaLettura?: boolean;
  compatto?: boolean;
  proporzione?: number;
  fotoRaddrizzata?: boolean;
  /** Il confronto in grande lo può aprire anche la scheda della domanda. */
  grandeAperta?: boolean;
  onGrande?: (aperta: boolean) => void;
}

export function FotoDocumentoVerifica(props: Props) {
  const t = useT();
  const [apertaDaQui, setApertaDaQui] = useState(false);
  const aperta = props.grandeAperta ?? apertaDaQui, setAperta = props.onGrande ?? setApertaDaQui;
  const [zoom, setZoom] = useState(1);
  const zone = props.attiva?.zoneFoto ?? [];
  const ritaglio = !!zone.length && !props.compatto;
  return <>
    <div className="flex items-center justify-between gap-2 border-b px-3 py-1"><h3 className="text-sm font-semibold">{props.fotoRaddrizzata ? t("Foto raddrizzata") : t("Documento originale")}</h3><div className="flex gap-1">
      {!ritaglio && <><Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label={t("Riduci foto")} disabled={zoom <= 1} onClick={() => setZoom((n) => Math.max(1, n - 0.5))}><ZoomOut className="h-4 w-4" /></Button>
      <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label={t("Ingrandisci foto")} disabled={zoom >= 4} onClick={() => setZoom((n) => Math.min(4, n + 0.5))}><ZoomIn className="h-4 w-4" /></Button></>}
      <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label={t("Apri foto grande e confronto")} onClick={() => setAperta(true)}><Maximize2 className="h-4 w-4" /></Button>
    </div></div>
    {ritaglio ? <div className="grid max-h-[calc(10rem-var(--foto-cede,0px))] shrink-0 gap-1 overflow-y-auto border-b bg-slate-50 p-2">{zone.map((zona, i) =>
      <RitaglioFoto key={props.attiva!.id + i} file={props.file} url={props.url} zona={zona} indice={i + 1} />)}</div> : <div className={props.compatto ? "h-[128px] shrink-0 overflow-auto bg-slate-100 p-1.5" : "h-[calc(clamp(8rem,33.33%,16rem)-var(--foto-cede,0px))] shrink-0 overflow-auto bg-slate-100 p-2 max-lg:h-[calc(clamp(8rem,100dvh-28.25rem,12rem)-var(--foto-cede,0px))]"}><FotoConZone {...props} zoom={zoom} /></div>}
    <Dialog open={aperta} onOpenChange={setAperta}><DialogContent className="flex max-h-[95dvh] w-[96vw] max-w-7xl flex-col gap-3 overflow-hidden p-4 sm:p-5">
      <DialogHeader><DialogTitle>{t("Foto e pianta a confronto")}</DialogTitle><DialogDescription>{t("Ingrandisci il foglio e confronta la quota evidenziata. Segnare una zona della foto non conferma la misura.")}</DialogDescription></DialogHeader>
      <div className="min-w-48 space-y-1 text-xs"><label htmlFor="quota-confronto-foto" className="font-medium">{t("Quota da confrontare")}</label><UniformSelect id="quota-confronto-foto" className="h-9 w-full rounded-md border bg-background px-2" value={props.attiva?.id ?? ""} onChange={(e) => { const v = props.verifiche.find((v) => v.id === e.target.value); if (v) props.onSeleziona(v); }}><option value="" disabled>{t("Scegli un controllo")}</option>{props.verifiche.map((v) => <option key={v.id} value={v.id}>{v.descrizione}</option>)}</UniformSelect></div>
      <ConfrontoGrande {...props} />
    </DialogContent></Dialog>
  </>;
}

function RitaglioFoto({ file, url, zona, indice }: { file?: Blob; url?: string; zona: ZonaFotoDocumento; indice: number }) {
  const t = useT();
  const ref = useBlobRef<HTMLImageElement>(file, "src");
  const [proporzione, setProporzione] = useState<number>();
  // Usa le dimensioni native anche sui fogli verticali. Un piccolo bordo
  // mantiene leggibili simboli e decimali sul limite del rettangolo OCR.
  const x = Math.max(0, zona.x - .008), y = Math.max(0, zona.y - .004);
  const w = Math.min(1, zona.x + zona.larghezza + .008) - x;
  const h = Math.min(1, zona.y + zona.altezza + .004) - y;
  return <div className="relative mx-auto w-full overflow-hidden rounded border bg-white" style={{ aspectRatio: proporzione ? proporzione * w / h : 4, maxWidth: proporzione ? Math.min(580, 116 * proporzione * w / h) : undefined }}>
    <img ref={ref} alt={t("Ritaglio del documento · zona {indice}", { indice })} src={file ? undefined : url}
      onLoad={e => { const img = e.currentTarget; if (img.naturalHeight) setProporzione(img.naturalWidth / img.naturalHeight); }}
      className="absolute left-0 top-0 block max-w-none" style={{ width: `${100 / w}%`, transform: `translate(${-x * 100}%, ${-y * 100}%)` }} />
  </div>;
}

function ConfrontoGrande(props: Props) {
  const t = useT();
  const [zoom, setZoom] = useState(1);
  const [annota, setAnnota] = useState(false);
  return <>
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant="outline" aria-label={t("Riduci foto grande")} disabled={zoom <= 1} onClick={() => setZoom((n) => Math.max(1, n - 0.5))}><ZoomOut className="h-4 w-4" /></Button>
      <output aria-label={t("Zoom foto grande")} className="min-w-12 text-center text-xs tabular-nums">{zoom * 100}%</output>
      <Button type="button" size="sm" variant="outline" aria-label={t("Ingrandisci foto grande")} disabled={zoom >= 6} onClick={() => setZoom((n) => Math.min(6, n + 0.5))}><ZoomIn className="h-4 w-4" /></Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setZoom(1)}>{t("Adatta foto")}</Button>
      {!props.solaLettura && <><Button type="button" size="sm" variant={annota ? "secondary" : "outline"} aria-pressed={annota} disabled={!props.attiva || (props.attiva.zoneFoto?.length ?? 0) >= 8} onClick={() => setAnnota((v) => !v)}><ScanLine className="mr-1.5 h-4 w-4" />{annota ? t("Annulla selezione zona") : t("Segna quota sulla foto")}</Button>{!!props.attiva?.zoneFoto?.length && <Button type="button" size="sm" variant="ghost" onClick={() => props.onZone(props.attiva!.id, [])}>{t("Rimuovi zone della quota")}</Button>}</>}
    </div>
    {annota && <p role="status" className="rounded-md bg-orange-50 p-2 text-sm text-orange-950">{t("Tocca due angoli opposti per racchiudere la scritta sul foglio. Puoi segnare più zone per le quote discordanti. La misura resta da verificare.")}</p>}
    <div className="grid min-h-0 flex-1 gap-3 overflow-y-auto md:grid-cols-[minmax(0,1fr)_260px]">
      <div className="max-h-[62dvh] min-h-48 overflow-auto rounded-lg border bg-slate-100 p-2"><FotoConZone key={`${props.attiva?.id}:${annota}`} {...props} grande zoom={zoom} annota={annota} onFinito={() => setAnnota(false)} /></div>
      <div className="flex min-h-0 flex-col gap-2"><div className="min-h-48 flex-1"><MiniPiantaVerifica pianta={props.pianta} verifica={props.attiva} /></div><p className="text-xs text-muted-foreground">{t("Arancione: elemento o quota da confrontare. Il disegno rimane provvisorio.")}</p>{props.attiva && <p className="text-xs">{props.attiva.descrizione}</p>}{props.attiva && !props.attiva.zoneFoto?.length && <p className="text-xs text-orange-800">{t("Zona della foto non ancora collegata. Non viene indicata una posizione presunta.")}</p>}</div>
    </div>
  </>;
}

function FotoConZone({ file, url, verifiche, attiva, onSeleziona, onZone, compatto, proporzione, fotoRaddrizzata, zoom, grande, annota, onFinito }: Props & { zoom: number; grande?: boolean; annota?: boolean; onFinito?: () => void }) {
  const t = useT();
  const ref = useBlobRef<HTMLImageElement>(file, "src");
  const [inizio, setInizio] = useState<{ x: number; y: number } | null>(null);
  const [errore, setErrore] = useState("");
  const segna = (e: MouseEvent<HTMLDivElement>) => {
    if (!annota || !attiva) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const p = { x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)), y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)) };
    if (!inizio) { setInizio(p); return; }
    const zona = { x: Math.min(inizio.x, p.x), y: Math.min(inizio.y, p.y), larghezza: Math.abs(p.x - inizio.x), altezza: Math.abs(p.y - inizio.y) };
    try { onZone(attiva.id, [...(attiva.zoneFoto ?? []), zona]); setInizio(null); setErrore(""); onFinito?.(); }
    catch (e) { setErrore(e instanceof Error ? e.message : t("Zona non salvata.")); setInizio(null); }
  };
  const larghezzaCompatta = compatto && !grande && proporzione && zoom === 1 ? 115 / proporzione : undefined;
  return <><div data-testid={grande ? "foto-grande-annotabile" : "foto-con-zone"} className={`relative mx-auto ${annota ? "cursor-crosshair" : ""}`} style={{ width: larghezzaCompatta ?? (grande ? `${60 * zoom}dvh` : `${zoom * 100}%`), maxWidth: zoom === 1 ? "100%" : "none" }} onClick={segna}>
    <img ref={ref} src={file ? undefined : url} alt={fotoRaddrizzata ? (grande ? t("Foto raddrizzata ingrandita con quote") : t("Foto raddrizzata da confrontare con la pianta")) : (grande ? t("Foto originale ingrandita con quote") : t("Foto originale da confrontare con la pianta"))} className="block h-auto w-full max-w-none select-none" draggable={false}
      onLoad={e => { const area = grande ? null : e.currentTarget.parentElement?.parentElement; if (area) area.scrollTop = (area.scrollHeight - area.clientHeight) / 2; }} />
    {verifiche.flatMap((v) => (v.zoneFoto ?? []).map((z, i) => <button type="button" key={`${v.id}-${i}`} aria-label={t("Quota sulla foto: {descrizione}, zona {i}", { descrizione: String(v.descrizione ?? ""), i: i + 1 })} aria-pressed={attiva?.id === v.id} disabled={annota} onClick={(e) => { e.stopPropagation(); onSeleziona(v); }} className={`absolute min-h-1 min-w-1 rounded-sm border-2 ${annota ? "pointer-events-none" : ""} ${attiva?.id === v.id ? "border-orange-600 bg-orange-400/25 ring-2 ring-white" : "border-blue-600/70 bg-blue-300/10"}`} style={{ left: `${z.x * 100}%`, top: `${z.y * 100}%`, width: `${z.larghezza * 100}%`, height: `${z.altezza * 100}%` }} />))}
    {inizio && <span className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-orange-600" style={{ left: `${inizio.x * 100}%`, top: `${inizio.y * 100}%` }} />}
  </div>{errore && <p role="alert" className="p-2 text-xs text-red-700">{errore}</p>}</>;
}
