// src/components/orders/generali/contratto/BarraAccordo.tsx
// Accordo quadro: quanto del tetto è già nei lavori dentro, e l'avviso prima che il resto scada.
import type { AccordoQuadro } from "@/lib/orders/generali/accordoQuadro";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { dataIt, euro } from "./formato";

export function BarraAccordo({ a }: { a: AccordoQuadro }) {
  const t = useT();
  const avviso = a.avviso === "oltre" ? t("I lavori superano il tetto di {importo}: serve un atto aggiuntivo.", { importo: euro(-a.resta) })
    : a.avviso === "scaduto" ? t("È scaduto con {importo} non usati.", { importo: euro(a.resta) })
      : a.avviso === "scade" ? (a.mancano === 0 ? t("Scade oggi: {importo} non ancora usati si perdono.", { importo: euro(a.resta) })
        : a.mancano === 1 ? t("Scade domani: {importo} non ancora usati si perdono.", { importo: euro(a.resta) })
          : t("Scade tra {n} giorni: {importo} non ancora usati si perdono.", { n: a.mancano!, importo: euro(a.resta) }))
        : a.avviso === "quasi_finito" ? t("Resta meno del 10% del tetto.") : null;
  return (
    <div className="border-t px-4 py-2.5 text-sm">
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 tabular-nums">
        <span><span className="font-medium">{t("Accordo quadro")}</span> · {t("usati {usato} su {tetto}", { usato: euro(a.usato), tetto: euro(a.tetto) })}</span>
        <span className="text-xs text-muted-foreground">
          {[a.resta > 0 && t("restano {importo}", { importo: euro(a.resta) }), a.scadenza && t("scade il {data}", { data: dataIt(a.scadenza) })].filter(Boolean).join(" · ")}
        </span>
      </p>
      <div role="progressbar" aria-label={t("Quanto è usato dell'accordo quadro")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, a.percentuale)}
        className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
        <div className={cn("h-full rounded-full", a.avviso === "oltre" ? "bg-destructive" : "bg-primary")} style={{ width: `${Math.min(100, a.percentuale)}%` }} />
      </div>
      {avviso && <p role="status" className={cn("mt-1.5 text-xs", a.avviso === "oltre" ? "text-destructive" : "text-orange-700 dark:text-orange-300")}>{avviso}</p>}
    </div>
  );
}
