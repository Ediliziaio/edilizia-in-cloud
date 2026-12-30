import { useMemo } from "react";
import { verificaArchivio } from "@/lib/planimetrie/verificaArchivio";
import { calcolaQuantita, type MappaQuantita, type Quantita } from "../../../shared/planimetrie/quantita";
import type { Planimetria } from "../../../shared/planimetrie/modello";

const misura = (q?: Quantita) => q ? q.valore.toLocaleString("it-IT", { maximumFractionDigits: 6 }) + " " + q.unita : "assente";

export function VerificaArchivio({ documento, archivio }: { documento: Planimetria; archivio: MappaQuantita | null }) {
  const scarti = useMemo(() => archivio ? verificaArchivio(archivio, calcolaQuantita(documento)) : [], [archivio, documento]);
  if (!scarti.length) return null;
  const varianti = new Map(documento.livelli.flatMap(l => l.proposte.map(p => ["progetto:" + p.id, p.nome] as const)));
  return <details className="rounded-lg border border-amber-500 p-3 text-sm">
    <summary className="cursor-pointer font-medium">Quantità da verificare prima del computo ({scarti.length})</summary>
    <p className="my-2">Il calcolo attuale differisce da quello salvato per questa versione. Controlla le misure prima di aggiornare prezzi e ordini. I documenti esistenti restano invariati.</p>
    <ul className="max-h-60 divide-y overflow-auto">{scarti.map(({ chiave, prima, dopo }) => {
      const q = dopo ?? prima;
      return <li key={chiave} className="py-1">
        {varianti.get(q.ambito) ?? (q.ambito === "fatto" ? "Stato di fatto" : q.ambito)} · {q.descrizione}
        <div className="tabular-nums">Archivio {misura(prima)} → oggi {misura(dopo)}</div>
      </li>;
    })}</ul>
  </details>;
}
