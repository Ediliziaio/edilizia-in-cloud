import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { Planimetria } from "../../../shared/planimetrie/modello";

export function ImportaModello({apri,occupato}:{apri:(doc:Planimetria,avvisi:string[])=>void;occupato:boolean}){
  const [file,scegli]=useState<File>();
  const [scala,imposta]=useState(100);
  const [attesa,attendi]=useState(false);
  const [errore,segnala]=useState("");
  const [doc,mostra]=useState<Planimetria>();
  const tipo=file?.name.split(".").pop()?.toLowerCase();
  const nota=tipo==="ifc"?"IFC4 in metri con profili poligonali estrusi verticalmente e assi non ruotati, come nell’esportazione EIC. Solo muri, vani e ambienti. Verifica tipi, aperture e destinazioni.":
    tipo==="json"?"RoomPlan JSON con walls, transform e dimensions in metri. Solo muri. Spessore ipotizzato di 10 cm. Aggiungi vani e locali.":
    "DXF di un singolo piano. Le LINE diventano muri da 10 cm, le polilinee chiuse rettilinee diventano locali. Altezza ipotizzata 270 cm. Altre entità e quote verticali escluse.";
  async function analizza(){
    if(!file)return;
    attendi(true);segnala("");mostra(undefined);
    try{
      const {limiteFile,importaModello}=await import("@/lib/planimetrie/importaModello");
      if(file.size>limiteFile)throw new Error("File oltre 5 MB.");
      mostra(importaModello(file.name,await file.text(),scala));
    }catch(e){segnala(e instanceof Error && !(e instanceof SyntaxError || e instanceof TypeError)?e.message:"File non leggibile. Verifica il formato.");}
    finally{attendi(false);}
  }
  return <details className="rounded-xl border p-3 text-sm">
    <summary className="cursor-pointer font-medium">Importa IFC4, DXF o rilievo LiDAR · JSON</summary>
    <fieldset disabled={occupato||attesa} className="mt-3 min-w-0 space-y-3">
      <p>Anteprima locale fino a 5 MB. Prima del salvataggio verifica una misura nota, gli elementi esclusi e le stime.</p>
      <input type="file" aria-label="Modello da importare" className="max-w-full" accept=".ifc,.dxf,.json" onChange={e=>{scegli(e.target.files?.[0]);mostra(undefined);segnala("");}}/>
      {tipo==="dxf" && <label className="block">Unità del DXF <select className="border bg-background p-1" value={scala} onChange={e=>{imposta(Number(e.target.value));mostra(undefined);}}>
        <option value="100">Metri</option><option value="1">Centimetri</option><option value="0.1">Millimetri</option>
      </select></label>}
      {file && <><p>{nota}</p><Button type="button" size="sm" variant="outline" onClick={()=>void analizza()}>{attesa?"Lettura…":"Controlla modello"}</Button></>}
      {errore && <p role="alert">{errore}</p>}
      {doc && <div className="space-y-2" role="status">{doc.livelli.map(p=><p key={p.id}>{p.nome} · {p.fatto.muri.length} muri · {p.fatto.aperture.length} aperture · {p.fatto.locali.length} locali</p>)}
        <Button type="button" size="sm" onClick={()=>apri(doc,[nota])}>Apri bozza modificabile</Button></div>}
    </fieldset>
  </details>;
}
