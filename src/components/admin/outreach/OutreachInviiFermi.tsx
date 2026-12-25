import { Link } from "react-router-dom";
import { ArrowRight, PauseCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avviso } from "@/components/admin/crm-dashboard/Riquadro";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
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
    <Avviso icona={PauseCircle} azione={
      <Button size="sm" variant="outline" asChild className={BOTTONE_SECONDARIO}>
        <Link to="/admin/marketing?tab=sequenze">Vai a Sequenze <ArrowRight aria-hidden="true" /></Link>
      </Button>
    }>
      <p>
        <strong>{attive.length === 0 ? "Nessuna campagna sta spedendo" : `${ferme.length} ${ferme.length === 1 ? "campagna in pausa" : "campagne in pausa"}`}</strong>
        {": "}{numero(inAttesa)} email in attesa{attive.length === 0 ? ` in ${ferme.length} ${ferme.length === 1 ? "campagna in pausa" : "campagne in pausa"}` : ""}.
        {fermate.length > 0 && <> {fermate.length === ferme.length ? "Le ha fermate" : `${fermate.length} le ha fermate`} il freno dei rimbalzi: troppi indirizzi inesistenti.</>}
      </p>
      <details className="mt-1 text-xs">
        <summary className="cursor-pointer font-medium">Quali campagne e da quando</summary>
        <ul className="mt-1 divide-y divide-orange-200 dark:divide-orange-900">
          {ferme.map((c) => {
            const f = freni.data?.[c.sequence_id];
            return (
              <li key={c.sequence_id} className="flex flex-wrap gap-x-3 gap-y-0.5 py-1.5">
                <span className="min-w-0 flex-1 basis-56 font-medium">{c.nome}</span>
                <span className="tabular-nums">{numero(c.messaggi_programmati)} email</span>
                <span>
                  {f ? `Fermata il ${giorno.format(new Date(f.fermato_at))}: ${f.rimbalzi} rimbalzi su ${f.prime_email} prime email` : freni.isError ? "Motivo non disponibile" : freni.data ? "In pausa a mano" : "…"}
                </span>
              </li>
            );
          })}
        </ul>
        <p className="mt-1">Prima di riprendere conviene verificare gli indirizzi mai contattati: se tornano i rimbalzi, il freno le ferma di nuovo.</p>
      </details>
    </Avviso>
  );
}
