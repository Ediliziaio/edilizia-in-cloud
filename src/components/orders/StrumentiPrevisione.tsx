import { useState } from "react";
import { Download, SlidersHorizontal } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { formatCurrency } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { scenarioFinale } from "@/lib/orders/analisiPrevisione";
import type { PrevisioneAFinire } from "@/lib/orders/previsioneAFinire";
import type { TotaliQuadro } from "@/lib/orders/quadroPagamenti";

const euro = (n: number | null | undefined) => (n == null ? "—" : formatCurrency(n));
const pct = (n: number | null, base: number | null) =>
  n == null || !base || base <= 0
    ? "—"
    : ((100 * n) / base).toLocaleString("it-IT", { maximumFractionDigits: 1 }) + "%";

export type IndicatoriCommessa = {
  avanzamento?: number | null;
  cassa?: TotaliQuadro | null;
  fatturato?: number | null;
  budgetIncompleto: boolean;
  consegneAperte: boolean;
};

export function Indicatori({
  p,
  dati,
  apri,
}: {
  p: PrevisioneAFinire;
  dati: IndicatoriCommessa;
  apri: (key: string) => void;
}) {
  const q = dati.cassa;
  const elenco = [
    ["Contratto aggiornato", euro(p.ricavi.finale), "totale-ricavi"],
    ["Avanzamento lavori", pct(dati.avanzamento ?? null, 100), "totale-ricavi"],
    [
      "Budget utilizzato",
      dati.budgetIncompleto ? "—" : pct(p.costiDiretti.consuntivo, p.costiDiretti.budget),
      "totale-costi",
    ],
    ...(q
      ? [
          ["Incassato sul dovuto", pct(q.incassato, q.incassato + q.daIncassare), "totale-ricavi"],
          ["Saldo di cassa", euro(q.cassa), "totale-ricavi"],
        ]
      : []),
  ];
  return (
    <div className="mt-2">
      <div className="grid grid-cols-2 gap-2 md:flex md:flex-wrap md:justify-between md:gap-x-5">
        {elenco.map(([nome, valore, key]) => (
          <button
            type="button"
            className="text-left text-xs hover:text-primary"
            key={nome}
            onClick={() => apri(key)}
          >
            <span className="block text-muted-foreground">{nome}</span>
            <strong
              className={
                (nome === "Saldo di cassa" && q && q.cassa < 0) ||
                (nome === "Budget utilizzato" &&
                  p.costiDiretti.budget != null &&
                  (p.costiDiretti.consuntivo ?? 0) > p.costiDiretti.budget)
                  ? "text-orange-800"
                  : "tabular-nums"
              }
            >
              {valore}
            </strong>
          </button>
        ))}
      </div>
      {(dati.budgetIncompleto || dati.consegneAperte || p.vociDaStimare.length > 0) && (
        <p className="mt-1 text-xs text-orange-800" role="status">
          Previsione provvisoria
          {dati.budgetIncompleto && " · budget incompleto"}
          {dati.consegneAperte && (
            <button type="button" className="ml-1 underline" onClick={() => apri("totale-costi")}>
              Verifica consegne e fatture
            </button>
          )}
          {p.vociDaStimare.length > 0 && " · stime mancanti"}
        </p>
      )}
    </div>
  );
}

export function Flussi({ dati }: { dati: IndicatoriCommessa }) {
  const q = dati.cassa;
  if (!q) return null;
  const max = Math.max(q.incassato, q.pagato, 1);
  return (
    <div className="space-y-1 text-xs">
      <p className="font-medium">Movimenti del piano pagamenti · importi lordi</p>
      {dati.fatturato != null && (
        <p>
          Fatturato {euro(dati.fatturato)} · incassato sul fatturato {pct(q.incassato, dati.fatturato)}
        </p>
      )}
      {(
        [
          ["Incassato", q.incassato],
          ["Pagato", q.pagato],
        ] as const
      ).map(([nome, valore], i) => (
        <div key={nome} className="grid grid-cols-[5rem_1fr_auto] items-center gap-2">
          {nome}
          <div className="h-1.5 rounded bg-muted">
            <div
              className={i ? "h-full rounded bg-orange-500" : "h-full rounded bg-blue-600"}
              style={{ width: Math.max(0, (100 * valore) / max) + "%" }}
            />
          </div>
          <b>{euro(valore)}</b>
        </div>
      ))}
      <p>
        Da incassare {euro(q.daIncassare)} · da pagare {euro(q.daPagare)} · saldo {euro(q.cassa)}
      </p>
      {(q.incassoScaduto > 0 || q.pagamentoScaduto > 0) && (
        <p className="text-orange-800">
          Scaduti · incassi {euro(q.incassoScaduto)} · pagamenti {euro(q.pagamentoScaduto)}
        </p>
      )}
    </div>
  );
}

async function esporta(p: PrevisioneAFinire, note: string[]) {
  const { libroPrevisione } = await import("@/lib/orders/libroPrevisione");
  const libro = libroPrevisione(p,note);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([await libro.xlsx.writeBuffer()]));
  link.download = "previsione-fine-lavori.xlsx";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

const campo = "mt-1 block w-full min-w-0 rounded-md border bg-background p-2 text-right";
function Prova({ p, mensile }: { p: PrevisioneAFinire; mensile: number | null }) {
  const t = useT();
  const perditaCerta = -(p.margineDopoStrutturaMassimo ?? p.margineDirettoMassimo);
  const [key, scegli] = useState("");
  const [quantita, q] = useState("");
  const [prezzo, pr] = useState("");
  const [costi, impostaCosti] = useState("5");
  const [ore, impostaOre] = useState("10");
  const [mesi, impostaMesi] = useState("0");
  const numero = (s: string) => (/^\d+(?:[.,]\d{1,4})?$/.test(s.trim()) ? Number(s.replace(",", ".")) : NaN);
  const stima = key ? { key, importo: numero(quantita) * numero(prezzo) } : undefined;
  const test = (segno: number) =>
    scenarioFinale(
      p,
      {
        variazione: segno * numero(costi),
        ore: segno * numero(ore),
        mesi: segno > 0 ? numero(mesi) : 0,
        mensile,
      },
      stima,
    );
  return (
    <>
      <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
        <label className="col-span-2 sm:col-span-1">
          Stima da sostituire
          <select
            className={campo}
            value={key}
            onChange={(e) => {
              scegli(e.target.value);
              q("");
              pr("");
            }}
          >
            <option value="">Usa le stime attuali</option>
            {p.voci.map((v) => (
              <option key={v.key} value={v.key}>
                {v.label}
              </option>
            ))}
          </select>
        </label>
        {key && (
          <>
            <label>
              Quantità residua
              <input inputMode="decimal" className={campo} value={quantita} onChange={(e) => q(e.target.value)} />
            </label>
            <label>
              Costo unitario (€)
              <input inputMode="decimal" className={campo} value={prezzo} onChange={(e) => pr(e.target.value)} />
            </label>
          </>
        )}
        <label>
          Altri costi (± %)
          <input
            inputMode="decimal"
            className={campo}
            value={costi}
            onChange={(e) => impostaCosti(e.target.value)}
          />
        </label>
        <label>
          Manodopera (± %)
          <input inputMode="decimal" className={campo} value={ore} onChange={(e) => impostaOre(e.target.value)} />
        </label>
        {mensile != null && p.struttura.finale != null && (
          <label>
            Ritardo prudente (mesi)
            <input
              inputMode="decimal"
              className={campo}
              value={mesi}
              onChange={(e) => impostaMesi(e.target.value)}
            />
          </label>
        )}
      </div>
      <div className="overflow-auto" aria-live="polite">
        <table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th className="text-left">Scenario</th>
              <th>Costi diretti</th>
              <th>Margine diretto</th>
              <th>Dopo struttura</th>
            </tr>
          </thead>
          <tbody>
            {["Favorevole", "Centrale", "Prudente"].map((nome, i) => {
              const r = test(i - 1);
              return (
                <tr className="border-t" key={nome}>
                  <th className="py-3 text-left">{nome}</th>
                  {[r?.costi, r?.margine, r?.dopo].map((v, j) => (
                    <td key={j} className="pl-4">
                      {euro(v)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {p.margineDiretto.finale == null && perditaCerta > 0 && (
        <p role="status" className="text-sm font-semibold text-red-700">
          {t("Perdita già certa: almeno {importo}.", { importo: euro(perditaCerta) })}
        </p>
      )}
      {!test(-1) || !test(1) ? (
        <p role="alert">Verifica le stime mancanti, le quantità e le percentuali da 0 a 100.</p>
      ) : (
        <p className="text-xs text-muted-foreground">
          Le variazioni incidono solo sulle spese ancora da coprire. Il ritardo aggiuntivo incide sulla struttura
          dello scenario prudente. Un trattino indica un dato mancante.
        </p>
      )}
    </>
  );
}

export function StrumentiPrevisione({
  p,
  mensile,
  note,
}: {
  p: PrevisioneAFinire;
  mensile: number | null;
  note: string[];
}) {
  const [aperto, apri] = useState(false);
  const [stato, set] = useState<"ok" | "attesa" | "errore">("ok");
  return (
    <div className="flex items-center gap-2 text-xs">
      <button type="button" className="tap-compact inline-flex h-8 items-center gap-1.5 rounded-md border px-3 font-medium hover:bg-muted" onClick={() => apri(true)}>
        <SlidersHorizontal size={14} aria-hidden />
        Scenari
      </button>
      <button
        type="button"
        className="tap-compact max-md:hidden inline-flex h-8 items-center gap-1.5 rounded-md border px-3 font-medium hover:bg-muted disabled:opacity-60"
        disabled={stato === "attesa"}
        onClick={() => {
          set("attesa");
          void esporta(p, note).then(
            () => set("ok"),
            () => set("errore"),
          );
        }}
      >
        <Download size={14} aria-hidden />
        Excel
      </button>
      {stato === "errore" && <span role="alert">Esportazione non riuscita</span>}
      <Dialog open={aperto} onOpenChange={apri}>
        <DialogContent className="max-h-[90dvh] w-[96vw] max-w-3xl grid-cols-[minmax(0,1fr)] overflow-auto">
          <DialogTitle>Scenari a fine lavori</DialogTitle>
          <DialogDescription>
            Simulazione temporanea. Le spese già maturate e gli impegni firmati restano invariati. Chiudi per
            azzerare le prove.
          </DialogDescription>
          {aperto && <Prova p={p} mensile={mensile} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
