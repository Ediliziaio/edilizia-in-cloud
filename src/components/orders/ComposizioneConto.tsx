import type { PrevisioneAFinire } from "@/lib/orders/previsioneAFinire";
import { formatCurrency } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type Props = {
  tipo: "costi" | "margineDiretto" | "struttura" | "margineDopo";
  periodo: "consuntivo" | "finale";
  p: PrevisioneAFinire;
  spese?: import("@/lib/controlloGestione/strutturaStorica").StoricoQuota["spese"];
  riparto?: ReadonlyMap<string, number>;
  apri: (key: string) => void;
};
const euro = (x: number | null) => (x == null ? "Da verificare" : formatCurrency(x));

export function ComposizioneConto({ tipo, periodo, p, riparto, spese, apri }: Props) {
  const t = useT();
  const oggi = periodo === "consuntivo";
  const costi = tipo === "costi";
  const struttura = tipo === "struttura" || tipo === "margineDopo";
  const margine = tipo === "margineDopo" || tipo === "margineDiretto";
  const totale = p.costiDiretti[periodo];
  const voci = p.voci.filter((v) => v[periodo] !== 0);
  const percentuali = totale != null && totale > 0 && voci.every((v) => (v[periodo] ?? 0) >= 0);
  const quote = Array.from(riparto ?? []).sort((a, b) => b[1] - a[1]);
  const quota = p.struttura.consuntivo;
  const quadrata =
    quota != null && quote.reduce((s, [, v]) => s + Math.round(v * 100), 0) === Math.round(quota * 100);
  const titolo = costi
    ? "Somma dei costi di commessa"
    : margine
      ? "Dal ricavo al margine"
      : "Spese aziendali attribuite alla commessa";
  const riga = (nome: string, valore: number | null, segno: string) => (
    <div className={"flex justify-between gap-3 py-1.5 " + (segno === "=" ? "border-t font-semibold" : "")}>
      <dt>
        {segno} {nome}
      </dt>
      <dd className="shrink-0">{euro(valore)}</dd>
    </div>
  );
  return (
    <section aria-label={titolo} className="space-y-2 py-1 text-xs tabular-nums">
      <h4 className="font-semibold">
        {titolo} · {oggi ? "Ad oggi" : "Fine lavori"}
      </h4>
      {costi && (
        <>
          <p className="text-muted-foreground">
            {oggi
              ? "Solo costi maturati. Gli ordini ancora aperti sono nella colonna A finire."
              : "Costi maturati più impegni residui e stime a finire."}{" "}
            La quota di struttura viene sottratta dopo il margine diretto.
          </p>
          <dl className="max-w-3xl divide-y">
            {voci.map((v) => {
              const valore = v[periodo];
              const incidenza = percentuali && valore != null ? (valore / totale) * 100 : null;
              return (
                <div key={v.key} className="flex items-center justify-between gap-3 py-1.5">
                  <dt className="flex-1">
                    <button
                      type="button"
                      className="text-left text-primary hover:underline"
                      onClick={() => apri(v.key)}
                    >
                      {valore != null && valore < 0 ? "−" : "+"} {t(v.label)}
                    </button>
                  </dt>
                  {incidenza != null && (
                    <dd className="flex items-center gap-2 text-muted-foreground">
                      <span
                        aria-hidden
                        className="hidden h-1.5 w-32 overflow-hidden rounded-full bg-muted sm:block"
                      >
                        <span
                          className="block h-full rounded-full bg-blue-500"
                          style={{ width: incidenza + "%" }}
                        />
                      </span>
                      {incidenza.toLocaleString("it-IT", { maximumFractionDigits: 1 })}%
                    </dd>
                  )}
                  <dd className="min-w-24 text-right">{valore == null ? "Da stimare" : euro(Math.abs(valore))}</dd>
                </div>
              );
            })}
            {totale == null
              ? riga("Minimo già noto", p.costiFinaliNoti, "≥")
              : riga("Totale costi diretti", totale, "=")}
          </dl>
        </>
      )}
      <div className={margine && struttura ? "grid gap-x-8 gap-y-3 md:grid-cols-2" : undefined}>
        {margine && (
          <dl className="max-w-3xl self-start">
            {riga("Ricavi", p.ricavi[periodo], "")}
            {riga("Costi diretti", totale, "−")}
            {riga("Margine diretto", p.margineDiretto[periodo], "=")}
            {struttura && (
              <>
                {riga("Quota struttura", p.struttura[periodo], "−")}
                {riga("Margine dopo struttura", p.margineDopoStruttura[periodo], "=")}
              </>
            )}
          </dl>
        )}
        {struttura && (
          <div className="max-w-3xl rounded-lg border bg-background px-3 py-2">
            <h5 className="font-semibold">Composizione della quota di struttura</h5>
            {quote.length > 0 && quadrata ? (
              <div className="divide-y">
                {quote.map(([nome, importo]) => {
                  const righe = Array.from(spese?.get(nome) ?? []);
                  const unica = righe.length === 1 ? righe[0][1].nome : null;
                  const etichetta = !unica || unica === nome ? nome : unica.startsWith(nome + " · ") ? unica : nome + " · " + unica;
                  const quadra = righe.reduce((s, [, r]) => s + Math.round(r.quota * 100), 0) === Math.round(importo * 100);
                  return <div key={nome} className="py-1.5">
                    <div className="flex justify-between gap-3 font-medium">
                      <span>{quadra ? etichetta : nome}</span><span>{euro(importo)}</span>
                    </div>
                    {righe.length > 1 && quadra && <dl>
                      {righe.map(([id, s]) => <div key={id} className="flex justify-between gap-3 py-1 pl-3 text-muted-foreground">
                        <dt>{s.nome}</dt><dd className="shrink-0">{euro(s.quota)}</dd>
                      </div>)}
                    </dl>}
                    {righe.length > 0 && !quadra && <p className="text-amber-800">Dettaglio spese da verificare.</p>}
                  </div>;
                })}
              </div>
            ) : (
              <p className="text-muted-foreground">
                {quota == null
                  ? "Riparto non disponibile per il periodo."
                  : "Riparto per categoria da verificare."}
              </p>
            )}
            <dl>
              {riga("Quota maturata", quota, "=")}
              {!oggi && p.struttura.aFinire !== 0 && (
                <>
                  {riga("Stima residua", p.struttura.aFinire, "+")}
                  {riga("Quota a fine lavori", p.struttura.finale, "=")}
                </>
              )}
            </dl>
          </div>
        )}
      </div>
    </section>
  );
}
