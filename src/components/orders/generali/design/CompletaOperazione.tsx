import { ArrowRight, Check, ListChecks } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { RigaDaFare } from "./RigaDaFare";

export interface PassoOperazione {
  id: "unita" | "calendario" | "stime" | "approva" | "fonti";
  titolo: string;
  /** Cosa manca, o cosa è fatto. */
  testo: string;
  fatto: boolean;
  azione?: { etichetta: string; apri: () => void };
}

export function CompletaOperazione({ passi, telefono, inLista = false }: {
  passi: PassoOperazione[]; telefono: boolean;
  /** Dentro la lista «Da fare» della Panoramica: solo le righe, senza un titolo proprio. */
  inLista?: boolean;
}) {
  const t = useT();
  const daFare = passi.filter(p => !p.fatto);
  if (!daFare.length) return null;
  const completati = passi.filter(p => p.fatto);
  if (inLista) {
    return <div className="divide-y">
      {daFare.map((passo, indice) => (
        <RigaDaFare key={passo.id} titolo={passo.titolo} testo={passo.testo} prima={indice === 0}
          azioni={passo.azione && !telefono ? [{ etichetta: passo.azione.etichetta, apri: passo.azione.apri }] : []} />
      ))}
    </div>;
  }

  return (
    <section aria-labelledby="completa-operazione" className="generale-panel overflow-hidden">
      <header className="flex flex-wrap items-center gap-2 border-b px-3 py-2 sm:px-4">
        <ListChecks className="size-4 text-primary" aria-hidden="true" />
        <h2 id="completa-operazione" className="text-sm font-semibold">{t("Completa l’operazione")}</h2>
        <span className="text-xs text-muted-foreground">{t("{n} da completare", { n: daFare.length })}</span>
      </header>
      <ul className="divide-y">
        {daFare.map((passo, indice) => (
          <li key={passo.id} className={cn(
            "flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 sm:px-4",
            indice === 0 && "bg-orange-50/60 dark:bg-orange-500/5",
          )}>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{passo.titolo}</p>
              <p className="text-xs text-muted-foreground">{passo.testo}</p>
            </div>
            {passo.azione && !telefono && (
              <button type="button" onClick={passo.azione.apri} className="generale-text-link inline-flex shrink-0 items-center gap-1 text-xs font-medium">
                {passo.azione.etichetta} <ArrowRight className="size-3.5" aria-hidden="true" />
              </button>
            )}
          </li>
        ))}
      </ul>
      {completati.length > 0 && (
        <details className="generale-freccia-apribile border-t px-3 py-2 text-xs text-muted-foreground sm:px-4">
          <summary className="w-fit cursor-pointer font-medium">{t(completati.length === 1 ? "1 passaggio completato" : "{n} passaggi completati", { n: completati.length })}</summary>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {completati.map(p => <li key={p.id} className="flex items-start gap-2">
              <Check className="size-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
              <span><strong className="font-medium text-foreground">{p.titolo}</strong> · {p.testo}</span>
            </li>)}
          </ul>
        </details>
      )}
    </section>
  );
}
