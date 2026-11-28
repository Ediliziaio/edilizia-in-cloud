import { useMemo } from "react";
import { importiLavorazioni, type RigaStudio } from "@/lib/planimetrie/studioImmobiliare";

function perLavorazione(righe: RigaStudio[]) {
  const per = new Map<string, RigaStudio[]>();
  for (const r of righe) {
    if (!r.fase.startsWith("Impianti") || r.aParte) continue;
    const k = [r.fase,r.descrizione,r.unita].join("|");
    const gruppo = per.get(k);
    if (gruppo) gruppo.push(r);
    else per.set(k,[r]);
  }
  return per;
}

const euro = (n: number) => n.toLocaleString("it-IT", {style:"currency",currency:"EUR"});
function cella(righe: RigaStudio[], prezzi: boolean) {
  if (!righe.length) return "Assente";
  const { importo, daQuotare, daMisurare } = importiLavorazioni(righe);
  const misura = daMisurare ? "Da quantificare" : (righe.some(r => r.stimata) ? "≈ " : "") +
    righe.reduce((n,r)=>n+(r.quantita ?? 0),0).toLocaleString("it-IT", {maximumFractionDigits:2}) + " " + righe[0].unita;
  return <>{misura}{prezzi && <span className="block text-xs text-muted-foreground">
    {importo === null ? (daQuotare ? "Da quotare" : "In attesa di misura") : euro(importo) + (daQuotare || daMisurare ? " parziali" : "")}
  </span>}</>;
}

export function ConfrontoImpiantiStudio({prima,dopo,nomePrima,nomeDopo,prezzi}: {
  prima: RigaStudio[]; dopo: RigaStudio[]; nomePrima:string; nomeDopo:string; prezzi:boolean;
}) {
  const [a,b] = useMemo(()=>[perLavorazione(prima),perLavorazione(dopo)], [prima,dopo]);
  const keys = [...new Set([...a.keys(),...b.keys()])].sort();
  if (!keys.length) return null;
  return <details className="border-t px-4 py-3 text-sm"><summary className="cursor-pointer font-medium">Confronto impianti delle varianti</summary>
    <div className="mt-2 overflow-x-auto"><table aria-label="Confronto impianti per lavorazione" className="w-full text-sm">
      <thead><tr className="border-b text-left"><th scope="col">Lavorazione</th><th scope="col">{nomePrima}</th><th scope="col">{nomeDopo}</th></tr></thead>
      <tbody className="divide-y">{keys.map(k=>{
        const aa = a.get(k) ?? [], bb = b.get(k) ?? [], r = aa[0] ?? bb[0];
        return <tr key={k}><th scope="row" className="py-2 pr-3 text-left font-medium">{r.descrizione}</th>
          <td className="px-2 tabular-nums">{cella(aa,prezzi)}</td><td className="px-2 tabular-nums">{cella(bb,prezzi)}</td></tr>;
      })}</tbody>
    </table></div>
  </details>;
}
