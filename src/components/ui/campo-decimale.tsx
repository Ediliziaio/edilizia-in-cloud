/**
 * Il campo di un numero per chi tiene il NUMERO: superfici, misure, quantità, prezzi, costi e percentuali
 * dei preventivatori edili e del listino. Chi tiene il testo usa `CampoNumeroIT`.
 *
 * Il testo resta qui finché si scrive, così la virgola appena battuta non sparisce (con un
 * <input type="number">, o tenendo solo il numero, «10,5» diventava 105). Uscendo si rivede il numero
 * com'è stato capito.
 *
 * Fino al 23/12/2026 era in dieci copie che leggevano con `Number(testo.replace(",", "."))`: un prezzo
 * «1.250» valeva 1,25 e «1.020,5» lasciava la voce senza quantità, senza dirlo.
 */
import { useState, type ComponentProps } from "react";
import { CampoNumeroIT } from "@/components/ui/campo-numero-it";
import { numeroConSegno, testoDelNumero } from "@/lib/parseDecimalIT";

interface Props extends Omit<ComponentProps<typeof CampoNumeroIT>, "testo" | "onTesto" | "onBlur"> {
  /** `NaN` = «quello che c'è scritto non si legge»: chi tiene solo il numero lo conserva così, e non salva. */
  value: number | null | undefined;
  /** A ogni tasto. `null` se il campo è vuoto o se quello che c'è scritto non si legge (`illeggibile`). */
  onCommit: (valore: number | null, illeggibile: boolean) => void;
  /** Decimali da mostrare almeno, a riposo: un prezzo si legge «18,30», non «18,3». Solo l'aspetto: non arrotonda. */
  decimaliMinimi?: number;
}

function conDecimali(testo: string, minimi: number): string {
  if (!minimi || !testo) return testo;
  const [intero, decimali = ""] = testo.split(",");
  return `${intero},${decimali.padEnd(minimi, "0")}`;
}

export function CampoDecimale({ value, onCommit, leggi = numeroConSegno, decimaliMinimi = 0, ...rest }: Props) {
  const [bozza, setBozza] = useState<string | null>(null);
  const [visto, setVisto] = useState(value);
  if (!Object.is(value, visto)) {
    setVisto(value);
    // Il valore è cambiato per un motivo diverso dalla digitazione (annulla, «Usa come quantità», un
    // massimo applicato, il cestino): vince lui. Il vuoto che per chi usa il campo vale 0 non è un cambio,
    // e un testo che non si legge torna qui come NaN o come vuoto.
    if (bozza !== null) {
      const scritto = leggi(bozza);
      const eQuello = Number.isNaN(scritto)
        ? Number.isNaN(value) || (!value && !Number.isNaN(visto))
        : (scritto ?? 0) === (value ?? 0);
      if (!eQuello) setBozza(null);
    }
  }
  // Il campo è stato smontato (un'altra scheda, un'altra pagina) con un testo che non si leggeva: il testo
  // non c'è più, ma chi salva è ancora fermo e si deve vedere dove.
  const daRiscrivere = bozza === null && Number.isNaN(value);
  return (
    <CampoNumeroIT {...rest} leggi={(testo) => (daRiscrivere ? Number.NaN : leggi(testo))}
      testo={bozza ?? conDecimali(testoDelNumero(Number.isNaN(value) ? null : value), decimaliMinimi)}
      onTesto={(testo) => {
        const n = leggi(testo);
        const illeggibile = Number.isNaN(n);
        setBozza(testo);
        onCommit(illeggibile ? null : n, illeggibile);
      }}
      onBlur={() => { if (bozza !== null && !Number.isNaN(leggi(bozza))) setBozza(null); }} />
  );
}
