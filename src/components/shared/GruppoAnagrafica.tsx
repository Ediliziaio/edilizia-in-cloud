import { useState, type ComponentProps } from "react";
import { Collapsible } from "@/components/ui/collapsible";

/** Durante una ricerca apre i risultati, poi ripristina la scelta precedente. */
export function GruppoAnagrafica({ ricerca, defaultOpen = false, ...props }: ComponentProps<typeof Collapsible> & { ricerca: boolean }) {
  const [aperto, setAperto] = useState(defaultOpen);
  return <Collapsible {...props} open={ricerca || aperto} onOpenChange={v => { if (!ricerca) setAperto(v); }} />;
}
