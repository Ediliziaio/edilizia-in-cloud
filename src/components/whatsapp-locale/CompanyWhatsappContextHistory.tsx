import { useInfiniteQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  companyWaInvoke,
  type CompanyWaMessage,
} from "@/hooks/useCompanyWhatsappLocale";
import { Button } from "@/components/ui/button";
import type { CompanyWhatsappContext } from "./CompanyWhatsappAction";
type Cursor = { before: string; before_id: string };
type HistoryPage = { messages: CompanyWaMessage[]; next_cursor: Cursor | null };
const labels: Record<string, string> = {
  sending: "Invio in corso",
  sent: "Accettato dal provider",
  received: "Ricevuto",
  delivered: "Consegnato",
  read: "Letto",
  unknown: "Esito da verificare",
  failed: "Non inviato",
};
export function CompanyWhatsappContextHistory(
  { companyId, context, open }: {
    companyId: string;
    context: CompanyWhatsappContext;
    open: boolean;
  },
) {
  const q = useInfiniteQuery({
    queryKey: [
      "company-openwa-context-history",
      companyId,
      context.type,
      context.id,
    ],
    enabled: open,
    initialPageParam: null as Cursor | null,
    queryFn: ({ pageParam }) =>
      companyWaInvoke<HistoryPage>("context_messages", companyId, {
        context,
        ...pageParam,
        limit: 30,
      }),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    refetchInterval: open ? 10000 : false,
    refetchIntervalInBackground: false,
    retry: false,
  });
  const messages = [
    ...new Map(
      q.data?.pages.flatMap((page) => page.messages).map(
        (message) => [message.id, message],
      ) ?? [],
    ).values(),
  ];
  return (
    <section
      className="space-y-2 border-t pt-3"
      aria-label="Storico WhatsApp di questa scheda"
    >
      <h3 className="text-sm font-medium">Messaggi di questa scheda</h3>
      {q.isError && (
        <div role="alert" className="text-sm">
          <p>Storico non disponibile o permesso insufficiente.</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void q.refetch()}
          >
            Riprova lo storico
          </Button>
        </div>
      )}
      {q.isLoading && (
        <p role="status" className="text-xs text-muted-foreground">
          Caricamento dello storico…
        </p>
      )}
      {q.hasNextPage && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={q.isFetchingNextPage}
          onClick={() => void q.fetchNextPage()}
        >
          Carica messaggi precedenti della scheda
        </Button>
      )}
      <div className="max-h-52 space-y-2 overflow-auto">
        {messages.slice().reverse().map((message) => (
          <article
            key={message.id}
            className={`max-w-[95%] rounded border p-2 text-sm ${
              message.direction === "outbound" ? "ml-auto bg-primary/10" : ""
            }`}
          >
            <p className="whitespace-pre-wrap break-words">{message.body}</p>
            {message.media_path && (
              <Button
                type="button"
                variant="link"
                size="sm"
                onClick={async () => {
                  try {
                    const r = await companyWaInvoke<{ url: string }>(
                      "media",
                      companyId,
                      { message_id: message.id, context },
                    );
                    window.open(r.url, "_blank", "noopener,noreferrer");
                  } catch (e) {
                    toast.error((e as Error).message);
                  }
                }}
              >
                Apri allegato della scheda
              </Button>
            )}
            <p className="text-xs text-muted-foreground">
              {new Date(message.created_at).toLocaleString("it-IT")} ·{" "}
              {labels[message.status] ?? "Stato da verificare"}
            </p>
          </article>
        ))}
      </div>
      {!q.isLoading && !q.isError && !messages.length && (
        <p className="text-xs text-muted-foreground">
          Nessun messaggio WhatsApp QR Code associato a questa scheda.
        </p>
      )}
    </section>
  );
}
