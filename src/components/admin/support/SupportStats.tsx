import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { formatSupportHours, isSupportActive } from "./supportInbox";

interface SupportStatsProps {
  conversations: Array<{ status: string; unansweredByAdmin: boolean; resolvedAt: string | null; agingHours: number }>;
  messages: Array<{ company_id: string; sender_role: string; created_at: string }>;
  observedAt: number;
}

export function SupportStats({ conversations, messages, observedAt }: SupportStatsProps) {
  const active = conversations.filter((conversation) => isSupportActive(conversation.status));
  const waiting = active.filter((conversation) => conversation.unansweredByAdmin);
  const totalWaitingHours = waiting.reduce((total, conversation) => total + conversation.agingHours, 0);
  const oldest = waiting.reduce((hours, conversation) => Math.max(hours, conversation.agingHours), 0);
  const since = observedAt - 7 * 24 * 60 * 60 * 1000;
  const resolved = conversations.filter((conversation) => conversation.resolvedAt && Date.parse(conversation.resolvedAt) >= since);

  const previousByCompany = new Map<string, SupportStatsProps["messages"][number]>();
  let totalResponseHours = 0;
  let responseCount = 0;
  for (const message of [...messages].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))) {
    const previous = previousByCompany.get(message.company_id);
    if (previous && previous.sender_role !== "super_admin" && message.sender_role === "super_admin") {
      totalResponseHours += (Date.parse(message.created_at) - Date.parse(previous.created_at)) / 3_600_000;
      responseCount += 1;
    }
    previousByCompany.set(message.company_id, message);
  }

  const oltre = waiting.filter((conversation) => conversation.agingHours > 4).length;
  return (
    <NumeriPagina titolo="Statistiche" numeri={[
      { nome: "Attivi", valore: active.length },
      { nome: "Da rispondere", valore: waiting.length },
      { nome: "Oltre 4 ore", valore: oltre, tono: oltre > 0 ? "attenzione" : "neutro" },
      { nome: "Attesa media", valore: waiting.length ? formatSupportHours(totalWaitingHours / waiting.length) : "—" },
      { nome: "Attesa più lunga", valore: waiting.length ? formatSupportHours(oldest) : "—" },
      { nome: "Quota con risposta", valore: active.length ? Math.round((active.length - waiting.length) / active.length * 100) + "%" : "—" },
      { nome: "Tempo di risposta", valore: responseCount ? formatSupportHours(totalResponseHours / responseCount) : "—", spiega: "In media, tra il messaggio del cliente e la nostra risposta" },
      { nome: "Risolti in 7 giorni", valore: resolved.length },
    ]} />
  );
}
