import { useState } from "react";
import { Input } from "@/components/ui/input";
import { formatCurrency } from "@/lib/formatters";

export function StimaPartner() {
  const [clienti, setClienti] = useState("5");
  const [commissione, setCommissione] = useState("");
  const valore = Number(commissione.trim().replace(",", "."));
  const valido = /^\d{1,6}$/.test(clienti) && /^\d{1,6}([.,]\d{1,2})?$/.test(commissione.trim());
  const mese = Math.round(valore * 100) * Number(clienti) / 100;
  return <details className="rounded-2xl border bg-card px-4 shadow-sm">
    <summary className="cursor-pointer py-4 font-semibold text-primary">Simula le commissioni mensili e annuali</summary>
    <div className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
      <label>Clienti attivi ipotizzati<Input inputMode="numeric" value={clienti} onChange={e => setClienti(e.target.value)} /></label>
      <label>Commissione mensile per cliente (€)<Input placeholder="es. 15,50" inputMode="decimal" value={commissione} onChange={e => setCommissione(e.target.value)} /></label>
      <output className="rounded-xl bg-primary/5 p-3 font-semibold tabular-nums">{valido ? <>{formatCurrency(mese)} al mese<br />{formatCurrency(mese * 12)} in 12 mesi</> : "Indica clienti e commissione in euro."}</output>
    </div>
    <p className="py-3 text-xs text-muted-foreground">Proiezione a clienti e compensi costanti. Il saldo disponibile resta invariato.</p>
  </details>;
}
