import { controlloStudio, indiceAttenzione } from "@/lib/portali/analisi";
import type { RigaQuadroStudio } from "@/lib/commercialista/quadroStudio";
import { datiInsufficienti } from "@/lib/agenzia/segnalazioni";
import type { ClienteAgenzia } from "@/lib/agenzia/riepilogo";

function Stato({ testo, livello, motivo }: { testo: string; livello: number; motivo: string }) {
  return (
    <details className="relative z-10 w-fit max-w-full text-xs print:hidden">
      <summary
        className={
          "cursor-pointer py-1 font-medium " +
          [
            "text-muted-foreground",
            "text-emerald-800 dark:text-emerald-300",
            "text-amber-800 dark:text-amber-300",
            "text-destructive",
          ][livello]
        }
      >
        {testo}
      </summary>
      <p className="max-w-sm text-muted-foreground">{motivo}</p>
    </details>
  );
}
export function StatoStudio({ r }: { r: RigaQuadroStudio }) {
  const x = controlloStudio(r);
  if (!x) return null;
  return (
    <Stato
      testo={`${x.totale - x.problemi.length}/${x.totale} controlli senza anomalie`}
      livello={x.urgenti ? 3 : x.problemi.length ? 2 : 1}
      motivo={
        x.problemi.length
          ? "Verifica " + x.problemi.join(", ") + "."
          : "Nessuna bozza, scarto, fattura da registrare, possibile doppione o scaduto. Verifica riferita ai dati disponibili."
      }
    />
  );
}
export function StatoMarketing({ r }: { r: ClienteAgenzia & { avvisi: { grave: boolean }[] } }) {
  if (r.livello !== "completo" || datiInsufficienti([r]).length)
    return (
      <Stato testo="Indice non disponibile" livello={0} motivo="Servono numeri sufficienti e accesso completo." />
    );
  const n = indiceAttenzione(r.avvisi);
  return (
    <Stato
      testo={`Stato ${n}/100`}
      livello={r.avvisi.some((a) => a.grave) ? 3 : n < 100 ? 2 : 1}
      motivo="Indice operativo del periodo. Si parte da 100 e si tolgono 30 punti per ogni avviso urgente e 10 per gli altri, fino a zero. Non misura la redditività."
    />
  );
}
