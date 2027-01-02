import { useState } from "react";
import { MousePointerClick } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import type { DettaglioGuida } from "@/lib/guide/archivio";

type Punto = { indice: number; x: number; y: number; src: string };
export function ProvaTu({ id, guida, foto }: { id: string; guida: DettaglioGuida; foto: Record<number,string> }) {
  const budget = id === "costi-commessa-preparare-budget";
  const punti: Punto[] = (guida.schermate ?? []).flatMap((m, indice) =>
    m?.length === 3 && m[1]>=0 && m[1]<=1 && m[2]>=0 && m[2]<=1 && !guida.immagini?.[indice]
      ? [{indice, x:m[1], y:m[2], src:foto[indice]}] : []);
  if (!budget && (!punti.length || punti.some(p => !p.src))) return null;
  return <Dialog>
    <DialogTrigger asChild><Button type="button" className="w-full gap-2 bg-orange-700 text-white hover:bg-orange-800">
      <MousePointerClick aria-hidden className="size-4"/> Prova tu
    </Button></DialogTrigger>
    <DialogContent className="max-h-[95dvh] w-[96vw] max-w-5xl overflow-y-auto">
      <DialogTitle>Prova tu · {budget ? "Noleggio per due giorni" : "Trova i comandi"}</DialogTitle>
      <DialogDescription>Simulazione con dati di esempio. Nessuna modifica al gestionale.</DialogDescription>
      {budget ? <Noleggio/> : <Allenamento punti={punti} passi={guida.passi}/>}
    </DialogContent>
  </Dialog>;
}

function Noleggio() {
  const [prezzo, cambia] = useState("");
  const [giorno, tariffa] = useState(true);
  const [seconda, confronta] = useState(false);
  const valore = Number(prezzo.replace(",", "."));
  const valido = /^\d{1,6}([.,]\d{1,2})?$/.test(prezzo);
  const ok = valore === 40 && giorno !== seconda;
  return <div className="space-y-4">
    <p>{seconda ? "Ora il fornitore chiede 40 € per entrambi i giorni. Cambia la tariffa." : "Dal 18 al 19 gennaio compreso. Imposta il noleggio a 40 € al giorno."}</p>
    <div className="grid gap-3 rounded-xl bg-muted p-4 sm:grid-cols-3">
      <label>Importo €<input inputMode="decimal" value={prezzo} onChange={e=>cambia(e.target.value)} className="block h-11 w-full rounded-lg border bg-background px-3"/></label>
      <label>Tariffa<select value={giorno?"giorno":"totale"} onChange={e=>tariffa(e.target.value==="giorno")} className="block h-11 w-full rounded-lg border bg-background px-3">
        <option value="giorno">Al giorno</option><option value="totale">Totale concordato</option>
      </select></label>
      <div>Totale previsto<output className="block text-2xl font-bold">{valido ? (valore*(giorno?2:1)).toLocaleString("it-IT",{style:"currency",currency:"EUR"}) : "—"}</output></div>
    </div>
    <p role="status">{ok ? seconda ? "Esatto! Il totale concordato resta 40 € invece di 80 €." : "Esatto! 2 giorni × 40 € = 80 €." : valore !== 40 ? "Inserisci 40 come importo." : seconda ? "Al giorno moltiplica il costo per due." : "Scegli Al giorno per conteggiare le due giornate."}</p>
    <Button type="button" disabled={!ok} onClick={()=>{ if(seconda){ cambia(""); tariffa(true); } confronta(!seconda); }}>{seconda?"Riprova":"Confronta le tariffe"}</Button>
  </div>;
}

function Allenamento({ punti, passi }: { punti: Punto[]; passi: string[] }) {
  const [n, vai] = useState(0);
  const [zoom, ingrandisci] = useState(false);
  const [aiuto, mostra] = useState(false);
  const [errore, avvisa] = useState(false);
  const p = punti[n];
  function cambia(i: number) { vai(i); ingrandisci(false); mostra(false); avvisa(false); }
  if (!p) return <div role="status">Hai trovato tutti i comandi. <Button type="button" onClick={()=>cambia(0)}>Riprova</Button></div>;
  return <div className="space-y-3">
    <p aria-live="polite"><strong>Punto {n+1} di {punti.length} · Passo {p.indice+1}</strong> {passi[p.indice]}</p>
    <div className="mx-auto w-fit max-w-full overflow-hidden rounded-lg border">
      <div className="relative" style={zoom ? {transform:"scale(2.5)",transformOrigin:`${Math.max(0, Math.min(100,(p.x*250-50)/1.5))}% ${Math.max(0, Math.min(100,(p.y*250-50)/1.5))}%`} : undefined}>
      <img className="max-h-[54dvh] w-auto max-w-full cursor-crosshair" draggable={false} src={p.src}
        alt={`Schermata del passo ${p.indice+1}`} onClick={()=>avvisa(true)}/>
      <button type="button" aria-label="Attiva il comando indicato" onClick={()=>cambia(n+1)}
        style={{left:p.x*100+"%",top:p.y*100+"%"}}
        className={"absolute " + (zoom?"size-4 ":"size-11 ") + " -translate-x-1/2 -translate-y-1/2 rounded-full focus-visible:ring-4 focus-visible:ring-blue-600 " + (aiuto?"bg-orange-500/30 ring-4 ring-orange-600":"")}/>
      </div>
    </div>
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" variant="outline" aria-pressed={zoom} onClick={()=>ingrandisci(!zoom)}>{zoom?"Vista intera":"Ingrandisci zona"}</Button>
      <Button type="button" variant="outline" disabled={!n} onClick={()=>cambia(n-1)}>Indietro</Button>
      <Button type="button" variant="outline" aria-pressed={aiuto} onClick={()=>mostra(!aiuto)}>{aiuto?"Nascondi suggerimento":"Mostrami dove"}</Button>
      <span role="status">{errore?"Riprova oppure chiedi un suggerimento.":"Premi il comando nella schermata."}</span>
    </div>
  </div>;
}
