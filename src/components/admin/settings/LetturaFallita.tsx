/** Al posto dell'elenco quando la lettura non riesce: un errore non deve sembrare un elenco vuoto. */
import { AlertCircle, RefreshCw } from "lucide-react";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";

export function LetturaFallita({ testo, dettaglio, onRiprova }: { testo: string; dettaglio?: string; onRiprova: () => void }) {
  return (
    <StatoVuoto icona={AlertCircle} titolo={testo} testo={dettaglio}
      azione={<Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={onRiprova}><RefreshCw aria-hidden="true" />Riprova</Button>} />
  );
}
