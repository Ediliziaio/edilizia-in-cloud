/** Il periodo di Rapportini e Rendiconti: lo stesso comando, nello stesso posto (a destra dei numeri), dal 23/12/2026. */
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { OfficeSelect } from "@/components/orders/OfficeSelect";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function PeriodoDocumenti({ periodo, mese, nomeMese, meseCorrente, spostaMese, da, a, imposta }: {
  periodo: string;
  /** «yyyy-MM» */
  mese: string;
  nomeMese: string;
  meseCorrente: string;
  spostaMese: (mese: string, di: number) => string;
  da: string;
  a: string;
  /** Scrive nell'indirizzo (`rap_*`); `null` toglie il parametro. */
  imposta: (patch: Record<string, string | null>) => void;
}) {
  const t = useT();
  return (
    <>
      {periodo === "mese" && mese !== meseCorrente && (
        <Button variant="ghost" size="sm" className="h-8 px-2.5 text-xs" onClick={() => imposta({ rap_periodo: "mese", rap_mese: null, rap_giorno: null })}>{t("Questo mese")}</Button>
      )}
      {periodo === "personalizzato" && (
        <div className="flex flex-wrap items-center gap-2">
          <Input type="date" aria-label={t("Dal giorno")} className="h-8 w-36 text-xs" value={da} onChange={(e) => imposta({ rap_da: e.target.value, rap_giorno: null })} />
          <span className="text-xs text-slate-500">{t("al")}</span>
          <Input type="date" aria-label={t("Al giorno")} className="h-8 w-36 text-xs" value={a} onChange={(e) => imposta({ rap_a: e.target.value, rap_giorno: null })} />
        </div>
      )}
      {periodo === "mese" && (
        <div className="flex items-center rounded-lg border border-slate-200 bg-white max-sm:shrink-0">
          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={t("Mese precedente")} onClick={() => imposta({ rap_mese: spostaMese(mese, -1), rap_giorno: null })}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="min-w-[7rem] text-center sm:max-lg:min-w-[5.75rem] text-xs font-semibold text-slate-900" aria-live="polite">{nomeMese}</span>
          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={t("Mese successivo")} disabled={mese >= meseCorrente} onClick={() => imposta({ rap_mese: spostaMese(mese, 1), rap_giorno: null })}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}
      <OfficeSelect label={t("Periodo")} value={periodo} onValueChange={(v) => imposta({ rap_periodo: v, rap_giorno: null, rap_da: null, rap_a: null })}
        options={[{ value: "tutti", label: t("Tutti i periodi") }, { value: "ultimi30", label: t("Ultimi 30 giorni") }, { value: "mese", label: t("Mese") }, { value: "anno", label: t("Quest’anno") }, { value: "personalizzato", label: t("Periodo personalizzato") }]}
        className="h-8 w-auto text-xs max-sm:min-w-[5.5rem] max-sm:flex-1" />
    </>
  );
}
