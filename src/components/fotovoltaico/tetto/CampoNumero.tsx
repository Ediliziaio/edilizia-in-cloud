import { useState } from "react";

/** Numero che si scrive liberamente: vale appena è nei limiti, e se resta a metà torna com'era. */
export function CampoNumero({ valore, min, max, passo = .1, etichetta, disabled, onCambia }: {
  valore: number; min: number; max: number; passo?: number; etichetta: string; disabled?: boolean; onCambia: (n: number) => void;
}) {
  const [testo, setTesto] = useState<string | null>(null);
  return <input type="number" inputMode="decimal" aria-label={etichetta} min={min} max={max} step={passo} disabled={disabled}
    value={testo ?? String(valore)}
    onChange={(e) => {
      setTesto(e.target.value);
      const n = Number(e.target.value);
      if (e.target.value !== "" && Number.isFinite(n) && n >= min && n <= max && n !== valore) onCambia(n);
    }}
    onBlur={() => setTesto(null)}
    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}/>;
}
