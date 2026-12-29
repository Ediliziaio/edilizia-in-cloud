/**
 * Interruttore generale dei collegamenti AI (11/12/2026) — sezione 9 del
 * masterprompt MP-MCP, "Paletti per l'agente".
 *
 * Oltre alla revoca di UN collegamento (già in AdminAssistentiAi.tsx e
 * ConnettoreAiPopup.tsx), questo mette in pausa TUTTI i collegamenti AI
 * (OAuth e chiavi API) di un'azienda — o dell'area superadmin — in un colpo:
 * utile se un agente impazzisce o un prompt-injection lo spinge a scrivere
 * dove non deve. Si legge/scrive solo con mcp_collegamenti_pausa_imposta();
 * il blocco vero sta in mcp_authorize_principal (database), non qui — questo
 * componente è solo l'interruttore, non la protezione.
 */
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, PauseCircle } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";

type RpcLibera = { rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }> };
const rpc = supabase as unknown as RpcLibera;
type UntypedFrom = { from: (t: string) => any };

export function usePausaCollegamenti(companyId: string | null, ambito: "azienda" | "piattaforma") {
  return useQuery({
    queryKey: ["mcp-pausa", ambito, companyId],
    queryFn: async (): Promise<boolean> => {
      if (ambito === "azienda") {
        if (!companyId) throw new Error("Azienda non selezionata");
        const { data, error } = await (supabase as unknown as UntypedFrom)
          .from("companies").select("mcp_collegamenti_in_pausa").eq("id", companyId).maybeSingle();
        if (error) throw new Error(error.message);
        if (typeof data?.mcp_collegamenti_in_pausa !== "boolean") {
          throw new Error("Stato della pausa non disponibile");
        }
        return data.mcp_collegamenti_in_pausa;
      }
      const { data, error } = await (supabase as unknown as UntypedFrom)
        .from("platform_settings").select("value").eq("key", "mcp_collegamenti_piattaforma_in_pausa").maybeSingle();
      if (error) throw new Error(error.message);
      // Come in mcp_authorize_principal, la piattaforma senza impostazione parte senza pausa.
      if (data == null) return false;
      if (data.value !== "true" && data.value !== "false") throw new Error("Stato della pausa non disponibile");
      return data.value === "true";
    },
    staleTime: 30_000,
  });
}

function useImpostaPausa(companyId: string | null, ambito: "azienda" | "piattaforma") {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (inPausa: boolean) => {
      const { data, error } = await rpc.rpc("mcp_collegamenti_pausa_imposta", {
        p_company_id: companyId, p_ambito: ambito, p_in_pausa: inPausa,
      });
      if (error) throw new Error(error.message);
      return data as { ok: boolean };
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["mcp-pausa", ambito, companyId] }),
    onError: (e: Error) => toast.error("Non sono riuscito a cambiare lo stato", { description: e.message }),
  });
}

export default function PausaCollegamentiAi({ companyId, ambito }: { companyId: string | null; ambito: "azienda" | "piattaforma" }) {
  const pausa = usePausaCollegamenti(companyId, ambito);
  const inPausa = pausa.isSuccess && !pausa.isFetching && !pausa.isPaused ? pausa.data : undefined;
  const imposta = useImpostaPausa(companyId, ambito);

  return (
    <Card className={inPausa ? "border-amber-400" : undefined}>
      <CardContent className="flex items-center gap-3 p-4">
        <PauseCircle className={`h-5 w-5 shrink-0 ${inPausa ? "text-amber-600" : "text-muted-foreground"}`} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">
            {ambito === "piattaforma" ? "Pausa di tutti i collegamenti dell'area superadmin" : "Pausa di tutti i collegamenti AI"}
          </p>
          {pausa.isFetching ? (
            <p role="status" className="text-xs text-muted-foreground">Verifica della pausa in corso…</p>
          ) : inPausa === undefined ? (
            <p role="alert" className="text-xs text-destructive">Stato della pausa non disponibile.</p>
          ) : (
            <p className="text-xs text-muted-foreground">
              {inPausa
                ? "Acceso: nessun collegamento AI può leggere né scrivere, come se fossero tutti revocati. Spegni per riprendere."
                : "Spento: ogni collegamento lavora secondo il suo livello. Usalo in un'emergenza, senza revocare uno per uno."}
            </p>
          )}
        </div>
        {pausa.isFetching ? (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />
        ) : inPausa === undefined ? (
          <Button type="button" variant="outline" size="sm" onClick={() => void pausa.refetch()}>
            Riprova
          </Button>
        ) : (
          <Switch
            checked={inPausa}
            aria-label="Pausa di tutti i collegamenti AI"
            disabled={imposta.isPending}
            onCheckedChange={(v) => imposta.mutate(v)}
          />
        )}
      </CardContent>
    </Card>
  );
}
