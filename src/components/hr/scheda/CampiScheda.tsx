/**
 * I mattoni comuni della scheda persona (22/12/2026): un solo modo di scrivere un titolo di sezione, un campo e un
 * interruttore. Prima ogni scheda aveva i suoi (titoli in maiuscolo, in grassetto, grigi) e le etichette non erano
 * collegate ai campi: toccandole non succedeva niente e chi usa un lettore di schermo non sapeva cosa stava scrivendo.
 */
import { cloneElement, useId, type ReactElement, type ReactNode } from "react";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

export function SezioneScheda({ titolo, descrizione, azione, children, className }: {
  titolo: string; descrizione?: ReactNode; azione?: ReactNode; children?: ReactNode; className?: string;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn("space-y-3 border-t pt-5 first:border-t-0 first:pt-0", className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id={id} className="text-sm font-semibold text-foreground">{titolo}</h3>
          {descrizione && <p className="mt-0.5 text-xs text-muted-foreground">{descrizione}</p>}
        </div>
        {azione}
      </div>
      {children}
    </section>
  );
}

/** Griglia dei campi: due colonne, una sola sui telefoni più stretti. */
export function GrigliaCampi({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-x-3 gap-y-4 max-[380px]:grid-cols-1">{children}</div>;
}

export function Campo({ id, etichetta, aiuto, errore, avviso, largo, className, children }: {
  id: string; etichetta: string; aiuto?: ReactNode; errore?: ReactNode; avviso?: ReactNode; largo?: boolean; className?: string;
  children: ReactElement<{ id?: string; "aria-describedby"?: string; "aria-invalid"?: boolean }>;
}) {
  const nota = errore || avviso || aiuto;
  return (
    <div className={cn("min-w-0 space-y-1.5", largo && "col-span-full", className)}>
      <Label htmlFor={id}>{etichetta}</Label>
      {cloneElement(children, {
        id,
        ...(nota ? { "aria-describedby": `${id}-nota` } : {}),
        ...(errore ? { "aria-invalid": true } : {}),
      })}
      {nota && (
        <div id={`${id}-nota`} className={cn("text-xs", errore ? "text-destructive" : avviso ? "text-amber-800" : "text-muted-foreground")}>
          {nota}
        </div>
      )}
    </div>
  );
}

export function RigaInterruttore({ id, etichetta, aiuto, attivo, onCambia }: {
  id: string; etichetta: string; aiuto: string; attivo: boolean; onCambia: (attivo: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2.5">
      <div className="min-w-0">
        <Label htmlFor={id}>{etichetta}</Label>
        <p id={`${id}-nota`} className="mt-0.5 text-xs text-muted-foreground">{aiuto}</p>
      </div>
      <Switch id={id} aria-describedby={`${id}-nota`} checked={attivo} onCheckedChange={onCambia} />
    </div>
  );
}
