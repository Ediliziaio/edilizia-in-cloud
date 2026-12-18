import { useId, useState } from "react";
import { Calculator } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatCurrency } from "@/lib/formatters";
import {
  baseRata,
  controllaPiano,
  quandoRataModello,
  quantoRata,
  rateDaModello,
  type ModelloPagamento,
} from "@/lib/orders/modelliPagamento";
import { totaleAnteprimaPagamento } from "@/lib/orders/totaleAnteprimaPagamento";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export default function AnteprimaModelloPagamento({
  modello,
  bozza = false,
}: {
  modello: Pick<ModelloPagamento, "nome" | "descrizione" | "righe">;
  bozza?: boolean;
}) {
  const t = useT();
  const id = useId();
  const [totale, setTotale] = useState("10000");
  const importo = totaleAnteprimaPagamento(totale);
  // Ogni rata ha il suo numero (percentuale o importo) e il piano sta in piedi: allora si fanno i conti.
  const pianoValido =
    modello.righe.length > 0 &&
    modello.righe.every((r) => {
      const base = baseRata(r.base);
      if (base === "percentuale") return r.percent > 0 && r.percent <= 100;
      if (base === "importo") return Number(r.importo) > 0;
      return true;
    }) &&
    controllaPiano(modello.righe) === null;
  const rate =
    importo !== null && pianoValido
      ? rateDaModello(modello, importo)
      : [];
  // Con importi fissi il piano dipende dal totale: se le rate fisse lo superano, lo si dice.
  const sforato =
    importo !== null &&
    rate.length > 0 &&
    rate.reduce((s, r) => s + r.amount, 0) - importo > 0.004;
  return (
    <section
      aria-label={bozza ? t("Anteprima della bozza") : t("Anteprima del modello")}
      className="min-w-0 space-y-4 rounded-xl border bg-muted/20 p-4"
    >
      <div>
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Calculator className="h-4 w-4 text-primary" />
          {t("Anteprima del piano")}
        </h3>
        <p className="mt-2 break-words text-sm font-medium">
          {modello.nome || t("Modello da completare")} · {modello.righe.length}{" "}
          {modello.righe.length === 1 ? t("rata") : t("rate")}
        </p>
        {modello.descrizione && (
          <p className="mt-1 text-xs text-muted-foreground">
            {modello.descrizione}
          </p>
        )}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={id}>{t("Totale di esempio IVA inclusa")}</Label>
        <div className="relative">
          <Input
            id={id}
            inputMode="decimal"
            value={totale}
            onChange={(e) => setTotale(e.target.value)}
            className="pr-8"
          />
          <span
            className="absolute right-3 top-2.5 text-sm text-muted-foreground"
            aria-hidden
          >
            €
          </span>
        </div>
      </div>
      {importo === null ? (
        <p role="status" className="text-xs text-amber-800">
          {t("Inserisci un importo positivo, con al massimo due decimali.")}
        </p>
      ) : !pianoValido ? (
        <p role="status" className="text-xs text-amber-800">
          {t("Completa il piano (percentuali, importi e saldo) per vedere gli importi.")}
        </p>
      ) : (
        <>
          <div
            role="img"
            aria-label={t("Ripartizione del totale: {quote}", { quote: rate.map((r) => formatCurrency(r.amount)).join(", ") })}
            className="flex h-2 overflow-hidden rounded-full bg-muted"
          >
            {rate.map((r, i) => (
              <span
                key={i}
                style={{ width: `${importo ? Math.min(100, (r.amount / importo) * 100) : 0}%` }}
                className={
                  i === modello.righe.length - 1
                    ? "bg-emerald-500"
                    : i % 2
                      ? "bg-primary/50"
                      : "bg-primary"
                }
              />
            ))}
          </div>
          <ol className="space-y-3">
            {rate.map((r, i) => (
              <li
                key={i}
                className="flex gap-3 border-b pb-3 last:border-0 last:pb-0"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-background text-[11px] font-medium">
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-start justify-between gap-2 text-sm">
                    <span className="break-words font-medium">{r.label}</span>
                    <strong className="shrink-0 tabular-nums">
                      {formatCurrency(r.amount)}
                    </strong>
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {quantoRata(modello.righe[i])} · {quandoRataModello(modello.righe[i])}
                    {r.importo_da_misurare && (
                      <span className="ml-1 text-amber-700">· {t("previsione")}</span>
                    )}
                  </p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {t("Preavviso:")}{" "}
                    {r.giorni_preavviso === 0
                      ? t("alla scadenza")
                      : t("{giorni_preavviso} giorni prima", { giorni_preavviso: String(r.giorni_preavviso ?? "") })}
                  </p>
                </div>
              </li>
            ))}
          </ol>
          {sforato && (
            <p role="status" className="text-xs text-amber-800">
              {t("Con questo totale gli importi fissi superano il totale: il saldo resta a zero.")}
            </p>
          )}
          <p className="flex justify-between gap-3 border-t pt-3 text-sm">
            <span>{t("Totale IVA inclusa")}</span>
            <strong className="tabular-nums">
              {formatCurrency(rate.reduce((s, r) => s + r.amount, 0))}
            </strong>
          </p>
        </>
      )}
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        {t("Importi di esempio. Le date effettive si definiscono nella commessa; il saldo include gli eventuali arrotondamenti. Le rate a misura si dividono quello che le rate fisse lasciano: è una previsione.")}
      </p>
    </section>
  );
}
