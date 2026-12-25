import { Building2, ChevronDown, UserRound } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { TaskPersonPicker } from "@/components/tasks/TaskPersonPicker";
import { useId } from "react";
import { cn } from "@/lib/utils";
import "./task-editor-dialog.css";
import { Label } from "@/components/ui/label";
import { OfficeSelect } from "@/components/orders/OfficeSelect";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface TaskOfficeOption {
  id: string;
  nome: string;
  membri: string[];
}
export interface TaskAssigneeOption {
  id: string;
  name: string;
}

/** Nessuna area da scegliere: lo si dice, con la strada per crearle, solo a chi apre il campo. */
export function SenzaAree({ gestisci }: { gestisci?: boolean }) {
  const t = useT();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" aria-label={t("Area / Ufficio")} className="task-create-data flex h-10 w-full items-center justify-between gap-2 px-2.5 text-sm text-muted-foreground">
          {t("Nessuna")}
          <ChevronDown size={16} aria-hidden className="shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 space-y-2 p-3 text-sm">
        <p>{t("Nessuna area attiva disponibile. Puoi assegnare l’attività a una persona.")}</p>
        {gestisci && (
          <a href="/azienda/personale?tab=uffici" target="_blank" rel="noreferrer" className="text-primary underline">
            {t("Gestisci uffici")}
          </a>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** The same assignment controls in the daily workspace and in a commessa. */
export function TaskAssignmentFields({
  offices,
  people,
  officeId,
  assigneeId,
  userId,
  onOfficeChange,
  onAssigneeChange,
  officeDisabled,
  canAssignOthers = true,
  loading,
  error,
  onRetry,
  manageOffices,
  icons,
  pills,
  creazione,
}: {
  /** Finestra di creazione: la persona può restare «Da assegnare» e, se non ci sono aree, si dice dove crearle. */
  creazione?: boolean;
  /** Creazione: valori in fila come pulsanti, senza etichette sopra. */
  pills?: boolean;
  /** Scheda aperta: etichetta con icona a sinistra e valore a destra. */
  icons?: boolean;
  offices: readonly TaskOfficeOption[];
  people: readonly TaskAssigneeOption[];
  officeId: string;
  assigneeId: string;
  userId?: string;
  onOfficeChange: (id: string) => void;
  onAssigneeChange: (id: string) => void;
  officeDisabled?: boolean;
  canAssignOthers?: boolean;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
  manageOffices?: boolean;
}) {
  const id = useId();
  const t = useT();
  const office = offices.find((o) => o.id === officeId);
  const candidates = people.filter(
    (p) =>
      (!officeId || office?.membri.includes(p.id)) &&
      (canAssignOthers || p.id === userId),
  );
  const options = candidates.map((p) => ({
    value: p.id,
    label: p.id === userId ? t("Me stesso") : p.name,
  }));
  // Keep the recorded person readable when editing an old/inactive area.
  if (
    officeDisabled &&
    assigneeId &&
    !options.some((o) => o.value === assigneeId)
  ) {
    options.push({
      value: assigneeId,
      label:
        people.find((p) => p.id === assigneeId)?.name ||
        t("Responsabile assegnato"),
    });
  }
  const senzaAree = !loading && !error && !offices.length && !officeId && !officeDisabled;
  return (
    <div className={icons || pills ? "contents" : "space-y-2"}>
      <div className={icons || pills ? "contents" : "grid gap-3 sm:grid-cols-2"}>
        {/* Senza aree c'è una sola scelta: il pulsante non servirebbe. */}
        <div hidden={pills && !offices.length && !officeId} className={pills ? "task-pill order-last" : icons ? "task-prop order-7" : "min-w-0 space-y-1.5"}>
          {creazione && senzaAree ? (
            <>
              <span>{icons && <Building2 size={16} aria-hidden />}{t("Area / Ufficio")}</span>
              <SenzaAree gestisci={manageOffices} />
            </>
          ) : officeDisabled && !error && !loading ? (
            <>
              <span className="block text-sm font-medium leading-none">{icons && <Building2 size={16} aria-hidden />}{t("Area / Ufficio")}</span>
              <div className={icons ? "flex items-center px-2 text-sm text-muted-foreground" : "flex h-10 items-center gap-2 rounded-xl border border-transparent bg-muted/60 px-3 text-sm text-muted-foreground"}>
                {icons ? null : officeId ? <Building2 size={16} /> : <UserRound size={16} />}
                <span className="truncate">
                  {officeId
                    ? (office?.nome ?? t("Area associata (non attiva)"))
                    : t("Attività individuale")}
                </span>
              </div>
            </>
          ) : (
            <>
              <Label className={pills ? "sr-only" : undefined} htmlFor={`${id}-office`}>{icons && <Building2 size={16} aria-hidden />}{t("Area / Ufficio")}</Label>
              <OfficeSelect
                id={`${id}-office`}
                label={t("Area / Ufficio")}
                value={officeId}
                disabled={officeDisabled || loading || error}
                onValueChange={onOfficeChange}
                options={[
                  { value: "", label: pills ? <span className="flex items-center gap-2"><Building2 size={15} aria-hidden />{t("Attività individuale")}</span> : t(creazione ? "Nessuna" : "Attività individuale") },
                  ...offices.map((o) => ({ value: o.id, label: pills ? <span className="flex items-center gap-2"><Building2 size={15} aria-hidden />{o.nome}</span> : o.nome })),
                  ...(officeId && !office
                    ? [
                        {
                          value: officeId,
                          label: t("Area associata (non attiva)"),
                        },
                      ]
                    : []),
                ]}
              />
            </>
          )}
        </div>
        <div className={pills ? "task-pill" : icons ? "task-prop order-1" : "min-w-0 space-y-1.5"}>
          <Label className={pills ? "sr-only" : undefined} htmlFor={`${id}-assignee`}>{icons && <UserRound size={16} aria-hidden />}{t("Assegna a")}</Label>
          <TaskPersonPicker
            id={`${id}-assignee`}
            label={t("Assegna a")}
            value={assigneeId}
            disabled={loading || error || (!canAssignOthers && !officeId)}
            onValueChange={onAssigneeChange}
            options={[
              ...(officeId
                ? [{ value: "", label: t("Da prendere in carico") }]
                : creazione && canAssignOthers
                  ? [{ value: "", label: t("Da assegnare") }]
                  : []),
              ...options,
            ]}
          />
        </div>
      </div>
      {error ? (
        <p role="alert" className="order-last col-span-full text-sm text-destructive">
          {t("Aree o responsabili non disponibili.")}{" "}
          <button type="button" className="underline" onClick={onRetry}>
            {t("Riprova")}
          </button>
        </p>
      ) : loading ? (
        <p role="status" className={icons ? "sr-only" : "text-xs text-muted-foreground"}>
          {t("Caricamento aree e responsabili…")}
        </p>
      ) : senzaAree ? (
        creazione || pills ? null : <SenzaAree gestisci={manageOffices} />
      ) : officeId ? (
        <p className={icons ? "sr-only" : cn("text-xs text-muted-foreground", pills && "order-last col-span-full")}>
          {t(
            "Condivisa con l’area secondo i permessi. Scegli un membro oppure lasciala da prendere in carico.",
          )}
        </p>
      ) : (
        <p className="sr-only">
          {t("Attività assegnata a una persona, senza un’area di riferimento.")}
        </p>
      )}
    </div>
  );
}
