/** Cosa può fare l'AI in ogni azienda: proporre, agire dopo una conferma, agire da sola o niente (`ai_company_action_permissions`). */
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso, Riquadro, Stato } from "@/components/admin/ai-shared/Pezzi";
import { BottoneAggiorna } from "@/components/admin/BottoneAggiorna";
import type { TonoNumero } from "@/components/admin/NumeriPagina";
import { TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type ActionMode = "disabled" | "propose" | "require_confirmation" | "require_strong_confirmation" | "auto_execute";
type RiskLevel = "green" | "yellow" | "red";

interface CompanyRow {
  id: string;
  name: string;
}

interface PermissionRow {
  id: string;
  company_id: string;
  action_type: string;
  risk_level: RiskLevel;
  mode: ActionMode;
  allowed_roles: string[];
  requires_company_admin: boolean;
  max_daily_executions: number | null;
  notes: string | null;
}

const ACTIONS: Array<{
  action_type: string;
  label: string;
  description: string;
  defaultMode: ActionMode;
  risk: RiskLevel;
  roles: string[];
  maxDaily: number | null;
}> = [
  {
    action_type: "send_overdue_reminder",
    label: "Invio sollecito pagamento",
    description: "Email transazionale a cliente con rata scaduta.",
    defaultMode: "require_confirmation",
    risk: "yellow",
    roles: ["super_admin", "company_admin", "company_staff"],
    maxDaily: 50,
  },
  {
    action_type: "send_quote_followup",
    label: "Follow-up preventivo",
    description: "Email di follow-up commerciale su preventivi aperti.",
    defaultMode: "require_confirmation",
    risk: "yellow",
    roles: ["super_admin", "company_admin", "company_staff", "salesperson"],
    maxDaily: 50,
  },
  {
    action_type: "mark_payment_received",
    label: "Segna rata pagata",
    description: "Modifica dati economici dell'ordine. Sempre ad alto controllo.",
    defaultMode: "require_strong_confirmation",
    risk: "red",
    roles: ["super_admin", "company_admin"],
    maxDaily: null,
  },
  {
    action_type: "create_purchase_order",
    label: "Crea bozza ordine fornitore",
    description: "Crea una bozza ODA da riordino magazzino.",
    defaultMode: "require_confirmation",
    risk: "yellow",
    roles: ["super_admin", "company_admin", "company_staff"],
    maxDaily: 25,
  },
  {
    action_type: "generic_email",
    label: "Invio email generica",
    description: "Invio libero verso destinatario specifico. Richiede conferma forte.",
    defaultMode: "require_strong_confirmation",
    risk: "red",
    roles: ["super_admin", "company_admin"],
    maxDaily: null,
  },
];

const MODE_LABEL: Record<ActionMode, string> = {
  disabled: "Disabilitata",
  propose: "Solo proposta",
  require_confirmation: "Conferma semplice",
  require_strong_confirmation: "Conferma forte",
  auto_execute: "Da sola",
};

const RISCHI: Record<RiskLevel, { nome: string; tono: TonoNumero }> = {
  green: { nome: "Basso", tono: "buono" },
  yellow: { nome: "Medio", tono: "attenzione" },
  red: { nome: "Alto", tono: "critico" },
};

const RUOLI: Record<string, string> = {
  super_admin: "Superadmin",
  company_admin: "Amministratore",
  company_staff: "Ufficio",
  salesperson: "Commerciale",
};

export default function AdminSettingsAIActions() {
  const queryClient = useQueryClient();
  const [scelta, setScelta] = useState("");

  const companiesQuery = useQuery({
    queryKey: ["admin-ai-action-companies"],
    queryFn: async (): Promise<CompanyRow[]> => {
      const { data, error } = await supabase
        .from("companies")
        .select("id, name")
        .order("name", { ascending: true });
      if (error) throw error;
      return (data ?? []) as CompanyRow[];
    },
    staleTime: 5 * 60 * 1000,
  });

  const companyId = scelta || companiesQuery.data?.[0]?.id || "";

  const permissionsQuery = useQuery({
    queryKey: ["admin-ai-action-permissions", companyId],
    enabled: !!companyId,
    queryFn: async (): Promise<PermissionRow[]> => {
      const { data, error } = await (supabase as any)
        .from("ai_company_action_permissions")
        .select("*")
        .eq("company_id", companyId)
        .order("action_type", { ascending: true });
      if (error) throw error;
      return (data ?? []) as PermissionRow[];
    },
  });

  const permissionByAction = useMemo(() => {
    return new Map((permissionsQuery.data ?? []).map((row) => [row.action_type, row]));
  }, [permissionsQuery.data]);

  const updateMutation = useMutation({
    mutationFn: async ({ actionType, mode }: { actionType: string; mode: ActionMode }) => {
      const action = ACTIONS.find((item) => item.action_type === actionType);
      if (!action || !companyId) throw new Error("Azione o azienda mancante");

      const risk = mode === "require_strong_confirmation" || action.risk === "red" ? "red" : action.risk;
      const { error } = await (supabase as any).rpc("set_ai_action_permission", {
        p_company_id: companyId,
        p_action_type: actionType,
        p_mode: mode,
        p_risk_level: risk,
        p_allowed_roles: action.roles,
        p_requires_company_admin: risk === "red",
        p_max_daily_executions: action.maxDaily,
        p_notes: `Aggiornato da Superadmin: ${MODE_LABEL[mode]}`,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Permesso aggiornato");
      queryClient.invalidateQueries({ queryKey: ["admin-ai-action-permissions", companyId] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const suMisura = permissionsQuery.data?.length ?? 0;

  return (
    <Riquadro
      titolo="Permessi per azienda"
      nota={permissionsQuery.isSuccess ? `${ACTIONS.length} azioni governate, ${suMisura === 1 ? "1 regola" : `${suMisura} regole`} su misura per questa azienda` : undefined}
      pieno
      azioni={<>
        <Select value={companyId} onValueChange={setScelta}>
          <SelectTrigger aria-label="Azienda dei permessi" className={`${TENDINA_STATO_BARRA} sm:w-56`}><SelectValue placeholder="Scegli l'azienda" /></SelectTrigger>
          <SelectContent>
            {(companiesQuery.data ?? []).map((company) => <SelectItem key={company.id} value={company.id}>{company.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <BottoneAggiorna onClick={() => void permissionsQuery.refetch()} inCorso={permissionsQuery.isFetching} />
      </>}
    >
      {(companiesQuery.error || permissionsQuery.error) && (
        <Avviso critico className="m-3">
          Non riesco a leggere {companiesQuery.error ? "le aziende" : "i permessi di questa azienda, quindi non si possono cambiare"}: {((companiesQuery.error ?? permissionsQuery.error) as Error).message}
        </Avviso>
      )}
      <ElencoTabella
        nome="Permessi per azienda"
        righe={ACTIONS.map((a) => ({ ...a, suMisura: permissionByAction.get(a.action_type) }))}
        chiave={(a) => a.action_type}
        colonne={[
          { titolo: "Azione", cella: (a) => a.label },
          { titolo: "Rischio", cella: (a) => { const r = RISCHI[a.suMisura?.risk_level ?? a.risk]; return <Stato tono={r.tono}>{r.nome}</Stato>; }, telefono: "destra" },
          { titolo: "Come agisce", telefono: "intera", cella: (a) => (
            <Select
              value={a.suMisura?.mode ?? a.defaultMode}
              onValueChange={(value: ActionMode) => updateMutation.mutate({ actionType: a.action_type, mode: value })}
              disabled={!companyId || updateMutation.isPending || permissionsQuery.isError}
            >
              <SelectTrigger aria-label={`Come agisce l'AI: ${a.label}`} className="h-8 w-44 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(Object.keys(MODE_LABEL) as ActionMode[]).map((value) => <SelectItem key={value} value={value}>{MODE_LABEL[value]}</SelectItem>)}
              </SelectContent>
            </Select>
          ) },
          { titolo: "Cosa fa", cella: (a) => a.description, classe: "max-w-80 truncate", suggerimento: (a) => a.description, telefono: "intera" },
          { titolo: "Regola", cella: (a) => a.suMisura ? "Su misura" : "Di base" },
          { titolo: "Chi può", cella: (a) => a.roles.map((r) => RUOLI[r] ?? r).join(", ") },
          { titolo: "Al giorno", numero: true, cella: (a) => a.suMisura?.max_daily_executions ?? a.maxDaily ?? "Senza limite" },
        ]}
      />
    </Riquadro>
  );
}
