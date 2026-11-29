/** Prospetti orientati geograficamente e sezioni nominate selezionabili sulla pianta. */
import { useMemo, useState } from "react";
import { Download, Printer, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Switch } from "@/components/ui/switch";
import { azimutNormalizzato, disegnoInDxf, disegnoInSvg, prospetto, prospettoQuotato, riferimentoTaglio, sezioneEdificio, sguardoProspetto, type Lato, type PianoProspetto, type TaglioNominato } from "@/lib/planimetrie/prospetti";
import type { StatoPianta, Tetto } from "../../../shared/planimetrie/modello.ts";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type Scelta = Lato | "libero" | "sezione";
function scarica(nome: string, dati: Uint8Array | string, tipo: string) {
  const parte: BlobPart = typeof dati === "string" ? dati : (new Uint8Array(dati).buffer as ArrayBuffer);
  const url = URL.createObjectURL(new Blob([parte], { type: tipo }));
  const a = document.createElement("a"); a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
export interface ProspettiDialogProps {
  aperto: boolean; onChiudi: () => void; stato: StatoPianta | null; titolo: string; tetto?: Tetto | null;
  piani?: PianoProspetto[]; nord?: number; livelloId?:string; solaLettura?:boolean; tagli?: TaglioNominato[]; onTagliChange?: (tagli: TaglioNominato[]) => void;
}
export function ProspettiDialog(props: ProspettiDialogProps) {
  return props.aperto ? <ProspettiDialogAperto {...props} /> : null;
}

function ProspettiDialogAperto({ aperto, onChiudi, stato, titolo, tetto, piani, nord: nordProp, livelloId, solaLettura=false, tagli, onTagliChange }: ProspettiDialogProps) {
  const t = useT();
  const [scelta, setScelta] = useState<Scelta>("sud"), [azimut, setAzimut] = useState(180);
  const [scala, setScala] = useState(50), [quotato, setQuotato] = useState(true), [edificio, setEdificio] = useState(true);
  const [disegna, setDisegna] = useState(false), [primoPunto, setPrimoPunto] = useState<{ x: number; y: number } | null>(null);
  const nord = nordProp ?? piani?.find(p => p.nord !== undefined)?.nord;
  const piuPiani = (piani?.length ?? 0) > 1;
  const corrente=piani?.find(p=>p.id===livelloId)??piani?.find(p=>p.stato===stato);
  const selezionati = piuPiani && edificio && piani ? piani : corrente?[corrente]:stato ? [{ id: "corrente", nome: "", quota: 0, stato, tetto, nord }] : [];
  const limiti = useMemo(() => {
    const pts = (piuPiani && edificio && piani ? piani.flatMap(p => p.stato.muri) : stato?.muri ?? []).flatMap(m => [m.p1, m.p2]);
    if (!pts.length) return null;
    const minX = Math.min(...pts.map(p => p.x)), maxX = Math.max(...pts.map(p => p.x)), minY = Math.min(...pts.map(p => p.y)), maxY = Math.max(...pts.map(p => p.y));
    const margine = Math.max(maxX - minX, maxY - minY) * 0.22 + 20;
    return { minX, maxX, minY, maxY, margine, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
  }, [stato, piani, piuPiani, edificio]);
  // Ogni apertura monta una sessione nuova. I salvataggi del documento mantengono invece
  // il taglio selezionato e le modifiche locali senza risincronizzazioni durante il render.
  const [sezioni, setSezioni] = useState<TaglioNominato[]>(() => tagli ?? (limiti ? [{
    id: "sezione-a", nome: "A-A", taglio: {
      p1: { x: limiti.minX, y: limiti.cy }, p2: { x: limiti.maxX, y: limiti.cy },
    },
  }] : []));
  const [idTaglio, setIdTaglio] = useState(() => sezioni[0]?.id ?? "");
  const attiva = sezioni.find(s => s.id === idTaglio) ?? sezioni[0];
  const cambia = (nuove: TaglioNominato[]) => { setSezioni(nuove); onTagliChange?.(nuove); };
  const modifica = (campi: Partial<TaglioNominato>) => { if (attiva) cambia(sezioni.map(s => s.id === attiva.id ? { ...s, ...campi } : s)); };
  const direzione = scelta === "libero" ? { azimut } : scelta === "sezione" ? "sud" : scelta;
  const disegno = useMemo(() => {
    if (!aperto || !stato || !limiti) return null;
    if (scelta === "sezione") return attiva ? sezioneEdificio(selezionati, attiva.taglio, `Sezione ${attiva.nome}`) : null;
    if (quotato || selezionati.length > 1) return prospettoQuotato(selezionati, direzione, { nord });
    return prospetto(stato, direzione, tetto, { nord });
    // Selection and document changes intentionally recalculate geometry together.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aperto, stato, limiti, scelta, azimut, tetto, quotato, edificio, piani, nord, attiva, livelloId]);
  const svg = useMemo(() => disegno ? disegnoInSvg(disegno, scala).svg : null, [disegno, scala]);
  const base = `${(titolo || "pianta").replace(/[^\p{L}\p{N}]+/gu, "-").toLowerCase()}-${scelta === "sezione" ? `sezione-${attiva?.nome ?? ""}` : `prospetto-${scelta === "libero" ? azimut : scelta}`}`;
  const stampa = () => {
    if (!svg) return; const w = window.open("", "_blank"); if (!w) return;
    const titoloSicuro = (disegno?.titolo ?? "Disegno").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    w.document.write(`<!doctype html><title>${titoloSicuro}</title><style>@page{margin:10mm}body{margin:0}svg{max-width:100%;height:auto}</style>${svg}`);
    w.addEventListener("load", () => w.print(), { once: true });
    w.document.close();
  };
  const aggiungi = () => {
    if (!limiti || sezioni.length >= 100) return;
    let numero = 0, nome = ""; do { nome = numero < 26 ? `${String.fromCharCode(65 + numero)}-${String.fromCharCode(65 + numero)}` : `S${numero + 1}`; numero++; } while (sezioni.some(s => s.nome === nome));
    const nuova: TaglioNominato = { id: crypto.randomUUID(), nome, taglio: { p1: { x: limiti.minX, y: limiti.cy }, p2: { x: limiti.maxX, y: limiti.cy } } };
    cambia([...sezioni, nuova]); setIdTaglio(nuova.id); setDisegna(true); setPrimoPunto(null);
  };
  const clicPianta = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!limiti) return; const matrice = e.currentTarget.getScreenCTM(); if (!matrice) return;
    const point = e.currentTarget.createSVGPoint(); point.x = e.clientX; point.y = e.clientY;
    const locale = point.matrixTransform(matrice.inverse()), p = { x: Math.round(locale.x), y: Math.round(-locale.y) };
    if (scelta !== "sezione") { setAzimut(azimutNormalizzato(Math.round(Math.atan2(p.x - limiti.cx, p.y - limiti.cy) * 180 / Math.PI + (nord ?? 0)))); setScelta("libero"); return; }
    if (solaLettura || !disegna || !attiva) return;
    if (!primoPunto) { setPrimoPunto(p); return; }
    if (Math.hypot(p.x - primoPunto.x, p.y - primoPunto.y) < 1) return;
    modifica({ taglio: { p1: primoPunto, p2: p } }); setPrimoPunto(null); setDisegna(false);
  };
  const vista = sguardoProspetto(direzione, nord);
  const taglioDisegnato = attiva ? riferimentoTaglio(attiva.taglio) : null;
  const aggiornaTaglio = (angolo: number, scostamento: number) => {
    if (!attiva || !limiti) return;
    const a = angolo * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a), cx = limiti.cx - dy * scostamento, cy = limiti.cy + dx * scostamento;
    modifica({ taglio: { p1: { x: cx - dx * 100, y: cy - dy * 100 }, p2: { x: cx + dx * 100, y: cy + dy * 100 } } });
  };
  const angoloTaglio = taglioDisegnato ? Math.atan2(taglioDisegnato.asse.y, taglioDisegnato.asse.x) * 180 / Math.PI : 0;
  const offsetTaglio = taglioDisegnato && limiti ? (taglioDisegnato.origine.x - limiti.cx) * taglioDisegnato.sguardo.x + (taglioDisegnato.origine.y - limiti.cy) * taglioDisegnato.sguardo.y : 0;
  const r = limiti ? Math.max(limiti.maxX - limiti.minX, limiti.maxY - limiti.minY) / 2 + limiti.margine / 2 : 100;
  return <Dialog open={aperto} onOpenChange={v => !v && onChiudi()}><DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-5xl">
    <DialogHeader><DialogTitle>{t("Prospetti e sezioni")}</DialogTitle><DialogDescription>{t("Scegli da dove guardare l'edificio o traccia due punti sulla pianta per una sezione. Le quote seguono i piani e le misure del documento.")}</DialogDescription></DialogHeader>
    <div className="flex flex-wrap items-end gap-4"><div className="space-y-1.5"><Label>{t("Vista")}</Label><ToggleGroup type="single" value={scelta} onValueChange={v => { if (v) { setScelta(v as Scelta); setPrimoPunto(null); setDisegna(false); } }} variant="outline" size="sm">
      {(["sud", "nord", "est", "ovest"] as Lato[]).map(l => <ToggleGroupItem key={l} value={l}>{t({ sud: "Sud", nord: "Nord", est: "Est", ovest: "Ovest" }[l])}</ToggleGroupItem>)}<ToggleGroupItem value="libero">{t("Direzione libera")}</ToggleGroupItem><ToggleGroupItem value="sezione">{t("Sezioni")}</ToggleGroupItem></ToggleGroup></div>
      <div className="space-y-1.5"><Label>{t("Scala")}</Label><ToggleGroup type="single" value={String(scala)} onValueChange={v => v && setScala(Number(v))} variant="outline" size="sm"><ToggleGroupItem value="50">1:50</ToggleGroupItem><ToggleGroupItem value="100">1:100</ToggleGroupItem></ToggleGroup></div>
      {scelta !== "sezione" && <label className="flex items-center gap-2 text-sm"><Switch checked={quotato} onCheckedChange={setQuotato} />{t("Quote e dettagli")}</label>}
      {piuPiani && <label className="flex items-center gap-2 text-sm"><Switch checked={edificio} onCheckedChange={setEdificio} />{t("Tutto l'edificio")}</label>}
    </div>
    <div className="grid gap-4 md:grid-cols-[260px_1fr]"><div className="space-y-3">
      {scelta === "libero" && <div className="space-y-1"><Label htmlFor="azimut-prospetto">{t("Azimut dell'osservatore (°)")}</Label><Input id="azimut-prospetto" type="number" min={0} max={360} step={1} value={azimut} onChange={e => { if (e.target.value !== "" && Number.isFinite(e.target.valueAsNumber)) setAzimut(azimutNormalizzato(e.target.valueAsNumber)); }} /><p className="text-xs text-muted-foreground">{t("0° Nord · 90° Est · 180° Sud · 270° Ovest")}</p></div>}
      {scelta === "sezione" && <><div className="flex flex-wrap gap-1">{sezioni.map(s => <Button size="sm" variant={s.id === attiva?.id ? "default" : "outline"} key={s.id} onClick={() => { setIdTaglio(s.id); setDisegna(false); setPrimoPunto(null); }}>{s.nome}</Button>)}{!solaLettura&&<Button size="sm" variant="outline" onClick={aggiungi} disabled={sezioni.length >= 100}><Plus className="mr-1 h-3 w-3" />{t("Nuova")}</Button>}</div>
        {attiva && !solaLettura && <><Label htmlFor="nome-sezione">{t("Nome della sezione")}</Label><Input id="nome-sezione" maxLength={120} value={attiva.nome} onChange={e => modifica({ nome: e.target.value.trim() || "Sezione" })} />
          <div className="grid grid-cols-2 gap-2"><div><Label className="text-xs" htmlFor="angolo-taglio">{t("Inclinazione (°)")}</Label><Input id="angolo-taglio" type="number" value={Math.round(angoloTaglio * 10) / 10} onChange={e => { if (e.target.value !== "" && Number.isFinite(e.target.valueAsNumber)) aggiornaTaglio(e.target.valueAsNumber, offsetTaglio); }} /></div><div><Label className="text-xs" htmlFor="offset-taglio">{t("Spostamento (cm)")}</Label><Input id="offset-taglio" type="number" value={Math.round(offsetTaglio)} onChange={e => { if (e.target.value !== "" && Number.isFinite(e.target.valueAsNumber)) aggiornaTaglio(angoloTaglio, e.target.valueAsNumber); }} /></div></div><div className="flex flex-wrap gap-2"><Button size="sm" variant={disegna ? "default" : "outline"} onClick={() => { setDisegna(v => !v); setPrimoPunto(null); }}>{t("Traccia due punti")}</Button><Button size="sm" variant="outline" onClick={() => { if (!taglioDisegnato) return; const a = taglioDisegnato.origine, b = { x: a.x + taglioDisegnato.asse.x * 100, y: a.y + taglioDisegnato.asse.y * 100 }; modifica({ taglio: { p1: a, p2: b, inverti: true } }); }}>{t("Inverti sguardo")}</Button><Button size="sm" variant="outline" aria-label={t("Elimina sezione")} onClick={() => { const nuove = sezioni.filter(s => s.id !== attiva.id); cambia(nuove); setIdTaglio(nuove[0]?.id ?? ""); }}><Trash2 className="h-3 w-3" /></Button></div></>}
      </>}
      {solaLettura&&scelta==="sezione"&&<p className="text-xs text-muted-foreground">{t("Le sezioni salvate si modificano nell’editor della pianta.")}</p>}
      {limiti && <svg role="img" aria-label={t("Pianta per scegliere direzione e taglio")} viewBox={`${limiti.minX - limiti.margine} ${-limiti.maxY - limiti.margine} ${limiti.maxX - limiti.minX + 2 * limiti.margine} ${limiti.maxY - limiti.minY + 2 * limiti.margine}`} className="aspect-square w-full cursor-crosshair rounded border bg-slate-50" onClick={clicPianta}>
        {(stato?.locali ?? []).map(l => <polygon key={l.id} points={l.contorno.map(p => `${p.x},${-p.y}`).join(" ")} fill="#e2e8f0" stroke="none" />)}
        {(piuPiani && edificio && piani ? piani.flatMap(p => p.stato.muri) : stato?.muri ?? []).filter(m => m.stato !== "da_demolire").map((m, i) => <line key={`${m.id}-${i}`} x1={m.p1.x} y1={-m.p1.y} x2={m.p2.x} y2={-m.p2.y} stroke="#334155" strokeWidth={m.spessore} />)}
        {nord !== undefined && <g><line x1={limiti.minX - limiti.margine / 2} y1={-limiti.maxY} x2={limiti.minX - limiti.margine / 2 - Math.sin(nord * Math.PI / 180) * limiti.margine / 2} y2={-limiti.maxY - Math.cos(nord * Math.PI / 180) * limiti.margine / 2} stroke="#0f766e" strokeWidth={4} /><text x={limiti.minX - limiti.margine / 2 - Math.sin(nord * Math.PI / 180) * limiti.margine * .7} y={-limiti.maxY - Math.cos(nord * Math.PI / 180) * limiti.margine * .7} fontSize={22} textAnchor="middle" fill="#0f766e">N</text></g>}
        {scelta === "sezione" && taglioDisegnato ? <g><line x1={taglioDisegnato.origine.x - taglioDisegnato.asse.x * r * 2} y1={-taglioDisegnato.origine.y + taglioDisegnato.asse.y * r * 2} x2={taglioDisegnato.origine.x + taglioDisegnato.asse.x * r * 2} y2={-taglioDisegnato.origine.y - taglioDisegnato.asse.y * r * 2} stroke="#e11d48" strokeWidth={5} strokeDasharray="15 8" /><line x1={taglioDisegnato.origine.x} y1={-taglioDisegnato.origine.y} x2={taglioDisegnato.origine.x + taglioDisegnato.sguardo.x * 65} y2={-taglioDisegnato.origine.y - taglioDisegnato.sguardo.y * 65} stroke="#e11d48" strokeWidth={8} /></g> : <g><line x1={limiti.cx - vista.x * r} y1={-limiti.cy + vista.y * r} x2={limiti.cx - vista.x * r * .6} y2={-limiti.cy + vista.y * r * .6} stroke="#2563eb" strokeWidth={8} /><circle cx={limiti.cx - vista.x * r} cy={-limiti.cy + vista.y * r} r={15} fill="#2563eb" /></g>}
        {primoPunto && <circle cx={primoPunto.x} cy={-primoPunto.y} r={12} fill="#e11d48" />}
      </svg>}
      <p aria-live="polite" className="text-xs text-muted-foreground">{scelta === "sezione" ? disegna ? primoPunto ? t("Seleziona il secondo punto del taglio.") : t("Seleziona il primo punto del taglio.") : t("La linea rossa indica il taglio; il tratto corto indica lo sguardo.") : t("Seleziona sulla pianta il punto da cui osservare l'edificio.")}</p>
    </div><div className="flex min-h-64 items-center justify-center overflow-auto rounded-lg border bg-white p-2">{svg ? <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} alt={disegno?.titolo ?? t("Disegno")} className="max-h-[55vh] w-full object-contain" /> : <p className="p-6 text-sm text-muted-foreground">{t("La pianta non ha pareti da disegnare.")}</p>}</div></div>
    {disegno?.avvisi?.length ? <ul className="space-y-1 text-xs text-amber-900">{disegno.avvisi.map(a => <li key={a}>{t(a)}</li>)}</ul> : null}
    {scelta === "sezione" && <p className="text-xs text-muted-foreground">{t("Pareti tagliate in nero, pareti oltre il taglio più chiare. Le quote dei piani sono riferite allo zero dell'edificio.")}</p>}
    <DialogFooter className="flex-wrap gap-2"><Button variant="outline" disabled={!svg} onClick={() => svg && scarica(`${base}.svg`, svg, "image/svg+xml")}><Download className="mr-1.5 h-4 w-4" />SVG</Button><Button variant="outline" disabled={!disegno} onClick={() => disegno && scarica(`${base}.dxf`, disegnoInDxf(disegno), "application/dxf")}><Download className="mr-1.5 h-4 w-4" />{t("DXF (AutoCAD)")}</Button><Button disabled={!svg} onClick={stampa}><Printer className="mr-1.5 h-4 w-4" />{t("Stampa o salva PDF")}</Button></DialogFooter>
  </DialogContent></Dialog>;
}
