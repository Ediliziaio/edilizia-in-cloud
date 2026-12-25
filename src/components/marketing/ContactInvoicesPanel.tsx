import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { FileText, Euro } from "lucide-react";
import { format } from "date-fns";
import { Link } from "react-router-dom";
import { useT, intlCampo, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  contactId: string;
  companyId: string;
}

const STATUS_MAP: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  draft: { label: "Bozza", variant: "secondary" },
  sent: { label: "Inviata", variant: "default" },
  delivered: { label: "Consegnata", variant: "default" },
  paid: { label: "Pagata", variant: "outline" },
  overdue: { label: "Scaduta", variant: "destructive" },
  cancelled: { label: "Annullata", variant: "secondary" },
};

export function ContactInvoicesPanel({ contactId, companyId }: Props) {
  const t = useT();
  const { data: invoices = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["contact-invoices", contactId, companyId],
    queryFn: async () => {
      // client_id delle fatture è il contatto (chiave esterna su marketing_contacts).
      const { data, error } = await supabase
        .from("invoices")
        .select("id, invoice_number, issue_date, due_date, total, paid_amount, status, client_company_name, document_type, credited_invoice_id")
        .eq("company_id", companyId)
        .eq("client_id", contactId)
        .is("deleted_at", null)
        .order("issue_date", { ascending: false })
        .limit(50);
      if (error) throw error;
      return data;
    },
    enabled: !!contactId && !!companyId,
  });

  if (isLoading) return <Skeleton className="h-20 w-full" />;

  // Una lettura fallita non è «nessuna fattura».
  if (isError)
    return (
      <div className="flex flex-col items-center gap-2 py-4 text-center" role="alert">
        <p className="text-xs text-destructive">{t("Le fatture non sono state lette. Controlla la connessione e riprova.")}</p>
        <Button size="sm" variant="outline" onClick={() => void refetch()}>{t("Riprova")}</Button>
      </div>
    );

  // Note di credito collegate → riducono il dovuto della fattura.
  const creditedByInvoice = new Map<string, number>();
  for (const nc of invoices)
    if (nc.document_type === "credit_note" && nc.credited_invoice_id && nc.status !== "cancelled")
      creditedByInvoice.set(nc.credited_invoice_id, (creditedByInvoice.get(nc.credited_invoice_id) ?? 0) + (nc.total || 0));

  // Nei totali contano le fatture vere: la nota di credito toglie, proforma, bozze e annullate non contano.
  const contate = invoices.filter((i) => !["draft", "cancelled"].includes(i.status) && i.document_type !== "proforma");
  const totalInvoiced = contate.reduce((s, i) => s + (i.document_type === "credit_note" ? -Math.abs(i.total || 0) : i.total || 0), 0);
  const totalPaid = contate.reduce((s, i) => s + (i.document_type === "credit_note" ? 0 : i.paid_amount || 0), 0);
  const totalOutstanding = totalInvoiced - totalPaid;

  return (
    <div className="space-y-3">
      {/* Summary KPIs */}
      {invoices.length > 0 && (
        <div className="grid grid-cols-3 gap-1.5">
          <div className="rounded-md bg-muted/50 p-2 text-center">
            <p className="text-[9px] text-muted-foreground max-md:text-[11px]">{t("Fatturato")}</p>
            <p className="text-xs font-semibold">€{totalInvoiced.toLocaleString(intlCampo(), { minimumFractionDigits: 0, useGrouping: true })}</p>
          </div>
          <div className="rounded-md bg-muted/50 p-2 text-center">
            <p className="text-[9px] text-muted-foreground max-md:text-[11px]">{t("Incassato")}</p>
            <p className="text-xs font-semibold text-emerald-600">€{totalPaid.toLocaleString(intlCampo(), { minimumFractionDigits: 0, useGrouping: true })}</p>
          </div>
          <div className="rounded-md bg-muted/50 p-2 text-center">
            <p className="text-[9px] text-muted-foreground max-md:text-[11px]">{t("Da incassare")}</p>
            <p className="text-xs font-semibold text-amber-600">€{totalOutstanding.toLocaleString(intlCampo(), { minimumFractionDigits: 0, useGrouping: true })}</p>
          </div>
        </div>
      )}

      {/* Invoice list */}
      <div className="space-y-1.5">
        {invoices.map((inv) => {
          const st = STATUS_MAP[inv.status] || { label: inv.status, variant: "secondary" as const };
          const remaining = (inv.total || 0) - (inv.paid_amount || 0) - (creditedByInvoice.get(inv.id) ?? 0);
          return (
            <Link
              key={inv.id}
              to={`/azienda/documenti/importata/${inv.id}`}
              className="block rounded-lg border p-2 hover:bg-muted/50 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <FileText className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                  <span className="text-[11px] font-medium truncate">
                    {inv.invoice_number || "—"}
                  </span>
                </div>
                <Badge variant={st.variant} className="text-[9px] h-4 px-1.5 shrink-0">
                  {t(st.label)}
                </Badge>
              </div>
              <div className="flex items-center justify-between mt-1">
                <span className="text-[10px] text-muted-foreground max-md:text-[11px]">
                  {inv.issue_date ? format(new Date(inv.issue_date), "dd MMM yyyy", { locale: dateFnsCampo() }) : "—"}
                </span>
                <div className="flex items-center gap-1">
                  <Euro className="h-3 w-3 text-muted-foreground" />
                  <span className="text-[11px] font-medium">
                    {(inv.total || 0).toLocaleString(intlCampo(), { minimumFractionDigits: 2, useGrouping: true })}
                  </span>
                  {remaining > 0 && inv.status !== "paid" && inv.status !== "credited" && (
                    <span className="text-[9px] text-amber-600 ml-1 max-md:text-[11px]">{t("(res. €{remaining})", { remaining: remaining.toLocaleString(intlCampo(), { minimumFractionDigits: 0, useGrouping: true }) })}</span>
                  )}
                </div>
              </div>
            </Link>
          );
        })}
        {invoices.length === 0 && (
          <p className="text-[11px] text-muted-foreground text-center py-6">{t("Nessuna fattura collegata")}</p>
        )}
      </div>
    </div>
  );
}
