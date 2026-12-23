import { useState } from "react";
import { format, parseISO } from "date-fns";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { serieRegistro, totalePunto, type Punto } from "@/lib/attivita/registro";
import { cn } from "@/lib/utils";

/** Colonne per ora o per giorno. Ogni colonna è un pulsante: l'ora filtra l'elenco, il giorno si apre. */
export default function RegistroAndamento({ punti, perOra, scelta, onScegli }: {
  punti: Punto[];
  perOra: boolean;
  scelta: string;
  onScegli: (punto: Punto) => void;
}) {
  const t = useT();
  const [attivo, setAttivo] = useState<Punto>();
  const picco = Math.max(1, ...punti.map(totalePunto));
  const giorno = (iso: string, formato: string) => format(parseISO(iso), formato, { locale: dateFnsCampo() });
  const esteso = (p: Punto) => perOra ? `${p.chiave}:00 – ${p.chiave}:59`
    : p.da === p.a ? giorno(p.da, "EEEE d MMMM") : `${giorno(p.da, "d MMM")} – ${giorno(p.a, "d MMM")}`;
  const dettaglio = (p: Punto) => [esteso(p), ...serieRegistro.filter(s => p[s.campo]).map(s => `${t(s.nome)} ${p[s.campo]}`)].join(" · ");
  // Con molte colonne si scrive una data ogni tanto: tutte insieme non si leggerebbero.
  const ogni = Math.ceil(punti.length / 8);
  const etichetta = (p: Punto, i: number) => perOra ? p.chiave
    : punti.length <= 8 ? giorno(p.da, "EEE d") : i % ogni === 0 ? giorno(p.da, "d MMM") : "";
  const letto = attivo ?? punti.find(p => p.chiave === scelta);
  return <section aria-label={t("Andamento")} className="min-w-0">
    <h4 className="flex min-w-0 items-baseline justify-between gap-2 text-xs font-semibold text-muted-foreground">
      <span className="shrink-0">{perOra ? t("Per ora") : t("Andamento")}</span>
      <span aria-hidden className="truncate font-normal first-letter:uppercase">{letto ? dettaglio(letto) : ""}</span>
    </h4>
    <div role="group" aria-label={perOra ? t("Per ora") : t("Andamento")} className="mt-1 flex h-28 gap-px" onMouseLeave={() => setAttivo(undefined)}>
      {punti.map((p, i) => {
        const totale = totalePunto(p);
        return <button key={p.chiave} type="button" disabled={!totale} aria-pressed={scelta === p.chiave}
          aria-label={dettaglio(p)}
          onMouseEnter={() => setAttivo(totale ? p : undefined)} onFocus={() => setAttivo(p)} onBlur={() => setAttivo(undefined)}
          onClick={() => onScegli(p)}
          className="flex !min-h-0 min-w-0 flex-1 flex-col rounded-md enabled:hover:bg-muted aria-pressed:bg-orange-50 aria-pressed:hover:bg-orange-50">
          <span className="flex w-full flex-1 flex-col justify-end border-b px-px">
            <span className="mx-auto flex w-full max-w-7 flex-col-reverse gap-px" style={{ height: totale ? `max(4px, ${100 * totale / picco}%)` : 0 }}>
              {serieRegistro.map(s => p[s.campo] > 0 && <span key={s.campo} className={cn("w-full first:rounded-b-[1px] last:rounded-t-sm", s.fondo)} style={{ flex: `${p[s.campo]} 1 0` }} />)}
            </span>
          </span>
          <span className={cn("h-4 whitespace-nowrap text-center text-[10px] leading-4 text-muted-foreground", !perOra && punti.length > 8 && "overflow-visible text-start")}>{etichetta(p, i)}</span>
        </button>;
      })}
    </div>
  </section>;
}
