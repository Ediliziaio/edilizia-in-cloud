import { useState } from "react";
import { ChevronDown, Trash2 } from "lucide-react";
import { z } from "zod";
import { CATEGORIE_COSTO } from "@/lib/orders/generali/pianoCategorie";
import type { Confronto } from "@/lib/orders/generali/pianoConti";
import { percentuale, type RigaEconomica } from "@/lib/orders/generali/confrontoUnita";
import { simulaMargini, type IpotesiMargini } from "@/lib/orders/generali/verificaMargini";
import { euroPreciso as euro } from "./aspetto";

const percento = z.number().min(0).max(100);
const schema = z.array(z.object({
  sconto: percento,
  aumento: percento,
  obiettivo: percento.max(99.99),
  criteri: z.record(z.string(),z.enum(["attuale","mq","millesimi","prezzo","uguale"]))
    .refine(c => Object.keys(c).every(k => CATEGORIE_COSTO.some(x=>x===k))),
})).max(5);
type Salvati = z.infer<typeof schema>;

function leggi(chiave: string) {
  try {
    return schema.parse(JSON.parse(localStorage.getItem(chiave) ?? "[]"));
  } catch { return null; }
}

export function ScenariMargine({chiave, ip, righe, piano, applica, valido}: {
  chiave:string; ip:IpotesiMargini; righe:RigaEconomica[]; piano:Confronto;
  applica:(valore: IpotesiMargini)=>void; valido:boolean;
}) {
  const [lista, aggiorna] = useState(()=>leggi(chiave));
  const [messaggio, avvisa] = useState("");
  const [aperto, apri] = useState(false);
  if (!lista) return <p className="py-2">Scenari locali non disponibili su questo browser.</p>;
  const salva = (nuovi: Salvati) => {
    try {
      if (JSON.stringify(leggi(chiave)) !== JSON.stringify(lista)) {
        avvisa("Scenari modificati in un’altra scheda. Riapri il simulatore.");
        return;
      }
      localStorage.setItem(chiave,JSON.stringify(nuovi));
      aggiorna(nuovi);
      avvisa("");
    } catch { avvisa("Il browser non ha salvato la modifica."); }
  };
  const corrente = schema.safeParse([ip]);
  return <details onToggle={e=>apri(e.currentTarget.open)}>
    <summary>Confronta scenari · {lista.length}/5 <ChevronDown size={15}/></summary>
    {aperto && <div className="space-y-2 pb-3">
      <p className="text-muted-foreground">Solo in questo browser. Salvi percentuali e criteri per questa versione. I risultati si aggiornano con i dati del piano.</p>
      {lista.map((v,i)=>{
        const s = simulaMargini(righe,piano,v);
        return <div key={i} className="flex flex-wrap items-center gap-3 rounded-md bg-muted/40 p-2">
          <span>#{i+1} · Sconto {v.sconto}% · Costi a finire +{v.aumento}% · Obiettivo {v.obiettivo}%</span>
          <b className="ml-auto">{s.risultati ? euro(s.margine) + " · " + (percentuale(s.margine,s.ricavo) || "—") : s.errore}</b>
          <button type="button" className="text-primary" onClick={()=>applica(v)}>Carica</button>
          <button type="button" aria-label={"Elimina scenario "+(i+1)} onClick={()=>{
            if (window.confirm("Eliminare lo scenario "+(i+1)+" da questo browser?")) salva(lista.filter((_,j)=>i!==j));
          }}><Trash2 size={15}/></button>
        </div>;
      })}
      <button type="button" className="rounded-md border px-3 py-2 font-medium disabled:opacity-50"
        disabled={!valido || lista.length>=5 || !corrente.success || lista.some(v=>JSON.stringify(v)===JSON.stringify(corrente.data?.[0]))}
        onClick={()=>{if(corrente.success) salva([...lista,...corrente.data]);}}>Salva scenario su questo dispositivo</button>
      {messaggio && <p role="alert">{messaggio}</p>}
    </div>}
  </details>;
}
