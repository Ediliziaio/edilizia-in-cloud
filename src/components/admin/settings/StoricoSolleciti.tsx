/** Quando è stato sentito il cliente e cosa ha promesso, dal più recente. */
import { useState } from "react";
import { CalendarClock, Send } from "lucide-react";
import type { EventoCliente } from "./contiServizi";
import { eur, giornoAnno, meseAnno } from "./formatoServizi";

const VISIBILI = 2;
const CANALE = { whatsapp: "WhatsApp", email: "Email", copia: "Testo copiato" } as const;

const mesi = (e: EventoCliente) => (e.da === e.fino ? meseAnno(e.da) : `${meseAnno(e.da)} – ${meseAnno(e.fino)}`);
function descrizione(e: EventoCliente): string {
  if (e.tipo === "sollecito") return ["Sollecito", e.canale && CANALE[e.canale], e.importo && eur(Number(e.importo)), mesi(e)].filter(Boolean).join(" · ");
  if (!e.promessa_data) return "Data promessa tolta";
  return `Ha promesso di pagare il ${giornoAnno(e.promessa_data)}${e.nota ? `: ${e.nota}` : ""}`;
}

export function StoricoSolleciti({ eventi }: { eventi: EventoCliente[] }) {
  const [tutti, setTutti] = useState(false);
  if (!eventi.length) return null;
  const ordinati = [...eventi].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return (
    <section aria-label="Solleciti e promesse" className="text-xs text-muted-foreground">
      <ul className="space-y-1">
        {(tutti ? ordinati : ordinati.slice(0, VISIBILI)).map((e) => {
          const Icona = e.tipo === "sollecito" ? Send : CalendarClock;
          return (
            <li key={e.id} className="flex items-start gap-2">
              <Icona className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
              <span className="w-20 shrink-0 tabular-nums">{giornoAnno(e.giorno)}</span>
              <span className="min-w-0 flex-1 text-foreground">{descrizione(e)}</span>
            </li>
          );
        })}
      </ul>
      {eventi.length > VISIBILI && <button type="button" aria-expanded={tutti} className="mt-1 font-medium text-primary hover:underline" onClick={() => setTutti((v) => !v)}>{tutti ? "Mostra solo gli ultimi" : `Mostra tutti (${eventi.length})`}</button>}
    </section>
  );
}
