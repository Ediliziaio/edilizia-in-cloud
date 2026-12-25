import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Da mettere sulla scheda che contiene l'`ElencoTabella`: dà la misura a `DettaglioRiga`. */
export const SCHEDA_ELENCO = "overflow-hidden [container-type:inline-size]";

/** Dentro le celle lo stile delle tabelle mette tutto su una riga: giusto per un dato, non per un dettaglio aperto. */
const COME_FUORI = "[&_.flex-wrap]:!flex-wrap [&_.flex-col]:!flex-col [&_div:not(.flex,.inline-flex,.grid,.hidden)]:!block";

/** Il contenuto aperto sotto una riga di `ElencoTabella`: resta largo quanto la scheda anche se la tabella scorre di lato, così i suoi pulsanti si vedono. */
export function DettaglioRiga({ children }: { children: ReactNode }) {
  return <div className={cn("space-y-3 whitespace-normal md:sticky md:left-12 md:max-w-[calc(100cqw-4rem)]", COME_FUORI)}>{children}</div>;
}
