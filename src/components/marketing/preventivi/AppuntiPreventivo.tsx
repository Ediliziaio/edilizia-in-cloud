/**
 * Gli appunti dentro il popup del preventivo (22/12/2026). È lo stesso registro della scheda opportunità
 * (`marketing_contact_notes`): un posto solo dove scrivere, e quello che si scrive si legge anche là.
 * Senza opportunità l'appunto va sul contatto. Da quello che si è scritto si può far nascere un'attività.
 */
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useAddOpportunityNote, useOpportunityNotes } from "@/hooks/useOpportunitiesData";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuth } from "@/contexts/AuthContext";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { puoModificareNota } from "@/lib/marketing/modificaNota";
import { aggiornaAgendaSchede } from "@/lib/opportunitaAgenda";
import { queryKeys } from "@/lib/queryKeys";
import type { AccessoAppunti } from "./useAccessoAppunti";
import { NotaModificabile } from "@/components/marketing/NotaModificabile";
import { TaskDialog } from "@/components/tasks/TaskDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";

/** L'attività che nasce da un testo: la prima riga fa da titolo, il resto non va perso. */
function attivitaDa(testo: string, opportunitaId: string | null, contattoId: string | null, persona: string | null) {
  const completo = testo.trim();
  const riga = completo.split("\n")[0].trim();
  const title = riga.length > 110 ? `${riga.slice(0, 107)}...` : riga;
  return {
    title,
    notes: completo.length > title.length ? completo : "",
    status: "da_fare",
    priority: "normale",
    due_date: null as string | null,
    assigned_to: persona, // di partenza è di chi la scrive: si cambia nella finestra
    order_id: null as string | null,
    stock_item_id: null as string | null,
    cost_id: null as string | null,
    contact_id: contattoId,
    opportunity_id: opportunitaId,
    ticket_id: null as string | null,
    category: opportunitaId ? "opportunita" : "contatti",
  };
}

export function AppuntiPreventivo({
  opportunitaId, contattoId, accesso, inCaricamento, errore, riprova, testo, scriviTesto, onBozza,
}: {
  opportunitaId: string | null;
  /** Il contatto dell'opportunità, quando c'è: mai quello del preventivo. */
  contattoId: string | null;
  accesso: AccessoAppunti;
  inCaricamento: boolean;
  errore: boolean;
  riprova: () => void;
  testo: string;
  scriviTesto: (testo: string) => void;
  onBozza: (id: string, daSalvare: boolean) => void;
}) {
  const t = useT();
  const perm = usePermissions();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [tutti, mostraTutti] = useState(false);
  const [attivita, apriAttivita] = useState<ReturnType<typeof attivitaDa> | null>(null);
  const invio = useRef(false);
  const campo = useRef<HTMLTextAreaElement>(null);

  const pronto = !inCaricamento && !errore;
  const note = useOpportunityNotes(pronto ? opportunitaId : null, pronto ? contattoId : null);
  const salvataggio = useAddOpportunityNote({ erroreSulPosto: true });

  const { puoModificare, puoAnnotare } = accesso;
  const vedeAttivita = perm.isAdmin || perm.canViewMarketingActivities;
  const occupato = salvataggio.isPending;

  const salva = async () => {
    const content = testo.trim();
    if (!content || !puoAnnotare || !pronto || invio.current) return;
    invio.current = true;
    try {
      await salvataggio.mutateAsync({ opportunityId: opportunitaId, contactId: contattoId!, content });
      scriviTesto("");
    } catch {
      // L'avviso è sotto il campo: il testo resta per riprovare.
    } finally {
      invio.current = false;
    }
  };

  const pertinenti = (note.data ?? []).filter((n) => !n.opportunity_id || n.opportunity_id === opportunitaId);
  const elencate = tutti ? pertinenti : pertinenti.slice(0, 3);
  const chiModifica = {
    userId: user?.id,
    isAdmin: perm.isAdmin,
    puoModificareContatti: perm.canEditMarketingContacts,
    soloAssegnati: perm.onlyAssigned,
  };

  return (
    <section className="space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Appunti")}</h3>
      {errore ? (
        <div role="alert" className="flex flex-wrap items-center gap-2">
          <span>{t("Appunti non disponibili")}</span>
          <Button type="button" variant="outline" size="sm" onClick={riprova}>{t("Riprova")}</Button>
        </div>
      ) : inCaricamento ? (
        <div role="status" aria-label={t("Caricamento appunti…")} className="space-y-2">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="ml-auto h-9 w-48" />
        </div>
      ) : (
        <>
          {puoAnnotare ? (
            <div className="space-y-2">
              <Textarea
                ref={campo}
                aria-label={t("Nuovo appunto")}
                placeholder={t("Scrivi un appunto...")}
                rows={2}
                className="min-h-16 resize-y text-sm"
                readOnly={occupato} // non «disabled»: perderebbe il cursore dopo ogni salvataggio
                value={testo}
                onChange={(e) => scriviTesto(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    if (!e.repeat) void salva();
                  }
                }}
              />
              <div className="flex flex-wrap items-center justify-end gap-2">
                <span className="mr-auto hidden text-xs text-muted-foreground sm:inline">{t("Ctrl o ⌘ + Invio per salvare")}</span>
                {vedeAttivita && (
                  <Button type="button" size="sm" variant="outline" className="max-sm:flex-1" disabled={occupato || !testo.trim()}
                    onClick={() => apriAttivita(attivitaDa(testo, opportunitaId, contattoId, user?.id ?? null))}>
                    {t("Assegna come attività")}
                  </Button>
                )}
                <Button type="button" size="sm" className="max-sm:flex-1" disabled={occupato || !testo.trim()} onClick={() => void salva()}>
                  {occupato && <Loader2 className="h-4 w-4 animate-spin" />}
                  {t("Salva appunto")}
                </Button>
              </div>
              {salvataggio.isError && (
                <p role="alert" className="text-xs text-destructive">{t("Salvataggio non confermato. Controlla gli appunti prima di riprovare.")}</p>
              )}
            </div>
          ) : accesso.errore ? (
            <div role="alert" className="flex flex-wrap items-center gap-2">
              <span>{t("Non riesco a verificare se puoi scrivere qui.")}</span>
              <Button type="button" variant="outline" size="sm" onClick={accesso.riprova}>{t("Riprova")}</Button>
            </div>
          ) : !accesso.inVerifica && (
            <p className="text-xs text-muted-foreground">
              {puoModificare && !contattoId ? t("Conferma il contatto prima di aggiungere appunti.") : t("Appunti in sola lettura")}
            </p>
          )}
          {note.isError && (
            <div role="alert" className="flex flex-wrap items-center gap-2">
              <span>{t("Appunti non disponibili")}</span>
              <Button type="button" variant="outline" size="sm" onClick={() => void note.refetch()}>{t("Riprova")}</Button>
            </div>
          )}
          {note.isLoading ? (
            <p role="status" className="text-muted-foreground">{t("Caricamento appunti…")}</p>
          ) : !pertinenti.length ? (
            !note.isError && <p className="text-muted-foreground">{t("Nessun appunto")}</p>
          ) : (
            <div className="space-y-2">
              {elencate.map((n) => (
                <NotaModificabile
                  key={n.id}
                  nota={n}
                  onBozza={onBozza}
                  className="min-w-0 rounded-lg border bg-muted/20 p-3"
                  puoModificare={puoModificare && puoModificareNota(n, chiModifica)}
                  intestazione={
                    <Badge variant={n.opportunity_id ? "secondary" : "outline"} className="mb-1 h-4 px-1.5 text-[9px]">
                      {n.opportunity_id ? t("Opportunità") : t("Contatto")}
                    </Badge>
                  }
                />
              ))}
              {pertinenti.length > 3 && (
                <Button type="button" variant="ghost" size="sm" aria-expanded={tutti} onClick={() => mostraTutti(!tutti)}>
                  {tutti ? t("Mostra meno") : t("Mostra tutti ({n})", { n: pertinenti.length })}
                </Button>
              )}
            </div>
          )}
        </>
      )}
      <TaskDialog
        open={!!attivita}
        onOpenChange={(v) => {
          if (v) return;
          apriAttivita(null);
          // Chiusa la finestra il cursore torna dove si stava scrivendo.
          setTimeout(() => campo.current?.focus(), 0);
        }}
        task={attivita}
        onSaved={() => {
          scriviTesto("");
          void queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });
          aggiornaAgendaSchede(queryClient);
        }}
        defaultCategory={opportunitaId ? "opportunita" : "contatti"}
        defaultContactId={contattoId ?? undefined}
        defaultOpportunityId={opportunitaId ?? undefined}
      />
    </section>
  );
}
