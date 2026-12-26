import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { SEZIONI } from "@/lib/sezioni/catalogo";
import { Riquadro, SchedaInAttesa, TabellaScheda } from "./Riquadro";
import { format } from "date-fns";
import { it } from "date-fns/locale";

/**
 * Mini storico degli override di feature per azienda.
 *
 * Legge da `company_flag_audit_log` filtrando per
 *   `company_id = companyId` e `field_name IN ('feature_overrides')`.
 *
 * Mostra gli ultimi N eventi con before/after, motivo e autore.
 *
 * Invalidato da ogni mutation in `CompanyFeatureOverridesCard` via
 * `queryKeys.admin.companyFlagAuditLog(companyId)`.
 */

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
  changed_by_profile?: { email: string | null; first_name: string | null; last_name: string | null } | null;
}

export function CompanyOverrideAuditLogCard({ companyId, limit = 15 }: Props) {
  const { data: rows = [], isLoading } = useQuery({
    queryKey: queryKeys.admin.companyFlagAuditLog(companyId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("company_flag_audit_log")
        .select("id, company_id, changed_by, field_name, old_value, new_value, reason, created_at")
        .eq("company_id", companyId)
        .in("field_name", ["feature_overrides", "sezioni_attive"])
        .order("created_at", { ascending: false })
        .limit(limit);
      if (error) throw error;
      return (data ?? []) as AuditLogRow[];
    },
    staleTime: 30 * 1000,
  });

  const azione = (r: AuditLogRow) => (r.new_value === null && r.old_value !== null ? "Ripristinata" : r.old_value === null ? "Creata" : "Aggiornata");
  const quando = (r: AuditLogRow) => (r.created_at ? format(new Date(r.created_at), "dd/MM/yy HH:mm", { locale: it }) : "—");
  const quale = (r: AuditLogRow) => {
    const v = r.new_value ?? r.old_value;
    if (r.field_name === "sezioni_attive") return `Sezione ${SEZIONI.find((s) => s.id === v?.sezione)?.titolo ?? String(v?.sezione ?? "")}`;
    return typeof v?.feature_key === "string" ? v.feature_key : v?.bulk ? `${String(v.count ?? "")} personalizzazioni` : "—";
  };
  const chiavi = (r: AuditLogRow) => { const k = r.old_value?.keys; return Array.isArray(k) ? k.join(", ") : quale(r); };

  return (
    <Riquadro titolo="Modifiche alle funzionalità" nota={`Ultime ${limit} modifiche manuali: sblocchi, blocchi, limiti, scadenze, prezzi · ${rows.length} eventi`}>
      {isLoading ? <SchedaInAttesa /> : rows.length === 0 ? (
        <p className="px-3 py-3 text-sm text-muted-foreground">Nessun override registrato per questa azienda.</p>
      ) : (
        <TabellaScheda
          righe={rows}
          chiave={(r) => r.id}
          colonne={[
            { nome: "Funzionalità", cella: quale, classe: "max-w-[12rem] truncate font-medium xl:max-w-[18rem]", title: chiavi },
            { nome: "Azione", cella: azione },
            { nome: "Prima", cella: (r) => riassunto(r.old_value), classe: "max-w-[14rem] truncate text-muted-foreground", title: (r) => riassunto(r.old_value) },
            { nome: "Dopo", cella: (r) => riassunto(r.new_value), classe: "max-w-[14rem] truncate", title: (r) => riassunto(r.new_value) },
            { nome: "Motivo", cella: (r) => r.reason || "—", classe: "max-w-[10rem] truncate text-muted-foreground xl:max-w-[24rem]", title: (r) => r.reason ?? undefined },
            { nome: "Quando", cella: quando, destra: true },
          ]}
          telefono={(r) => (
            <>
              <div className="flex justify-between gap-2"><span className="min-w-0 truncate font-medium">{quale(r)}</span><span className="shrink-0 text-xs text-muted-foreground">{quando(r)}</span></div>
              <p className="text-xs">{azione(r)}: {riassunto(r.old_value)} → {riassunto(r.new_value)}</p>
              {r.reason && <p className="text-xs text-muted-foreground">{r.reason}</p>}
            </>
          )}
        />
      )}
    </Riquadro>
  );
}

/** «Attiva · limite 5 · scade il 31/12/26»: cosa diceva la personalizzazione. */
function riassunto(v: Record<string, unknown> | null): string {
  if (!v) return "Come da piano";
  return [
    typeof v.accesa === "boolean" && (v.accesa ? "Accesa" : "Spenta"),
    typeof v.is_enabled === "boolean" && (v.is_enabled ? "Attiva" : "Disattiva"),
    typeof v.limit_value === "number" && `limite ${v.limit_value}`,
    typeof v.expires_at === "string" && `scade il ${format(new Date(v.expires_at), "dd/MM/yy", { locale: it })}`,
    typeof v.price_override === "number" && `prezzo ${v.price_override.toLocaleString("it-IT")} €`,
  ].filter(Boolean).join(" · ") || "—";
}
