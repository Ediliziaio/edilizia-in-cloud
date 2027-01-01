import { Component, type ReactElement } from "react";
import type { useLetturaConto } from "@/hooks/useLetturaConto";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export type Lettura = ReturnType<typeof useLetturaConto> & { ambitoEconomico?: string; foto?: import("@/hooks/useFotografiaConto").Fotografia };

export function AttesaConto({ lettura }: { lettura: Lettura }) {
  const t = useT();
  return <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-4 text-sm">
    {lettura.stato === "offline" ? t("Offline") : lettura.stato === "attesa" ? t("Aggiornamento in corso…") : t("Costi non disponibili")}
    {lettura.stato !== "attesa" && <button type="button" className="min-h-10 underline" onClick={() => void lettura.aggiorna()}>{t("Riprova")}</button>}
  </div>;
}

type Vista = { attesa: boolean; children: ReactElement };

// Il genitore continua a osservare tutte le fonti. Durante una rilettura seriale
// conserviamo solo la vista completa dello stesso ordine e ambito di accesso.
export class VistaConto extends Component<Vista, { ultima: ReactElement | null }> {
  state = { ultima: null as ReactElement | null };

  static getDerivedStateFromProps({ attesa, children }: Vista) {
    return attesa ? null : { ultima: children };
  }

  render() {
    return this.state.ultima ?? this.props.children;
  }
}
