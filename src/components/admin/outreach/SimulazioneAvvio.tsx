import { useState } from "react";
import type { FlowNode } from "../../../../supabase/functions/_shared/outreach-flow";
import { simulaSequenza, type Scenario } from "./simulazioneSequenza";

export function SimulazioneAvvio({ nodi, tracking }: { nodi: FlowNode[]; tracking: boolean }) {
  const [scenario, scegli] = useState<Scenario>("silenzio");
  const [dopo, cambia] = useState(1);
  const { passi, fine } = simulaSequenza(nodi, scenario, tracking, dopo);
  const email = nodi.filter(n => (n.node_type ?? n.channel) === "email");
  return <details className="rounded-md border p-3">
    <summary className="cursor-pointer font-medium">Simula la sequenza senza inviare</summary>
    <p className="my-2 text-xs text-muted-foreground">Contatto fittizio, dall’inizio del flusso. Tempi indicativi senza quote, finestre orarie o ritardi casuali. Testi prima di firma e personalizzazioni del mittente.</p>
    <div className="flex flex-wrap gap-2">
      <select aria-label="Comportamento del contatto" className="rounded border bg-background p-2" value={scenario}
        onChange={e => scegli(e.target.value as Scenario)}>
        <option value="silenzio">Nessuna interazione</option><option value="apertura">Apre ogni email</option>
        <option value="risposta">Risponde</option><option value="automatico">Risposta automatica</option>
        <option value="uscita">Si disiscrive</option><option value="rimbalzo">Rimbalzo definitivo</option>
      </select>
      {scenario !== "silenzio" && scenario !== "apertura" && email.length > 1 &&
        <select aria-label="Quando avviene" className="rounded border bg-background p-2" value={dopo} onChange={e => cambia(Number(e.target.value))}>
          {email.map((n,i) => <option key={n.id} value={i+1}>Dopo l’email {i+1}</option>)}
        </select>}
    </div>
    {!tracking && scenario === "apertura" && <p>Tracciamento disattivato. Le aperture non sono rilevate.</p>}
    <ol className="my-2 divide-y">{passi.map((p,i) => <li key={i} className="break-words py-2">
      <span className="mr-2 text-xs text-muted-foreground">Giorno {Math.floor(p.ore / 24)} +{p.ore % 24}h</span>{p.titolo}
      {p.testo && <p className="whitespace-pre-line text-xs text-muted-foreground">{p.testo}</p>}
    </li>)}</ol>
    <p role="status" className="font-medium">{fine}</p>
  </details>;
}
