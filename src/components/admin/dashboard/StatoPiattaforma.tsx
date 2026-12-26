import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ASPETTO_GUASTO } from "@/components/admin/RigaGuasto";
import { SegnoGiudizio } from "@/components/admin/platform-health/Panoramica";
import { formattaPercentuale, tempoSalute } from "@/components/admin/platform-health/data";
import { contaJob, giudica, indirizzoSalute } from "@/components/admin/platform-health/problemi";
import type { useSalutePiattaforma } from "@/components/admin/platform-health/queries";
import { cn } from "@/lib/utils";

const RIGHE = 4;

/**
 * La prima risposta della mattina: la piattaforma sta bene o no, e che cosa si è rotto.
 * Gli stessi problemi della pagina «Salute», una riga l'uno; ogni riga porta dove si sistema.
 */
export function StatoPiattaforma({ lettura }: { lettura: ReturnType<typeof useSalutePiattaforma> }) {
  const { salute, problemi, nonLette, inAttesa } = lettura;
  const dati = salute.data;
  const giudizio = !dati && salute.isError ? { stato: "incompleto" as const, titolo: "Non riesco a leggere lo stato della piattaforma", osservare: 0 }
    : giudica(problemi, { nonLette: nonLette.length, inAttesa: inAttesa || !dati });
  const daFare = problemi.filter((p) => p.gravita !== "da-osservare");
  const altri = daFare.length - RIGHE;
  const job = dati && contaJob(dati);

  return (
    <section aria-labelledby="stato-piattaforma" className="overflow-hidden rounded-xl border bg-card">
      <div className="flex min-h-12 items-center gap-3 px-4 py-2">
        <SegnoGiudizio stato={giudizio.stato} />
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3">
          <h2 id="stato-piattaforma" className="text-sm font-semibold">{giudizio.stato === "bene" ? "La piattaforma sta bene" : giudizio.titolo}</h2>
          <p className="text-xs tabular-nums text-muted-foreground">
            {nonLette.length > 0 && !inAttesa && dati ? "Non lette: " + nonLette.join(", ")
              : dati && [
                dati.riepilogo.disponibilita_24h_pct != null && "App online " + formattaPercentuale(dati.riepilogo.disponibilita_24h_pct) + " nelle ultime 24 ore",
                job && job.regolari.length + job.rientrati.length > 0 && job.regolari.length + job.rientrati.length + " lavori automatici regolari",
                giudizio.osservare > 0 && giudizio.osservare + " da tenere d’occhio",
              ].filter(Boolean).join(" · ")}
          </p>
        </div>
        {salute.isError && !dati
          ? <Button type="button" variant="outline" size="sm" className="h-8 shrink-0" onClick={() => void salute.refetch()}>Riprova</Button>
          : <Link to="/admin/salute" className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline">Apri salute<ArrowRight className="size-3.5" aria-hidden="true" /></Link>}
      </div>
      {daFare.length > 0 && dati && (
        <ul className="divide-y border-t" aria-label="Che cosa non va">
          {daFare.slice(0, RIGHE).map((p) => {
            const { icona: Icona, colore, nome } = ASPETTO_GUASTO[p.gravita];
            return (
              <li key={p.id}>
                <Link to={indirizzoSalute(p.vai)} className="flex items-center gap-3 px-4 py-2 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                  <Icona aria-hidden="true" className={cn("size-4 shrink-0", colore)} />
                  <span className="min-w-0 flex-1 md:flex md:items-baseline md:gap-3">
                    <span className="block text-sm font-medium md:shrink-0"><span className="sr-only">{nome}: </span>{p.titolo}</span>
                    <span className="block min-w-0 truncate text-xs text-muted-foreground" title={p.effetto}>{[p.chi, p.rimedio ?? p.effetto].filter(Boolean).join(" · ")}</span>
                  </span>
                  {p.dal && <span className="shrink-0 text-xs tabular-nums text-muted-foreground max-sm:hidden">{tempoSalute(p.dal, dati.calcolato_il)}</span>}
                  <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {altri > 0 && <Link to="/admin/salute" className="block border-t px-4 py-2 text-xs font-medium text-primary hover:underline">{altri === 1 ? "Vedi un altro problema" : `Vedi altri ${altri} problemi`}</Link>}
    </section>
  );
}
