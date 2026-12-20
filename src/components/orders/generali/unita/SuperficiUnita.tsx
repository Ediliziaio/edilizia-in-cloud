import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { aree, commerciale, type Superfici } from "@/lib/orders/generali/superfici";
import { inCampo, leggiCampo } from "./aspetto";

const nomi = { interni: "Interni lordi", netti: "Interni netti", terrazzo: "Terrazzo", giardino: "Giardino", balcone: "Balcone", cantina: "Cantina", garage: "Garage" };
export function SuperficiUnita({ iniziali, listino, applica }: {
  iniziali?: Superfici | null; listino?: string; applica: (s: Superfici, mq: number, prezzo?: number) => void;
}) {
  const [valori, aggiorna] = useState<Record<string,string>>({});
  const [tariffa, imposta] = useState("");
  const leggi = (k: typeof aree[number], campo: "mq" | "peso") =>
    valori[k + campo] ?? inCampo(iniziali?.[k]?.[campo] ?? null);
  const dati: Superfici = {};
  for (const k of aree) {
    const mq = leggiCampo(leggi(k,"mq"));
    if (mq != null) dati[k] = { mq, peso: k === "interni" ? 100 : k === "netti" ? 0 : leggiCampo(leggi(k,"peso")) ?? NaN };
  }
  const mq = commerciale(dati);
  const euro = leggiCampo(tariffa);
  const prezzo = mq && euro != null ? Math.round(mq * euro * 100) / 100 : undefined;
  const attuale = leggiCampo(listino ?? "");
  const valido = euro == null || (Number.isFinite(prezzo) && euro > 0);
  return <details className="border-t p-4 text-sm">
    <summary className="cursor-pointer font-medium">Calcola i m² commerciali</summary>
    <p className="my-2 text-xs text-muted-foreground">Gli interni netti sono informativi. Inserisci il peso concordato per ogni pertinenza. Escludi quelle vendute separatamente.</p>
    <div className="grid grid-cols-[1.4fr_1fr_1fr] items-center gap-2">
      <span>Superficie</span><span>m²</span><span>Peso %</span>
      {aree.map(k => <div key={k} className="contents">
        <span>{nomi[k]}</span>
        {(["mq","peso"] as const).map(c => c === "peso" && (k === "interni" || k === "netti")
          ? <span key={c}>{k === "interni" ? "100%" : "Esclusi"}</span>
          : <Input key={c} inputMode="decimal" aria-label={nomi[k] + (c === "mq" ? " m²" : " peso %")}
              value={leggi(k,c)} onChange={e => aggiorna({ ...valori, [k+c]: e.target.value })}/>)}
      </div>)}
    </div>
    {listino !== undefined && <label className="mt-3 block">Nuovo prezzo €/m² commerciale (facoltativo)
      <Input inputMode="decimal" value={tariffa} onChange={e => imposta(e.target.value)}
        placeholder={mq && attuale && Number.isFinite(attuale) ? (attuale/mq).toFixed(2).replace(".",",") : "Mantieni il listino"}/>
    </label>}
    <p className="my-2 text-xs" role="status">{mq && valido ? <>{inCampo(mq)} m² {prezzo != null && " · Nuovo listino " + prezzo.toLocaleString("it-IT",{style:"currency",currency:"EUR"})}</> : "Verifica metri, pesi (0–100%) e prezzo. I netti non possono superare i lordi."}</p>
    <Button size="sm" type="button" variant="outline" disabled={!mq || !valido} onClick={() => mq && applica(dati,mq,prezzo)}>Applica alla scheda</Button>
  </details>;
}
