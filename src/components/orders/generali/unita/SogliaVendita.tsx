import { useState } from "react";
import type { UnitaGenerale } from "@/lib/orders/generali/unita";
import type { ContiUnita } from "@/lib/orders/generali/unitaConti";
import { sogliaVendita } from "@/lib/orders/generali/decisioniOperazione";
import { euroPreciso } from "./aspetto";

export function SogliaVendita({ unita, conti, stime, obiettivo }: {
  unita: UnitaGenerale[];
  conti: ContiUnita;
  stime?: ReadonlyMap<string, { stimato: number | null; registrato: number | null }>;
  obiettivo?: { costo: number; confermato: number };
}) {
  const [id, scegli] = useState("");
  const [margine, imposta] = useState("15");
  const [costi, scrivi] = useState("");
  const conto = conti.perUnita.get(id);
  const valido = /^\d{1,2}([,.]\d{1,2})?$/.test(margine) && /^\d+([,.]\d{1,2})?$/.test(costi);
  const s = conto && valido ? sogliaVendita(conto, Number(costi.replace(",", ".")), Number(margine.replace(",", "."))) : null;
  const residuo = (chiave: string) => {
    const r = stime?.get(chiave);
    return r?.stimato != null && r.registrato != null && r.stimato >= r.registrato
      ? (r.stimato - r.registrato).toFixed(2).replace(".", ",") : "";
  };
  const invendute = unita.filter(u => u.stato === "libera" || u.stato === "prenotata");
  const mq = invendute.every(u => (u.mq ?? 0) > 0) ? invendute.reduce((s,u) => s + (u.mq ?? 0), 0) : 0;
  const punti = Math.round(Number(margine.replace(",", ".")) * 100);
  const necessario = obiettivo && invendute.length && /^\d{1,2}([,.]\d{1,2})?$/.test(margine)
    ? Math.max(0, Math.ceil(Math.round(obiettivo.costo * 100) * 10000 / (10000 - punti)) / 100 - obiettivo.confermato) : null;
  const campo = "block w-full rounded-md border bg-background p-2 text-sm";
  return <details className="rounded-lg border bg-card p-3 text-sm">
    <summary className="cursor-pointer font-medium">Simula il prezzo minimo di vendita</summary>
    <div className="my-3 grid gap-2 sm:grid-cols-3">
      <label className="min-w-0">Unità da valutare<select className={campo} value={id} onChange={e => { scegli(e.target.value); scrivi(residuo(e.target.value)); }}>
        <option value="">Scegli unità…</option>
        {unita.map(u => <option key={u.orderId} value={u.orderId}>{[u.edificio, u.sigla].filter(Boolean).join(" · ")}</option>)}
      </select></label>
      <label>Margine sui ricavi (%)<input className={campo} inputMode="decimal" value={margine} onChange={e => imposta(e.target.value)} /></label>
      <label>Costi ancora da sostenere (€)<input className={campo} inputMode="decimal" placeholder="0 se tutti registrati" value={costi} onChange={e => scrivi(e.target.value)} /></label>
    </div>
    {necessario != null && <p className="mb-2">Per raggiungere il margine scelto sull’intera operazione, le {invendute.length} unità residue, prenotate comprese, devono generare almeno <strong>{euroPreciso(necessario)}</strong> senza IVA{mq > 0 && <> · media {euroPreciso(Math.ceil(necessario * 100 / mq) / 100)}/m²</>}. Ricavi necessari = costi finali divisi per (1 − margine sui ricavi). Si sottraggono poi le vendite confermate.</p>}
    {residuo(id) && <p className="my-2 text-xs">Residuo suggerito dal piano · costo finale ripartito meno registrato, {residuo(id)} €. Puoi modificarlo per la prova.</p>}
    <p className="text-xs text-muted-foreground">Includi nei costi residui anche le spese comuni e finanziarie ancora da imputare. La simulazione mantiene le quote attuali e non salva prezzi.</p>
    {conto && <div role="status" className="mt-2 space-y-1">
      <p>Diretti {euroPreciso(conto.costoDiretto)} · Ereditati {euroPreciso(conto.costoEreditato)} · Comuni {euroPreciso(conto.quotaComuni)} · Provvigione {euroPreciso(conto.provvigione)}</p>
      <p className="text-xs text-muted-foreground">{conti.motivo}</p>
      {s ? <>
        <p>Costo finale stimato {euroPreciso(s.finale)} · <strong>Prezzo minimo inclusi i lavori extra {euroPreciso(s.minimo)}</strong></p>
        <p>{s.differenza == null ? "Prezzo di confronto assente" : s.differenza === 0 ? "Il prezzo corrente coincide con la soglia." : s.differenza < 0
          ? `Per raggiungere il margine mancano ${euroPreciso(-s.differenza)} sul prezzo corrente.`
          : `Prezzo corrente superiore alla soglia di ${euroPreciso(s.differenza)}.`}</p>
      </> : <p>Indica i costi residui e un margine da 0 a 99,99%. Il costo finale deve essere positivo.</p>}
    </div>}
  </details>;
}
