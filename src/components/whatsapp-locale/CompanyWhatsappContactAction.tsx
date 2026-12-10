import { useCompanyWhatsappContextPermission } from "@/hooks/useCompanyWhatsappContextPermission";
import { useState } from "react";
import { MessageCircle } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useCompanyWhatsappLocale } from "@/hooks/useCompanyWhatsappLocale";
import { QuickContactSendDialog } from "@/components/contacts/QuickContactSendDialog";
import { Button } from "@/components/ui/button";
import { type CompanyWhatsappActionProps } from "./CompanyWhatsappAction";

/** Entry point for native records without an existing shared contact toolbar. */
export function CompanyWhatsappContactAction(props: CompanyWhatsappActionProps) {
  const { effectiveCompany } = useAuth();
  const allowed = useCompanyWhatsappContextPermission(props.context.type);
  const status = useCompanyWhatsappLocale(props.companyId ?? undefined, allowed);
  const [open, setOpen] = useState(false);
  if (!allowed || effectiveCompany?.id !== props.companyId || !(status.data?.enabled || status.data?.history_allowed)) return null;
  return <>
    <Button type="button" variant="outline" size={props.compact ? "sm" : "default"} className="gap-2" onClick={() => setOpen(true)}><MessageCircle className="h-4 w-4" />Contatta</Button>
    {open && <QuickContactSendDialog key={`${props.companyId}:${props.context.type}:${props.context.id}`} open={open} onOpenChange={setOpen}
      name={props.recipientLabel} phone={props.recipientPhone} defaultChannel="whatsapp_locale" companyWhatsappContext={props.context}
      companyWhatsappDocument={props.document} companyWhatsappCanSend={props.canSend} prefill={{waText: props.initialText}} onSent={props.onSent} />}
  </>;
}
