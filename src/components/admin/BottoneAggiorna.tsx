import { RefreshCw } from "lucide-react";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** «Aggiorna» nella testata delle pagine superadmin: da telefono resta l'icona. */
export function BottoneAggiorna({ onClick, inCorso, etichetta = "Aggiorna", disabled }: { onClick: () => void; inCorso?: boolean; etichetta?: string; disabled?: boolean }) {
  return (
    <Button type="button" variant="outline" size="sm" className={BOTTONE_SECONDARIO} aria-label={etichetta} title={etichetta} disabled={disabled || inCorso} onClick={onClick}>
      <RefreshCw aria-hidden="true" className={cn(inCorso && "animate-spin")} /><span className="max-sm:hidden">{etichetta}</span>
    </Button>
  );
}
