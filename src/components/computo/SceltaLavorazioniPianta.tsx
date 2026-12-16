import { UniformSelect } from "@/components/ui/uniform-select";
import { useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { gruppiMisureDallaPianta, importoProposto, type MisuraPropostaDallaPianta } from "@/lib/computo/computoDallaPianta";

const unita: Record<string,string> = {mq:"m²", mc:"m³", ml:"m"};
const normalizza = (testo:string) => testo.toLocaleLowerCase("it-IT").normalize("NFD").replace(/[\u0300-\u036f]/g,"");
const pagina = 40;

export function SceltaLavorazioniPianta({ misure, scelte, setScelte, bloccata, prezzi }: {
  misure: readonly MisuraPropostaDallaPianta[];
  scelte: ReadonlySet<string>;
  setScelte: Dispatch<SetStateAction<Set<string>>>;
  bloccata: boolean;
  prezzi: boolean;
}) {
  const t = useT();
  const [cerca, cercaPer] = useState("");
  const [luogo, scegliLuogo] = useState("");
  const [fase, scegliFase] = useState("");
  const [soloScelte, rivedi] = useState(false);
  const [limite, mostra] = useState(pagina);
  const righe = useMemo(()=>gruppiMisureDallaPianta(misure).map(g=>({
    ...g, testo:normalizza([g.prima.nome,g.prima.riferimento,g.prima.capitolo].join(" ")),
    costo:importoProposto(g.quantita,g.prima.prezzo),
    stima:g.misure.some(m=>m.origine==="stimata"),
  })),[misure]);
  const luoghi = [...new Set(righe.map(r=>r.prima.riferimento))].sort();
  const fasi = [...new Set(righe.map(r=>r.prima.capitolo))].sort();
  const parole = normalizza(cerca).trim().split(/\s+/);
  const selezionata = (r:typeof righe[number])=>r.misure.every(m=>scelte.has(m.chiave));
  const incluse = righe.filter(selezionata);
  const visibili = righe.filter(r=>(!luogo || luogo===r.prima.riferimento) && (!fase || fase===r.prima.capitolo)
    && (!soloScelte || selezionata(r)) && parole.every(p=>r.testo.includes(p)));
  const quotate = incluse.filter(r=>r.costo!=null);
  const importo = quotate.reduce((s,r)=>s+Math.round(r.costo!*100),0)/100;
  const sospese = incluse.filter(r=>r.quantita===null).length;
  const senzaPrezzo = incluse.filter(r=>r.quantita!==null && !r.prima.prezzo).length;
  const stime = incluse.filter(r=>r.stima && r.quantita!==null).length;
  function seleziona(lista:typeof righe, aggiungi:boolean) {
    setScelte(prima=>{
      const dopo = new Set(prima);
      for (const r of lista) for (const m of r.misure) {
        if (aggiungi) dopo.add(m.chiave);
        else dopo.delete(m.chiave);
      }
      return dopo;
    });
  }
  const tutte = visibili.length>0 && visibili.every(selezionata);
  return <fieldset disabled={bloccata} className="min-w-0 space-y-2 rounded-xl border p-3">
    <legend className="px-1 text-sm font-semibold">{t("Lavorazioni da aggiungere")}</legend>
    <div className="grid min-w-0 grid-cols-2 gap-2">
      <Input type="search" value={cerca} className="col-span-2 h-9" placeholder={t("Cerca posa, bagno, intonaco…")}
        aria-label={t("Cerca lavorazioni")} onChange={e=>{cercaPer(e.target.value);mostra(pagina);}}/>
      <UniformSelect aria-label={t("Ambiente o zona")} value={luogo} className="h-9 min-w-0 rounded-md border bg-background px-2 text-sm"
        onChange={e=>{scegliLuogo(e.target.value);mostra(pagina);}}>
        <option value="">{t("Tutti gli ambienti")}</option>
        {luoghi.map(l=><option key={l}>{l}</option>)}
      </UniformSelect>
      <UniformSelect aria-label={t("Fase di lavoro")} value={fase} className="h-9 min-w-0 rounded-md border bg-background px-2 text-sm"
        onChange={e=>{scegliFase(e.target.value);mostra(pagina);}}>
        <option value="">{t("Tutte le fasi")}</option>
        {fasi.map(f=><option key={f}>{f}</option>)}
      </UniformSelect>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-1">
      <Button type="button" size="sm" variant="outline" disabled={!visibili.length} onClick={()=>seleziona(visibili,!tutte)}>
        {tutte?t("Deseleziona"):t("Seleziona tutte")} ({visibili.length})
      </Button>
      <Button type="button" size="sm" variant={soloScelte?"secondary":"ghost"} aria-pressed={soloScelte}
        onClick={()=>{rivedi(!soloScelte);mostra(pagina);}}>{t("Solo scelte")}</Button>
    </div>
    <div role="status" className="rounded-lg bg-blue-50 p-2.5 text-xs text-blue-950">
      <div className="flex flex-wrap justify-between gap-1 font-semibold">
        <span>{t("Nuove voci selezionate")} · {incluse.length}</span>
        {prezzi && quotate.length>0 && <span>{quotate.length===incluse.length?t("Importo aggiunto"):t("Importo parziale")} · {formatCurrency(importo)}</span>}
      </div>
      {sospese>0 && <p>{t("Da quantificare")} · {sospese}</p>}
      {prezzi && senzaPrezzo>0 && <p>{t("Prezzo da definire")} · {senzaPrezzo}</p>}
      {stime>0 && <p>{t("Misure stimate")} · {stime}</p>}
      {incluse.length>visibili.filter(selezionata).length && <p>{t("Il riepilogo include anche le scelte fuori filtro.")}</p>}
    </div>
    {!visibili.length && <div className="py-2 text-center text-sm">{t("Nessuna voce con questi filtri.")}
      <Button type="button" variant="link" onClick={()=>{scegliLuogo("");scegliFase("");cercaPer("");rivedi(false);mostra(pagina);}}>{t("Mostra tutte")}</Button>
    </div>}
    <div className="max-h-[42dvh] divide-y overflow-auto">
      {visibili.slice(0,limite).map(r=>{
        const m=r.prima, um=unita[m.unita]??m.unita;
        return <div key={m.chiave} className="py-2">
          <label className="flex cursor-pointer items-start gap-2 text-sm">
            <Checkbox className="mt-1" checked={selezionata(r)} onCheckedChange={v=>seleziona([r],v===true)}/>
            <span className="min-w-0 flex-1 break-words font-medium">{m.nome}
              <span className="block text-xs font-normal text-muted-foreground">{m.riferimento} · {m.capitolo}{r.stima && r.quantita!=null && " · "+t("Stima")}</span>
              {prezzi && m.prezzo && <span className="block text-xs font-normal text-muted-foreground">{formatCurrency(m.prezzo.importo)}/{um} · {m.prezzo.fonte}</span>}
            </span>
            <span className="max-w-[40%] break-words text-right tabular-nums">{r.quantita===null?t("Da quantificare"):r.quantita.toLocaleString(intlCampo())+" "+um}
              {prezzi && r.quantita!==null && <span className="block text-xs text-muted-foreground">{r.costo===null?t("Prezzo da definire"):formatCurrency(r.costo)}</span>}
            </span>
          </label>
          {r.misure.some(x=>x.calcolo) && <details className="ml-6 break-words text-xs text-muted-foreground">
            <summary className="cursor-pointer py-1">{t("Come si calcola")}</summary>
            {r.misure.map(x=>x.calcolo && <p key={x.chiave}>{x.calcolo}</p>)}
          </details>}
        </div>;
      })}
      {limite<visibili.length && <Button type="button" variant="outline" className="w-full" onClick={()=>mostra(limite+pagina)}>{t("Mostra altre voci")}</Button>}
    </div>
  </fieldset>;
}
