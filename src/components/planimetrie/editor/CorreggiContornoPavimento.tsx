import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { Punto } from "./adattatore";

/** Bozza locale: le coordinate del documento hanno Y verso l'alto, quelle editor verso il basso. */
export function CorreggiContornoPavimento({ contorno, onApplica }: {
  contorno: Punto[]; onApplica: (contorno: Punto[]) => string | undefined;
}) {
  const t = useT();
  const [vertici, setVertici] = useState<{ x: string; y: string }[] | null>(null);
  const [errore, setErrore] = useState("");
  if (!vertici) return <Button type="button" variant="outline" className="w-full" onClick={() => {
    setVertici(contorno.map(p => ({ x: String(p.x), y: String(-p.y) })));
    setErrore("");
  }}>{t("Correggi contorno del pavimento")}</Button>;
  const aggiorna = (i: number, campo: "x" | "y", valore: string) => setVertici(v => v!.map((p, j) => j === i ? { ...p, [campo]: valore } : p));
  return <section aria-label={t("Correzione contorno del pavimento")} className="space-y-2 rounded-md border p-2">
    <p className="text-xs text-muted-foreground">{t("Cambia solo il pavimento della proposta attiva. Confronta il contorno con muri e fotografia: muri, porte e arredi restano fermi. Le misure restano da verificare.")}</p>
    <p className="text-xs">{t("Coordinate in cm; Y cresce verso l’alto della tavola.")}</p>
    <div className="max-h-72 space-y-1 overflow-auto">
      {vertici.map((p, i) => <div key={i} className="grid grid-cols-[1.5rem_1fr_1fr_auto] items-center gap-1">
        <span className="text-xs tabular-nums">{i + 1}</span>
        <Input aria-label={t("Vertice {numero} X (cm)", { numero: i + 1 })} inputMode="decimal" value={p.x} onChange={e => aggiorna(i, "x", e.target.value)} className="min-w-0 text-xs" />
        <Input aria-label={t("Vertice {numero} Y (cm)", { numero: i + 1 })} inputMode="decimal" value={p.y} onChange={e => aggiorna(i, "y", e.target.value)} className="min-w-0 text-xs" />
        <Button type="button" variant="ghost" size="sm" aria-label={t("Rimuovi vertice {numero}", { numero: i + 1 })} disabled={vertici.length <= 3}
          onClick={() => setVertici(v => v!.filter((_, j) => j !== i))}>{t("Rimuovi")}</Button>
      </div>)}
    </div>
    <Button type="button" variant="ghost" size="sm" onClick={() => setVertici(v => [...v!, { x: "", y: "" }])}>{t("Aggiungi vertice")}</Button>
    {errore && <p role="alert" className="text-xs text-destructive">{errore}</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="button" size="sm" onClick={() => {
        if (vertici.some(p => !p.x.trim() || !p.y.trim())) { setErrore(t("Completa le coordinate di tutti i vertici.")); return; }
        const punti = vertici.map(p => ({ x: Number(p.x.replace(",", ".")), y: -Number(p.y.replace(",", ".")) }));
        const problema = onApplica(punti);
        if (problema) setErrore(problema);
        else { setErrore(""); setVertici(null); }
      }}>{t("Applica contorno al progetto")}</Button>
      <Button type="button" size="sm" variant="outline" onClick={() => { setVertici(null); setErrore(""); }}>{t("Annulla correzione")}</Button>
    </div>
  </section>;
}
