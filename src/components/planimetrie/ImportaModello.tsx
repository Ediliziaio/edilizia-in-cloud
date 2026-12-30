import { scaricaBlob } from "@/components/orders/generali/vendita/scarica";
import { operazioneDwg } from "@/lib/planimetrie/operazioneDwg";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { Planimetria } from "../../../shared/planimetrie/modello";

import { Capacitor, registerPlugin } from "@capacitor/core";
const scanner = registerPlugin<{ scan(): Promise<unknown> }>("RilievoLiDAR");

export function ImportaModello({apri,occupato}:{apri:(doc:Planimetria,avvisi:string[])=>void;occupato:boolean}){
  const [layers,elenca]=useState<string[]>([]);
  const [layer,seleziona]=useState("");
  const [avanzato,espandi]=useState(false);
  const [file,scegli]=useState<File>();
  const [scala,imposta]=useState(100);
  const [attesa,attendi]=useState(false);
  const [errore,segnala]=useState("");
  const [doc,mostra]=useState<Planimetria>();
  const tipo=file?.name.split(".").pop()?.toLowerCase();
  const [dettagli,info]=useState("");
  const nota=tipo==="dwg"?"DWG locale. LINE orizzontali come muri, LWPOLYLINE chiuse come locali. Per gli altri DWG verifica spessori e altezze stimati (10 e 270 cm). Testi semplici senza formattazione. "+dettagli:tipo==="ifc"?"IFC4 in m, cm o mm con profili poligonali estrusi verticalmente e assi non ruotati, come nell’esportazione EIC. Muri, vani, ambienti, pilastri, travi e solai rettangolari. Tetti e reti esclusi. Verifica tipi, aperture e destinazioni.":
    tipo==="json"?"RoomPlan JSON con walls, transform e dimensions in metri. Pareti, porte, finestre e varchi. Spessore stimato 10 cm. Verifica scala, contorni dei pavimenti e altezze stimate. Disegna i locali se mancano i contorni. "+dettagli:
    "DXF di un singolo piano. Le LINE diventano muri da 10 cm, le polilinee chiuse rettilinee diventano locali. Altezza ipotizzata 270 cm. Altre entità e quote verticali escluse.";
  async function analizza(sorgente=file){
    if(!sorgente)return;
    attendi(true);segnala("");mostra(undefined);
    try{
      const {limiteFile,importaModello,qualitaRilievo}=await import("@/lib/planimetrie/importaModello");
      if(sorgente.size>limiteFile)throw new Error("File oltre 5 MB.");
      if(sorgente.name.toLowerCase().endsWith(".dwg")){
        const r=await operazioneDwg({buffer:await sorgente.arrayBuffer(),nome:sorgente.name,scala,avanzato,layer});
        elenca(r.layers);
        info((layer?"Layer "+layer+" · ":"")+"Entità escluse "+r.esclusi+" · 1 unità = "+r.scala+" cm · blocchi espansi "+r.blocchi+" · archi approssimati "+r.archi+". ");
        mostra(r.documento);
        return;
      }
      const testo=await sorgente.text();
      const modello=importaModello(sorgente.name,testo,scala);
      if(sorgente.name.toLowerCase().endsWith(".json")){
        const q=qualitaRilievo(testo);
        info((q.stanze?"Stanze rilevate "+q.stanze+" · ":"")+"Affidabilità delle superfici · bassa "+q.basse+" · media "+q.medie+" · non indicata "+q.ignote+".");
      }
      mostra(modello);
    }catch(e){segnala(e instanceof Error && !(e instanceof SyntaxError || e instanceof TypeError)?e.message:"File non leggibile. Verifica il formato.");}
    finally{attendi(false);}
  }
  async function rileva(){
    attendi(true);segnala("");mostra(undefined);
    try {
      const risultato=await scanner.scan();
      const rilievo=new File([JSON.stringify(risultato)],"Rilievo.json",{type:"application/json"});
      info("");scegli(rilievo);
      await analizza(rilievo);
    }catch(e){segnala(e instanceof Error?e.message:"Acquisizione interrotta.");}
    finally{attendi(false);}
  }
  return <details className="rounded-xl border p-3 text-sm">
    <summary className="cursor-pointer font-medium">Importa IFC4, DXF, DWG o rilievo LiDAR · JSON</summary>
    <fieldset disabled={occupato||attesa} className="mt-3 min-w-0 space-y-3">
      <p>Anteprima locale fino a 5 MB. Prima del salvataggio verifica una misura nota, gli elementi esclusi e le stime.</p>
      {Capacitor.isPluginAvailable("RilievoLiDAR") && <Button type="button" onClick={()=>void rileva()}>Rileva con LiDAR</Button>}
      {Capacitor.isPluginAvailable("RilievoLiDAR")&&<p>Su iOS 17 o successivo usa “Altra stanza” per continuare sullo stesso piano senza interrompere il rilievo. Verifica le pareti comuni.</p>}
      <input type="file" aria-label="Modello da importare" className="max-w-full" accept=".ifc,.dxf,.dwg,.json" onChange={e=>{info("");elenca([]);seleziona("");espandi(false);scegli(e.target.files?.[0]);mostra(undefined);segnala("");}}/>
      {(tipo==="dxf"||tipo==="dwg") && <label className="block">{tipo==="dwg"?"Unità DWG se non specificata nel file":"Unità del DXF"} <select className="border bg-background p-1" value={scala} onChange={e=>{info("");imposta(Number(e.target.value));mostra(undefined);}}>
        <option value="100">Metri</option><option value="1">Centimetri</option><option value="0.1">Millimetri</option>
      </select></label>}
      {tipo==="dwg" && layers.length>1 && <label className="block">Layer da importare
        <select className="ml-1 max-w-full rounded border bg-background p-1" value={layer} onChange={e=>{seleziona(e.target.value);mostra(undefined);info("");}}>
          <option value="">Tutti i layer</option>
          {layers.map(l=><option key={l} value={l}>{l}</option>)}
        </select>
        <span className="block text-xs">Per i file EIC mantieni tutti i layer per conservare le aperture. Elenco limitato a 256 nomi.</span>
      </label>}
      {tipo==="dwg" && <label className="block"><input type="checkbox" checked={avanzato} onChange={e=>{espandi(e.target.checked);mostra(undefined);info("");}}/> Espandi blocchi piani, polilinee aperte, archi e cerchi in segmenti di muro. Le polilinee chiuse con curve diventano locali. Controlla arredi e simboli prima del computo.</label>}
      {file && <><p>{nota}</p><Button type="button" size="sm" variant="outline" onClick={()=>void analizza()}>{attesa?"Lettura…":"Controlla modello"}</Button></>}
      {errore && <p role="alert">{errore}</p>}
      {doc && <div className="space-y-2" role="status">{doc.livelli.map(p=><p key={p.id}>{p.nome} · {p.fatto.muri.length} muri · {p.fatto.aperture.length} aperture · {p.fatto.locali.length} locali · {p.fatto.testi.length} testi</p>)}
        {tipo==="json"&&file&&<Button type="button" size="sm" variant="outline" onClick={()=>scaricaBlob(file,"rilievo-roomplan.json")}>Conserva rilievo JSON</Button>}
        <Button type="button" size="sm" onClick={()=>apri(doc,[nota])}>Apri bozza modificabile</Button></div>}
    </fieldset>
  </details>;
}
