/**
 * Approvazione a lotti dei rapportini scelti nell'elenco: barra con avanzamento e «Ferma»,
 * poi il riepilogo con i saltati e il loro motivo. Il singolo resta nel popup.
 */
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useWorkReportAuthorization } from "@/hooks/useWorkReportAuthorization";
import { approvaRapportini, type EsitoApprovazione } from "@/lib/campo/approvaMolti";
import { refreshWorkQueries } from "@/lib/orders/refreshWorkQueries";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

export type RapportinoScelto = { id: string; orderId: string; etichetta: string };

export function BarraApprovazioneMultipla({ scelti, onSvuota, onApri, onFinito, onInCorso, inFondo = false }: {
  scelti: RapportinoScelto[];
  onSvuota: () => void;
  onApri: (id: string) => void;
  /** Dopo ogni lotto: rilegge l'elenco. */
  onFinito: () => void;
  /** Chi la contiene non deve chiudersi, né lasciar cambiare le scelte, a metà lotto. */
  onInCorso?: (inCorso: boolean) => void;
  /** In fondo a un pop-up: il pulsante sta a destra e il bordo sopra. */
  inFondo?: boolean;
}) {
  const t = useT();
  const qc = useQueryClient();
  const { user, effectiveCompany } = useAuth();
  const { canViewCosts } = usePermissions();
  const authorization=useWorkReportAuthorization();
  const [avanzamento, setAvanzamento] = useState<{ fatti: number; totale: number } | null>(null);
  const [esiti, setEsiti] = useState<{ esiti: EsitoApprovazione[]; fermato: boolean; nomi: Map<string, string> } | null>(null);
  const fermo = useRef(false);
  const companyId = effectiveCompany?.id;
  const n = (v: number) => v.toLocaleString(intlCampo());

  const avvia = async () => {
    if (!companyId || !user || avanzamento) return;
    const lotto = [...scelti];
    fermo.current = false;
    setEsiti(null);
    setAvanzamento({ fatti: 0, totale: lotto.length });
    onInCorso?.(true);
    const fatti: EsitoApprovazione[] = [];
    // Uno alla volta: «Ferma» ha effetto prima del prossimo, quello in corso si conclude.
    for (const r of lotto) {
      if (fermo.current) break;
      const [esito] = await approvaRapportini({ companyId, userId: user.id, mostraCosti: canViewCosts,granular:authorization.explicit("approve") }, [{ id: r.id, orderId: r.orderId }]);
      fatti.push(esito);
      setAvanzamento({ fatti: fatti.length, totale: lotto.length });
    }
    for (const o of new Set(lotto.map((r) => r.orderId))) refreshWorkQueries(qc, o, companyId);
    setAvanzamento(null);
    setEsiti({ esiti: fatti, fermato: fermo.current && fatti.length < lotto.length, nomi: new Map(lotto.map((r) => [r.id, r.etichetta])) });
    onSvuota();
    onFinito();
    onInCorso?.(false);
  };
  const bordo = inFondo ? "rounded-lg border" : "border-b";

  // «Ferma» non sta dove c'era «Approva»: un doppio clic fermerebbe il lotto appena partito.
  if (avanzamento) {
    return (
      <div role="status" className={cn("flex flex-wrap items-center gap-3 border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900", bordo, inFondo && "flex-row-reverse justify-end")}>
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        <span className="font-medium tabular-nums">{t("Fatti {fatti} di {totale}", { fatti: n(avanzamento.fatti), totale: n(avanzamento.totale) })}</span>
        <Button type="button" size="sm" variant="outline" className={cn("h-8", !inFondo && "ml-auto")} onClick={() => { fermo.current = true; }}>{t("Ferma")}</Button>
      </div>
    );
  }

  const approvati = esiti?.esiti.filter((e) => e.esito === "approvato").length ?? 0;
  const saltati = esiti?.esiti.filter((e): e is Extract<EsitoApprovazione, { esito: "saltato" }> => e.esito === "saltato") ?? [];
  return (
    <>
      {esiti && (
        <div role="status" className={cn("space-y-1.5 border-slate-200 bg-slate-50 px-3 py-2 text-sm", bordo)}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700"><CheckCircle2 className="h-4 w-4" aria-hidden="true" />{t("{n} approvati", { n: n(approvati) })}</span>
            {saltati.length > 0 && <span className="inline-flex items-center gap-1.5 font-medium text-amber-700"><TriangleAlert className="h-4 w-4" aria-hidden="true" />{t("{n} lasciati in attesa", { n: n(saltati.length) })}</span>}
            {esiti.fermato && <span className="text-slate-600">{t("Approvazione fermata")}</span>}
            <Button type="button" variant="ghost" size="icon" className="ml-auto h-7 w-7" aria-label={t("Chiudi")} onClick={() => setEsiti(null)}><X className="h-4 w-4" /></Button>
          </div>
          {saltati.length > 0 && <>
            <p className="text-xs text-slate-600">{t("Chi ha avvisi da guardare resta in attesa, di proposito: aprilo e confermali tu.")}</p>
            <ul aria-label={t("Rapportini lasciati in attesa")} className="max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-white">
              {saltati.map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => onApri(s.id)} className="flex w-full items-baseline gap-2 px-2.5 py-1.5 text-left text-xs hover:bg-slate-50">
                    <span className="shrink-0 font-semibold text-slate-900">{esiti.nomi.get(s.id) ?? s.id}</span>
                    <span className="min-w-0 truncate text-slate-600" title={s.motivo}>{s.motivo}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>}
        </div>
      )}
      {scelti.length > 0 && (
        <div className={inFondo ? "flex flex-row-reverse items-center gap-2" : "flex flex-wrap items-center gap-2 border-b border-slate-200 bg-blue-50/60 px-3 py-2"}>
          <Button type="button" size={inFondo ? "default" : "sm"} className={inFondo ? undefined : "h-8"} onClick={() => void avvia()}>
            {scelti.length === 1 ? t("Approva 1 rapportino") : t("Approva {n} rapportini", { n: n(scelti.length) })}
          </Button>
          {!inFondo && <Button type="button" size="sm" variant="ghost" className="h-8" onClick={onSvuota}>{t("Togli la selezione")}</Button>}
        </div>
      )}
    </>
  );
}
