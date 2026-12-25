/** «Parti da un modello»: piante già disegnate da adattare. Si salvano solo quando chi disegna preme «Salva». */
import { useMemo } from "react";
import { ArrowRight } from "lucide-react";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";
import trilocale from "../../../shared/planimetrie/esempi/trilocale.json";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import { creaAnteprimaPianta } from "@/lib/planimetrie/anteprime";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { AnteprimaPianta } from "./AnteprimaPianta";

const MODELLI = [
  { nome: "Bilocale", documento: bilocale },
  { nome: "Trilocale", documento: trilocale },
] as const;

/** Del modello serve la casa com'è: il progetto di prova e gli appunti che contiene non sono di chi parte da qui. */
export function documentoDaModello(modello: unknown, titolo: string): Planimetria {
  const { riferimenti: _appunti, ...doc } = structuredClone(modello) as Planimetria;
  return { ...doc, titolo, livelli: doc.livelli.map((l) => ({ ...l, proposte: [] as typeof l.proposte,
    // Nel trilocale d'esempio la cucina è girata di traverso e attraversa la parete: qui sta lungo il muro.
    fatto: { ...l.fatto, elementi: l.fatto.elementi?.map((e) => e.tipo === "cucina_lineare" && e.profondita > e.larghezza && e.rotazione === 90 ? { ...e, rotazione: 0 } : e) },
  })) };
}

export function ModelliPianta({ onScegli }: { onScegli: (titolo: string, documento: Planimetria) => void }) {
  const t = useT();
  const modelli = useMemo(() => MODELLI.map((m) => {
    const documento = documentoDaModello(m.documento, m.nome);
    return { ...m, documento, anteprima: creaAnteprimaPianta(documento) };
  }), []);
  return (
    <ul aria-label={t("Modelli di partenza")} className="grid gap-4 sm:grid-cols-2">
      {modelli.map(({ nome, documento, anteprima }) => (
        <li key={nome}>
          <button type="button" onClick={() => onScegli(t(nome), documento)}
            className="group block w-full overflow-hidden rounded-xl border bg-card text-left transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <AnteprimaPianta anteprima={anteprima} titolo={t(nome)} className="h-64 border-b p-3 max-sm:h-48" />
            <span className="flex items-center justify-between gap-3 p-3.5">
              <span>
                <span className="block text-sm font-semibold">{t(nome)}</span>
                <span className="block text-xs text-muted-foreground">{t("{n} stanze", { n: anteprima.stanze })} · {anteprima.superficie.toLocaleString(intlCampo(), { maximumFractionDigits: 1 })} m²</span>
              </span>
              <span className="flex items-center gap-1 text-xs font-medium text-primary">{t("Parti da questo")}<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" /></span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
