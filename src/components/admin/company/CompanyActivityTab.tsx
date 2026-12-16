import { CompanyLedger } from "./CompanyLedger";
import { stamp } from "./companyLedgerTime";
import { LedgerDetail } from "./LedgerDetail";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { escapeCsvCell } from "@/lib/csvExport";
import { Button } from "@/components/ui/button";
import { format } from "date-fns";
import { toast } from "sonner";
import { statusLabels } from "./CompanyDeliveryHistory";

interface CompanyActivityTabProps {
  companyId: string;
}

type EventType =
  | "all"
  | "audit"
  | "subscription"
  | "order"
  | "ticket"
  | "notification"
  | "communication";

interface TimelineEvent {
  id: string;
  type: EventType;
  action: string;
  details: string;
  date: string;
  status?: string;
}

const ACTION_LABELS: Record<string, string> = {
  impersonation_start: "Accesso amministrativo all’azienda",
  impersonation_end: "Fine accesso amministrativo",
  plan_changed: "Cambio piano",
  tier_changed: "Livello white label modificato",
  update_company: "Dati azienda modificati",
  create_company: "Azienda creata",
  update_status: "Stato azienda modificato",
};

export function CompanyActivityTab({ companyId }: CompanyActivityTabProps) {
  const [filter, setFilter] = useState<EventType>("all");
  const [detail, setDetail] = useState<string | null>(null);

  const {
    data: feed,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["company-activity-feed", companyId],
    queryFn: async () => {
      // allSettled: una singola fonte che fallisce (es. errore di rete) non
      // deve azzerare l'intera timeline — mostriamo le fonti riuscite.
      const settled = await Promise.allSettled([
        supabase
          .from("admin_audit_log")
          .select("id, action, details, created_at, target_type")
          .eq("target_id", companyId)
          .order("created_at", { ascending: false })
          .limit(50),
        supabase
          .from("subscription_logs")
          .select("id, event_type, notes, created_at, old_status, new_status")
          .eq("company_id", companyId)
          .order("created_at", { ascending: false })
          .limit(50),
        supabase
          .from("orders")
          .select("id, description, order_code, created_at, total_amount")
          .eq("company_id", companyId)
          .order("created_at", { ascending: false })
          .limit(50),
        supabase
          .from("tickets")
          .select("id, subject, status, created_at")
          .eq("company_id", companyId)
          .order("created_at", { ascending: false })
          .limit(50),
        supabase
          .from("lifecycle_notifications")
          .select("id, notification_type, message, created_at")
          .eq("company_id", companyId)
          .order("created_at", { ascending: false })
          .limit(50),
        supabase
          .from("company_flag_audit_log")
          .select("id,field_name,created_at")
          .eq("company_id", companyId)
          .order("created_at", { ascending: false })
          .limit(50),
        supabase
          .from("whitelabel_audit_log")
          .select("id,action,created_at")
          .eq("company_id", companyId)
          .order("created_at", { ascending: false })
          .limit(50),
        supabase
          .from("email_delivery_log")
          .select("id,subject,status,sent_at")
          .eq("company_id", companyId)
          .order("sent_at", { ascending: false })
          .limit(50),
        supabase
          .from("superadmin_comunicazioni" as never)
          .select("id,oggetto,tipo,created_at")
          .eq("company_id", companyId)
          .order("created_at", { ascending: false })
          .limit(50),
      ]);
      const failedSources = settled
        .map((entry, index) =>
          entry.status === "rejected" ||
          (entry.status === "fulfilled" && entry.value.error)
            ? [
                "Operazioni amministrative",
                "Abbonamento",
                "Ordini",
                "Ticket",
                "Notifiche",
                "Modifiche configurazione",
                "White label",
                "Invii email",
                "Contatti manuali",
              ][index]
            : null,
        )
        .filter(Boolean);
      if (failedSources.length === settled.length)
        throw new Error("Nessuna fonte del registro disponibile");
      const pick = <T,>(i: number): { data: T[] | null } =>
        settled[i].status === "fulfilled"
          ? (settled[i] as PromiseFulfilledResult<{ data: T[] | null }>).value
          : { data: null };
      const auditRes = pick<{
        id: string;
        action: string;
        details: unknown;
        created_at: string;
      }>(0);
      const subLogsRes = pick<{
        id: string;
        event_type: string;
        notes: string | null;
        created_at: string;
        old_status: string;
        new_status: string;
      }>(1);
      const ordersRes = pick<{
        id: string;
        description: string | null;
        order_code: string | null;
        created_at: string;
      }>(2);
      const ticketsRes = pick<{
        id: string;
        subject: string;
        created_at: string;
      }>(3);
      const notifRes = pick<{
        id: string;
        notification_type: string;
        message: string | null;
        created_at: string;
      }>(4);

      const timeline: TimelineEvent[] = [];
      for (const entry of pick<{
        id: string;
        field_name: string;
        created_at: string;
      }>(5).data ?? [])
        timeline.push({
          id: `config-${entry.id}`,
          type: "audit",
          action: "Configurazione modificata",
          details:
            entry.field_name === "feature_overrides"
              ? "Disponibilità o limiti di una funzionalità"
              : entry.field_name,
          date: entry.created_at,
        });
      for (const entry of pick<{
        id: string;
        action: string;
        created_at: string;
      }>(6).data ?? [])
        timeline.push({
          id: `brand-${entry.id}`,
          type: "audit",
          action: ACTION_LABELS[entry.action] ?? "White label modificato",
          details: "Marchio e dominio",
          date: entry.created_at,
        });
      for (const entry of pick<{
        id: string;
        subject: string;
        status: string;
        sent_at: string;
      }>(7).data ?? [])
        if (entry.sent_at)
          timeline.push({
            id: `email-${entry.id}`,
            type: "communication",
            action: "Invio email della piattaforma",
            details: entry.subject || "Senza oggetto",
            date: entry.sent_at,
            status: statusLabels[entry.status] ?? entry.status,
          });
      for (const entry of pick<{
        id: string;
        oggetto: string;
        tipo: string;
        created_at: string;
      }>(8).data ?? [])
        timeline.push({
          id: `contact-${entry.id}`,
          type: "communication",
          action: "Contatto annotato",
          details: entry.oggetto || entry.tipo,
          date: entry.created_at,
        });

      (auditRes.data || []).forEach((e) => {
        const det = e.details as Record<string, unknown> | null;
        timeline.push({
          id: `audit-${e.id}`,
          type: "audit",
          action: ACTION_LABELS[e.action] ?? e.action,
          details: det?.company_name
            ? `${ACTION_LABELS[e.action] ?? e.action} — ${det.company_name}`
            : (ACTION_LABELS[e.action] ?? e.action),
          date: e.created_at,
        });
      });

      (subLogsRes.data || []).forEach((e) => {
        timeline.push({
          id: `sub-${e.id}`,
          type: "subscription",
          action: ACTION_LABELS[e.event_type] ?? e.event_type,
          details: e.notes || `${e.old_status} → ${e.new_status}`,
          date: e.created_at,
          status: e.new_status,
        });
      });

      (ordersRes.data || []).forEach((e) => {
        timeline.push({
          id: `order-${e.id}`,
          type: "order",
          action: "Ordine creato",
          details: `${e.order_code || ""} ${e.description || ""}`.trim(),
          date: e.created_at,
        });
      });

      (ticketsRes.data || []).forEach((e) => {
        timeline.push({
          id: `ticket-${e.id}`,
          type: "ticket",
          action: "Ticket",
          details: e.subject,
          date: e.created_at,
        });
      });

      (notifRes.data || []).forEach((e) => {
        timeline.push({
          id: `notif-${e.id}`,
          type: "notification",
          action: e.notification_type,
          details: e.message || e.notification_type,
          date: e.created_at,
        });
      });

      return {
        failedSources,
        events: timeline.sort(
          (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
        ),
      };
    },
    enabled: !!companyId,
    staleTime: 2 * 60 * 1000,
  });

  const events = feed?.events ?? [];
  const filtered =
    filter === "all" ? events : events.filter((e) => e.type === filter);

  const typeLabels: Record<EventType, string> = {
    all: "Tutti",
    audit: "Audit",
    subscription: "Abbonamento",
    order: "Ordini",
    ticket: "Ticket",
    notification: "Notifiche",
    communication: "Comunicazioni",
  };

  const sources: Record<string, string> = {
    config: "Configurazione",
    brand: "Marchio",
    audit: "Amministrazione",
    sub: "Piano",
    order: "Ordini",
    ticket: "Assistenza",
    notif: "Notifiche",
    email: "Email",
    contact: "Registro contatti",
  };
  const columns = [
    "Azione",
    "Tipo",
    "Origine",
    "Dettaglio",
    "Stato",
    "Data e ora",
  ];
  const records = filtered.map((e) => ({
    id: e.id,
    date: e.date,
    open: () => setDetail(e.id),
    values: [
      e.action,
      typeLabels[e.type],
      sources[e.id.split("-")[0]] || "—",
      e.details === e.action ? "—" : e.details || "—",
      e.status || "—",
      stamp(e.date),
    ],
  }));
  const handleExportCsv = (ids: string[]) => {
    const lookup = new Map(records.map((r) => [r.id, r.values]));
    const csv = [columns, ...ids.map((id) => lookup.get(id)!)]
      .map((row) => row.map((v) => escapeCsvCell(v, ",")).join(","))
      .join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `attivita-${companyId.slice(0, 8)}-${format(new Date(), "yyyy-MM-dd")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Esportati ${ids.length} eventi`);
  };

  return (
    <div className="space-y-4">
      {isError && (
        <p role="alert">
          Impossibile caricare il registro.{" "}
          <Button variant="link" onClick={() => void refetch()}>
            Riprova
          </Button>
        </p>
      )}
      {!!feed?.failedSources.length && (
        <p role="alert" className="text-sm text-amber-700">
          Registro parziale: fonti non disponibili (
          {feed.failedSources.join(", ")}).{" "}
          <Button variant="link" onClick={() => void refetch()}>
            Riprova
          </Button>
        </p>
      )}
      {!isError && (
        <>
          <div className="flex flex-wrap gap-1">
            {(Object.keys(typeLabels) as EventType[]).map((t) => (
              <Button
                key={t}
                size="sm"
                variant={filter === t ? "default" : "outline"}
                aria-pressed={filter === t}
                onClick={() => setFilter(t)}
              >
                {typeLabels[t]}{" "}
                {events.filter((e) => t === "all" || e.type === t).length}
              </Button>
            ))}
          </div>
          <CompanyLedger
            key={filter}
            title="Attività recenti"
            hint="Fino a 50 eventi per fonte. Il CSV comprende tutte le righe filtrate."
            columns={columns}
            rows={records}
            loading={isLoading}
            error=""
            filters={[2]}
            action={(ids) => (
              <Button
                size="sm"
                variant="outline"
                disabled={!ids.length}
                onClick={() => handleExportCsv(ids)}
              >
                Esporta CSV
              </Button>
            )}
          />
          <LedgerDetail
            columns={columns}
            values={records.find((r) => r.id === detail)?.values}
            onClose={() => setDetail(null)}
          />
        </>
      )}
    </div>
  );
}
