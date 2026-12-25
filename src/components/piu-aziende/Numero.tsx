import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { variazione } from "@/lib/periodoReport";

/** Riquadro con un numero e, quando c'è, il confronto col periodo prima. */
export function Numero({ titolo, valore, adesso, prima, nota }: { titolo: string; valore: string; adesso?: number; prima?: number; nota?: string }) {
  const delta = adesso !== undefined && prima !== undefined ? variazione(adesso, prima) : null;
  const sotto = delta !== null ? `${delta > 0 ? "+" : ""}${delta}% sul periodo prima` : nota;
  return <Dato nome={titolo} valore={valore} nota={sotto} spiega={sotto} />;
}
