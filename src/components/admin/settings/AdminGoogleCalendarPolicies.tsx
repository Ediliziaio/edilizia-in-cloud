/**
 * Regole della sincronizzazione Google Calendar per tutte le aziende: le leggono google-calendar-sync e le preferenze
 * di ogni utente.
 *
 * Il 22/12/2026 è uscita «Crea contatti dagli invitati»: nessun codice la leggeva. E se la lettura non riesce lo si dice:
 * prima comparivano tutte spente, e toccarne una scriveva sopra un valore mai visto.
 */
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { GoogleCalendarLogo } from "@/components/integrations/brand-logos";

type SettingsMap = Record<string, { value: string }>;

const DUE_SENSI = "google_calendar_allow_two_way";
const REGOLE = [
  {
    key: DUE_SENSI,
    label: "Sincronizzazione nei due sensi",
    description: "Le modifiche fatte su Google tornano nel CRM.",
    seSpegni: "In tutte le aziende le modifiche fatte su Google Calendar smettono di arrivare nel CRM, anche a chi l'ha già attivata. Si ferma anche l'importazione degli eventi.",
  },
  {
    key: "google_calendar_allow_google_to_crm_import",
    label: "Importa eventi Google",
    description: "Gli eventi creati su Google diventano appuntamenti.",
    seSpegni: "In tutte le aziende gli eventi creati su Google Calendar smettono di diventare appuntamenti del CRM.",
  },
] as const;
type Regola = typeof REGOLE[number];

export default function AdminGoogleCalendarPolicies() {
  const qc = useQueryClient();
  const [daSpegnere, setDaSpegnere] = useState<Regola | null>(null);
  const { data: settings, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: queryKeys.admin.platformSettings,
    queryFn: async () => {
      const res = await supabase.functions.invoke("manage-super-admins", { body: { action: "get-settings" } });
      if (res.error) throw new Error(res.error.message);
      if (!res.data?.settings) throw new Error("Impostazioni non leggibili");
      return res.data.settings as SettingsMap;
    },
    staleTime: 60 * 1000,
  });

  const salva = useMutation({
    meta: { silent: true }, // l'avviso lo dà già onError
    mutationFn: async ({ key, acceso }: { key: string; acceso: boolean }) => {
      const res = await supabase.functions.invoke("manage-super-admins", { body: { action: "update-settings", settings: { [key]: String(acceso) } } });
      if (res.error) throw new Error(res.error.message);
    },
    onSuccess: async (_r, { acceso }) => {
      await qc.invalidateQueries({ queryKey: queryKeys.admin.platformSettings });
      void qc.invalidateQueries({ queryKey: ["google-calendar-policies"] }); // la scheda Collegamenti legge le stesse regole
      toast.success(acceso ? "Regola accesa per tutte le aziende" : "Regola spenta per tutte le aziende");
    },
    onError: () => toast.error("Regola non salvata: riprova"),
  });

  const accesa = (key: string) => settings?.[key]?.value === "true";

  return (
    <section aria-labelledby="regole-google" className="rounded-lg border bg-card px-4 py-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-6">
        <div className="flex min-w-0 items-center gap-3 lg:mr-auto">
          <GoogleCalendarLogo className="size-6 shrink-0" />
          <div className="min-w-0">
            <h2 id="regole-google" className="text-sm font-semibold">Google Calendar delle aziende</h2>
            <p className="text-xs text-muted-foreground">Vale per tutte le aziende, non solo per i calendari qui sopra.</p>
          </div>
        </div>
        {isError ? (
          <div role="alert" className="flex items-center gap-3 text-sm">
            <span>Non riesco a leggere le regole.</span>
            <Button size="sm" variant="outline" className="max-md:h-11" disabled={isFetching} onClick={() => void refetch()}>Riprova</Button>
          </div>
        ) : REGOLE.map((r) => {
          const ferma = r.key !== DUE_SENSI && !isLoading && !accesa(DUE_SENSI);
          return (
            <div key={r.key} className="flex items-center justify-between gap-3 max-lg:min-h-11">
              <div className="min-w-0">
                <p className="text-sm font-medium">{r.label}</p>
                <p className="text-xs text-muted-foreground">{ferma ? "Serve la sincronizzazione nei due sensi." : r.description}</p>
              </div>
              <Switch
                checked={accesa(r.key) && !ferma}
                onCheckedChange={(v) => (v ? salva.mutate({ key: r.key, acceso: true }) : setDaSpegnere(r))}
                disabled={isLoading || salva.isPending || ferma}
                aria-label={r.label}
              />
            </div>
          );
        })}
      </div>

      <AlertDialog open={!!daSpegnere} onOpenChange={(aperto) => !aperto && setDaSpegnere(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Spegnere «{daSpegnere?.label}» per tutte le aziende?</AlertDialogTitle>
            <AlertDialogDescription>{daSpegnere?.seSpegni}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => daSpegnere && salva.mutate({ key: daSpegnere.key, acceso: false })}>
              Spegni per tutte
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
