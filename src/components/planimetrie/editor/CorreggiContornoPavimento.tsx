import { useRef, useState } from "react";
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
  const [attivo, setAttivo] = useState<number | null>(null);
  const campiX = useRef<(HTMLInputElement | null)[]>([]);
  if (!vertici) return <Button type="button" variant="outline" className="w-full" onClick={() => {
    setVertici(contorno.map(p => ({ x: String(p.x), y: String(-p.y) })));
    setErrore("");
    setAttivo(null);
  }}>{t("Correggi contorno del pavimento")}</Button>;
  const aggiorna = (i: number, campo: "x" | "y", valore: string) => setVertici(v => v!.map((p, j) => j === i ? { ...p, [campo]: valore } : p));
  const punti = vertici.flatMap((p, i) => {
    const x = Number(p.x.replace(",", ".")), y = -Number(p.y.replace(",", "."));
    return p.x.trim() && p.y.trim() && Number.isFinite(x) && Number.isFinite(y) ? [{ x, y, i }] : [];
  });
  const xs = punti.map(p => p.x), ys = punti.map(p => p.y);
  const minX = xs.length ? Math.min(...xs) : 0, minY = ys.length ? Math.min(...ys) : 0;
  const lato = Math.max(1, xs.length ? Math.max(...xs) - minX : 1, ys.length ? Math.max(...ys) - minY : 1);
  const margine = lato * .09;
  const scegli = (i: number) => { setAttivo(i); campiX.current[i]?.focus(); campiX.current[i]?.scrollIntoView?.({ block: "nearest" }); };
  return <section aria-label={t("Correzione contorno del pavimento")} className="space-y-2 rounded-md border p-2">
    <p className="text-xs text-muted-foreground">{t("Cambia solo il pavimento della proposta attiva. Confronta il contorno con muri e fotografia: muri, porte e arredi restano fermi. Le misure restano da verificare.")}</p>
    <p className="text-xs">{t("Coordinate in cm; Y cresce verso l’alto della tavola.")}</p>
    <svg role="group" aria-label={t("Anteprima contorno pavimento")} viewBox={`${minX - margine} ${minY - margine} ${Math.max(1, xs.length ? Math.max(...xs) - minX : 1) + margine * 2} ${Math.max(1, ys.length ? Math.max(...ys) - minY : 1) + margine * 2}`}
      className="h-44 min-h-[150px] w-full rounded border bg-muted/20">
      {punti.length >= 3 && <polygon points={punti.map(p => `${p.x},${p.y}`).join(" ")} fill="#dbeafe" stroke="#2563eb" strokeWidth={lato * .005} />}
      {punti.map(p => <g key={p.i} role="button" tabIndex={0} aria-label={t("Vai al vertice {numero}", { numero: p.i + 1 })}
        onClick={() => scegli(p.i)} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); scegli(p.i); } }} className="cursor-pointer">
        <circle cx={p.x} cy={p.y} r={lato * .027} fill={attivo === p.i ? "#ea580c" : "#1e3a8a"} />
        <text x={p.x} y={p.y} fill="white" fontSize={lato * .034} textAnchor="middle" dominantBaseline="central">{p.i + 1}</text>
      </g>)}
    </svg>
    <div className="max-h-72 space-y-1 overflow-auto">
      {vertici.map((p, i) => <div key={i} className="grid grid-cols-[1.5rem_1fr_1fr_auto] items-center gap-1">
        <span className="text-xs tabular-nums">{i + 1}</span>
        <Input ref={el => { campiX.current[i] = el; }} aria-label={t("Vertice {numero} X (cm)", { numero: i + 1 })} inputMode="decimal" value={p.x} onFocus={() => setAttivo(i)} onChange={e => aggiorna(i, "x", e.target.value)} className="min-w-0 text-xs" />
        <Input aria-label={t("Vertice {numero} Y (cm)", { numero: i + 1 })} inputMode="decimal" value={p.y} onFocus={() => setAttivo(i)} onChange={e => aggiorna(i, "y", e.target.value)} className="min-w-0 text-xs" />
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
