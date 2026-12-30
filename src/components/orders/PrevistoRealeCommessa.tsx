/**
 * «Previsto e reale» (24/11/2026): la previsione dei lavori fatta dalla pianta e salvata con la
 * commessa, accanto a quanto la commessa è costata e durata. Compare solo se una previsione è
 * stata salvata, e solo a chi vede i costi. Dove il reale manca lo dice, senza stimarlo.
 * Il calcolo è in `lib/planimetrie/previstoReale.ts`.
 */
import { percorsiPlanimetrie } from "@/lib/planimetrie/render/percorsi";
import { useOrderEconomicsBase } from "@/hooks/useOrderEconomicsBase";
import type { EconItem } from "@/lib/orders/economics";
import { Scale } from "lucide-react";
import { usePrevistoReale } from "@/hooks/usePrevisioneLavoriCommessa";
import { cn } from "@/lib/utils";
import type { RigaConfronto } from "@/lib/planimetrie/previstoReale";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { TestataSezione } from "./SezioneCommessa";

const euro = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 2 });
const gg = (n: number) => `${n.toLocaleString("it-IT")} gg`;
const MANCA = <span className="text-muted-foreground">manca</span>;

function Scarto({ previsto, reale }: { previsto: number; reale: number | null }) {
  if (reale === null || !previsto) return <span className="text-muted-foreground">—</span>;
  const pct = Math.round((reale / previsto - 1) * 100);
  return <span className={cn("tabular-nums", pct > 10 ? "text-red-700 dark:text-red-300" : pct < -10 ? "text-emerald-700 dark:text-emerald-300" : "text-muted-foreground")}>{pct > 0 ? "+" : ""}{pct}%</span>;
}

type Economia = { totale: number; items: EconItem[] };

function MargineCommessa({ orderId, economia, chiusa, costo }: { orderId: string; economia: Economia; chiusa: boolean; costo: number | null }) {
  const { actual, quality, isPending, isError } = useOrderEconomicsBase(orderId, economia.totale, economia.items);
  if (isPending) return <p role="status">Lettura del margine…</p>;
  if (isError || !quality.canShowMargin || costo === null || Math.abs(costo - actual.costs) > 0.01
    || Math.abs(actual.revenue - actual.costs - actual.margin) > 0.01)
    return <p role="status">Margine non disponibile. Verifica ricavi e costi registrati nella commessa.</p>;
  return <div className="rounded-lg border p-3 text-sm tabular-nums">
    <strong>{chiusa && quality.status === "ready" ? "Margine consuntivo" : "Margine parziale"} di commessa · {euro.format(actual.margin)} ({actual.marginPct.toLocaleString("it-IT", { maximumFractionDigits: 2 })}%)</strong>
    <p>Ricavi con varianti approvate {euro.format(actual.revenue)} − costi registrati {euro.format(actual.costs)}</p>
    {quality.issues.map(i => <p key={i.code}>{i.code==="labor_without_budget"?"Budget del personale incompleto. Verifica le assegnazioni nella sezione Tracciabilità.":i.label}</p>)}
  </div>;
}

export function PrevistoRealeCommessa({ orderId, workStartDate, workEndDate, chiusa, economia }: { chiusa?: boolean; economia?: Economia; orderId: string; workStartDate: string | null; workEndDate: string | null }) {
  const { salvata, confronto: c, isLoading, isError } = usePrevistoReale(orderId, true, { inizio: workStartDate, fine: workEndDate, chiusa });
  const scarto = (r: RigaConfronto) => (r.reale === null || !r.previsto ? null : r.reale / r.previsto - 1);
  const tab = useTabellaAScelta<RigaConfronto>("commessa_previsto_reale", [
    { chiave: "fase", titolo: "Fase", prima: true, classe: "py-1 font-medium", valore: (r) => r.fase },
    { chiave: "previsto", titolo: "Previsto", destra: true, valore: (r) => r.previsto },
    { chiave: "reale", titolo: "Reale", destra: true, valore: (r) => r.reale },
    { chiave: "scarto", titolo: "Scarto", destra: true, valore: scarto },
    { chiave: "giorni", titolo: "Giorni", destra: true, valore: (r) => r.giorniReali ?? r.giorniPrevisti },
  ]);
  if (isError) return <p role="status">Confronto non disponibile. Verifica la previsione, i costi e i rapportini.</p>;
  if (!salvata || !c) return null;
  const quando = new Date(salvata.created_at).toLocaleDateString("it-IT");
  const TD = "px-2 py-1.5 text-right tabular-nums";
  return (
    <section aria-label="Previsto e reale" id="section-previsto-reale" className="scroll-mt-24 space-y-3 rounded-2xl border bg-card p-3 sm:px-4 sm:pb-4">
      <div>
        <TestataSezione livello="h3" icona={<Scale />} titolo="Previsto e reale" />
        <p className="text-xs text-muted-foreground">
          Previsione dalla pianta{salvata.variante_nome && ` · ${salvata.variante_nome}`}{salvata.versione && ` · versione ${salvata.versione}`} salvata il {quando}, contro costi e giorni registrati sulla commessa.
          {!c.chiusa && " I lavori non risultano finiti: il reale è parziale e crescerà."}
          {salvata.planimetria_id && salvata.versione && <a className="ml-1 underline" href={percorsiPlanimetrie.pianta(salvata.planimetria_id, undefined, salvata.variante_id ? "progetto:" + salvata.variante_id : "fatto") + "&versione=" + salvata.versione}>Apri la pianta usata per la previsione</a>}
          {isLoading && " Lettura del reale…"}
        </p>
      </div>
      {economia && <MargineCommessa orderId={orderId} economia={economia} chiusa={c.chiusa} costo={c.totale.reale} />}
      <p className="text-xs text-muted-foreground">La previsione riguarda le lavorazioni della pianta salvata. Il consuntivo comprende tutta la commessa, anche le voci extra.</p>
      <dl className="grid gap-2 text-sm sm:grid-cols-3">
        <div className="rounded-lg border bg-muted/30 p-3">
          <dt className="text-xs text-muted-foreground">Previsione → costi registrati</dt>
          <dd className="font-semibold tabular-nums">{euro.format(c.totale.previsto)} → {c.totale.reale === null ? MANCA : euro.format(c.totale.reale)}</dd>
          <dd className="text-xs"><Scarto previsto={c.totale.previsto} reale={c.totale.reale} /></dd>
        </div>
        <div className="rounded-lg border bg-muted/30 p-3">
          <dt className="text-xs text-muted-foreground">Durata</dt>
          <dd className="font-semibold tabular-nums">{gg(c.giorniCalendario.previsto)} → {c.giorniCalendario.reale === null ? MANCA : gg(c.giorniCalendario.reale)}</dd>
          <dd className="text-xs text-muted-foreground">{c.giorniCalendario.fonte === "date" ? "dalle date di inizio e fine lavori" : c.giorniCalendario.fonte === "rapportini" ? "dal primo all'ultimo rapportino" : "senza date di lavoro né rapportini"}</dd>
        </div>
        <div className="rounded-lg border bg-muted/30 p-3">
          <dt className="text-xs text-muted-foreground">Giorni di lavoro · manodopera</dt>
          <dd className="font-semibold tabular-nums">{gg(c.giorniLavoro.previsto)} → {c.giorniLavoro.reale === null ? MANCA : gg(c.giorniLavoro.reale)}</dd>
          <dd className="text-xs tabular-nums text-muted-foreground">{euro.format(c.manodopera.previsto)} → {c.manodopera.reale === null ? "manca" : euro.format(c.manodopera.reale)}</dd>
        </div>
      </dl>
      <div className="flex justify-end"><SceltaColonne colonne={tab.scelta} compatto /></div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[30rem] text-xs" aria-label="Previsto e reale per fase">
          <thead><tr className="text-left text-muted-foreground">{tab.teste("px-2 py-1.5 font-medium")}</tr></thead>
          <tbody className="divide-y">
            {tab.ordina(c.righe).map((r) => <tr key={r.fase} className="align-top">{tab.celle({
              fase: <th scope="row" className="py-1.5 text-left font-medium">{r.fase}
                <span className="block font-normal text-muted-foreground">{r.fasiCommessa.length ? `sulla commessa: ${r.fasiCommessa.join(", ")}` : "nessuna fase della commessa con questo nome"}</span></th>,
              previsto: <td className={TD}>{euro.format(r.previsto)}</td>,
              reale: <td className={TD}>{r.reale === null ? MANCA : euro.format(r.reale)}</td>,
              scarto: <td className={TD}><Scarto previsto={r.previsto} reale={r.reale} /></td>,
              giorni: <td className={TD}>{gg(r.giorniPrevisti)} → {r.giorniReali === null ? MANCA : gg(r.giorniReali)}</td>,
            })}</tr>)}
          </tbody>
        </table>
      </div>
      {c.fasiNonAbbinate.length > 0 && <p className="text-xs text-muted-foreground">
        Fasi della commessa fuori dalla previsione: {c.fasiNonAbbinate.map((f) => f.reale ? `${f.nome} (${euro.format(f.reale)})` : f.nome).join(", ")}. Sono nel totale reale, non nelle righe.
      </p>}
      <p className="text-xs text-muted-foreground">Il previsto viene dai prezzi delle voci della pianta, con spese generali e utile; il reale è il costo sostenuto. I giorni reali di una fase sono quelli con un rapportino su quella fase.</p>
    </section>
  );
}
