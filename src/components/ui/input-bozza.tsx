import { useState, type ComponentProps } from "react";
import { Input } from "@/components/ui/input";

/**
 * Come `Input`, ma mostra il testo digitato così com'è mentre si scrive, non il
 * valore che arriva da fuori a ogni carattere. Un <input type="number"> cancella
 * da solo un valore a metà come "10." — non è un numero valido per il browser —
 * prima ancora che `onChange` lo veda: scrivere "10,5" un carattere alla volta
 * perdeva il punto e la cifra dopo si attaccava a quella prima ("10,5" → "105").
 * Da usare al posto di `<Input type="number">` quando il parsing/clamping resta
 * quello già scritto nel chiamante (qui si cambia solo come il campo si mostra).
 */
export function InputBozza({ value, onChange, onBlur, ...rest }: Omit<ComponentProps<typeof Input>, "type">) {
  const [bozza, setBozza] = useState<string | null>(null);
  return (
    <Input
      type="text"
      inputMode="decimal"
      value={bozza ?? value}
      onChange={(e) => {
        setBozza(e.target.value);
        onChange?.(e);
      }}
      onBlur={(e) => {
        setBozza(null);
        onBlur?.(e);
      }}
      {...rest}
    />
  );
}
