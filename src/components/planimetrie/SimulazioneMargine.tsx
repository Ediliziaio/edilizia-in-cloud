import { useState } from "react";
import { Input } from "@/components/ui/input";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { importoRigaPianta, leggiPrezzoEuro, totaleRighe, type RigaProposta } from "@/lib/planimetrie/preventivoDaPianta";

export function SimulazioneMargine({righe}:{righe:RigaProposta[]}) {
  const t=useT();
  const [costi, imposta]=useState<Record<string,string>>({});
  const incluse=righe.filter(r=>r.inclusa&&r.quantita>0);
  const ricavo=totaleRighe(incluse);
  const euro=(n:number)=>n.toLocaleString(intlCampo(),{style:"currency",currency:"EUR"});
  const percentuale=(n:number)=>n.toLocaleString(intlCampo(),{style:"percent",maximumFractionDigits:2});
  const voci=incluse.map(r=>({r,costo:leggiPrezzoEuro(costi[r.chiave]??"")}));
  const importo=voci.reduce((s,{r,costo})=>s+Math.round(importoRigaPianta({...r, prezzo: costo ?? 0}) * 100),0)/100;
  const mancanti=voci.filter(v=>v.costo===null).length;
  const margine=(Math.round(ricavo*100)-Math.round(importo*100))/100;
  if(!incluse.length)return null;
  return <details className="space-y-2 rounded-lg border p-3 text-xs">
    <summary className="cursor-pointer font-medium">{t("Simula il margine lordo · uso interno")}</summary>
    <p>{t("Inserisci i costi unitari senza IVA delle righe incluse. La simulazione si cancella alla chiusura e non viene salvata nel preventivo.")}</p>
    <div className="max-h-48 divide-y overflow-auto">
      {voci.map(({r,costo})=><label key={r.chiave} className="flex items-center justify-between gap-2 py-2">
        <span className="break-words">{r.stanza} · {r.nome} · €/{r.unita}</span>
        <Input inputMode="decimal" placeholder={t("Costo")} aria-label={t("Costo unitario")+" · "+r.stanza+" · "+r.nome}
          className="h-8 w-24 shrink-0" value={costi[r.chiave]??""} aria-invalid={!!costi[r.chiave]&&costo===null}
          onChange={e=>imposta({...costi,[r.chiave]:e.target.value})}/>
      </label>)}
    </div>
    <div role="status" className="space-y-1">
      {mancanti>0 ? <p>{t("Costi mancanti o non validi")} · {mancanti}</p> :
        incluse.some(r=>!(r.prezzo>0)) ? <p>{t("Completa i prezzi di vendita.")}</p> :
        <><p>{t("Ricavi")} {euro(ricavo)} · {t("Costi diretti")} {euro(importo)}</p>
          <p className={margine<0?"font-semibold text-destructive":"font-semibold"}>
            {t("Margine lordo")} {euro(margine)} {ricavo>0 && "("+percentuale(margine/ricavo)+")"}
            {importo>0 && " · "+t("Ricarico")+" "+percentuale(margine/importo)}
          </p></>}
    </div>
  </details>;
}
