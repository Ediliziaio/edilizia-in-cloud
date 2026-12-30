import { operazioneDwg } from "@/lib/planimetrie/operazioneDwg";
import { useState } from "react";
import { Box } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { scaricaBlob } from "@/components/orders/generali/vendita/scarica";
import type { Planimetria } from "../../../shared/planimetrie/modello";

export function ScambioModello({documento, id, versione, ambito, verifica}: {
  documento: Planimetria; id: string; versione: number; ambito: string; verifica: (apri:()=>void)=>void;
}) {
  const [aperto, apri] = useState(false);
  const [attesa, attendi] = useState(false);
  const [errore, segnala] = useState("");
  const variante = documento.livelli.flatMap(l=>l.proposte).find(p=>"progetto:"+p.id===ambito);
  async function scarica(tipo:"ifc"|"dxf"|"dwg") {
    attendi(true);
    segnala("");
    try {
      const {modelloScambio,ifcModello,dxfModello}=await import("@/lib/planimetrie/scambio3d");
      const livelli=modelloScambio(documento,ambito);
      const nome = [documento.titolo,variante?.nome ?? "Stato di fatto","v"+versione].join(" - ");
      const file = tipo==="dwg" ? await operazioneDwg({livelli}) : tipo==="ifc" ? await ifcModello(livelli,id,nome) : dxfModello(livelli);
      scaricaBlob(new Blob([file],{type:"application/octet-stream"}),nome.replace(/[^\p{L}\p{N} _.-]/gu,"_").slice(0,140)+"."+tipo);
    } catch (e) {
      segnala(e instanceof Error ? e.message : "Esportazione non riuscita.");
    } finally { attendi(false); }
  }
  return <>
    <Button size="sm" variant="outline" className="gap-2" onClick={()=>verifica(()=>apri(true))}><Box className="size-4"/>BIM / CAD</Button>
    <Dialog open={aperto} onOpenChange={apri}><DialogContent>
      <DialogHeader><DialogTitle>BIM / CAD · v{versione}</DialogTitle>
        <DialogDescription>Modello architettonico in metri. Comprende muri con aperture e ambienti interni. Include falde, strutture rettangolari con quota e altezza, tracciati impiantistici disegnati in pianta alla quota del piano. Arredi e prezzi esclusi.</DialogDescription>
      </DialogHeader>
      <ul className="max-h-44 overflow-auto text-sm">{documento.livelli.map(l=><li className="flex flex-wrap justify-between gap-2 border-b py-2" key={l.id}>
        <strong>{l.nome}</strong>{l.proposte.find(p=>"progetto:"+p.id===ambito)?.nome ?? "Stato di fatto"}
      </li>)}</ul>
      <Button disabled={attesa} onClick={()=>void scarica("ifc")}>IFC4 · Solidi e superfici degli ambienti</Button>
      <Button variant="outline" disabled={attesa} onClick={()=>void scarica("dxf")}>DXF 3D · Facce e contorni per piano</Button>
      <Button variant="outline" disabled={attesa} onClick={()=>void scarica("dwg")}>DWG 2000 · Pianta modificabile in metri</Button>
      <p className="text-xs">Il DWG contiene assi dei muri, vani e contorni dei locali su layer distinti. Mantieni i nomi dei layer per reimportare le aperture. Archi e cerchi invariati senza aperture vengono riscritti come curve native. Le modifiche ai segmenti e le polilinee curve restano lineari. Conserva il file originale per i blocchi e gli stili.</p>
      {errore && <p role="alert" className="text-sm text-destructive">{errore}</p>}
    </DialogContent></Dialog>
  </>;
}
