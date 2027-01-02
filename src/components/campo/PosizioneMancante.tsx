/** Perché la posizione non c'è e come riattivarla: prima c'era solo «Posizione non disponibile», e nessuno sapeva cosa fare. */
import { MapPinOff } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { MotivoSenzaPosizione } from "@/lib/campo/posizioneTelefono";
import { isAndroid, isIOS } from "@/lib/mobile/platform";

const PERCHE: Record<MotivoSenzaPosizione, string> = {
  permesso_negato: "Il telefono non dà la posizione all'app: il permesso è negato.",
  localizzazione_spenta: "La localizzazione del telefono è spenta.",
  tempo_scaduto: "Il telefono non ha trovato la posizione in tempo: spostati all'aperto o vicino a una finestra.",
  non_disponibile: "Il telefono non riesce a dare la posizione.",
};

function comeSiFa(motivo: MotivoSenzaPosizione): string | null {
  if (motivo === "permesso_negato") {
    if (isIOS) return "Apri Impostazioni → Privacy e sicurezza → Localizzazione → Edilizia in Cloud e scegli «Mentre usi l'app».";
    if (isAndroid) return "Apri Impostazioni → App → Edilizia in Cloud → Autorizzazioni → Posizione e scegli «Consenti solo mentre usi l'app».";
    return "Consenti la posizione a questo sito nelle impostazioni del browser.";
  }
  if (motivo === "localizzazione_spenta") {
    return isIOS
      ? "Apri Impostazioni → Privacy e sicurezza → Localizzazione e accendila."
      : "Apri le impostazioni del telefono e accendi «Posizione».";
  }
  return null;
}

export function PosizioneMancante({ motivo, onRiprova }: { motivo: MotivoSenzaPosizione; onRiprova: () => void }) {
  const t = useT();
  const come = comeSiFa(motivo);
  return (
    <div role="status" className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
      <p className="flex items-start gap-2 font-semibold"><MapPinOff className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />{t(PERCHE[motivo])}</p>
      {come && <p>{t(come)}</p>}
      <div className="flex items-center justify-between gap-2">
        <span>{t("La timbratura vale lo stesso.")}</span>
        {/* Solo iPhone: «app-settings:» apre la pagina di quest'app nelle Impostazioni. Android non ha un indirizzo uguale. */}
        {isIOS && motivo === "permesso_negato" && <a href="app-settings:" className="inline-flex min-h-11 shrink-0 items-center px-2 font-semibold underline">{t("Apri le impostazioni")}</a>}
        <button type="button" onClick={onRiprova} className="min-h-11 shrink-0 px-2 font-semibold underline">{t("Riprova")}</button>
      </div>
    </div>
  );
}
