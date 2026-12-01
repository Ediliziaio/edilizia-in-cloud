import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  companyWaInvoke,
  type CompanyWaMessage,
  useCompanyWhatsappLocale,
} from "@/hooks/useCompanyWhatsappLocale";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
export default function CompanyWhatsappLocaleInbox(
  { companyId }: { companyId: string },
) {
  const state = useCompanyWhatsappLocale(companyId);
  const q = useQuery({
    queryKey: ["company-openwa-inbox", companyId],
    queryFn: () =>
      companyWaInvoke<{ messages: CompanyWaMessage[] }>("inbox", companyId),
    refetchInterval: 10000,
    retry: false,
  });
  const [chat, setChat] = useState(""),
    [text, setText] = useState(""),
    [busy, setBusy] = useState(false),
    [file, setFile] = useState<File | null>(null);
  const requestId = useRef<string | null>(null);
  const messages = q.data?.messages ?? [];
  const chats = [
    ...new Set(messages.map((m) => `${m.session_id}|${m.chat_id}`)),
  ];
  const selected = messages.filter((m) =>
    `${m.session_id}|${m.chat_id}` === chat
  );
  const sessionId = selected[0]?.session_id;
  const connected = state.data?.enabled &&
    state.data.sessions.some((s) =>
      s.id === sessionId && s.state === "connected"
    );
  const canReply = connected && /^\d+@c\.us$/.test(selected[0]?.chat_id ?? "");
  const send = async () => {
    requestId.current ??= crypto.randomUUID();
    setBusy(true);
    try {
      let media_base64: string | undefined;
      if (file) {
        if (file.size > 8_000_000) {
          throw new Error("Allegato troppo grande: massimo 8 MB.");
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        let binary = "";
        for (let i = 0; i < bytes.length; i += 8192) {
          binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
        }
        media_base64 = btoa(binary);
      }
      await companyWaInvoke(file ? "send_media" : "send_text", companyId, {
        session_id: sessionId,
        to: selected[0]?.chat_id,
        text,
        request_id: requestId.current,
        media_base64,
        media_type: file?.type,
      });
      setText("");
      setFile(null);
      requestId.current = null;
      await q.refetch();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="space-y-3" aria-label="Conversazioni WhatsApp Locale">
      <h2 className="text-lg font-semibold">WhatsApp Locale aziendale</h2>
      {q.isError && (
        <p role="alert">
          Conversazioni non disponibili o permessi insufficienti.
        </p>
      )}
      <div className="grid gap-3 md:grid-cols-[240px_1fr]">
        <div className="max-h-[60vh] overflow-auto space-y-2">
          {chats.map((c) => (
            <Button
              key={c}
              variant={chat === c ? "default" : "outline"}
              className="w-full justify-start"
              onClick={() => {
                setChat(c);
                setText("");
                setFile(null);
                requestId.current = null;
              }}
            >
              {c.split("|")[1]}
            </Button>
          ))}
          {!chats.length && !q.isLoading && <p>Nessun messaggio.</p>}
        </div>
        <div className="space-y-3">
          <div className="max-h-[50vh] overflow-auto space-y-2">
            {selected.slice().reverse().map((m) => (
              <div
                key={m.id}
                className={`max-w-[90%] rounded-lg border p-3 ${
                  m.direction === "outbound" ? "ml-auto bg-primary/10" : ""
                }`}
              >
                <p className="whitespace-pre-wrap break-words">{m.body}</p>
                {m.media_path && (
                  <Button
                    variant="link"
                    onClick={async () => {
                      try {
                        const r = await companyWaInvoke<{ url: string }>(
                          "media",
                          companyId,
                          { message_id: m.id },
                        );
                        window.open(r.url, "_blank", "noopener,noreferrer");
                      } catch (e) {
                        toast.error((e as Error).message);
                      }
                    }}
                  >
                    Apri allegato
                  </Button>
                )}
                <p className="text-xs text-muted-foreground">
                  {new Date(m.created_at).toLocaleString("it-IT")} · {m.status}
                </p>
              </div>
            ))}
          </div>
          {chat && (
            <>
              <Textarea
                aria-label="Risposta WhatsApp Locale"
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  requestId.current = null;
                }}
                maxLength={4096}
              />
              <label className="block text-sm">
                Allega una foto o un PDF (massimo 8 MB)<input
                  key={`${chat}:${file?.name ?? "empty"}`}
                  className="block w-full text-sm"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={(e) => {
                    setFile(e.target.files?.[0] ?? null);
                    requestId.current = null;
                  }}
                />
              </label>
              <Button
                disabled={busy || !canReply || (!text.trim() && !file)}
                onClick={() => void send()}
              >
                Invia con questo numero WhatsApp Locale
              </Button>
              {!canReply && (
                <p className="text-sm text-muted-foreground">
                  Ricollega il numero o verifica l’identità del mittente per
                  rispondere.
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
