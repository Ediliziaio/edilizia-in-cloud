import { Copy } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

/** Sotto la riga di un file che c'è già: di suo si tengono entrambi, niente si perde senza dirlo. */
export function AvvisoDoppione({ nome, sostituisci, onScegli, onSalta, conseguenza, disabled }: {
  nome: string; sostituisci: boolean; onScegli: (sostituisci: boolean) => void; onSalta: () => void; conseguenza: string; disabled?: boolean;
}) {
  const t = useT();
  const stile = (attivo: boolean) => cn("rounded-md border px-2 py-1 font-medium disabled:opacity-60", attivo ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted");
  return (
    <div role="group" aria-label={`${t("Esiste già un file con questo nome")}: ${nome}`} className="flex w-full flex-wrap items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
      <span className="mr-auto flex min-w-0 items-start gap-1.5">
        <Copy className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{t("Esiste già un file con questo nome")}{sostituisci && <> · {conseguenza}</>}</span>
      </span>
      <span className="flex gap-1 text-foreground">
        <button type="button" disabled={disabled} aria-pressed={!sostituisci} className={stile(!sostituisci)} onClick={() => onScegli(false)}>{t("Tieni entrambi")}</button>
        <button type="button" disabled={disabled} aria-pressed={sostituisci} className={stile(sostituisci)} onClick={() => onScegli(true)}>{t("Sostituisci")}</button>
        <button type="button" disabled={disabled} className={stile(false)} onClick={onSalta}>{t("Salta")}</button>
      </span>
    </div>
  );
}
