import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  controlliCommerciali,
  type DatiCommerciali,
} from "@/lib/preventivi/controlliCommerciali";
const euro = new Intl.NumberFormat("it-IT", {
  style: "currency",
  currency: "EUR",
});
export function RiepilogoCommerciale({
  dati,
  totale,
}: {
  dati?: DatiCommerciali;
  totale: number;
}) {
  const t = useT();
  if (!dati) return null;
  const { note, senzaPrezzo, rate } = controlliCommerciali(dati, totale);
  if (!note.length && !rate.length) return null;
  return (
    <div className="space-y-2 text-xs">
      {note.length > 0 && (
        <div className="rounded-lg border border-orange-200 bg-orange-50 p-2 text-orange-950">
          <strong>{t("Da verificare")}</strong>
          <ul className="list-disc space-y-1 pl-4">
            {note.map((n) => (
              <li key={n}>{t(n)}</li>
            ))}
          </ul>
          {senzaPrezzo.length > 0 && (
            <p className="mt-1">
              {t("Righe")} {senzaPrezzo.slice(0, 8).join(", ")}
              {senzaPrezzo.length > 8 ? " +" + (senzaPrezzo.length - 8) : ""}
            </p>
          )}
        </div>
      )}
      {rate.length > 0 && (
        <details className="rounded-lg border bg-background p-2">
          <summary className="cursor-pointer font-medium">
            {t("Pagamenti")} · {rate.length} {t("scadenze")}
          </summary>
          <dl>
            {rate.map((r, i) => (
              <div key={i} className="mt-2 flex justify-between gap-2">
                <dt className="min-w-0 break-words">
                  {r.nome}
                  {r.previsione ? " · " + t("stima") : ""}
                </dt>
                <dd className="shrink-0 font-semibold tabular-nums">
                  {euro.format(r.importo)}
                </dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </div>
  );
}
