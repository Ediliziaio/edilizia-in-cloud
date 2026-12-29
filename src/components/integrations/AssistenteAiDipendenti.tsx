/**
 * Assistente AI dei dipendenti (25/11/2026).
 *
 * «Un operaio che collega Claude non può fare tutto.» L'amministratore decide se
 * i dipendenti possono collegare il PROPRIO Claude o ChatGPT; quando lo fanno,
 * l'assistente lavora con i permessi del dipendente (server MCP,
 * platform-mcp/permessiStrumenti.ts) e non manda mai invii reali.
 *
 * - InterruttoreDipendenti: nel connettore AI di Integrazioni, per l'amministratore.
 * - AssistenteAiPersonale: nello stesso connettore, per chi non amministra (permesso mancante, revoca dei suoi).

 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Unlink, Users } from "lucide-react";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { assistenteDelClient, type AssistenteAi } from "@/lib/aiConnector";

// Colonna e funzioni nuove: non ancora nei tipi generati.
type ClientLibero = {
  from: (t: string) => {
    select: (c: string) => {
      eq: (k: string, v: string) => {
        maybeSingle: () => Promise<{ data: Record<string, unknown> | null; error: { message: string } | null }>;
        eq: (k: string, v: string) => { is: (k: string, v: null) => Promise<{ data: Record<string, unknown>[] | null; error: { message: string } | null }> };
      };
    };
  };
  rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
};
const db = supabase as unknown as ClientLibero;

const RUOLI_DIPENDENTI = ["company_staff", "salesperson", "call_center", "employee", "subcontractor"];

function useAziendaCorrente() {
  const { effectiveCompany, profile, role, user } = useAuth();
  return {
    companyId: effectiveCompany?.id ?? profile?.company_id ?? undefined,
    amministratore: role === "company_admin" || role === "super_admin",
    dipendente: !!role && RUOLI_DIPENDENTI.includes(role),
    userId: user?.id,
  };
}

function useDipendentiAmmessi(companyId: string | undefined) {
  return useQuery({
    queryKey: ["ai-connettore-dipendenti", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await db.from("companies").select("ai_connettore_dipendenti").eq("id", companyId!).maybeSingle();
      if (error) throw new Error(error.message);
      return data?.ai_connettore_dipendenti === true;
    },
    staleTime: 60 * 1000,
  });
}

/** Chi non amministra può collegare un assistente? Finché non si sa (caricamento, errore) non si dice di no. */
export function usePermessoAssistente() {
  const { companyId, amministratore, dipendente } = useAziendaCorrente();
  const { data } = useDipendentiAmmessi(!amministratore && dipendente ? companyId : undefined);
  return { ammesso: amministratore || data === true, negato: !amministratore && (!dipendente || data === false) };
}

/** Per l'amministratore: permettere ai dipendenti di collegare il proprio assistente. */
export function InterruttoreDipendenti() {
  const t = useT();
  const { companyId, amministratore } = useAziendaCorrente();
  const qc = useQueryClient();
  const { data: attivo = false, isLoading } = useDipendentiAmmessi(companyId);
  const cambia = useMutation({
    mutationFn: async (v: boolean) => {
      const { error } = await db.rpc("azienda_ai_connettore_dipendenti", { p_company_id: companyId, p_attivo: v });
      if (error) throw new Error(error.message);
      return v;
    },
    onSuccess: (v) => {
      qc.invalidateQueries({ queryKey: ["ai-connettore-dipendenti", companyId] });
      qc.invalidateQueries({ queryKey: ["oauth-grants", companyId] });
      toast.success(v ? t("Collegamenti abilitati") : t("Collegamenti disattivati"));
    },
    onError: (e: Error) => toast.error(t("Impostazione non salvata"), { description: e.message }),
  });
  if (!amministratore || !companyId) return null;
  return (
    <div className="flex items-start gap-3 rounded-xl border p-3">
      <Users className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{t("Consenti assistenti personali ai dipendenti")}</p>
        <p className="text-xs text-muted-foreground">
          {t("Valgono i permessi personali. Gli invii sono bloccati. Se disattivi, i collegamenti vengono revocati.")}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {t("Ognuno collega il suo da qui: gli serve il permesso «Integrazioni & Canali».")}
        </p>
      </div>
      <Switch
        checked={attivo}
        disabled={isLoading || cambia.isPending}
        onCheckedChange={(v) => cambia.mutate(v)}
        aria-label={t("Consenti assistenti personali ai dipendenti")}
      />
    </div>
  );
}

interface MioCollegamento { id: string; client_id: string; client_name: string | null; livello: string; last_used_at: string | null }

/**
 * In Integrazioni, per chi non amministra: se l'azienda non ha abilitato gli assistenti lo dice, e i suoi
 * collegamenti li può revocare da sé (l'amministratore ha «Accessi aziendali e dipendenti»). Fino al 22/12/2026
 * stava nel profilo, con l'indirizzo tecnico in vista: ora i collegamenti AI stanno solo in Integrazioni.
 */
export function AssistenteAiPersonale({ assistente }: { assistente: AssistenteAi }) {
  const t = useT();
  const { companyId, amministratore, dipendente, userId } = useAziendaCorrente();
  const qc = useQueryClient();
  const { negato } = usePermessoAssistente();
  const { data: tutti = [] } = useQuery({
    queryKey: ["miei-collegamenti-ai", userId, companyId],
    enabled: !!userId && !!companyId && (amministratore || dipendente),
    queryFn: async () => {
      const { data, error } = await db.from("mcp_oauth_grants")
        .select("id, client_id, client_name, livello, last_used_at").eq("user_id", userId!).eq("company_id", companyId!).is("revoked_at", null);
      if (error) throw new Error(error.message);
      return (data ?? []) as unknown as MioCollegamento[];
    },
  });
  const revoca = useMutation({
    mutationFn: async (g: MioCollegamento) => {
      const { data, error } = await db.rpc("mcp_revoca_collegamento", { p_id: g.id });
      if (error) throw new Error(error.message);
      if (data !== true) throw new Error(t("Collegamento non trovato"));
      try {
        const { error: e } = await supabase.auth.oauth.revokeGrant({ clientId: g.client_id });
        return !e;
      } catch {
        return false;
      }
    },
    onSuccess: (completa) => {
      qc.invalidateQueries({ queryKey: ["oauth-grants", companyId] });
      if (!completa) toast.info(t("Accesso a EIC revocato. Controlla anche il consenso nel client."));
      qc.invalidateQueries({ queryKey: ["miei-collegamenti-ai"] });
      if (completa) toast.success(t("Collegamento revocato"));
    },
    onError: (e: Error) => toast.error(t("Revoca non riuscita"), { description: e.message }),
  });

  // Un collegamento dal nome sconosciuto si vede in entrambe le schede: altrimenti non si potrebbe revocare.
  const miei = tutti.filter((g) => (assistenteDelClient(g.client_name) ?? assistente) === assistente);
  if ((!amministratore && !dipendente) || !companyId || (!negato && miei.length === 0)) return null;

  return (
    <section className="space-y-3 py-3">
      {negato && (
        <p className="text-sm text-muted-foreground">
          {t("Chiedi all’amministratore di abilitare gli assistenti nelle integrazioni.")}
        </p>
      )}
      {miei.length > 0 && (
        <ul className="divide-y rounded-md border">
          {miei.map((g) => (
            <li key={g.id} className="flex items-center gap-2 px-3 py-2 text-sm">
              <div className="min-w-0">
                <p className="font-medium">{g.client_name ?? t("Assistente")}</p>
                <p className="text-xs text-muted-foreground">
                  {g.livello === "operativo" ? t("Operativo") : g.livello === "proponi" ? t("Proponi") : t("Consulente")} ·{" "}
                  {g.last_used_at ? t("Usato il {data}", { data: new Date(g.last_used_at).toLocaleDateString(intlCampo()) }) : t("mai usato")}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="ml-auto gap-1.5"
                disabled={revoca.isPending}
                onClick={() => {
                  if (!window.confirm(t("Revocare l'accesso di {name}?", { name: g.client_name ?? t("Assistente") }))) return;
                  revoca.mutate(g);
                }}
              >
                {revoca.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Unlink className="h-3.5 w-3.5" />} {t("Revoca")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
