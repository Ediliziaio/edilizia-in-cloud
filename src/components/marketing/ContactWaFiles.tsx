import { useQuery } from "@tanstack/react-query";
import { AllegatiMessaggio } from "@/components/conversazioni/AllegatiMessaggio";
import { companyWaInvoke, type CompanyWaMessage } from "@/hooks/useCompanyWhatsappLocale";

export async function contactMessages(companyId: string, contactId: string) {
  const { messages } = await companyWaInvoke<{ messages: CompanyWaMessage[] }>("messages", companyId, { contact_id: contactId });
  return messages.map(m => ({ ...m, media_url: m.media_path }));
}

export function contactFile(id: string, path: string, mime?: string | null) {
  return { id, companyWaMessageId: id, nome: path.split("/").pop() || "WhatsApp", mime: mime ?? undefined };
}

export function ContactWaFiles({ companyId, contactId }: { companyId: string; contactId: string }) {
  const { data } = useQuery({
    queryKey: ["unified_wa_locale", contactId, companyId],
    queryFn: () => contactMessages(companyId, contactId),
    refetchInterval: 30000,
  });
  const files = (data ?? []).flatMap(m => m.media_path && m.contact_id === contactId
    ? [contactFile(m.id, m.media_path, m.media_type)] : []);
  if (!files.length) return null;
  return <section className="mb-3 min-w-0">
    <h3 className="text-xs font-medium">WhatsApp QR Code ({files.length})</h3>
    <AllegatiMessaggio companyId={companyId} files={files} />
  </section>;
}
