/** I numeri di una scheda, nella fascia comune: ognuno apre il suo pannello. */
import type { ElementType } from "react";
import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";

export interface NumeroScheda {
  label: string;
  value: number | string;
  sub?: string;
  tono?: "rosso";
  icon?: ElementType;
  onClick?: () => void;
}

export function RigaNumeri({ numeri, className }: { numeri: NumeroScheda[]; className?: string }) {
  return (
    <FasciaNumeri className={className}>
      {numeri.map((n) => <Dato key={n.label} nome={n.label} valore={n.value} nota={n.sub} spiega={n.sub} icona={n.icon} tono={n.tono ? "urgente" : undefined} onClick={n.onClick} />)}
    </FasciaNumeri>
  );
}
