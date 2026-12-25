/** Cosa c'è dentro un preventivo «classico», per il suo popup: voci, totali, finanziamento, note e allegati. */
import { useState } from "react";
import { FileText, History } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { QuoteDetailItems } from "@/components/quotes/QuoteDetailItems";
import { VersioniPreventivo } from "./VersioniPreventivo";
import { useAllegatiClassico, usePreventivoClassico, useVociClassico } from "./datiPreventivoClassico";

/** Le prime si vedono subito; un preventivo lungo non spinge il resto del popup in fondo. */
const VOCI_IN_VISTA = 8;

function Titolo({ children }: { children: string }) {
  return <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{children}</h3>;
}

export function OffertaPreventivoClassico({ id, companyId }: { id: string; companyId: string }) {
  const t = useT();
  const [tutte, mostraTutte] = useState(false);
  const [versioni, mostraVersioni] = useState(false);
  const { data: quote } = usePreventivoClassico(id, companyId);
  const { data: items = [], isLoading, isError, refetch } = useVociClassico(id);
  const { data: allegati = [] } = useAllegatiClassico(id);
  const rate = quote?.financing_calculation_json as { tan?: number } | null | undefined;

  return (
    <>
      {quote?.refused_at && (
        <p role="status" className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-orange-950 dark:border-orange-500/40 dark:bg-orange-500/10 dark:text-orange-200">
          {t("Rifiutato dal cliente il {data}", { data: new Date(quote.refused_at).toLocaleDateString("it-IT") })}{quote.refused_reason ? `: ${quote.refused_reason}` : ""}
        </p>
      )}
      <section className="space-y-2">
        <Titolo>{t("Voci e totale")}</Titolo>
        {isLoading ? (
          <div role="status" aria-label={t("Caricamento…")} className="space-y-2">
            {["w-full", "w-5/6", "w-2/3"].map((w) => <Skeleton key={w} className={`h-5 ${w}`} />)}
          </div>
        ) : isError ? (
          <p role="alert" className="text-destructive">
            {t("Non riesco a leggere le voci.")}{" "}
            <button type="button" className="underline" onClick={() => void refetch()}>{t("Riprova")}</button>
          </p>
        ) : items.length === 0 ? (
          <p className="text-muted-foreground">{t("Nessuna voce")}</p>
        ) : (
          <>
            <QuoteDetailItems compatto items={tutte ? items : items.slice(0, VOCI_IN_VISTA)} />
            {items.length > VOCI_IN_VISTA && (
              <Button variant="outline" size="sm" aria-expanded={tutte} onClick={() => mostraTutte(!tutte)}>
                {tutte ? t("Mostra meno") : t("Mostra tutte le {n} voci", { n: String(items.length) })}
              </Button>
            )}
          </>
        )}
        {quote && (
          <dl className="ml-auto max-w-xs space-y-1 border-t pt-2 tabular-nums [&>div]:flex [&>div]:justify-between [&>div]:gap-4 [&_dt]:text-muted-foreground">
            <div><dt>{t("Subtotale")}</dt><dd>{formatCurrency(quote.subtotal || 0)}</dd></div>
            {(quote.discount_percent || 0) > 0 && (
              <div><dt>{t("Sconto {discount_percent}%", { discount_percent: String(quote.discount_percent ?? "") })}</dt><dd>-{formatCurrency(quote.discount_amount || 0)}</dd></div>
            )}
            <div><dt>IVA</dt><dd>{formatCurrency(quote.vat_amount || 0)}</dd></div>
            <div className="font-semibold"><dt className="!text-foreground">{t("Totale")}</dt><dd>{formatCurrency(quote.total || 0)}</dd></div>
          </dl>
        )}
        {quote?.financing_monthly_rate != null && !!quote.financing_num_installments && (
          <p className="text-right text-muted-foreground">
            {t("Oppure paga in comode rate mensili")}:{" "}
            <strong className="tabular-nums text-foreground">{formatCurrency(quote.financing_monthly_rate)} × {quote.financing_num_installments} {t("rate")}</strong>
            {quote.financing_total_due != null && <> · {t("Importo totale dovuto:")} {formatCurrency(quote.financing_total_due)}</>}
            {rate?.tan ? ` ${t("· TAN")} ${rate.tan.toFixed(2)}%` : ""}
          </p>
        )}
      </section>

      {(quote?.description || quote?.notes) && (
        <section className="space-y-2">
          <Titolo>{t("Note per il cliente")}</Titolo>
          {quote.description && <p className="whitespace-pre-line">{quote.description}</p>}
          {quote.notes && <p className="whitespace-pre-line">{quote.notes}</p>}
        </section>
      )}

      {allegati.length > 0 && (
        <section className="space-y-2">
          <Titolo>{t("Documenti Allegati")}</Titolo>
          <ul className="space-y-1.5">
            {allegati.map((a) => (
              <li key={a.id} className="flex items-center gap-2">
                <FileText className="size-4 shrink-0 text-primary" aria-hidden />
                <span className="min-w-0">{a.quote_pdf_materials?.name || "—"}</span>
                {a.quote_pdf_materials?.category && <span className="text-xs text-muted-foreground">{a.quote_pdf_materials.category}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-2">
        <Button variant="outline" size="sm" aria-expanded={versioni} onClick={() => mostraVersioni(!versioni)}>
          <History className="mr-1.5 size-4" aria-hidden />{t("Versioni salvate")}
        </Button>
        {versioni && <VersioniPreventivo quoteId={id} />}
      </section>
    </>
  );
}
