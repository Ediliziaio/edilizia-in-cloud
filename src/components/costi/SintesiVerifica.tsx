import {
  ArrowRight,
  CircleAlert,
  Landmark,
  ReceiptText,
  ChartNoAxesCombined,
  SlidersHorizontal,
} from "lucide-react";
import { useMemo } from "react";
import { formatCurrency } from "@/lib/formatters";
import { projectForecast } from "@/lib/finance/forecastLedger";
import type { ForecastDataset } from "@/hooks/useForecastLedger";
import {
  controlloCosto,
  type CostoVerifica,
} from "@/lib/finance/verificaCosti";

import type { Sezione } from "./VerificaCosti";
const euro = (n: number | null) => (n == null ? "—" : formatCurrency(n / 100));
export function SintesiVerifica({
  mese,
  costi,
  cassa,
  banca,
  apri,
  margine,
  simula,
  problemi,
  oggi,
}: {
  mese: string;
  costi: CostoVerifica[];
  cassa?: ForecastDataset;
  banca?: number;
  apri: (s: Sezione) => void;
  margine: boolean;
  simula: boolean;
  problemi: string[];
  oggi: string;
}) {
  const spese = useMemo(
    () =>
      costi
        .filter((c) => !c.annullato_il && c.due_date?.startsWith(mese))
        .map((c) => controlloCosto(c, oggi)),
    [costi, mese, oggi],
  );
  const importo = spese.reduce((s, r) => s + r.netto, 0);
  const problemiSpese = spese.filter((r) => r.avvisi.length > 0).length;
  const rate = cassa?.movements.filter(
    (m) =>
      m.costId &&
      m.direction === "out" &&
      !m.possibleDuplicate &&
      m.date?.startsWith(mese),
  );
  const piano = useMemo(
    () =>
      cassa &&
      projectForecast(cassa.movements, cassa.opening.cents, oggi, 30, 0, {
        includeEstimates: true,
        includeVatEstimates: false,
        includeOverdueExpense: true,
        includeOverdueIncome: false,
        delayDays: 0,
      }),
    [cassa, oggi],
  );
  const scadute = cassa?.movements.filter(
    (m) =>
      m.direction === "out" && m.date && m.date < oggi && !m.possibleDuplicate,
  ).length;
  const voci = [
    {
      id: "spese",
      icona: ReceiptText,
      titolo: "Controlla le spese",
      nota: problemiSpese
        ? problemiSpese + " spese da verificare"
        : "Fatture, IVA e ripartizione tra le commesse",
    },
    ...(cassa
      ? [
          {
            id: "banca",
            icona: Landmark,
            titolo: "Verifica i pagamenti",
            nota: banca
              ? banca + " addebiti del mese da riconciliare"
              : "Movimenti bancari e previsioni di cassa",
          },
        ]
      : []),
    ...(margine
      ? [
          {
            id: "margine",
            icona: ChartNoAxesCombined,
            titolo: "Controlla il margine",
            nota: "Costi di struttura, personale e conto economico",
          },
        ]
      : []),
    ...(simula
      ? [
          {
            id: "prove",
            icona: SlidersHorizontal,
            titolo: "Prova uno scenario",
            nota: "Simula costi e incassi senza modificare i dati",
          },
        ]
      : []),
  ] as const;
  return (
    <div className="space-y-4">
      <div className="eic-riepilogo px-5 py-5">
        <div className="grid gap-5 sm:grid-flow-col sm:auto-cols-fr sm:divide-x sm:divide-border">
          {[
            {
              nome: "Spese del mese",
              valore: euro(importo),
              nota: spese.length + " in scadenza · IVA esclusa",
            },
            ...(cassa
              ? [
                  {
                    nome: "Rate ancora da pagare",
                    valore: euro(rate!.reduce((s, r) => s + r.cents, 0)),
                    nota: "Scadenze del mese · IVA dove prevista",
                  },
                  {
                    nome: "Liquidità di oggi",
                    valore: euro(cassa.opening.cents),
                    nota: "Saldo al " + oggi.split("-").reverse().join("/"),
                  },
                ]
              : []),
          ].map((k, i) => (
            <div key={k.nome} className={i ? "sm:pl-5" : ""}>
              <div className="text-sm text-muted-foreground">{k.nome}</div>
              <div className="my-1 text-2xl font-semibold tabular-nums tracking-tight text-[color:var(--blu)]">
                {k.valore}
              </div>
              <div className="text-xs text-muted-foreground">{k.nota}</div>
            </div>
          ))}
        </div>
      </div>
      {piano?.firstBelow && (
        <button
          type="button"
          className="flex w-full items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-left text-sm text-amber-950 hover:bg-amber-100"
          onClick={() => apri("banca")}
        >
          <CircleAlert size={19} className="shrink-0" />
          <span className="grow">
            <b>Possibile carenza di liquidità nei prossimi 30 giorni</b>
            <span className="mt-0.5 block">
              {scadute
                ? "La previsione include " +
                  scadute +
                  " uscite scadute. Controlla se sono già state pagate."
                : "Controlla le date degli incassi e dei pagamenti."}
            </span>
          </span>
          <ArrowRight size={17} />
        </button>
      )}
      {problemi.length > 0 && (
        <div role="status" className="text-sm text-muted-foreground">
          {problemi.join(" ")}
        </div>
      )}
      <div className="divide-y overflow-hidden rounded-xl border bg-card">
        {voci.map(({ id, icona: Icon, titolo, nota }) => (
          <button
            type="button"
            key={id}
            onClick={() => apri(id as Sezione)}
            className="flex w-full items-center gap-4 px-5 py-4 text-left hover:bg-muted/50 focus-visible:bg-muted"
          >
            <Icon size={20} className="shrink-0 text-[color:var(--blu)]" />
            <span className="grow">
              <span className="block text-sm font-semibold">{titolo}</span>
              <span className="block text-xs text-muted-foreground">
                {nota}
              </span>
            </span>
            <ArrowRight size={17} className="text-muted-foreground" />
          </button>
        ))}
      </div>
    </div>
  );
}
