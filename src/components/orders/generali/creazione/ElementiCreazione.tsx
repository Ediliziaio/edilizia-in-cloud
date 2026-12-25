// src/components/orders/generali/creazione/ElementiCreazione.tsx
// I pezzi comuni alle finestre che fanno nascere una commessa generale (25/12/2026): la striscia col
// tipo scelto, i riquadri col titolo blu e il campo con la sua riga d'aiuto. La riga d'aiuto occupa
// sempre lo stesso spazio: un errore la sostituisce, e quello che sta sotto non si sposta.
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ICONE_GENERALE } from "@/components/orders/generali/creazione/icone";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { DEFINIZIONI_MODELLI, type ModelloGenerale } from "@/lib/orders/commesseGenerali";
import { cn } from "@/lib/utils";

/** Il tipo scelto nella finestra prima, con la strada per cambiarlo. */
export function TipoScelto({ modello, onCambia, disabled }: { modello: ModelloGenerale; onCambia?: () => void; disabled?: boolean }) {
  const t = useT();
  const Icona = ICONE_GENERALE[modello];
  const def = DEFINIZIONI_MODELLI[modello];
  return (
    <div className="flex items-center gap-3 rounded-lg border bg-muted/30 px-3 py-2">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10" aria-hidden="true"><Icona className="h-5 w-5 text-primary" /></span>
      <p className="min-w-0 flex-1 text-sm leading-snug">
        <span className="font-semibold">{t(def.nome)}</span>
        <span className="block text-xs text-muted-foreground">{t(def.inBreve)}</span>
      </p>
      {onCambia && <Button type="button" variant="outline" size="sm" className="shrink-0" disabled={disabled} onClick={onCambia}>{t("Cambia tipo")}</Button>}
    </div>
  );
}

export function RiquadroCreazione({ titolo, nota, className, children }: { titolo: string; nota?: string; className?: string; children: ReactNode }) {
  return (
    <section aria-label={titolo} className={cn("space-y-3 rounded-lg border p-3 sm:p-4", className)}>
      <h3 className="text-[15px] font-bold text-[color:var(--blu)] dark:text-white">
        {titolo}{nota && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{nota}</span>}
      </h3>
      {children}
    </section>
  );
}

/** Etichetta, campo e — dove serve — una riga d'aiuto fissa, che diventa l'errore. */
export function CampoCreazione({ id, etichetta, obbligatorio, nota, aiuto, errore, className, children }: {
  id: string; etichetta: string; obbligatorio?: boolean; nota?: string; aiuto?: string; errore?: string | null; className?: string; children: ReactNode;
}) {
  return (
    <div className={cn("min-w-0 space-y-1", className)}>
      <Label htmlFor={id}>{etichetta}{obbligatorio && " *"}{nota && <span className="font-normal text-muted-foreground"> {nota}</span>}</Label>
      {children}
      {(aiuto !== undefined || errore) && (
        <p id={`${id}-aiuto`} role={errore ? "alert" : undefined} className={cn("min-h-5 text-xs", errore ? "text-destructive" : "text-muted-foreground")}>{errore || aiuto}</p>
      )}
    </div>
  );
}

/** Quello che non si chiede adesso, e in quale scheda si scrive. */
export function SiCompilaDopo({ voci }: { voci: [scheda: string, cosa: string][] }) {
  const t = useT();
  return (
    <section aria-label={t("Si compila dopo")} className="rounded-lg bg-muted/40 px-3 py-3 text-[13px] sm:px-4">
      <h3 className="mb-1 font-semibold">{t("Si compila dopo")}</h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        {voci.map(([scheda, cosa]) => <div key={scheda} className="contents"><dt className="font-medium">{scheda}</dt><dd className="text-muted-foreground">{cosa}</dd></div>)}
      </dl>
    </section>
  );
}
