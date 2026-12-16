import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { useState } from "react";
import { CompanyLedger } from "./CompanyLedger";
import { LedgerDetail } from "./LedgerDetail";
import { stamp } from "./companyLedgerTime";
import { Button } from "@/components/ui/button";

interface Props {
  companyId: string;
  limit?: number;
}

interface AuditLogRow {
  id: string;
  company_id: string;
  changed_by: string;
  field_name: string;
  old_value: Record<string, unknown> | null;
  new_value: Record<string, unknown> | null;
  reason: string | null;
  created_at: string | null;
  changed_by_profile?: {
    email: string | null;
    first_name: string | null;
    last_name: string | null;
  } | null;
}

export function CompanyOverrideAuditLogCard({ companyId, limit = 100 }: Props) {
  const {
    data: rows = [],
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: [...queryKeys.admin.companyFlagAuditLog(companyId), limit],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("company_flag_audit_log")
        .select(
          "id, company_id, changed_by, field_name, old_value, new_value, reason, created_at",
        )
        .eq("company_id", companyId)
        .eq("field_name", "feature_overrides")
        .order("created_at", { ascending: false })
        .limit(limit);
      if (error) throw error;
      return (data ?? []) as AuditLogRow[];
    },
    staleTime: 30 * 1000,
  });

  const [selected, setSelected] = useState<string | null>(null);
  const ids = [
    ...new Set(rows.map((r) => r.changed_by).filter(Boolean)),
  ].sort();
  const profiles = useQuery({
    queryKey: ["company-audit-operators", companyId, ids],
    enabled: ids.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id,first_name,last_name")
        .in("id", ids);
      if (error) throw error;
      return data;
    },
  });
  const operators = new Map(
    profiles.data?.map((p) => [
      p.id,
      [p.first_name, p.last_name].filter(Boolean).join(" "),
    ]),
  );
  const columns = [
    "Funzionalità",
    "Operazione",
    "Prima",
    "Dopo",
    "Operatore",
    "Motivo",
    "Data e ora",
  ];
  function summary(v: AuditLogRow["new_value"]) {
    if (!v) return "Regola di base";
    return (
      [
        v.access_level === "preview"
          ? "Anteprima"
          : v.is_enabled === true
            ? "Attiva"
            : v.is_enabled === false
              ? "Disattiva"
              : null,
        v.limit_value != null ? "Limite " + v.limit_value : null,
        v.price_override != null ? v.price_override + " €" : null,
        typeof v.expires_at === "string"
          ? "Fino al " + stamp(v.expires_at)
          : null,
        Array.isArray(v.keys) ? v.keys.join(", ") : null,
      ]
        .filter(Boolean)
        .join(" · ") || "—"
    );
  }
  const records = rows.map((r) => ({
    id: r.id,
    date: r.created_at,
    open: () => setSelected(r.id),
    values: [
      String(
        r.new_value?.feature_key ??
          r.old_value?.feature_key ??
          "Modifica multipla",
      ).replaceAll("_", " "),
      !r.new_value ? "Ripristino" : !r.old_value ? "Creazione" : "Modifica",
      summary(r.old_value),
      summary(r.new_value),
      operators.get(r.changed_by) || r.changed_by || "—",
      r.reason || "—",
      stamp(r.created_at),
    ],
  }));
  return (
    <>
      <CompanyLedger
        columns={columns}
        title="Modifiche alle funzionalità"
        rows={records}
        loading={isLoading}
        filters={[1]}
        hint={`Ultime ${limit} modifiche aziendali. Apri una riga per leggere i valori completi.`}
        action={
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            Aggiorna
          </Button>
        }
        error={isError ? "Storico non disponibile" : ""}
      />
      <LedgerDetail
        columns={columns}
        values={records.find((r) => r.id === selected)?.values}
        onClose={() => setSelected(null)}
      />
    </>
  );
}
