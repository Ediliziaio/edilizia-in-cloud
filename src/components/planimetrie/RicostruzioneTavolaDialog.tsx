import { useMemo, useState } from "react";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import { preparaRicostruzioneTavola, evidenzaLetturaTavola, type EsitoRicostruzioneTavola } from "@/lib/planimetrie/ricostruzioneTavola";
import { ETICHETTE_TAVOLA } from "@/lib/planimetrie/letturaAssistita";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function RicostruzioneTavolaDialog({ documento, livelloId, scalaIndicativa, tavola, onClose, onApplica }: {
  documento: Planimetria; livelloId: string; scalaIndicativa: boolean;
  tavola?: string;
  onClose: () => void; onApplica: (esito: EsitoRicostruzioneTavola) => void;
}) {
  const t = useT();
  const candidati = documento.livelli.find(l=>l.id===livelloId)?.letturaAssistita?.elementi.filter(e=>e.stato==="da_verificare") ?? [];
  const [selezionati,setSelezionati] = useState<string[]>([]);
  const risultato = useMemo(() => {
    if (!selezionati.length) return null;
    try { return preparaRicostruzioneTavola(documento,livelloId,selezionati,scalaIndicativa); }
    catch (e) { return { errore: e instanceof Error ? e.message : "Anteprima non disponibile." }; }
  },[documento,livelloId,selezionati,scalaIndicativa]);
  const nomi = new Map(candidati.map(e=>[e.id,e.nome || ETICHETTE_TAVOLA[e.tipo]+" · "+e.id]));
  const pianoAnteprima = risultato && !("errore" in risultato) ? risultato.documento.livelli.find(l=>l.id===livelloId) : undefined;
  const riferimento = pianoAnteprima?.ricalco;
  const pixel = (p:{x:number;y:number})=>({x:(p.x-riferimento!.x)/riferimento!.larghezzaCm*1000,y:(riferimento!.y-p.y)/riferimento!.larghezzaCm*1000});
  return <Dialog open onOpenChange={open=>{if(!open)onClose();}}><DialogContent className="max-w-5xl">
    <DialogHeader><DialogTitle>{t("Ricostruisci gli elementi selezionati")}</DialogTitle>
      <DialogDescription>{t("Confronta le evidenze sulla tavola prima di selezionarle. Il gestionale inserisce prima i muri, poi i vani e le altre dotazioni. Gli elementi non applicabili restano da verificare.")}</DialogDescription>
    </DialogHeader>
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" onClick={()=>setSelezionati(candidati.filter(e=>e.tipo!=="terrazzo" && !(e.tipo==="locale" && /terraz|balcon|porch|terrace|portico/i.test(e.nome ?? ""))).map(e=>e.id))}>{t("Seleziona elementi interni")}</Button>
      <Button variant="ghost" size="sm" onClick={()=>setSelezionati([])}>{t("Svuota selezione")}</Button>
    </div>
    <div className="grid gap-3 md:grid-cols-2">
    <div className="max-h-[40dvh] overflow-auto space-y-2 rounded border p-2">
      {candidati.map(e=><label key={e.id} className="flex items-start gap-2 rounded p-2 hover:bg-muted">
        <input type="checkbox" className="mt-1" checked={selezionati.includes(e.id)} onChange={v=>setSelezionati(ids=>v.target.checked?[...ids,e.id]:ids.filter(id=>id!==e.id))}/>
        <span><span className="block text-sm font-medium">{nomi.get(e.id)}</span><span className="block text-xs text-muted-foreground">{t(evidenzaLetturaTavola(e))}</span></span>
      </label>)}
    </div>
    <figure className="max-h-[40dvh] overflow-auto rounded border bg-muted/20 p-2">
      {riferimento && pianoAnteprima ? <>
        <svg viewBox={`0 0 1000 ${1000*riferimento.proporzione}`} className="mx-auto max-h-[35dvh] w-full" role="img" aria-label={t("Anteprima del modello sulla tavola originale")}>
          {tavola && <image href={tavola} width={1000} height={1000*riferimento.proporzione} opacity={.45}/>}
          {pianoAnteprima.fatto.locali.map(l=><polygon key={l.id} points={l.contorno.map(p=>{const a=pixel(p);return a.x+","+a.y;}).join(" ")}
            fill="rgba(37,99,235,.12)" stroke="#2563eb" strokeWidth={1.5}/>)}
          {pianoAnteprima.fatto.muri.filter(m=>m.stato!=="da_demolire").map(m=>{const a=pixel(m.p1),b=pixel(m.p2);return <line key={m.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#2563eb" strokeWidth={Math.max(1.5,m.spessore/riferimento.larghezzaCm*1000)} strokeOpacity={.7}/>;})}
          {pianoAnteprima.fatto.aperture.map(a=>{const m=pianoAnteprima.fatto.muri.find(m=>m.id===a.muroId);if(!m)return null;const len=Math.hypot(m.p2.x-m.p1.x,m.p2.y-m.p1.y);if(!len)return null;
            const inizio=pixel({x:m.p1.x+(m.p2.x-m.p1.x)*a.offset/len,y:m.p1.y+(m.p2.y-m.p1.y)*a.offset/len});
            const fine=pixel({x:m.p1.x+(m.p2.x-m.p1.x)*(a.offset+a.larghezza)/len,y:m.p1.y+(m.p2.y-m.p1.y)*(a.offset+a.larghezza)/len});
            return <line key={a.id} x1={inizio.x} y1={inizio.y} x2={fine.x} y2={fine.y} stroke="#059669" strokeWidth={Math.max(3,m.spessore/riferimento.larghezzaCm*1000+1)}/>;})}
        </svg>
        <figcaption className="text-xs text-muted-foreground">{t("Blu: muri e contorni ricostruiti. Verde: vani. Confronta sempre con l’immagine originale.")}</figcaption>
      </> : <p className="p-3 text-sm text-muted-foreground">{t("Seleziona gli elementi per vedere il modello sovrapposto alla tavola.")}</p>}
    </figure>
    </div>
    {risultato && ("errore" in risultato ? <p role="alert">{t(risultato.errore)}</p> : <div className="space-y-1 text-sm" role="status">
      <p>{t("Anteprima: {n} elementi applicabili, {s} sospesi, {l} nuovi ambienti chiusi.",{n:risultato.applicati.length,s:risultato.sospesi.length,l:risultato.stanzeChiuse})}</p>
      {risultato.scalaIndicativa && <p className="text-orange-800">{t("Scala indicativa: il disegno resta una bozza da misurare.")}</p>}
      {risultato.avvisi.map(m=><p className="text-orange-800" key={m}>{t(m)}</p>)}
      {risultato.criticita.map(m=><p role="alert" className="text-destructive" key={m}>{t(m)}</p>)}
      {risultato.sospesi.length>0 && <details><summary>{t("Mostra elementi sospesi")}</summary><ul className="max-h-28 overflow-auto list-disc pl-4 text-xs">{risultato.sospesi.map(e=><li key={e.id}>{nomi.get(e.id)} · {t(e.motivo)}</li>)}</ul></details>}
    </div>)}
    <DialogFooter><Button variant="outline" onClick={onClose}>{t("Chiudi")}</Button>
      <Button disabled={!risultato || "errore" in risultato || !risultato.applicabile} onClick={()=>{if(risultato && !("errore" in risultato) && risultato.applicabile){onApplica(risultato);onClose();}}}>{t("Applica anteprima alla bozza")}</Button>
    </DialogFooter>
  </DialogContent></Dialog>;
}
