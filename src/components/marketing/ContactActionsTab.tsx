import { usePermissions } from "@/hooks/usePermissions";
import type { Campo } from "@/lib/custom-fields/anagrafica";
import { forwardRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Mail, MessageSquare, Smartphone, Phone, ArrowRight, Bot, Loader2, UserCheck } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ConvertToCustomerDialog } from "./ConvertToCustomerDialog";
import { useSoftphoneOptional } from "@/components/telephony/SoftphoneProvider";
import { ContactCallHistory } from "@/components/telephony/ContactCallHistory";
import { QuickContactSendDialog, type QuickSendChannel } from "@/components/contacts/QuickContactSendDialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface ContactActionsTabProps {
  contact: any;
  campi: Campo[]; valori: Record<string,string>; pronti: boolean;
  companyId: string;
}

export const ContactActionsTab = forwardRef<HTMLDivElement, ContactActionsTabProps>(function ContactActionsTab({ contact, companyId, campi, valori, pronti }, ref) {
  const t = useT();
  const p = usePermissions();
  const puoConvertire = p.isAdmin && !p.solaLettura && !p.isLoading && !p.loadError;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [showAICallDialog, setShowAICallDialog] = useState(false);
  const [selectedAgentId, setSelectedAgentId] = useState("");
  const [callingAI, setCallingAI] = useState(false);
  const [convertOpen, setConvertOpen] = useState(false);

  // Agenti vocali dal nuovo modello ai_agents_v2 (prima leggeva il legacy ai_agents,
  // ormai vuoto → nessun agente selezionabile).
  const { data: aiAgents = [] } = useQuery({
    queryKey: ["ai-agents-for-call", companyId],
    queryFn: async () => {
      const { data } = await supabase
        .from("ai_agents_v2" as never)
        .select("id, nome, tipo, stato")
        .eq("company_id", companyId)
        .in("tipo", ["vocale", "campagna"])
        .eq("stato", "attivo")
        .order("nome");
      return ((data || []) as { id: string; nome: string }[]).map((a) => ({ id: a.id, name: a.nome }));
    },
    enabled: !!companyId,
  });

  // Popup invio rapido (SMS/WhatsApp/Email + AI) — sostituisce la navigazione a /messaggi.
  const [quickSend, setQuickSend] = useState<{ open: boolean; channel: QuickSendChannel }>({ open: false, channel: "whatsapp" });
  const handleSendMessage = (channel: QuickSendChannel) => {
    if ((channel === "whatsapp" || channel === "sms") && !contact.phone) { toast.error(t("Numero di telefono mancante")); return; }
    if (channel === "email" && !contact.email) { toast.error(t("Email mancante")); return; }
    setQuickSend({ open: true, channel });
  };

  const softphone = useSoftphoneOptional();
  const handleCall = () => {
    if (!contact.phone) {
      toast.error(t("Numero di telefono mancante"));
      return;
    }
    // Centralina in-app: parli tu dal browser. Fallback a tel: se non disponibile.
    if (softphone) {
      softphone.startCall(contact.phone, { name: `${contact.first_name ?? ""} ${contact.last_name ?? ""}`.trim(), contactId: contact.id });
    } else {
      window.open(`tel:${contact.phone}`, "_self");
    }
  };

  const handleAICall = async () => {
    if (!selectedAgentId) {
      toast.error(t("Seleziona un agente AI"));
      return;
    }
    setCallingAI(true);
    try {
      const { data, error } = await supabase.functions.invoke("initiate-outbound-call", {
        body: { agent_id: selectedAgentId, contact_id: contact.id },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      toast.success(data?.message || t("Chiamata AI avviata"));
      setShowAICallDialog(false);
    } catch (err: any) {
      toast.error(err.message || t("Errore nella chiamata AI"));
    } finally {
      setCallingAI(false);
    }
  };

  const actions = [
    {
      label: t("Invia WhatsApp"),
      icon: MessageSquare,
      color: "text-emerald-600",
      disabled: !contact.phone || contact.optout_whatsapp,
      onClick: () => handleSendMessage("whatsapp"),
    },
    {
      label: t("Invia Email"),
      icon: Mail,
      color: "text-violet-600",
      disabled: !contact.email || contact.optout_email,
      onClick: () => handleSendMessage("email"),
    },
    {
      label: t("Invia SMS"),
      icon: Smartphone,
      color: "text-blue-600",
      disabled: !contact.phone || contact.optout_sms,
      onClick: () => handleSendMessage("sms"),
    },
    {
      label: t("Chiama"),
      icon: Phone,
      color: "text-orange-600",
      disabled: !contact.phone || contact.optout_call,
      onClick: handleCall,
    },
    {
      label: t("Aggiungi ad automazione"),
      icon: ArrowRight,
      color: "text-primary",
      disabled: false,
      onClick: () => navigate(`/azienda/marketing/automazioni`),
    },
    {
      label: t("Chiama con AI"),
      icon: Bot,
      color: "text-primary",
      // Il consenso serve SOLO alla voce automatica. Una telefonata fatta da
      // una persona si può fare a chi non è nel Registro delle Opposizioni;
      // una fatta da un assistente automatico richiede un sì esplicito
      // (art. 130 Codice Privacy). Per questo "Chiama con AI" si spegne senza
      // consenso, mentre il telefono normale resta a disposizione.
      disabled: !contact.phone || contact.optout_call || contact.marketing_consent !== true || aiAgents.length === 0,
      onClick: () => setShowAICallDialog(true),
    },
  ];

  return (
    <div ref={ref} className="space-y-2">

      {/* ══════════ SEZIONE CONVERSIONE CLIENTE ══════════ */}
      <div className="mb-3 pb-3 border-b">

        {/* STATO: non ancora convertito */}
        {puoConvertire && !contact.customer_profile_id && (
          <div className="space-y-1">
            <Button
              className="w-full justify-start h-9 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white"
              size="sm"
              disabled={!pronti} onClick={() => setConvertOpen(true)}
            >
              <UserCheck className="h-3.5 w-3.5 mr-2" />
              {t("Crea cliente")}
            </Button>
            <p className="text-[9px] text-muted-foreground px-0.5">
              {t("Verifica i dati prima di creare il cliente")}
            </p>
          </div>
        )}

        {/* STATO: già convertito */}
        {(p.isAdmin || p.canViewCustomers) && contact.customer_profile_id && (
          <div className="flex items-center gap-1.5 p-2 rounded-md bg-emerald-50 border border-emerald-200">
            <UserCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-[10px] font-semibold text-emerald-700">{t("Cliente attivo")}</p>
              <p className="text-[9px] text-emerald-600">{t("Anagrafica collegata")}</p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-1.5 text-[9px] text-emerald-700"
              onClick={() => navigate(`/azienda/clienti/${contact.customer_profile_id}`)}
            >
              {t("Apri scheda")}
            </Button>
          </div>
        )}
      </div>

      <p className="text-xs font-semibold">{t("Azioni rapide")}</p>
      <div className="space-y-1.5">
        {actions.map((action) => (
          <Button
            key={action.label}
            variant="outline"
            size="sm"
            className="w-full justify-start h-8 text-[11px]"
            disabled={action.disabled}
            onClick={action.onClick}
          >
            <action.icon className={`h-3.5 w-3.5 mr-2 ${action.disabled ? "text-muted-foreground" : action.color}`} />
            {action.label}
            {action.disabled && (
              <span className="ml-auto text-[9px] text-muted-foreground">
                {(action.label.includes("WhatsApp") && contact.optout_whatsapp) ||
                 (action.label.includes("Email") && contact.optout_email) ||
                 (action.label.includes("SMS") && contact.optout_sms) ||
                 (action.label.includes("Chiama") && contact.optout_call)
                  ? t("Opt-out")
                  : action.label === "Chiama con AI" && contact.phone && contact.marketing_consent !== true
                    ? t("Senza consenso")
                    : t("Mancante")}
              </span>
            )}
          </Button>
        ))}
      </div>

      {/* ══════════ STORICO CHIAMATE (sync centralino + AI) ══════════ */}
      <ContactCallHistory
        contactId={contact.id}
        phone={contact.phone}
        name={`${contact.first_name ?? ""} ${contact.last_name ?? ""}`.trim() || contact.company_name || undefined}
        showActions={false}
        className="mt-3"
      />

      {/* Dialog conversione */}
      {puoConvertire && convertOpen && <ConvertToCustomerDialog campi={campi} valori={valori} pronti={pronti}
        // Si rimonta a ogni apertura: campi e passo ripartono dal contatto di adesso.
        key={`${contact.id}-${convertOpen}`}
        open={convertOpen}
        onOpenChange={setConvertOpen}
        contact={{
          id: contact.id,
          first_name: contact.first_name || "",
          last_name: contact.last_name || null,
          email: contact.email || null,
          phone: contact.phone || null,
          address: contact.address || null,
          country: contact.country,
          city: contact.city || null,
          province: contact.province || null,
          postal_code: contact.postal_code || null,
          fiscal_code: contact.fiscal_code || null,
          vat_number: contact.vat_number || null,
          company_name: contact.company_name || null,
        }}
        companyId={companyId}
        onSuccess={(_id) => {
          queryClient.invalidateQueries({ queryKey: ["marketing_contact", contact.id] });
          toast.success(t("Cliente creato con successo!"));
        }}
      />}

      <Dialog open={showAICallDialog} onOpenChange={setShowAICallDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Bot className="h-5 w-5 text-primary" />
              {t("Chiama con Agente AI")}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <p className="text-sm text-muted-foreground">
              {t("Seleziona un agente AI per chiamare")}{" "}
              <strong>{contact.first_name} {contact.last_name}</strong> ({contact.phone}).
            </p>
            <Select value={selectedAgentId} onValueChange={setSelectedAgentId}>
              <SelectTrigger><SelectValue placeholder={t("Seleziona agente...")} /></SelectTrigger>
              <SelectContent>
                {aiAgents.map((a) => (
                  <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowAICallDialog(false)}>{t("Annulla")}</Button>
            <Button onClick={handleAICall} disabled={callingAI || !selectedAgentId}>
              {callingAI && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {t("Avvia chiamata")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <QuickContactSendDialog
        open={quickSend.open}
        onOpenChange={(v) => setQuickSend((s) => ({ ...s, open: v }))}
        contactId={contact.id}
        name={`${contact.first_name ?? ""} ${contact.last_name ?? ""}`.trim() || contact.email || contact.phone}
        phone={contact.phone}
        email={contact.email}
        defaultChannel={quickSend.channel}
        onSent={() => {
          // Aggiorna lo storico chiamate/comunicazioni mostrato nella scheda contatto.
          queryClient.invalidateQueries({ queryKey: ["contact-call-history"] });
        }}
      />
    </div>
  );
});
