/**
 * «Situazione»: la prima cosa che si vede aprendo la contabilità (25/12/2026). Dice se i conti sono a posto e, se non
 * lo sono, cosa manca: una riga per problema, spiegata in parole semplici, col pulsante che porta dove si sistema.
 */
import { useEffect, type ElementType } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ClipboardCheck, ClipboardList, Hourglass, Scale } from "lucide-react";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { AvvisoInRiga } from "@/components/shared/AvvisoInRiga";
import { FiscalQueryState } from "@/components/fatturazione/FiscalQueryState";
import { Button } from "@/components/ui/button";
import { chiave, useScritture } from "@/hooks/useContabilitaGenerale";
import { useFiscalPeriod } from "@/hooks/useFiscalPeriod";
import { useSituazioneContabile, type GruppoSituazione, type VoceSituazione } from "@/hooks/useSituazioneContabile";
import type { ContoContabile } from "@/lib/contabilita/libroGiornale";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import { CostiSenzaConto } from "./CostiSenzaConto";

const GRUPPI: ReadonlyArray<{ id: GruppoSituazione; nome: string; aPosto: string; icona: ElementType }> = [
  { id: "registrare", nome: "Da registrare", aPosto: "Tutto registrato", icona: ClipboardList },
  { id: "quadrare", nome: "Non quadra", aPosto: "Tutto quadra", icona: Scale },
  { id: "scadere", nome: "Scade", aPosto: "Nessuna scadenza vicina", icona: Hourglass },
];
const nomeConteggio = (companyId: string | undefined, anno: number) => chiave(companyId, "situazione-quante", anno);

/** Quante cose ha trovato l'ultimo sguardo alla situazione; niente se da allora è cambiato qualcosa. */
export function useDaSistemareContati(companyId: string | undefined, anno: number): number | undefined {
  const q = useQuery<number>({ queryKey: nomeConteggio(companyId, anno), queryFn: () => 0, enabled: false, staleTime: Infinity });
  return q.isStale ? undefined : q.data;
}

export function SituazioneConti({ companyId, anno, conti, puoScrivere, saldiIniziali }: {
  companyId: string; anno: number; conti: ContoContabile[]; puoScrivere: boolean;
  /** Apre la finestra dei saldi iniziali. */
  saldiIniziali: () => void;
}) {
  const scritture = useScritture(companyId, anno);
  if (scritture.isLoading || scritture.isError || !scritture.data) return <FiscalQueryState loading={scritture.isLoading} error={scritture.isError} onRetry={() => void scritture.refetch()} />;
  return <Quadro companyId={companyId} anno={anno} conti={conti} puoScrivere={puoScrivere} saldiIniziali={saldiIniziali} scritture={scritture.data} />;
}

function Quadro({ companyId, anno, conti, puoScrivere, saldiIniziali, scritture }: Parameters<typeof SituazioneConti>[0] & { scritture: NonNullable<ReturnType<typeof useScritture>["data"]> }) {
  const t = useT();
  const { set } = useFiscalPeriod();
  const qc = useQueryClient();
  const s = useSituazioneContabile({ companyId, anno, scritture, conti, puoScrivere });
  const { verifica, cee, sezioni } = s.numeri;
  const completa = !s.inLettura && s.nonLetti.length === 0;
  const quante = s.voci.length;
  useEffect(() => { if (completa) qc.setQueryData(nomeConteggio(companyId, anno), quante); }, [completa, quante, qc, companyId, anno]);
  const euro = (n: number) => new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", useGrouping: "always" } as Intl.NumberFormatOptions).format(Math.abs(n) < 0.005 ? 0 : n);
  const bilancio = (vista: string) => () => set({ vista: "bilancio", bi_vista: vista });

  return (
    <div className="space-y-3">
      <ComandiPagina nuovo={puoScrivere ? { etichetta: t("Nuova scrittura"), breve: t("Nuova"), onClick: () => set({ vista: "scritture", nuova: "scrittura" }) } : undefined} />
      <FasciaNumeri label={t("Situazione")} titolo={t("Anno {anno}", { anno })} icona={ClipboardCheck}>
        <Dato nome={t("Da sistemare")} valore={quante} tono="fare" inAttesa={s.inLettura} />
        <Dato nome={t("Dare e avere")} valore={verifica.quadra ? t("Uguali") : t("Diversi")} tono={verifica.quadra ? undefined : "urgente"} spiega={`${euro(verifica.totaleDare)} · ${euro(verifica.totaleAvere)}`} onClick={bilancio("verifica")} />
        <Dato nome={t("Ricavi")} valore={euro(sezioni.ricavi.totale)} onClick={bilancio("sezioni")} />
        <Dato nome={t("Costi")} valore={euro(sezioni.costi.totale)} onClick={bilancio("sezioni")} />
        <Dato nome={cee.utile >= 0 ? t("Utile dell'esercizio") : t("Perdita dell'esercizio")} valore={euro(cee.utile)} onClick={bilancio("sezioni")} />
      </FasciaNumeri>
      {completa && quante === 0 && (
        <p role="status" className="flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="h-4 w-4" aria-hidden="true" />{t("I conti del {anno} sono a posto.", { anno })}</p>
      )}
      {s.nonLetti.length > 0 && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-sm font-medium text-orange-800 dark:text-orange-300">
          {t("Controlli non letti: {elenco}. Potrebbero nascondere altro.", { elenco: s.nonLetti.join(", ") })}
          <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={s.riprova}>{t("Riprova")}</Button>
        </p>
      )}
      {GRUPPI.map(({ id, nome, aPosto, icona: Icona }) => {
        const voci = s.voci.filter((v) => v.gruppo === id).sort((a, b) => Number(!!b.urgente) - Number(!!a.urgente));
        return (
          <section key={id} aria-label={t(nome)} className="overflow-hidden rounded-xl border bg-card">
            <h2 className="flex items-center gap-2 px-4 py-2.5 text-sm font-semibold">
              <Icona className={cn("h-4 w-4", voci.length ? "text-orange-600" : "text-muted-foreground")} aria-hidden="true" />{t(nome)}
              {voci.length > 0 ? <span className="text-orange-700 dark:text-orange-300">{voci.length}</span>
                : <span className="text-xs font-normal text-muted-foreground">{s.inLettura ? t("Controllo in corso…") : completa ? t(aPosto) : "—"}</span>}
            </h2>
            {voci.length > 0 && <ul className="divide-y border-t">
              {voci.map((v) => <Riga key={v.chiave} voce={v} vai={set}
                comando={v.comando === "costi" ? <CostiSenzaConto companyId={companyId} anno={anno} conti={conti} puoScrivere={puoScrivere} />
                  : v.comando === "saldi" && puoScrivere ? <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={saldiIniziali}>{t("Registra i saldi iniziali")}</Button> : null} />)}
            </ul>}
          </section>
        );
      })}
    </div>
  );
}

function Riga({ voce, vai, comando }: { voce: VoceSituazione; vai: (cambi: Record<string, string>) => void; comando: React.ReactNode }) {
  const t = useT();
  const { azione } = voce;
  return (
    <li className="flex items-center gap-3 px-4 py-2.5">
      <div className="min-w-0 flex-1">
        <p className={cn("text-sm font-medium", voce.urgente && "text-red-700 dark:text-red-300")}>{voce.titolo}</p>
        {voce.spiega && <p className="line-clamp-2 text-xs text-muted-foreground" title={voce.spiega}>{voce.spiega}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-3">
        {voce.elenco && <AvvisoInRiga largo testo={t("Vedi l'elenco")}>
          <ul className="list-disc space-y-1 pl-4">{voce.elenco.map((x, i) => <li key={i}>{x}</li>)}</ul>
        </AvvisoInRiga>}
        {comando}
        {azione && (azione.to
          ? <Button asChild size="sm" variant="outline" className={BOTTONE_SECONDARIO}><Link to={azione.to}>{azione.etichetta}</Link></Button>
          : <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => vai(azione.vai!)}>{azione.etichetta}</Button>)}
      </div>
    </li>
  );
}
