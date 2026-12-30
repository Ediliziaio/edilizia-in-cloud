import { useState } from "react";
import { euro, nomeMese } from "./formato";
import {proiettaCredito,type Flusso,type Tranche} from "./credito";
export function Finanziamenti({flussi,capitale}:{flussi:Flusso[];capitale:number}){
  const [a,A]=useState("0"),[b,B]=useState("0");
  const [rate,set]=useState<Tranche[]>([]);
  const r=proiettaCredito(flussi,capitale,a,b,rate);
  const inizio=flussi[0]?.mese, fine=flussi.at(-1)?.mese;
  if(!inizio || !fine) return null;
  return <details className="generale-panel p-4">
    <summary className="piano-apri cursor-pointer font-semibold">Simula IVA, interessi e finanziamenti a tranche</summary>
    <p className="my-3 text-sm">Usa il capitale iniziale indicato sopra. Aliquote medie simulate sui flussi netti, versamento del debito IVA il mese successivo e credito riportato. Nessun rimborso IVA automatico.</p>
    <div className="flex flex-wrap gap-4">
      <label>IVA vendite % <input className="w-24 rounded border p-2" inputMode="decimal" value={a} onChange={e=>A(e.target.value)}/></label>
      <label>IVA acquisti % <input className="w-24 rounded border p-2" inputMode="decimal" value={b} onChange={e=>B(e.target.value)}/></label>
      <button type="button" className="rounded border px-3" onClick={()=>set([...rate,{dal:inizio,al:fine,importo:"",tasso:"0"}])}>+ Aggiungi tranche</button>
    </div>
    {rate.map((p,i)=><fieldset key={i} className="my-3 flex flex-wrap items-end gap-3 rounded-lg border p-3">
      <legend>Tranche {i+1}</legend>
      {(["importo","tasso","dal","al"] as const).map(k=><label key={k}>{{importo:"Importo €",tasso:"TAN %",dal:"Erogazione",al:"Rimborso"}[k]}
        <input className="block rounded border p-2" type={k==="dal"||k==="al"?"month":"text"} value={p[k]} onChange={e=>set(rate.map((x,j)=>j===i?{...x,[k]:e.target.value}:x))}/></label>)}
      <button type="button" className="p-2 underline" onClick={()=>set(rate.filter((_,j)=>j!==i))}>Rimuovi</button>
    </fieldset>)}
    <p className="my-3 text-sm">Erogazione a inizio mese, rimborso integrale a fine mese. Interessi mensili al TAN diviso 12, inclusi i mesi di erogazione e rimborso. Inserisci solo oneri e finanziamenti aggiuntivi.</p>
    {!r?<p role="alert">Verifica capitale, percentuali e importi. Eroga durante il piano e rimborsa dal mese di erogazione fino a 30 anni dopo il piano.</p>:<>
      <div className="uv-direzione"><div className="uv-valori" aria-live="polite">
        <div><small>Ancora da finanziare con IVA</small><strong>{euro(r.picco/100)}</strong><small>{r.quando && nomeMese(r.quando)}</small></div>
        <div><small>Primo mese scoperto</small><strong>{r.primo?nomeMese(r.primo):"Coperto"}</strong></div>
        <div><small>Interessi aggiuntivi</small><strong>{euro(r.interessi/100)}</strong></div>
        <div><small>Credito IVA finale</small><strong>{euro(r.credito/100)}</strong></div>
      </div></div>
      <div className="mt-3 max-h-80 overflow-auto"><table className="w-full whitespace-nowrap text-right text-sm tabular-nums"><thead><tr>{["Mese","Flusso netto","IVA netta","IVA versata","Erogazioni","Rimborsi","Interessi","Saldo"].map(x=><th key={x} className="p-2">{x}</th>)}</tr></thead>
      <tbody>{r.righe.map(x=><tr key={x.mese} className="border-t"><th>{nomeMese(x.mese)}</th>{[x.netto,x.iva,x.versata,x.erogato,x.rimborso,x.oneri,x.saldo].map((v,i)=><td key={i} className={i===6&&v<0?"p-2 text-red-600":"p-2"}>{euro(v/100)}</td>)}</tr>)}</tbody></table></div>
    </>}
  </details>
}
