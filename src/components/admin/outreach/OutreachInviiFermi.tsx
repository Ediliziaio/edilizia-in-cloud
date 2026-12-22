import { Link } from "react-router-dom";
import { ArrowRight, PauseCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCampagneFerme } from "./campagne/useCampagneOutreach";
import { numero } from "./campagne/campagneFasi";

const giorno = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", day: "numeric", month: "long" });

/**
 * In cima a Oggi quando ci sono email pronte ma le campagne sono in pausa: dice
 * da quando e perché. Il freno dei rimbalzi ferma i flussi da solo e prima
 * lasciava la pagina identica a quella di un motore che lavora.
 */
export function OutreachInviiFermi({ companyId }: { companyId: string }) {
  const { riepilogo, ferme, freni } = useCampagneFerme(companyId);
  if (ferme.length === 0) return null;

  const inAttesa = ferme.reduce((s, c) => s + c.messaggi_programmati, 0);
  const fermate = ferme.filter((c) => freni.data?.[c.sequence_id]);
  const attive = (riepilogo.data ?? []).filter((c) => c.stato === "active" && c.messaggi_programmati > 0);

  return (
    <section className="rounded-xl border border-amber-300 bg-amber-50/70 px-4 py-3 text-sm dark:border-amber-900 dark:bg-amber-950/30">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <PauseCircle className="h-5 w-5 shrink-0 text-amber-600 max-sm:hidden" aria-hidden="true" />
        <p className="min-w-0 flex-1 basis-64 text-foreground">
          <strong>{attive.length === 0 ? "Nessuna campagna sta spedendo" : `${ferme.length} ${ferme.length === 1 ? "campagna in pausa" : "campagne in pausa"}`}</strong>
          {": "}{numero(inAttesa)} email in attesa{attive.length === 0 ? ` in ${ferme.length} ${ferme.length === 1 ? "campagna in pausa" : "campagne in pausa"}` : ""}.
          {fermate.length > 0 && <> {fermate.length === ferme.length ? "Le ha fermate" : `${fermate.length} le ha fermate`} il freno dei rimbalzi: troppi indirizzi inesistenti.</>}
        </p>
        <Button size="sm" variant="outline" asChild className="bg-card">
          <Link to="/admin/marketing?tab=sequenze">Vai a Sequenze <ArrowRight className="ml-1.5 h-3.5 w-3.5" aria-hidden="true" /></Link>
        </Button>
      </div>
      <details className="mt-2 sm:ml-8">
        <summary className="cursor-pointer text-xs font-medium text-foreground/80">Quali campagne e da quando</summary>
        <ul className="mt-1.5 divide-y divide-amber-200/70 text-xs dark:divide-amber-900/60">
          {ferme.map((c) => {
            const f = freni.data?.[c.sequence_id];
            return (
              <li key={c.sequence_id} className="flex flex-wrap gap-x-3 gap-y-0.5 py-1.5">
                <span className="min-w-0 flex-1 basis-56 font-medium text-foreground">{c.nome}</span>
                <span className="tabular-nums text-muted-foreground">{numero(c.messaggi_programmati)} email</span>
                <span className="text-muted-foreground">
                  {f ? `Fermata il ${giorno.format(new Date(f.fermato_at))}: ${f.rimbalzi} rimbalzi su ${f.prime_email} prime email` : freni.isError ? "Motivo non disponibile" : freni.data ? "In pausa a mano" : "…"}
                </span>
              </li>
            );
          })}
        </ul>
        <p className="mt-1.5 text-xs text-muted-foreground">Prima di riprendere conviene verificare gli indirizzi mai contattati: se tornano i rimbalzi, il freno le ferma di nuovo.</p>
      </details>
    </section>
  );
}
