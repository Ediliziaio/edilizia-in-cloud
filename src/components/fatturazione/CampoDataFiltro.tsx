import { useState } from "react";
import { Input } from "@/components/ui/input";
import { dataFiltroPlausibile } from "@/lib/fatturazione/periodoFiltro";

/**
 * Campo data di un filtro: quello che si sta scrivendo resta nel campo, e al filtro arriva
 * solo una data plausibile (o il vuoto). Prima ogni cifra dell'anno ricaricava l'elenco con
 * l'anno 2, 20, 202… (18/12/2026).
 */
export function CampoDataFiltro({ id, valore, onCambia, className, "aria-label": ariaLabel }: {
  id?: string; valore: string; onCambia: (v: string) => void; className?: string; "aria-label"?: string;
}) {
  const [bozza, setBozza] = useState(valore);
  // Il filtro cambiato da fuori («Azzera», ripristino dall'indirizzo) vince su quello che c'è nel campo.
  const [visto, setVisto] = useState(valore);
  if (visto !== valore) { setVisto(valore); setBozza(valore); }
  return (
    <Input id={id} type="date" className={className} aria-label={ariaLabel} value={bozza}
      onChange={(e) => {
        const v = e.target.value;
        setBozza(v);
        if (v !== valore && dataFiltroPlausibile(v)) onCambia(v);
      }}
      onBlur={() => { if (!dataFiltroPlausibile(bozza)) setBozza(valore); }}
    />
  );
}
