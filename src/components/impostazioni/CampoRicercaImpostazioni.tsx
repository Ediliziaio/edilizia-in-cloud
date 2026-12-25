/** La casella con cui si cerca un'impostazione: nel menu da computer, in cima all'elenco da telefono. */
import { Search, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { confermaNavigazioneImpostazioni } from "@/hooks/useSettingsDraftGuard";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function CampoRicercaImpostazioni({ id, valore, onCambia, primo, tasto, comodo }: {
  id?: string; valore: string; onCambia: (v: string) => void;
  /** L'indirizzo del primo risultato: Invio lo apre. */
  primo?: string;
  /** La scorciatoia, scritta in fondo alla casella vuota. */
  tasto?: string;
  comodo?: boolean;
}) {
  const t = useT();
  const naviga = useNavigate();
  return (
    <div className="relative">
      <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <input
        id={id}
        type="text"
        value={valore}
        onChange={(e) => onCambia(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") onCambia("");
          if (e.key === "Enter" && primo && confermaNavigazioneImpostazioni()) { onCambia(""); naviga(primo); }
        }}
        placeholder={t("Cerca: iban, logo, ore…")}
        aria-label={t("Cerca un'impostazione")}
        className={cn("w-full rounded-lg border bg-card outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/20", comodo ? "h-11 pl-9 pr-10 text-base" : "h-9 pl-8 pr-9 text-[13px]")}
      />
      {valore
        ? <button type="button" aria-label={t("Cancella ricerca")} onClick={() => onCambia("")} className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>
        : tasto && <kbd aria-hidden="true" className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 rounded border bg-muted px-1 py-0.5 font-mono text-[10px] text-muted-foreground">{tasto}</kbd>}
    </div>
  );
}
