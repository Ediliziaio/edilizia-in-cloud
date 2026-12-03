import type { RisorsaCosto } from "@/lib/preventivi/analisiCosti";
import { provenienzaRisorsaCosto } from "@/lib/preventivi/provenienzaCosti";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Fonti private dell'analisi: i dettagli restano accanto alla risorsa. */
export default function ProvenienzaCosto({ risorsa }: { risorsa: RisorsaCosto }) {
  const t = useT();
  const origine = provenienzaRisorsaCosto(risorsa);
  return <details className="mt-1 text-xs text-slate-600">
    <summary className="cursor-pointer py-1 hover:text-slate-900">{t("Fonte e attendibilità")} · {t(origine.attendibilita)}</summary>
    <div className="space-y-1 border-l border-slate-200 pl-2">
      <p className="break-words">{origine.fonte}</p>
      <p>{origine.data ? `${t("Data dei dati")}: ${origine.data}` : t("Data del prezzo non indicata")}</p>
      <p>{t(origine.motivo)}</p>
    </div>
  </details>;
}
