import { Input } from "@/components/ui/input";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useTestoCheSegue } from "@/hooks/useTestoCheSegue";
import { RICERCA_ELENCO } from "@/components/orders/BarraElenco";

export function CampoRicercaRicevute({ valore, onCambia }: { valore: string; onCambia: (testo: string) => void }) {
  const t = useT();
  const [testo, scrivi] = useTestoCheSegue(valore, onCambia);
  return (
    <div className={cn(RICERCA_ELENCO, "max-sm:w-full")}>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        aria-label={t("Cerca fornitore, fattura, note o riferimenti")}
        placeholder={t("Cerca fornitore, fattura, note o riferimenti…")}
        className="h-8 pl-8 text-xs"
        value={testo}
        onChange={(e) => scrivi(e.target.value)}
      />
    </div>
  );
}
