/**
 * Il campo di un numero nei preventivatori edili: superfici, misure, quantità, prezzi, costi, percentuali.
 *
 * Chi lo usa tiene il numero; il testo resta qui finché si scrive, così la virgola appena battuta non
 * sparisce (con un <input type="number">, o tenendo solo il numero, «10,5» diventava 105). Uscendo si
 * rivede il numero com'è stato capito.
 *
 * Fino al 23/12/2026 era in dieci copie che leggevano con `Number(testo.replace(",", "."))`: un prezzo
 * «1.250» valeva 1,25 e «1.020,5» lasciava la voce senza quantità, senza dirlo.
 */
import { useState, type ComponentProps } from "react";
import { CampoNumeroIT } from "@/components/ui/campo-numero-it";
import { parseDecimalITStrict, testoDelNumero } from "@/lib/parseDecimalIT";

/** Un segno o una virgola da soli: il numero deve ancora cominciare. */
const DA_COMINCIARE = /^[-+]?[.,]?$/;
/** I negativi si leggono, al contrario di `numeroScritto`: in un computo sono una detrazione. */
const leggi = (testo: string) => (DA_COMINCIARE.test(testo.trim()) ? null : parseDecimalITStrict(testo));

interface Props extends Omit<ComponentProps<typeof CampoNumeroIT>, "testo" | "onTesto" | "leggi" | "onBlur"> {
  value: number | null | undefined;
  /** A ogni tasto. `null` se il campo è vuoto o se quello che c'è scritto non si legge (`illeggibile`). */
  onCommit: (valore: number | null, illeggibile: boolean) => void;
}

export function CampoDecimale({ value, onCommit, ...rest }: Props) {
  const [bozza, setBozza] = useState<string | null>(null);
  const [visto, setVisto] = useState(value);
  if (!Object.is(value, visto)) {
    setVisto(value);
    // Il valore è cambiato per un motivo diverso dalla digitazione (annulla, «Usa come quantità», un
    // massimo applicato): vince lui. Il vuoto che per chi usa il campo vale 0 non è un cambio.
    if (bozza !== null && (leggi(bozza) || 0) !== (value ?? 0)) setBozza(null);
  }
  return (
    <CampoNumeroIT {...rest} leggi={leggi} testo={bozza ?? testoDelNumero(value)}
      onTesto={(testo) => {
        const n = leggi(testo);
        const illeggibile = Number.isNaN(n);
        setBozza(testo);
        onCommit(illeggibile ? null : n, illeggibile);
      }}
      onBlur={() => { if (bozza !== null && !Number.isNaN(leggi(bozza))) setBozza(null); }} />
  );
}
