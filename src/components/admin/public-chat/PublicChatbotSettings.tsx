/** La chat che un'azienda mette sul suo sito: aspetto, limiti, codice da incollare e prova dal vivo. */
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { Avviso, Riquadro } from "@/components/admin/ai-shared/Pezzi";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { Copy, Eye, EyeOff, RefreshCw } from "lucide-react";
import { PublicChatWidget } from "@/components/public-chat/PublicChatWidget";
import { messaggioErrore } from "@/lib/messaggioErrore";

interface ChatbotSettings {
  company_id: string;
  enabled: boolean;
  welcome_message: string;
  primary_color: string;
  bot_name: string;
  vertical_key: string | null;
  ai_persona: string;
  collect_phone_required: boolean;
  collect_email_required: boolean;
  auto_handoff_after_messages: number;
  daily_session_limit: number;
  rate_limit_per_minute: number;
  public_widget_token: string;
}

interface SessionStats {
  total: number;
  qualified: number;
  abandoned: number;
  active: number;
}

export function PublicChatbotSettings() {
  const companyId = useEffectiveCompanyId();
  const queryClient = useQueryClient();
  const [showPreview, setShowPreview] = useState(false);

  const settingsQuery = useQuery({
    queryKey: ["public-chatbot-settings", companyId],
    enabled: !!companyId,
    queryFn: async (): Promise<ChatbotSettings | null> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("public_chatbot_settings")
        .select("*")
        .eq("company_id", companyId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const statsQuery = useQuery({
    queryKey: ["public-chatbot-stats", companyId],
    enabled: !!companyId,
    queryFn: async (): Promise<SessionStats> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data } = await (supabase as any)
        .from("public_chat_sessions")
        .select("status")
        .eq("company_id", companyId);
      const sessions = (data ?? []) as Array<{ status: string }>;
      return {
        total: sessions.length,
        qualified: sessions.filter((s) => s.status === "qualified").length,
        abandoned: sessions.filter((s) => s.status === "abandoned").length,
        active: sessions.filter((s) => s.status === "active").length,
      };
    },
  });

  const updateMutation = useMutation({
    mutationFn: async (patch: Partial<ChatbotSettings>) => {
      if (!companyId) throw new Error("company_id mancante");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any)
        .from("public_chatbot_settings")
        .upsert({ company_id: companyId, ...patch }, { onConflict: "company_id" });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Impostazioni salvate");
      queryClient.invalidateQueries({ queryKey: ["public-chatbot-settings", companyId] });
    },
    onError: (e) => {
      toast.error("Errore salvataggio", {
        description: messaggioErrore(e),
      });
    },
  });

  const regenerateTokenMutation = useMutation({
    mutationFn: async () => {
      if (!companyId) throw new Error("company_id mancante");
      const newToken = crypto.randomUUID();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any)
        .from("public_chatbot_settings")
        .upsert(
          { company_id: companyId, public_widget_token: newToken },
          { onConflict: "company_id" },
        );
      if (error) throw error;
      return newToken;
    },
    onSuccess: () => {
      toast.success("Codice rigenerato: aggiorna quello sul sito");
      queryClient.invalidateQueries({ queryKey: ["public-chatbot-settings", companyId] });
    },
  });

  const settings = settingsQuery.data;
  const stats = statsQuery.data;

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    toast.success(`${label} copiato`);
  };

  // embed.js sta sullo stesso dominio dell'app: ricava l'indirizzo dalla propria src.
  const appHost =
    typeof window !== "undefined"
      ? `${window.location.protocol}//${window.location.host}`
      : "https://app.ediliziaincloud.com";

  const embedSnippet = settings
    ? `<!-- Edilizia in Cloud — Public Chat Widget -->
<script
  src="${appHost}/embed.js"
  data-token="${settings.public_widget_token}"
  data-position="bottom-right"
  defer
></script>`
    : "";

  if (settingsQuery.isLoading) return <Skeleton className="h-64 w-full" />;

  const LIMITI = [
    { campo: "daily_session_limit", nome: "Conversazioni al giorno", base: 100 },
    { campo: "rate_limit_per_minute", nome: "Messaggi al minuto", base: 10 },
    { campo: "auto_handoff_after_messages", nome: "Passa a una persona dopo", base: 8 },
  ] as const;

  return (
    <>
      {!companyId && <Avviso>Queste impostazioni sono di una singola azienda: entra prima in quella giusta, altrimenti non si salva niente.</Avviso>}
      {settingsQuery.error && <Avviso critico>Non riesco a leggere le impostazioni: {messaggioErrore(settingsQuery.error)}</Avviso>}
      <NumeriPagina titolo="Conversazioni" inAttesa={statsQuery.isLoading} numeri={[
        { nome: "Totali", valore: stats?.total ?? 0 },
        { nome: "Contatti buoni", valore: stats?.qualified ?? 0, spiega: "Conversazioni con un contatto qualificato" },
        { nome: "In corso", valore: stats?.active ?? 0 },
        { nome: "Abbandonate", valore: stats?.abandoned ?? 0 },
      ]} />

      <div className="grid items-start gap-3 xl:grid-cols-2">
        <Riquadro titolo="Impostazioni" azioni={
          <div className="flex items-center gap-2">
            <Label htmlFor="enabled" className="text-xs font-normal">Chat attiva</Label>
            <Switch id="enabled" checked={settings?.enabled ?? false} onCheckedChange={(checked) => updateMutation.mutate({ enabled: checked })} />
          </div>
        }>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="bot_name" className="text-xs">Nome dell'assistente</Label>
              <Input id="bot_name" value={settings?.bot_name ?? ""} onChange={(e) => updateMutation.mutate({ bot_name: e.target.value })} placeholder="Assistente Edile" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="color" className="text-xs">Colore</Label>
              <div className="flex items-center gap-2">
                <Input id="color" type="color" value={settings?.primary_color ?? "#2563EB"} onChange={(e) => updateMutation.mutate({ primary_color: e.target.value })} className="h-9 w-14 shrink-0 cursor-pointer p-1" />
                <Input aria-label="Codice del colore" value={settings?.primary_color ?? "#2563EB"} onChange={(e) => updateMutation.mutate({ primary_color: e.target.value })} className="min-w-0 flex-1" />
              </div>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="welcome" className="text-xs">Messaggio di benvenuto</Label>
            <Textarea id="welcome" value={settings?.welcome_message ?? ""} onChange={(e) => updateMutation.mutate({ welcome_message: e.target.value })} placeholder="Ciao! Posso aiutarti..." rows={2} />
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <div className="flex items-center gap-2">
              <Switch id="chat-email" checked={settings?.collect_email_required ?? true} onCheckedChange={(c) => updateMutation.mutate({ collect_email_required: c })} />
              <Label htmlFor="chat-email" className="text-xs font-normal">Email obbligatoria</Label>
            </div>
            <div className="flex items-center gap-2">
              <Switch id="chat-telefono" checked={settings?.collect_phone_required ?? true} onCheckedChange={(c) => updateMutation.mutate({ collect_phone_required: c })} />
              <Label htmlFor="chat-telefono" className="text-xs font-normal">Telefono obbligatorio</Label>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {LIMITI.map(({ campo, nome, base }) => (
              <div key={campo} className="space-y-1.5">
                <Label htmlFor={campo} className="text-xs">{nome}</Label>
                <Input id={campo} type="number" value={settings?.[campo] ?? base} onChange={(e) => updateMutation.mutate({ [campo]: parseInt(e.target.value) || 0 })} />
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Il passaggio a una persona si conta in messaggi. Ogni modifica si salva da sola.</p>
        </Riquadro>

        <div className="min-w-0 space-y-3">
          <Riquadro titolo="Codice per il sito" nota="Va incollato poco prima di </body>, in ogni pagina dove vuoi la chat." azioni={
            <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => copyToClipboard(embedSnippet, "Codice")} disabled={!embedSnippet}>
              <Copy aria-hidden="true" className="mr-1.5 h-3.5 w-3.5" />Copia
            </Button>
          }>
            <pre className="whitespace-pre-wrap break-all rounded-md bg-muted/40 p-3 font-mono text-xs">{embedSnippet || "Non ancora disponibile."}</pre>
            <div className="space-y-1.5">
              <Label htmlFor="chat-codice" className="text-xs">Codice della chat</Label>
              <div className="flex gap-2">
                <Input id="chat-codice" value={settings?.public_widget_token ?? ""} readOnly className="min-w-0 text-xs" />
                <Button size="icon" variant="outline" className="shrink-0" aria-label="Copia il codice della chat" onClick={() => copyToClipboard(settings?.public_widget_token ?? "", "Codice")} disabled={!settings}><Copy className="h-3.5 w-3.5" /></Button>
                <Button size="icon" variant="outline" className="shrink-0" aria-label="Rigenera il codice della chat" onClick={() => regenerateTokenMutation.mutate()} disabled={regenerateTokenMutation.isPending}><RefreshCw className="h-3.5 w-3.5" /></Button>
              </div>
              <p className="text-xs text-orange-700">Se lo rigeneri, la chat sul sito si ferma finché non incolli il codice nuovo.</p>
            </div>
          </Riquadro>

          <Riquadro titolo="Prova dal vivo"
            nota={!settings?.enabled ? "Prima attiva la chat." : !settings.public_widget_token ? "Manca il codice della chat." : showPreview ? "È in basso a destra: toccala per aprirla." : "Compare in basso a destra, come sul sito."}
            azioni={
              <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => setShowPreview(!showPreview)} disabled={!settings?.enabled || !settings?.public_widget_token}>
                {showPreview ? <EyeOff aria-hidden="true" className="mr-1.5 h-3.5 w-3.5" /> : <Eye aria-hidden="true" className="mr-1.5 h-3.5 w-3.5" />}{showPreview ? "Nascondi" : "Mostra"}
              </Button>
            } />
          {showPreview && settings?.enabled && settings.public_widget_token && <PublicChatWidget widgetToken={settings.public_widget_token} />}
        </div>
      </div>
    </>
  );
}
