import { lunghezzaSalvata } from "@/lib/programmazione/limitiTesto";

/**
 * Sotto un campo di testo: tace finché c'è spazio, conta quando il limite è vicino e, quando è superato, dice quanto
 * si perde. Non blocca la scrittura: con un testo incollato si vede tutto e si sceglie che cosa togliere.
 */
export function ContatoreTesto({ testo, max }: { testo: string; max: number }) {
  const n = lunghezzaSalvata(testo);
  if (n <= max * 0.9) return null;
  if (n <= max) return <span className="mt-0.5 block text-[11px] tabular-nums text-slate-500">{n} di {max} caratteri</span>;
  return (
    <span role="status" className="mt-0.5 block text-[11px] font-medium text-rose-700">
      {n - max === 1 ? "Testo troppo lungo: l'ultimo carattere non si salva." : `Testo troppo lungo: gli ultimi ${(n - max).toLocaleString("it-IT")} caratteri non si salvano.`}
    </span>
  );
}
