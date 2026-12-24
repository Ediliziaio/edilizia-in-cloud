/** Come Silvio esegue ogni tipo di azione, per tutte le aziende. */
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { MODE_LABELS } from "./shared";
import type { Policy } from "./shared";

export function PoliciesTab() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["silvio-automation-policies"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("silvio_automation_policies")
        .select("*")
        .order("action_type");
      if (error) throw error;
      return (data ?? []) as Policy[];
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({
      action_type,
      mode,
    }: {
      action_type: string;
      mode: Policy["mode"];
    }) => {
      const { error } = await supabase
        .from("silvio_automation_policies")
        .update({ mode })
        .eq("action_type", action_type);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Regola aggiornata");
      queryClient.invalidateQueries({
        queryKey: ["silvio-automation-policies"],
      });
    },
    onError: (e) => toast.error("Errore", { description: String(e) }),
  });

  return (
    <>
      <p className="px-1 text-xs text-muted-foreground">
        <strong className="text-foreground">Da solo</strong>: Silvio agisce subito · <strong className="text-foreground">Da solo, avvisando</strong>: agisce e avvisa, con 5 minuti per annullare ·{" "}
        <strong className="text-foreground">Solo dopo il tuo OK</strong>: prepara la bozza e aspetta · <strong className="text-foreground">Bloccata</strong>: solo Florin, a mano
      </p>

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : !data ? null : (
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            <ElencoTabella
              nome="Regole per tipo di azione"
              righe={data}
              chiave={(p) => p.action_type}
              colonne={[
                { titolo: "Azione", cella: (p) => p.display_label },
                {
                  titolo: "Come la esegue", telefono: "destra",
                  cella: (p) => (
                    <Select value={p.mode} onValueChange={(v) => updateMutation.mutate({ action_type: p.action_type, mode: v as Policy["mode"] })}>
                      <SelectTrigger aria-label={`Come Silvio esegue: ${p.display_label}`}
                        className={cn("h-8 w-44 text-xs", p.mode === "approval_required" && "text-orange-700", p.mode === "blocked" && "text-red-700")}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(MODE_LABELS).map(([id, nome]) => <SelectItem key={id} value={id}>{nome}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  ),
                },
                { titolo: "Scadenza (min)", numero: true, cella: (p) => p.approval_timeout_minutes ?? "—" },
                { titolo: "Codice", cella: (p) => p.action_type, classe: "text-xs text-muted-foreground" },
              ]}
            />
          </CardContent>
        </Card>
      )}
    </>
  );
}
