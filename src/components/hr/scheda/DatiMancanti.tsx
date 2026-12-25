/** In cima alla scheda: i dati che mancano, ognuno porta al suo campo. Sul telefono un bottone solo, verso il primo. */
import { Button } from "@/components/ui/button";
import type { datiMancanti } from "@/lib/personale/datiMancanti";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function DatiMancanti({ mancanti, onVai, onTutti }: { mancanti: ReturnType<typeof datiMancanti>; onVai: (scheda: string, campo: string) => void; onTutti?: () => void }) {
  const t = useT();
  if (!mancanti.length) return null;
  const quanti = mancanti.length === 1 ? t("Manca 1 dato") : t("Mancano {n} dati", { n: String(mancanti.length) });
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b bg-orange-50 px-6 py-2 text-xs text-orange-900 max-sm:px-4 max-sm:py-1">
      <span className="font-medium max-sm:hidden">{quanti}:</span>
      {mancanti.map((d) => (
        <button key={d.chiave} type="button" onClick={() => onVai(d.scheda, d.campo)}
          className="rounded underline underline-offset-2 hover:no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 max-sm:hidden">
          {t(d.etichetta)}
        </button>
      ))}
      <Button type="button" variant="link" size="sm" className="h-9 p-0 text-xs text-orange-900 sm:hidden" onClick={() => onTutti ? onTutti() : onVai(mancanti[0].scheda, mancanti[0].campo)}>
        {onTutti ? `${quanti}: ${t("Compila tutti")}` : t("{quanti}: inizia da {nome}", { quanti, nome: t(mancanti[0].etichetta) })}
      </Button>
      {onTutti && <Button type="button" variant="outline" size="sm" className="ml-auto h-7 border-orange-300 bg-white px-2.5 text-xs text-orange-900 hover:bg-orange-100 hover:text-orange-900 max-sm:hidden" onClick={onTutti}>{t("Compila tutti")}</Button>}
    </div>
  );
}
