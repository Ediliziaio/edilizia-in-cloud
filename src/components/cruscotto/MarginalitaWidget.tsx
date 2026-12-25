import { Link } from "react-router-dom";
import { ChevronRight, Percent } from "lucide-react";
import { ApriPagina, DatoNonLetto, Pannello } from "@/components/dashboard/PezziCruscotti";
import { Skeleton } from "@/components/ui/skeleton";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { formatEuroRiquadro } from "@/lib/controlloGestione/formatCG";
import type { MarginiCantieri } from "@/lib/cruscotto/marginiCantieri";
import { TINTA_DI } from "@/lib/cruscotto/tinte";
import { tonoDellaFascia, tonoMargine } from "@/lib/cruscottoMargine";
import type { FasciaMargine } from "@/lib/kpi/definizioniComuni";
import { TITOLO_CONTRATTO_MENO_COSTI } from "@/lib/orders/baseMargine";
import { cn } from "@/lib/utils";

/**
 * Le commesse degli ultimi dodici mesi dal margine peggiore (23/12/2026): quante per fascia e le
 * cinque da guardare. Le righe arrivano dalla pagina, la stessa lettura del numero in cima: prima
 * questo riquadro ne faceva una sua sulle ultime duecento commesse e scriveva un altro margine.
 * Fasce e colori sono quelli unici del margine (`tonoMargine`: 0, 10, 25).
 */
const FASCE: ReadonlyArray<{ id: FasciaMargine; nome: string }> = [
  { id: "perdita", nome: "In perdita" },
  { id: "basso", nome: "Sotto il 10%" },
  { id: "medio", nome: "Dal 10 al 25%" },
  { id: "buono", nome: "Dal 25% in su" },
];

export function MarginalitaWidget({ margini, attesa, errore, onRiprova }: {
  margini: MarginiCantieri | null;
  attesa: boolean;
  errore: boolean;
  onRiprova: () => void;
}) {
  const t = useT();
  const percento = (n: number) => `${n.toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%`;
  const contate = margini ? FASCE.reduce((somma, f) => somma + margini.fasce[f.id], 0) : 0;
  return (
    <Pannello
      icona={Percent}
      tinta={TINTA_DI.margine}
      titolo={t("Margine per commessa")}
      nota={<span title={t(TITOLO_CONTRATTO_MENO_COSTI)}>{t("Contratto − costi")} · {t("ultimi 12 mesi, dal peggiore")}</span>}
      azione={<ApriPagina to="/azienda/ordini?tab=marginalita">{t("Vedi tutte")}</ApriPagina>}
    >
      {attesa ? (
        <div className="space-y-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-9 rounded-lg" />)}</div>
      ) : errore ? (
        <DatoNonLetto testo={t("Margine dei cantieri non disponibile in questo momento.")} onRiprova={onRiprova} />
      ) : !margini || margini.elenco.length === 0 ? (
        <p className="flex flex-1 items-center justify-center py-6 text-center text-sm text-muted-foreground">
          {margini && margini.conValore > 0
            ? t("Le commesse non hanno ancora costi registrati: senza, il margine non si può calcolare.")
            : t("Nessuna commessa negli ultimi 12 mesi.")}
        </p>
      ) : (
        <>
          {contate > 0 && (
            <div className="mb-2 max-sm:hidden">
              <div aria-hidden="true" className="flex h-2 gap-0.5 overflow-hidden rounded-full">
                {FASCE.filter((f) => margini.fasce[f.id] > 0).map((f) => (
                  <span key={f.id} style={{ flexGrow: margini.fasce[f.id], background: tonoDellaFascia(f.id).colore }} />
                ))}
              </div>
              <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                {FASCE.filter((f) => margini.fasce[f.id] > 0).map((f) => (
                  <li key={f.id} className="inline-flex items-center gap-1.5">
                    <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: tonoDellaFascia(f.id).colore }} />
                    {t(f.nome)} <strong className="font-bold tabular-nums text-foreground">{margini.fasce[f.id]}</strong>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <ul className="-mx-1.5 divide-y divide-border/60">
            {margini.elenco.slice(0, 5).map((row) => (
              <li key={row.id}>
                <Link to={`/azienda/ordini/${row.id}`} className="flex items-center gap-3 rounded-lg px-1.5 py-2 max-md:min-h-11 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                  <span className="min-w-0 flex-1 truncate text-sm">
                    <span className="font-semibold text-foreground">{row.nome}</span>
                    {row.cliente && <span className="text-muted-foreground"> · {row.cliente}</span>}
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground max-sm:hidden">{formatEuroRiquadro(row.margine)}</span>
                  {/* Senza tutti i costi non è ancora il margine: si dice, e non prende un colore. */}
                  <span className={cn("w-24 shrink-0 text-right text-sm font-bold tabular-nums", row.conto === "finora" ? "text-muted-foreground" : tonoMargine(row.percento).testo)}>
                    {percento(row.percento)}
                    {row.conto === "finora" && <span className="block text-[11px] font-normal leading-tight">{t("costi parziali")}</span>}
                  </span>
                  <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground/60" />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </Pannello>
  );
}
