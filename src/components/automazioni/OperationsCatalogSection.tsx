import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { OperationsCatalogEntry } from "@/lib/automations/operationsCatalog";

type Props = { entries: readonly OperationsCatalogEntry[]; busy: boolean; onChoose: (id: string) => void };
export function OperationsCatalogSection({ entries, busy, onChoose }: Props) {
  const t = useT();
  const configurable = entries.filter(entry => entry.availability === "configurable");
  const unavailable = entries.filter(entry => entry.availability !== "configurable");
  if (!entries.length) return null;
  return <section aria-label={t("Automazioni operative")} className="space-y-4 border-b pb-6">
    <div><h2 className="text-base font-semibold">{t("Automazioni per il lavoro quotidiano")}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{t("Scegli un caso: crei una bozza disattivata. Prima di usarla scegli responsabili, condizioni e approvazioni.")}</p></div>
    {configurable.length > 0 && <div className="grid gap-x-6 gap-y-4 md:grid-cols-2">
      {configurable.map(entry => <article key={entry.id} className="space-y-3 rounded-lg border p-4">
        <div className="flex items-start justify-between gap-3"><h3 className="text-sm font-semibold">{t(entry.title)}</h3><span className="shrink-0 text-xs text-muted-foreground">{t(entry.verification === "end_to_end" ? "Provato dall’inizio alla fine" : "Da configurare")}</span></div>
        <dl className="space-y-2 text-sm">
          <div><dt className="text-xs font-medium text-muted-foreground">{t("Quando succede")}</dt><dd>{t(entry.when)}</dd></div>
          <div><dt className="text-xs font-medium text-muted-foreground">{t("Cosa propone")}</dt><dd>{t(entry.proposes)}</dd></div>
        </dl>
        <details className="text-xs text-muted-foreground"><summary className="cursor-pointer font-medium">{t("Cosa serve")}</summary><p className="pt-1.5 leading-relaxed">{t(entry.needs)} {t("Il responsabile iniziale sei tu: puoi cambiarlo nella bozza.")}</p></details>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => onChoose(entry.id)}>{t("Crea bozza disattivata")}</Button>
      </article>)}
    </div>}
    {unavailable.length > 0 && <details className="border-t pt-3">
      <summary className="cursor-pointer text-sm font-medium">{t("Altri casi operativi · non ancora disponibili")} ({unavailable.length})</summary>
      <p className="mt-2 text-xs text-muted-foreground">{t("Questi casi sono nel piano, ma non possono ancora essere attivati da questo catalogo.")}</p>
      <ul className="mt-2 divide-y text-sm">{unavailable.map(entry => <li key={entry.id} className="py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2"><h3 className="font-medium">{t(entry.title)}</h3><span className="text-xs text-muted-foreground">{t(entry.availability === "needs_verification" ? "Collegamento da verificare" : "Da collegare")}</span></div>
        <p className="mt-1 text-xs text-muted-foreground">{t(entry.when)} {t(entry.needs)}</p>
      </li>)}</ul>
    </details>}
  </section>;
}
