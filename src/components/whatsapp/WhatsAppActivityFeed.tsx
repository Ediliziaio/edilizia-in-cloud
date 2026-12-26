import { useWhatsAppAccess } from "@/hooks/useWhatsAppAccess";
import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Button } from "@/components/ui/button";
import {
  MessageSquare,
  FileText,
  Camera,
  Clock,
  AlertTriangle,
  HelpCircle,
  CheckCircle2,
  Loader2,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

const intentIcons: Record<string, LucideIcon> = {
  rapportino: FileText,
  ddt: FileText,
  scontrino: FileText,
  foto_cantiere: Camera,
  presenze: Clock,
  segnalazione: AlertTriangle,
  attivita_ufficio: CheckCircle2,
  domanda: HelpCircle,
  unknown: MessageSquare,
};

const intentLabels: Record<string, string> = {
  rapportino: "Rapportino",
  ddt: "Bolla",
  scontrino: "Scontrino",
  foto_cantiere: "Foto",
  presenze: "Presenze",
  segnalazione: "Segnalazione",
  attivita_ufficio: "Attività ufficio",
  domanda: "Domanda",
  conferma: "Conferma",
  annulla: "Annulla",
  unknown: "Messaggio",
};

const statuses: Record<string, { icon: LucideIcon; label: string; className: string }> = {
  received: { icon: Clock, label: "In attesa", className: "text-orange-600" },
  processing: { icon: Loader2, label: "In elaborazione", className: "text-orange-600 animate-spin" },
  processed: { icon: CheckCircle2, label: "Elaborato", className: "text-green-600" },
  failed: { icon: XCircle, label: "Da verificare", className: "text-red-600" },
  failed_max_retries: { icon: XCircle, label: "Elaborazione interrotta", className: "text-red-600" },
  requires_confirmation: { icon: Clock, label: "Attende conferma", className: "text-orange-600" },
};
const unknownStatus = { icon: HelpCircle, label: "Stato da verificare", className: "text-muted-foreground" };

interface WhatsAppActivityFeedProps {
  cantiereId: string;
}

export function WhatsAppActivityFeed({ cantiereId }: WhatsAppActivityFeedProps) {
  const t = useT();
  const access = useWhatsAppAccess();
  const { effectiveCompany } = useAuth();
  const companyId = (effectiveCompany as any)?.id;
  const queryClient = useQueryClient();

  const { data: storedMessages = [], isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ["wa-activity-feed", cantiereId, companyId, access.key],
    queryFn: async () => {
      if (!companyId || !cantiereId) return [];
      const { data, error } = await supabase
        .from("whatsapp_messages")
        .select(`
          id, wa_message_id, direction, from_phone, message_type,
          content_text, ai_intent, ai_confidence, processing_status,
          linked_record_type, linked_record_id, created_at,
          operaio_id, employees!whatsapp_messages_operaio_id_fkey(first_name, last_name)
        `)
        .eq("company_id", companyId)
        .eq("cantiere_id", cantiereId)
        .eq("direction", "inbound")
        .order("created_at", { ascending: false })
        .limit(10);
      if (error) throw error;
      return data || [];
    },
    enabled: access.overlayRead && !!companyId && !!cantiereId,
    // Recovery if a Realtime event is missed; never re-executes the message.
    refetchInterval: (query) => query.state.data?.some(
      (message) => message.processing_status === "received" || message.processing_status === "processing",
    ) ? 15_000 : false,
  });

  const messages = access.overlayRead ? storedMessages : [];

  // Realtime subscription
  useEffect(() => {
    if (!companyId || !cantiereId) return;
    const channel = supabase
      .channel(`wa-feed-${cantiereId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "whatsapp_messages",
          filter: `cantiere_id=eq.${cantiereId}`,
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ["wa-activity-feed", cantiereId, companyId, access.key] });
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [companyId, cantiereId, queryClient]);

  const pendingCount = messages.filter(
    (m: any) => m.processing_status === "received" || m.processing_status === "processing"
  ).length;

  if (isLoading) {
    return <div role="status" className="text-sm text-muted-foreground p-3">{t("Caricamento attività WhatsApp…")}</div>;
  }

  if (isError) {
    return <Card><CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
      <p role="alert" className="text-sm">{t("Attività WhatsApp non disponibili. I messaggi non vengono reinviati.")}</p>
      <Button variant="outline" size="sm" disabled={isFetching} onClick={() => void refetch()}>{t("Ricarica attività")}</Button>
    </CardContent></Card>;
  }

  if (messages.length === 0) {
    return null;
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-base flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-emerald-600" />
            {t("Attività WhatsApp")}
          </CardTitle>
          {pendingCount > 0 && (
            <Badge variant="secondary" className="text-xs">{t("{pendingCount} in elaborazione", { pendingCount: String(pendingCount ?? "") })}</Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="pt-0">
        <ScrollArea className="h-[300px]">
          <div className="space-y-3">
            {messages.map((msg: any) => {
              const IntentIcon = intentIcons[msg.ai_intent || "unknown"] || MessageSquare;
              const status = statuses[msg.processing_status] ?? unknownStatus;
              const StatusIcon = status.icon;
              const employee = msg.employees;
              const name = employee
                ? `${employee.first_name} ${employee.last_name}`
                : msg.from_phone;

              return (
                <div key={msg.id} className="flex items-start gap-3 py-2 border-b last:border-0">
                  <div className="h-8 w-8 rounded-full bg-muted flex items-center justify-center flex-shrink-0">
                    <IntentIcon className="h-4 w-4 text-muted-foreground" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium truncate">{name}</span>
                      <Badge variant="outline" className="text-[10px]">
                        {t(intentLabels[msg.ai_intent || "unknown"])}
                      </Badge>
                      <span role="img" aria-label={t(status.label)} title={t(status.label)}>
                        <StatusIcon aria-hidden="true" className={`h-3 w-3 flex-shrink-0 ${status.className}`} />
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground truncate mt-0.5">
                      {msg.content_text || `[${msg.message_type}]`}
                    </p>
                    <p className="text-[10px] text-muted-foreground mt-0.5">
                      {formatDistanceToNow(new Date(msg.created_at), { addSuffix: true, locale: dateFnsCampo() })}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </ScrollArea>
      </CardContent>
    </Card>
  );
}
