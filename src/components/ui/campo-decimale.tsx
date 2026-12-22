import { useState, type ComponentProps } from "react";
import { Input } from "@/components/ui/input";

/**
 * Campo per numeri con virgola/punto decimale (superfici, misure, prezzi…).
 *
 * Un <input type="number"> cancella da solo un valore a metà come "10." —
 * non è un numero valido per il browser — prima ancora che il codice lo veda:
 * scrivere "10,5" un carattere alla volta perdeva il punto e la cifra dopo si
 * attaccava a quella prima ("10,5" → "105"). Qui si scrive testo libero, si
 * mostra esattamente quello che l'utente ha digitato mentre scrive, e il
 * valore numerico (comma o punto, clampato se serve) arriva solo quando è
 * valido; il formato "pulito" rientra quando si esce dal campo.
 */
interface CampoDecimaleProps extends Omit<ComponentProps<typeof Input>, "type" | "value" | "onChange" | "onBlur"> {
  value: number | null | undefined;
  onCommit: (valore: number | null) => void;
  /** Es. `(v) => Math.max(0, v)`: applicato solo al valore numerico, mai al testo mostrato. */
  clamp?: (v: number) => number;
  /** Come mostrare il numero a riposo (fuori focus). Default: il numero così com'è. */
  format?: (v: number) => string;
}

export function CampoDecimale({ value, onCommit, clamp, format, ...rest }: CampoDecimaleProps) {
  const [bozza, setBozza] = useState<string | null>(null);
  const mostrato = bozza ?? (value == null ? "" : format ? format(value) : String(value));
  return (
    <Input
      type="text"
      inputMode="decimal"
      value={mostrato}
      onChange={(e) => {
        const testo = e.target.value;
        setBozza(testo);
        const pulito = testo.trim().replace(",", ".");
        if (pulito === "") {
          onCommit(null);
          return;
        }
        const n = Number(pulito);
        onCommit(Number.isFinite(n) ? (clamp ? clamp(n) : n) : null);
      }}
      onBlur={() => setBozza(null)}
      {...rest}
    />
  );
}
