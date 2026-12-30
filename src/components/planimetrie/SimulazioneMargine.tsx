import { useState } from "react";
import { scenario, type Costi } from "@/lib/planimetrie/filiera";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { importoRigaPianta, leggiPrezzoEuro, totaleRighe, type RigaProposta } from "@/lib/planimetrie/preventivoDaPianta";

export function SimulazioneMargine({righe,costi,imposta,salva,conserva,applica}:{righe:RigaProposta[];costi:Costi;imposta:(c:Costi)=>void;salva:boolean;conserva:(v:boolean)=>void;applica:(rs:RigaProposta[])=>void}) {
  const t=useT();
  const [alternative, memorizza]=useState<Record<string,{righe:RigaProposta[];costi:Costi}>>({});
  const [voce,scegli]=useState("");
  const [descrizione,scrivi]=useState("");

  const incluse=righe.filter(r=>r.inclusa&&r.quantita>0);
  const ricavo=totaleRighe(incluse);
  const euro=(n:number)=>n.toLocaleString(intlCampo(),{style:"currency",currency:"EUR"});
  const percentuale=(n:number)=>n.toLocaleString(intlCampo(),{style:"percent",maximumFractionDigits:2});
  const voci=incluse.map(r=>({r,costo:leggiPrezzoEuro(costi[r.chiave]??"")}));
  const importo=voci.reduce((s,{r,costo})=>s+Math.round(importoRigaPianta({...r, prezzo: costo ?? 0}) * 100),0)/100;
  const mancanti=voci.filter(v=>v.costo===null).length;
  const margine=(Math.round(ricavo*100)-Math.round(importo*100))/100;
  const scelta=incluse.find(r=>r.chiave===voce);
  if(!incluse.length)return null;
  return <details className="space-y-2 rounded-lg border p-3 text-xs">
    <summary className="cursor-pointer font-medium">{t("Simula il margine lordo · uso interno")}</summary>
    <p>{t("Inserisci i costi unitari senza IVA delle righe incluse. Per mantenere i costi nella bozza attiva il salvataggio qui sotto.")}</p>
    <div className="max-h-48 divide-y overflow-auto">
      {voci.map(({r,costo})=><label key={r.chiave} className="flex items-center justify-between gap-2 py-2">
        <span className="break-words">{r.stanza} · {r.nome} · €/{r.unita}</span>
        <Input inputMode="decimal" placeholder={t("Costo")} aria-label={t("Costo unitario")+" · "+r.stanza+" · "+r.nome}
          className="h-8 w-24 shrink-0" value={costi[r.chiave]??""} aria-invalid={!!costi[r.chiave]&&costo===null}
          onChange={e=>imposta({...costi,[r.chiave]:e.target.value})}/>
      </label>)}
    </div>
    <details className="space-y-2 rounded border p-2">
      <summary className="cursor-pointer">Confronta materiali e servizi alternativi</summary>
      <p>Conserva fino a tre configurazioni durante questa apertura. Prima di cambiare materiale salva la configurazione corrente. Quantità e unità restano quelle del computo.</p>
      <select aria-label="Voce da sostituire" className="w-full border bg-background p-2" value={scelta?.chiave??""} onChange={e=>{scegli(e.target.value);scrivi("");}}>
        <option value="">Scegli una voce</option>
        {incluse.map(r=><option key={r.chiave} value={r.chiave}>{r.stanza} · {r.nome}</option>)}
      </select>
      {scelta && <>
        <Input aria-label="Materiale o servizio alternativo" placeholder="Descrizione alternativa" maxLength={150} value={descrizione} onChange={e=>scrivi(e.target.value)}/>
        <Button type="button" size="sm" disabled={!descrizione.trim()} onClick={()=>{
          applica(righe.map(r=>r===scelta?{...r,nome:descrizione.trim(),prezzo:0,fonte:undefined}:r));
          imposta({...costi,[voce]:""});scegli("");scrivi("");
        }}>Sostituisci e azzera prezzo e costo</Button>
      </>}
      {["Base","Intermedia","Premium"].map(nome=>{
        const dati=alternative[nome];
        const totale=dati && totaleRighe(dati.righe);
        const costo=dati && dati.righe.filter(r=>r.inclusa).reduce((s,r)=>s+Math.round(importoRigaPianta({...r,prezzo:leggiPrezzoEuro(dati.costi[r.chiave])??0})*100),0)/100;
        return <div key={nome} className="flex flex-wrap items-center gap-2">
          <span>{nome}{dati && " · "+euro(totale)+" · margine "+euro(totale-costo)}</span>
          <Button type="button" size="sm" variant="outline" aria-label={"Memorizza "+nome}
            disabled={!!mancanti || incluse.some(r=>!(r.prezzo>0))}
            onClick={()=>memorizza({...alternative,[nome]:{righe,costi}})}>{dati?"Aggiorna":"Memorizza"}</Button>
          {dati && <Button type="button" size="sm" variant="outline" aria-label={"Ripristina "+nome}
            onClick={()=>{imposta(dati.costi);applica(dati.righe);scegli("");scrivi("");}}>Ripristina</Button>}
        </div>;
      })}
    </details>
    <label className="flex items-center gap-2"><input type="checkbox" checked={salva} onChange={e=>conserva(e.target.checked)}/>Salva i costi unitari interni nella bozza</label>
    {salva && mancanti>0 && <p role="alert">Completa i costi o disattiva il salvataggio. Inserisci 0 solo per costi nulli.</p>}
    {!mancanti && <>
      <p>Applica i prezzi per margine obiettivo. A costo zero resta il prezzo inserito. Controlla le stime prima di confermare.</p>
      <div className="flex flex-wrap gap-2">{[15,25,35].map((m,i)=>{
        const proposta=scenario(righe,costi,m);
        return <Button key={m} type="button" size="sm" variant="outline" disabled={!proposta} onClick={()=>proposta&&applica(proposta.righe)}>
          {["Base","Intermedia","Premium"][i]} · {m}% {proposta && euro(proposta.totale)}
        </Button>;
      })}</div>
      {voci.filter(v=>v.costo!==null&&v.costo>v.r.prezzo).map(({r})=><p role="alert" key={r.chiave}>Sotto costo · {r.stanza} · {r.nome}</p>)}
    </>}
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
