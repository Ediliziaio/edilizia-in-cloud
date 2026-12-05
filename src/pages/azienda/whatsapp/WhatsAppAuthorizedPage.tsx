import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useWhatsAppAccess } from "@/hooks/useWhatsAppAccess";
import {
  WhatsAppComposer,
  type WhatsAppSenderChoice,
} from "@/components/whatsapp/WhatsAppComposer";
import {
  companyWaInvoke,
  useCompanyWhatsappLocale,
} from "@/hooks/useCompanyWhatsappLocale";
import { CompanyWhatsappEditor } from "@/components/whatsapp-locale/CompanyWhatsappEditor";
import { whatsappAttachmentError } from "@/lib/companyWhatsappMedia";
import { useWhatsAppNumbers } from "@/hooks/whatsapp/useWhatsAppNumbers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
type Message = {
  id: string;
  wa_number_id: string | null;
  direction: string;
  from_phone: string | null;
  to_phone: string | null;
  content_text: string | null;
  created_at: string;
  media_available?: boolean;
  media_storage_path?: string | null;
};
/** Finite channel entry: no CRM, other channels or administrative configuration. */
export default function WhatsAppAuthorizedPage() {
  const { user } = useAuth();
  const company = useEffectiveCompanyId();
  return <WhatsAppAuthorizedWorkspace key={`${user?.id}:${company}`} />;
}
function WhatsAppAuthorizedWorkspace() {
  const t = useT(), access = useWhatsAppAccess(), { user } = useAuth();
  const [phone, setPhone] = useState(""),
    [error, setError] = useState<string | null>(null);
  const [localText, setLocalText] = useState(""),
    [file, setFile] = useState<File | null>(null),
    [busy, setBusy] = useState(false),
    [selectedSession, setSelectedSession] = useState("");
  const intent = useRef<{ fingerprint: string; id: string } | null>(null),
    sending = useRef(false);
  useEffect(() => {
    setPhone("");
    setError(null);
    setLocalText("");
    setFile(null);
    intent.current = null;
  }, [user?.id, access.company]);
  const locale = useCompanyWhatsappLocale(
    access.company ?? undefined,
    access.sendRead,
  );
  const sessions = locale.data?.enabled && !locale.data.suspended
    ? locale.data.sessions.filter((s) => s.state === "connected")
    : [];
  const session = sessions.find((s) => s.id === selectedSession) ?? sessions[0];
  const localSend = async () => {
    if (
      !access.send || !session || sending.current || !phone ||
      (!localText.trim() && !file)
    ) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      if (file) {
        const message = whatsappAttachmentError(file);
        if (message) throw Error(message);
      }
      const fingerprint = JSON.stringify([
        access.key,
        session.id,
        phone,
        localText,
        file?.name,
        file?.size,
        file?.lastModified,
      ]);
      if (intent.current?.fingerprint !== fingerprint) {
        intent.current = { fingerprint, id: crypto.randomUUID() };
      }
      let encoded: string | undefined;
      if (file) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        let binary = "";
        for (let i = 0; i < bytes.length; i += 8192) {
          binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
        }
        encoded = btoa(binary);
      }
      const result = await companyWaInvoke<{ ok: boolean }>(
        file ? "send_media" : "send_text",
        access.company,
        {
          session_id: session.id,
          to: phone,
          text: localText,
          request_id: intent.current.id,
          media_base64: encoded,
          media_type: file?.type,
        },
      );
      if (result.ok !== true) {
        throw Error(t("Invio non confermato. Il testo è conservato."));
      }
      setLocalText("");
      setFile(null);
      intent.current = null;
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : t("Invio non confermato. Il testo è conservato."),
      );
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  const nativeNumbers = useWhatsAppNumbers();
  const senders = useQuery({
    queryKey: ["whatsapp-source-senders", access.company, access.key],
    enabled: !!access.company && access.sourceRead,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc(
        "authorization_whatsapp_senders",
        { _company: access.company },
      );
      if (error) throw error;
      return (data ?? []) as WhatsAppSenderChoice[];
    },
  });
  const messages = useQuery({
    queryKey: ["whatsapp-authorized-messages", access.company, access.key],
    enabled: !!access.company && access.read,
    queryFn: async () => {
      if (access.positiveRead) {
        const { data, error } = await (supabase as any).rpc(
          "authorization_whatsapp_messages",
          { _company: access.company },
        );
        if (error) throw error;
        return (data ?? []) as Message[];
      }
      const { data, error } = await supabase.from("whatsapp_messages").select(
        "id,wa_number_id,direction,from_phone,to_phone,content_text,created_at,media_storage_path",
      ).eq("company_id", access.company!).order("created_at", {
        ascending: false,
      }).limit(50);
      if (error) throw error;
      return (data ?? []) as Message[];
    },
  });
  const media = async (id: string) => {
    setError(null);
    try {
      const { data, error } = await supabase.functions.invoke(
        "whatsapp-media-access",
        { body: { company_id: access.company, message_id: id } },
      );
      if (error || !data?.url) {
        throw error ?? Error(t("Allegato non disponibile"));
      }
      window.open(data.url, "_blank", "noopener,noreferrer");
    } catch {
      setError(t("Allegato non disponibile"));
    }
  };
  const rows = access.read ? messages.data ?? [] : [];
  if (access.loading) return <p role="status">{t("Caricamento…")}</p>;
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">WhatsApp</h1>
      {(access.read || access.queueRead || access.configRead) && (
        <Button asChild variant="outline">
          <Link to="/azienda/whatsapp-locale">WhatsApp Locale</Link>
        </Button>
      )}
      {error && <p role="alert">{error}</p>}
      {access.read && (
        <section aria-label={t("Conversazioni")} className="space-y-3">
          {messages.isError && (
            <p role="alert">{t("Impossibile verificare i permessi")}</p>
          )}
          {rows.map((m) => (
            <article key={m.id} className="rounded border p-3">
              <button
                type="button"
                className="text-sm font-medium"
                disabled={!access.send}
                onClick={() =>
                  setPhone(
                    m.direction === "inbound"
                      ? m.from_phone ?? ""
                      : m.to_phone ?? "",
                  )}
              >
                {m.direction === "inbound" ? m.from_phone : m.to_phone}
              </button>
              <p className="whitespace-pre-wrap">{m.content_text}</p>
              <time className="text-xs">
                {new Date(m.created_at).toLocaleString()}
              </time>
              {(m.media_available || m.media_storage_path) && (
                <Button
                  variant="outline"
                  onClick={() => void media(m.id)}
                >
                  {t("Allegato")}
                </Button>
              )}
            </article>
          ))}
        </section>
      )}
      {access.sendRead && (
        <section className="space-y-3">
          <Input
            disabled={!access.send || busy}
            aria-label={t("Telefono")}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <fieldset disabled={!access.send}>
            <WhatsAppComposer
              phone={phone}
              senderChoices={senders.data?.length
                ? senders.data
                : nativeNumbers.data}
              draftKey={`wa:${user?.id}:${access.company}:${phone}`}
              onSend={async (args) => {
                if (!access.send) return false;
                const { data, error } = await supabase.functions.invoke(
                  "whatsapp-send",
                  {
                    body: {
                      company_id: access.company,
                      to: phone,
                      type: args.template ? "template" : "text",
                      text: args.content,
                      template: args.template,
                      wa_number_id: args.waNumberId,
                      idempotency_key: args.idempotencyKey,
                    },
                  },
                );
                if (error || data?.error) {
                  throw error ?? Error(String(data.error));
                }
                if (!data?.success && !data?.ok) {
                  throw Error(
                    t("Invio non confermato. Il testo è conservato."),
                  );
                }
                await messages.refetch();
                return true;
              }}
            />
          </fieldset>
          {session && (
            <fieldset disabled={!access.send || busy} className="space-y-3">
              <h2>WhatsApp Locale</h2>
              {sessions.length > 1 && (
                <select
                  aria-label={t("Numero mittente")}
                  value={session.id}
                  onChange={(e) => setSelectedSession(e.target.value)}
                >
                  {sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.phone ?? s.profile_name ?? t("Numero mittente")}
                    </option>
                  ))}
                </select>
              )}
              <CompanyWhatsappEditor
                label="WhatsApp Locale"
                text={localText}
                onTextChange={setLocalText}
                file={file}
                onFileChange={setFile}
                disabled={!access.send || !phone}
                busy={busy}
                onSend={() =>
                  void localSend()}
                sendLabel={t("Invia WhatsApp")}
              />
            </fieldset>
          )}
        </section>
      )}
    </div>
  );
}
