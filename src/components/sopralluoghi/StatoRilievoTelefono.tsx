/** Telefono: una riga sola che dice sempre se il rilievo è salvato. Misure, note e foto insieme, in parole. */
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, CloudUpload, Loader2, TriangleAlert, WifiOff } from "lucide-react";
import { useFotoInAttesa } from "@/hooks/useFotoInAttesa";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { inviaFoto } from "@/lib/surveys/fotoInAttesa";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function StatoRilievoTelefono({ surveyId, salvando = false, daSalvare, alSicuro = true, onRiprova, soloSeSospeso }: {
  surveyId: string;
  salvando?: boolean;
  /** Modifiche rimaste sul telefono: l'ultimo salvataggio non è riuscito. */
  daSalvare: boolean;
  /** Il telefono è riuscito a tenerne la copia. */
  alSicuro?: boolean;
  onRiprova: () => void;
  /** Dove si legge soltanto: niente riga se non aspetta niente. */
  soloSeSospeso?: boolean;
}) {
  const t = useT();
  const qc = useQueryClient();
  const inLinea = useOnlineStatus();
  const { foto, inInvio } = useFotoInAttesa(surveyId, true, () => void qc.invalidateQueries({ queryKey: ["sopralluogo", surveyId] }));
  const n = foto.length;
  const mie = foto.some((f) => f.id === inInvio);
  const sospeso = daSalvare || n > 0;
  if (soloSeSospeso && !sospeso) return null;
  const lavora = inLinea && (salvando || mie);
  const errore = foto.find((f) => f.errore && f.tentativi > 2)?.errore;
  const pericolo = !alSicuro && (daSalvare || salvando);
  const cosa = pericolo ? t("Modifiche non ancora salvate: non chiudere l’app")
    : n > 0 ? t("{n} foto da inviare, al sicuro su questo telefono", { n })
    : t("Modifiche al sicuro su questo telefono");
  const Icona = pericolo ? TriangleAlert : !inLinea ? WifiOff : lavora ? Loader2 : sospeso ? CloudUpload : CheckCircle2;
  return (
    <div role="status" aria-live="polite" className={cn(
      "flex min-h-11 items-center gap-2 text-[13px] font-medium leading-snug",
      sospeso || !inLinea || pericolo ? "text-orange-800 dark:text-orange-200" : lavora ? "text-muted-foreground" : "text-emerald-700 dark:text-emerald-300",
    )}>
      <Icona className={cn("h-4 w-4 shrink-0", Icona === Loader2 && "animate-spin")} />
      <span className="min-w-0 flex-1 py-1">
        {pericolo ? cosa
          : !inLinea
            ? sospeso || salvando ? <>{cosa}. {t("Partono da sole quando torna la linea.")}</> : t("Sei senza linea: foto e note restano su questo telefono e partono da sole.")
            : n > 0 ? cosa
            : lavora ? t("Salvo…")
            : daSalvare ? cosa
            : t("Tutto salvato")}
        {inLinea && errore && <span className="block text-xs font-normal">{t(errore)}</span>}
      </span>
      {inLinea && sospeso && !lavora && (
        <button type="button" className="min-h-11 shrink-0 px-2 font-semibold underline underline-offset-4" onClick={() => { if (daSalvare) onRiprova(); if (n) void inviaFoto(); }}>{t("Invia ora")}</button>
      )}
    </div>
  );
}
