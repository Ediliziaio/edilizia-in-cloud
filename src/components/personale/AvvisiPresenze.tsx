/** Sotto il riepilogo di Presenze: assenze scritte nelle schede, timbrature senza ore, chi non ha giornate e perché. */
import { formatDateShort } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { avvisiPresenze } from "@/lib/personale/avvisiPresenze";
import { tipoAssenzaLabel } from "@/types/hrDocumenti";
import { cn } from "@/lib/utils";

export function AvvisiPresenze({ avvisi: { daScheda, senzaGiornate, timbrateSenzaOre }, erroreAssenze, onAccendiAutomatiche }: {
  /** Presente solo se l'azienda può accendere le presenze di chi non timbra e non l'ha ancora fatto. */
  onAccendiAutomatiche?: () => void;
  avvisi: ReturnType<typeof avvisiPresenze>; erroreAssenze: boolean;
}) {
  const t = useT();
  const daCorreggere = daScheda.some((a) => a.risultaPresente);
  if (!erroreAssenze && !daScheda.length && !senzaGiornate.length && !timbrateSenzaOre) return null;
  return (
    <div className="space-y-1.5 border-b border-slate-100 px-3 py-2 text-xs sm:px-4">
      {erroreAssenze && <p role="alert" className="text-amber-800">{t("Le assenze scritte nelle schede non sono state caricate.")}</p>}
      {daScheda.length > 0 && (
        <details open={daCorreggere}>
          <summary className={cn("cursor-pointer font-medium", daCorreggere ? "text-amber-800" : "text-slate-700")}>
            {t("Malattie, infortuni e congedi scritti nelle schede: {n}", { n: daScheda.length })}
          </summary>
          <ul className="mt-1 space-y-0.5 pl-4 text-slate-600">
            {daScheda.map((a) => (
              <li key={a.id}>
                <span className="font-medium text-slate-900">{a.nome}</span> · {t(tipoAssenzaLabel(a.tipo))} · {a.dal === a.al ? formatDateShort(a.dal) : `${formatDateShort(a.dal)} – ${formatDateShort(a.al)}`}
                {a.risultaPresente && <span className="font-medium text-amber-800"> · {t("qui risulta presente: controlla la giornata")}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {timbrateSenzaOre > 0 && <p className="text-amber-800">{t("Giornate timbrate ma senza ore calcolate: {n}. Controllale in Timbrature.", { n: timbrateSenzaOre })}</p>}
      {senzaGiornate.length > 0 && (
        <details open={!!onAccendiAutomatiche}>
          <summary className="cursor-pointer text-slate-700">{t("Persone attive senza giornate: {n}", { n: senzaGiornate.length })}</summary>
          <p className="mt-1 text-slate-600">{t("Una giornata compare con una timbratura, un rapportino, una richiesta approvata o una registrazione. Per chi ha un orario fisso puoi attivare le presenze da orario nella sua scheda, in Contratto e saldi.")}</p>
          {onAccendiAutomatiche && <button type="button" className="mt-1 min-h-9 font-medium segno-avviso text-orange-700 underline" onClick={onAccendiAutomatiche}>{t("Segna presente chi non timbra, secondo il suo orario")}</button>}
          <p className="mt-1 max-h-32 overflow-y-auto text-slate-900">{senzaGiornate.join(", ")}</p>
        </details>
      )}
    </div>
  );
}
