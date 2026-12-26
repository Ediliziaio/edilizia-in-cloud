import { useId, useState } from "react";
import { Calculator } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatCurrency } from "@/lib/formatters";
import {
  baseRata,
  controllaPiano,
  rateDaModello,
  type ModelloPagamento,
} from "@/lib/orders/modelliPagamento";
import { totaleAnteprimaPagamento } from "@/lib/orders/totaleAnteprimaPagamento";
import { quandoSiPaga, quantoSiPaga } from "./testiPagamento";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export default function AnteprimaModelloPagamento({
  modello,
  bozza = false,
  inFinestra = false,
}: {
  modello: Pick<ModelloPagamento, "nome" | "descrizione" | "righe">;
  bozza?: boolean;
  /** Il nome del modello è già il titolo della finestra: qui non si ripete. */
  inFinestra?: boolean;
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
      className={inFinestra ? "min-w-0 space-y-3" : "min-w-0 space-y-3 rounded-lg border bg-card p-4"}
    >
      {!inFinestra && <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <Calculator className="h-4 w-4 text-primary" />
            {t("Anteprima del piano")}
          </h3>
          <p className="mt-1 break-words text-sm">
            {modello.nome || t("Modello da completare")} · {modello.righe.length}{" "}
            {modello.righe.length === 1 ? t("rata") : t("rate")}
          </p>
        </div>}
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={id} className="text-xs font-normal text-muted-foreground">{t("Totale di esempio IVA inclusa")}</Label>
        <div className="relative w-32 shrink-0">
          <Input
            id={id}
            inputMode="decimal"
            value={totale}
            onChange={(e) => setTotale(e.target.value)}
            className="h-9 pr-7 text-right tabular-nums"
          />
          <span
            className="absolute right-2.5 top-2 text-sm text-muted-foreground"
            aria-hidden
          >
            €
          </span>
        </div>
      </div>
      {importo === null ? (
        <p role="status" className="text-xs text-orange-800">
          {t("Inserisci un importo positivo, con al massimo due decimali.")}
        </p>
      ) : !pianoValido ? (
        <p role="status" className="text-xs text-orange-800">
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
          <ol className="divide-y">
            {rate.map((r, i) => (
              <li
                key={i}
                className="flex gap-2 py-2 first:pt-0"
              >
                <span className="w-4 shrink-0 pt-0.5 text-xs tabular-nums text-muted-foreground">
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-start justify-between gap-2 text-sm">
                    <span className="break-words font-medium">{r.label}</span>
                    <strong className="shrink-0 tabular-nums">
                      {formatCurrency(r.amount)}
                    </strong>
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {quantoSiPaga(modello.righe[i], t)} · {quandoSiPaga(modello.righe[i], t)}
                    {r.importo_da_misurare && (
                      <span className="ml-1 text-orange-700">· {t("previsione")}</span>
                    )}
                    {" · "}
                    {r.giorni_preavviso === 0
                      ? t("avviso alla scadenza")
                      : t("avviso {giorni} giorni prima", { giorni: r.giorni_preavviso })}
                  </p>
                </div>
              </li>
            ))}
          </ol>
          {sforato && (
            <p role="status" className="text-xs text-orange-800">
              {t("Con questo totale gli importi fissi superano il totale: il saldo resta a zero.")}
            </p>
          )}
          <p className="flex justify-between gap-3 border-t pt-2 text-sm">
            <span>{t("Totale IVA inclusa")}</span>
            <strong className="tabular-nums">
              {formatCurrency(rate.reduce((s, r) => s + r.amount, 0))}
            </strong>
          </p>
        </>
      )}
    </section>
  );
}
