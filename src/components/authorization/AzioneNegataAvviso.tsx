import { ShieldOff } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Riquadro al posto di una sezione che le regole per azione dell'utente negano. */
export function AzioneNegataAvviso({ titolo }: { titolo: string }) {
  const t = useT();
  return (
    <div role="status" className="m-4 flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
      <ShieldOff className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
      <div>
        <p className="font-medium text-slate-900">{titolo}</p>
        <p>{t("Le tue autorizzazioni non lo consentono. Se ti serve, chiedi all'amministratore dell'azienda.")}</p>
      </div>
    </div>
  );
}
