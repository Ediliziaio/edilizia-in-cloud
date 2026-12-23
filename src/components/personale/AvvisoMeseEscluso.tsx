import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * La scrittura delle paghe del mese è stata stornata o eliminata, e da sola non torna: prima di confermarla di nuovo una
 * persona riprende il mese in Contabilità generale. Si apre in un'altra scheda perché il prospetto caricato qui resti.
 */
export function AvvisoMeseEscluso({ anno, mese }: { anno: number; mese: number }) {
  const t = useT();
  const periodo = new Date(anno, mese - 1, 1).toLocaleDateString(intlCampo(), { month: "long", year: "numeric" });
  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-l-2 border-amber-400 pl-3 text-amber-900">
      <span className="min-w-0 flex-1 basis-64">
        {t("La scrittura delle paghe di {periodo} è stata stornata o eliminata, quindi il mese è fuori dal giornale. In Contabilità generale premi «Riprendi» accanto ai cedolini di quel mese, poi torna qui e conferma.", { periodo })}
      </span>
      <a href={`/azienda/contabilita-generale?${new URLSearchParams({ vista: "scritture", anno: String(anno) })}`} target="_blank" rel="noopener noreferrer"
        className="font-medium text-primary underline">{t("Apri la contabilità")}</a>
    </div>
  );
}
