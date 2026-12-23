/**
 * Come `CampoNumeroIT`, per chi tiene il NUMERO e non il testo: le righe di una bolla, gli articoli
 * di un carico (23/12/2026).
 *
 * Il testo battuto resta qui finché corrisponde al numero di chi usa il campo; se quel numero cambia
 * da fuori (la lettura della bolla, i seriali, «Annulla») vince lui. Uscendo si rivede il numero com'è
 * stato capito: se volevi 1,25 e hai scritto «1.250», leggi 1250 prima di salvare.
 */
import { useState, type ComponentProps } from "react";
import { CampoNumeroIT } from "@/components/ui/campo-numero-it";
import { numeroScritto, testoDelNumero } from "@/lib/parseDecimalIT";

type Props = Omit<ComponentProps<typeof CampoNumeroIT>, "testo" | "onTesto" | "leggi" | "onBlur"> & {
  valore: number | null | undefined;
  /** `null` se il campo è vuoto, `NaN` se quello che c'è scritto non si legge: chi salva si ferma. */
  onValore: (n: number | null) => void;
};

/** Chi tiene il numero può scrivere 0 al posto del vuoto o di un testo illeggibile: non è un cambio da fuori. */
function corrisponde(scritto: number | null, tenuto: number | null | undefined) {
  if (Number.isNaN(scritto)) return Number.isNaN(tenuto) || tenuto === 0;
  return (scritto ?? 0) === (tenuto ?? 0);
}

export function CampoNumeroValore({ valore, onValore, ...rest }: Props) {
  const [bozza, setBozza] = useState<{ testo: string; numero: number | null } | null>(null);
  const inCorso = bozza !== null && corrisponde(bozza.numero, valore) ? bozza : null;
  // Il campo è stato chiuso e riaperto con un testo che non si leggeva: il testo non c'è più, ma chi
  // salva è ancora fermo e si deve vedere dove.
  const daRiscrivere = inCorso === null && Number.isNaN(valore);
  return (
    <CampoNumeroIT {...rest}
      testo={inCorso ? inCorso.testo : daRiscrivere ? "" : testoDelNumero(valore)}
      leggi={(testo) => (daRiscrivere ? Number.NaN : numeroScritto(testo))}
      onTesto={(testo) => {
        const numero = numeroScritto(testo);
        setBozza({ testo, numero });
        onValore(numero);
      }}
      onBlur={() => { if (bozza && !Number.isNaN(bozza.numero)) setBozza(null); }} />
  );
}
