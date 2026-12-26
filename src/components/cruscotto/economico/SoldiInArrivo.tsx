/**
 * Quanto entra e quanto esce nei prossimi tre mesi (23/12/2026): i numeri del Previsionale, con le
 * sue stesse scelte. Prima c'erano solo gli incassi attesi, senza dire cosa c'è da pagare.
 */
import { ArrowLeftRight } from "lucide-react";
import { ApriPagina, DatoNonLetto, Pannello } from "@/components/dashboard/PezziCruscotti";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatEuroRiquadro } from "@/lib/controlloGestione/formatCG";
import type { ColonnaSoldi } from "@/lib/cruscotto/soldiInArrivo";
import { coloreTinta, TINTA_DI } from "@/lib/cruscotto/tinte";
import { cn } from "@/lib/utils";

const NOMI: Record<ColonnaSoldi["id"], string> = {
  scaduto: "Già scaduto", "30": "Entro 30 giorni", "60": "Entro 60 giorni", "90": "Entro 90 giorni",
};
// Quello che entra ha il colore dell'incassato, nel riquadro e nel grafico.
const ENTRA = coloreTinta(TINTA_DI.incassato);
const ESCE = coloreTinta(TINTA_DI.uscite);

export function SoldiInArrivo({ colonne, attesa, nonLetto, onRiprova, url }: {
  colonne: readonly ColonnaSoldi[] | null;
  attesa: boolean;
  nonLetto: boolean;
  onRiprova: () => void;
  url?: string;
}) {
  const t = useT();
  const tetto = Math.max(1, ...(colonne ?? []).flatMap((c) => [c.entrate ?? 0, c.uscite]));
  const vuoto = !!colonne && colonne.every((c) => c.entrate === 0 && c.uscite === 0);
  return (
    <Pannello
      icona={ArrowLeftRight}
      tinta={TINTA_DI.soldi}
      titolo={t("Soldi in arrivo e in uscita")}
      azione={url && <ApriPagina to={url}>{t("Previsionale")}</ApriPagina>}
    >
      {attesa ? (
        <div className="space-y-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-9 rounded-lg" />)}</div>
      ) : nonLetto || !colonne ? (
        <DatoNonLetto testo={t("Il Previsionale non risponde: incassi e pagamenti attesi non sono stati letti.")} onRiprova={onRiprova} />
      ) : vuoto ? (
        <p className="flex flex-1 items-center justify-center py-6 text-center text-sm text-muted-foreground">{t("Nessun incasso o pagamento in programma nei prossimi 90 giorni.")}</p>
      ) : (
        <>
          <ul className="mb-1.5 flex gap-4 text-xs text-muted-foreground">
            <li className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: ENTRA }} />{t("Da incassare")}</li>
            <li className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: ESCE }} />{t("Da pagare")}</li>
          </ul>
          <ul className="flex flex-1 flex-col justify-between divide-y divide-border/60">
            {colonne.map((c) => (
              <li key={c.id} className="grid grid-cols-[6.5rem_minmax(0,1fr)_auto] items-center gap-x-3 py-2">
                <span className="text-sm font-semibold leading-tight text-foreground">{t(NOMI[c.id])}</span>
                <span className="min-w-0 space-y-1">
                  {([["entrate", ENTRA, t("Da incassare")], ["uscite", ESCE, t("Da pagare")]] as const).map(([chiave, colore, nome]) => (
                    <span key={chiave} className="flex items-center gap-2">
                      <span aria-hidden="true" className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
                        <span className="block h-full rounded-full" style={{ width: `${c[chiave] > 0 ? Math.max(1.5, (c[chiave] / tetto) * 100) : 0}%`, background: colore }} />
                      </span>
                      <span className="w-20 shrink-0 text-right text-xs tabular-nums text-muted-foreground"><span className="sr-only">{nome}: </span>{formatEuroRiquadro(c[chiave])}</span>
                    </span>
                  ))}
                </span>
                <span className="w-28 text-right">
                  <span className={cn("block whitespace-nowrap text-sm font-bold tabular-nums", c.resta !== null && c.resta < 0 ? "text-red-700 dark:text-red-400" : "text-foreground")}>
                    {c.resta !== null && c.resta > 0 ? "+" : ""}{formatEuroRiquadro(c.resta)}
                  </span>
                  {c.saldo !== null && <span className="block whitespace-nowrap max-md:-ml-6 text-[11px] leading-tight text-muted-foreground">{t("in banca {importo}", { importo: formatEuroRiquadro(c.saldo) })}</span>}
                </span>
              </li>
            ))}
          </ul>
          {colonne.some((c) => c.entrate === null) && <p className="mt-1.5 text-xs text-muted-foreground">{t("Importi non visibili con i tuoi permessi")}</p>}
        </>
      )}
    </Pannello>
  );
}
