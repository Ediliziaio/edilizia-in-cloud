/**
 * I campi propri di un rapportino già scritto: etichetta e valore come erano allora, anche se il modello è cambiato.
 *
 * L'etichetta salvata non si tocca: dentro il contenitore `TestiModuloProvider` si MOSTRA la sua traduzione, se nel
 * modello di oggi c'è la traduzione di quello stesso testo (vedi TestiModulo.tsx). Fuori — ufficio, PDF, export —
 * resta l'italiano scritto nel documento.
 */
import { valoreInTesto, type ValoreCampo } from "../../../supabase/functions/_shared/moduliCantiere";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useTestoModulo } from "@/lib/campo/lingua/TestiModulo";

/** Anche la risposta di una tendina è un testo del modello, non una frase scritta a mano: si legge tradotta. */
export function valoreDaLeggere(v: ValoreCampo, testo: (italiano: string) => string): ValoreCampo {
  if (v.tipo === "select" && typeof v.valore === "string") return { ...v, valore: testo(v.valore) };
  if (v.tipo === "multiselect" && Array.isArray(v.valore)) return { ...v, valore: v.valore.map(testo) };
  return v;
}

export function CampiModuloLettura({ valori, titolo = "Altre informazioni" }: { valori: ValoreCampo[]; titolo?: string }) {
  const t = useT();
  const testo = useTestoModulo();
  if (valori.length === 0) return null;
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t(titolo)}</p>
      <dl className="mt-1.5 divide-y overflow-hidden rounded-xl border bg-white">
        {valori.map((v) => (
          <div key={`${v.chiave}@${v.phase_id ?? ""}`} className="flex items-baseline justify-between gap-3 px-3 py-2 text-sm">
            <dt className="min-w-0 text-slate-600">{testo(v.etichetta)}{v.fase_nome ? ` · ${v.fase_nome}` : ""}</dt>
            <dd className="min-w-0 break-words text-right font-medium text-slate-900">{valoreInTesto(valoreDaLeggere(v, testo))}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
