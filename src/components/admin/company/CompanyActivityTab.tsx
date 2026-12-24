import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { escapeCsvCell } from "@/lib/csvExport";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Activity, Download } from "lucide-react";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { AvvisoScheda } from "./AvvisoScheda";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Riquadro, SchedaInAttesa, TabellaScheda } from "./Riquadro";
import { nomeCampo } from "./etichette";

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
}

const PAGE_SIZE = 20;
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
  const [limit, setLimit] = useState(PAGE_SIZE);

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
              : nomeCampo(entry.field_name),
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
        const det = e.details as Record<string, any> | null;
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
  const visible = filtered.slice(0, limit);

  const typeLabels: Record<EventType, string> = {
    all: "Tutti",
    audit: "Audit",
    subscription: "Abbonamento",
    order: "Ordini",
    ticket: "Ticket",
    notification: "Notifiche",
    communication: "Comunicazioni",
  };

  // Conta per tipo (KPI strip)
  const counts = useMemo(() => {
    const acc: Record<EventType, number> = {
      all: events.length,
      audit: 0,
      subscription: 0,
      order: 0,
      ticket: 0,
      notification: 0,
      communication: 0,
    };
    events.forEach((e) => {
      acc[e.type] = (acc[e.type] ?? 0) + 1;
    });
    return acc;
  }, [events]);

  // Export CSV degli eventi filtrati
  const handleExportCsv = () => {
    if (filtered.length === 0) return;
    const escape = (v: string) => escapeCsvCell(v, ",");
    const headers = ["Data", "Tipo", "Azione", "Dettaglio"];
    const rows = filtered.map((e) =>
      [
        escape(format(new Date(e.date), "yyyy-MM-dd HH:mm")),
        escape(typeLabels[e.type]),
        escape(e.action),
        escape(e.details),
      ].join(","),
    );
    const csv = [headers.join(","), ...rows].join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `attivita-${companyId.slice(0, 8)}-${format(new Date(), "yyyy-MM-dd")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Esportati ${filtered.length} eventi`);
  };

  const riprova = <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => void refetch()}>Riprova</Button>;
  const scegli = (tipo: EventType) => { setFilter(tipo); setLimit(PAGE_SIZE); };
  const quando = (e: TimelineEvent) => format(new Date(e.date), "dd/MM/yy HH:mm", { locale: it });

  return (
    <div className="space-y-3">
      {isError && <AvvisoScheda tono="errore" azione={riprova}>Impossibile caricare il registro.</AvvisoScheda>}
      {!!feed?.failedSources.length && (
        <AvvisoScheda tono="errore" azione={riprova}>Registro parziale: fonti non disponibili ({feed.failedSources.join(", ")}).</AvvisoScheda>
      )}
      {!isError && (
        <NumeriPagina titolo="Eventi" icona={Activity} inAttesa={isLoading} numeri={(Object.keys(typeLabels) as EventType[]).map((tipo) => ({
          nome: typeLabels[tipo], valore: counts[tipo] ?? 0, attivo: filter === tipo, onClick: () => scegli(tipo),
        }))} />
      )}
      <Riquadro titolo="Attività Recente" nota={filtered.length || undefined} destra={<>
        <Select value={filter} onValueChange={(v) => scegli(v as EventType)}>
          <SelectTrigger aria-label="Tipo di evento" className="h-8 w-40 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>{Object.entries(typeLabels).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
        </Select>
        <Button variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "max-sm:hidden")} onClick={handleExportCsv} disabled={filtered.length === 0}><Download />CSV</Button>
      </>}>
        {isLoading ? <SchedaInAttesa /> : isError ? (
          <p className="p-3 text-sm text-muted-foreground">Registro non disponibile: riprova il caricamento.</p>
        ) : visible.length === 0 ? (
          <p className="p-3 text-sm text-muted-foreground">Nessuna attività registrata</p>
        ) : (
          <TabellaScheda
            nome="Attività recente"
            righe={visible}
            chiave={(e) => e.id}
            colonne={[
              { nome: "Data", cella: quando, classe: "text-muted-foreground tabular-nums" },
              { nome: "Tipo", cella: (e) => typeLabels[e.type] },
              { nome: "Azione", cella: (e) => e.action, title: (e) => e.action, classe: "max-w-[16rem] truncate font-medium" },
              { nome: "Dettaglio", cella: (e) => e.details, title: (e) => e.details, classe: "max-w-[18rem] truncate xl:max-w-[44rem]" },
            ]}
            telefono={(e) => (
              <>
                <p className="font-medium">{e.action}{typeLabels[e.type] !== e.action && ` · ${typeLabels[e.type]}`}</p>
                <p className="text-xs text-muted-foreground">{quando(e)}{e.details !== e.action && ` · ${e.details}`}</p>
              </>
            )}
          />
        )}
        {visible.length < filtered.length && (
          <div className="border-t p-2 text-center">
            <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => setLimit((l) => l + PAGE_SIZE)}>Mostra altri ({filtered.length - visible.length} rimanenti)</Button>
          </div>
        )}
      </Riquadro>
    </div>
  );
}
