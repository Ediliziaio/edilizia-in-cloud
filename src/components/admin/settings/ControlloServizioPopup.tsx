/**
 * Stripe guasto e Google Maps: cosa hanno detto gli ultimi controlli, e «Ricontrolla ora».
 *
 * Prima il pulsante portava alla pagina Salute, che di questi due servizi non dice niente.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import type { PopupComponentProps } from "@/components/integrations/IntegrationsCatalog";
import { statoServizio, useControlliServizi } from "./useServiziPiattaforma";

const ESITI: Record<string, { testo: string; colore: string }> = {
  healthy: { testo: "Funziona", colore: "bg-emerald-500" },
  degraded: { testo: "Chiave rifiutata", colore: "bg-orange-500" },
};
const NON_RIUSCITO = { testo: "Controllo non riuscito", colore: "bg-rose-500" };

function ControlloServizio({ nome, spiega }: { nome: "stripe" | "google_maps"; spiega: string }) {
  const qc = useQueryClient();
  const controlli = useControlliServizi();
  const ricontrolla = useMutation({
    meta: { silent: true }, // l'avviso lo dà già onError
    mutationFn: async () => {
      const { error } = await supabase.functions.invoke("check-api-health");
      if (error) throw error;
      await qc.refetchQueries({ queryKey: ["admin", "controlli-servizi"] });
    },
    onSuccess: () => toast.success("Controllo finito"),
    onError: () => toast.error("Il controllo non è partito: riprova tra poco"),
  });
  const tutti = controlli.data ?? [];
  const suoi = tutti.filter((c) => c.integration_name === nome).slice(0, 5);
  const stato = statoServizio(nome, tutti);

  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted-foreground">{spiega}</p>
      {controlli.isError ? (
        <p role="alert">Non riesco a leggere gli ultimi controlli.</p>
      ) : controlli.isLoading ? (
        <p role="status">Leggo gli ultimi controlli…</p>
      ) : (
        <>
          <p className="font-medium">{stato.detail}</p>
          {suoi.length > 0 && (
            <ul className="divide-y rounded-lg border">
              {suoi.map((c) => {
                const e = ESITI[c.status] ?? NON_RIUSCITO;
                return (
                  <li key={c.checked_at} className="flex items-center gap-2 px-3 py-2">
                    <span aria-hidden className={`size-2 rounded-full ${e.colore}`} />
                    <span className="flex-1">{nome === "google_maps" && c.status === "healthy" ? "Chiave presente" : e.testo}</span>
                    <span className="tabular-nums text-muted-foreground">{format(new Date(c.checked_at), "dd/MM HH:mm")}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
      <Button size="sm" variant="outline" className="gap-2 max-md:h-11 max-md:w-full" disabled={ricontrolla.isPending} onClick={() => ricontrolla.mutate()}>
        <RefreshCw className={`size-4 ${ricontrolla.isPending ? "animate-spin" : ""}`} />
        {ricontrolla.isPending ? "Controllo in corso…" : "Ricontrolla ora"}
      </Button>
    </div>
  );
}

export const StripeControlloPopup = (_: PopupComponentProps) => (
  <ControlloServizio nome="stripe" spiega="Il controllo prova la chiave di Stripe due volte al giorno. Se è rifiutata va rinnovata dal conto Stripe e aggiornata nelle chiavi del server." />
);
export const GoogleMapsControlloPopup = (_: PopupComponentProps) => (
  <ControlloServizio nome="google_maps" spiega="Il controllo dice solo se la chiave di Google Maps c'è: non prova le mappe." />
);
