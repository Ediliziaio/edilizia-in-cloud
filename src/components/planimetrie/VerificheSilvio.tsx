import { UniformSelect } from "@/components/ui/uniform-select";
import { eSpecialista, SPECIALISTI, type VerificaSilvio } from "../../../shared/planimetrie/coordinamentoSilvio.ts";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { useMemoriaSilvio } from "@/lib/planimetrie/useMemoriaSilvio";

interface Props {
  verifiche?: VerificaSilvio[];
  memoria: ReturnType<typeof useMemoriaSilvio>;
}

export function VerificheSilvio({ verifiche, memoria }: Props) {
  const t = useT();
  if (!verifiche?.length) return null;
  return <details className="mt-1 text-xs text-muted-foreground">
    <summary className="cursor-pointer">{t("Verifiche di Silvio")}</summary>
    <ul className="my-1">
      {verifiche.map(v => <li key={v.agente}>
        {t(SPECIALISTI[v.agente])} · {t(v.stato === "eseguita" ? "consultato" : "non disponibile")}
      </li>)}
    </ul>
    {memoria.disponibile && <label className="block">
      {t("Da ricontrollare nelle prossime richieste di questo progetto")}
      <UniformSelect className="mt-1 block max-w-full rounded border bg-background p-1"
        value={memoria.richiamo ?? ""}
        onChange={e => memoria.modificaRichiamo(eSpecialista(e.target.value) ? e.target.value : undefined)}>
        <option value="">{t("Scelta automatica")}</option>
        {Object.entries(SPECIALISTI).filter(([id]) => id !== "ambienti").map(([id, nome]) =>
          <option key={id} value={id}>{t(nome)}</option>)}
      </UniformSelect>
    </label>}
  </details>;
}
