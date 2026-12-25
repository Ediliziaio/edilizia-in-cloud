/**
 * I moduli Facebook e Instagram dei brand: una riga per modulo, coi contatti portati e l'ultimo arrivato.
 * Sopra, una riga dice se i contatti stanno arrivando.
 */
import { format, parseISO } from "date-fns";
import { it } from "date-fns/locale";
import { CheckCircle2, Clock, Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useModuliLeadMeta } from "@/hooks/useModuliLeadMeta";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { cn } from "@/lib/utils";

/** L'anno si scrive solo se non è quello in corso: sul telefono lo spazio serve al nome del modulo. */
const quando = (iso: string) => {
  const d = parseISO(iso);
  return format(d, d.getFullYear() === new Date().getFullYear() ? "d MMM, HH:mm" : "d MMM yyyy", { locale: it });
};
const contatti = (n: number) => `${n.toLocaleString("it-IT")} ${n === 1 ? "contatto" : "contatti"}`;

export default function ModuliMetaPiattaforma({ integrationId, collegato }: { integrationId: string; collegato: boolean }) {
  const {
    forms, isLoading, formsError, leadCounts, leadCountsError, pages, webhookHealth, getPageName, backfillingFormId, importaPassati,
  } = useModuliLeadMeta(PLATFORM_ADMIN_COMPANY_ID, integrationId);

  const pagine = pages.filter((p) => p.selected).map((p) => p.asset_name).filter(Boolean).join(", ");
  const attivi = forms.filter((f) => f.status === "active").length;
  const arrivano = webhookHealth?.health === "healthy";

  return (
    <div className="space-y-2 text-sm">
      <p>
        <span className="text-muted-foreground">Pagine: </span>
        {pagine || "nessuna pagina scelta"}
      </p>

      {webhookHealth && (
        <p
          className={cn(
            "flex flex-wrap items-center gap-x-2 rounded-md px-3 py-2",
            arrivano ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300" : "bg-orange-50 text-orange-800 dark:bg-orange-950/30 dark:text-orange-300",
          )}
        >
          {arrivano ? <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" /> : <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />}
          {webhookHealth.lastEvent ? (
            <>
              <span className="font-medium">{arrivano ? "I contatti stanno arrivando" : "Nessun contatto da più di 48 ore"}</span>
              <span>{contatti(webhookHealth.recentCount)} in 7 giorni, ultimo il {quando(webhookHealth.lastEvent.received_at)}</span>
            </>
          ) : (
            <span className="font-medium">Nessun contatto negli ultimi 7 giorni</span>
          )}
        </p>
      )}

      {isLoading ? (
        <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Leggo i moduli…</p>
      ) : formsError ? (
        <p className="text-destructive">Non riesco a leggere i moduli: ricarica la pagina tra poco.</p>
      ) : forms.length === 0 ? (
        <p className="text-muted-foreground">Nessun modulo collegato: scegli una pagina e i suoi moduli.</p>
      ) : (
        <section aria-label="Moduli" className="rounded-md border">
          <h3 className="border-b bg-muted/40 px-3 py-1.5 text-xs font-medium text-muted-foreground">
            Moduli: {attivi} attivi su {forms.length}
          </h3>
          <ul className="divide-y">
            {forms.map((f) => {
              const conteggio = leadCounts[String(f.form_id)];
              const attivo = f.status === "active";
              return (
                <li key={f.id} className="flex items-center gap-3 px-3 py-1.5">
                  <span className={cn("h-2 w-2 shrink-0 rounded-full", attivo ? "bg-emerald-500" : "bg-muted-foreground/40")} aria-hidden="true" />
                  <div className="min-w-0 flex-1 sm:flex sm:items-baseline sm:gap-2">
                    <p className="font-medium max-sm:line-clamp-2 sm:truncate" title={`${f.form_name} (codice Meta ${f.form_id})`}>{f.form_name}</p>
                    <p className="truncate text-xs text-muted-foreground">{getPageName(f.page_asset_id)}{!attivo && " · non attivo"}</p>
                  </div>
                  <div className="shrink-0 text-right sm:flex sm:items-baseline sm:gap-3">
                    <p className="font-semibold tabular-nums">{leadCountsError ? "–" : conteggio ? contatti(conteggio.total) : "…"}</p>
                    <p className="text-xs tabular-nums text-muted-foreground sm:w-32">{conteggio?.lastAt ? quando(conteggio.lastAt) : "—"}</p>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="shrink-0 px-2 text-primary"
                    disabled={!collegato || !!backfillingFormId}
                    onClick={() => void importaPassati(f.form_id)}
                    title="Porta nel CRM i contatti che questo modulo ha già raccolto"
                    aria-label={`Importa i contatti passati di ${f.form_name}`}
                  >
                    {backfillingFormId === f.form_id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                    <span className="max-lg:hidden">Importa i passati</span>
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {leadCountsError && <p className="text-xs text-muted-foreground">Non riesco a contare i contatti di ogni modulo: ricarica la pagina tra poco.</p>}
    </div>
  );
}
