import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { MoreHorizontal, RefreshCw, CheckCircle, Pause, XCircle, Clock, Mail, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
  DropdownMenuSub, DropdownMenuSubTrigger, DropdownMenuSubContent,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { toast } from "sonner";
import { queryKeys } from "@/lib/queryKeys";
import { useAuth } from "@/contexts/AuthContext";
import { confermaStato } from "@/lib/admin/effettiAzienda";
import type { SuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";

interface QuickActionsProps {
  company: { id: string; name: string; email: string; status: string; trial_ends_at: string | null; payment_method?: string | null };
  permissions: SuperAdminPermissions;
  onDelete?: () => void;
}

const statusLabels: Record<string, string> = {
  active: "Attivo",
  trial: "In prova",
  suspended: "Sospeso",
  expired: "Scaduto",
};

const fineProva = (attuale: string | null, giorni: number) => {
  const fine = attuale ? new Date(attuale).getTime() : 0;
  return new Date(Math.max(fine, Date.now()) + giorni * 86400000);
};

export function CompanyQuickActions({ company, permissions, onDelete }: QuickActionsProps) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [confirmDialog, setConfirmDialog] = useState<{ status: string; label: string } | null>(null);
  const [confirmExtend, setConfirmExtend] = useState<number | null>(null);

  const invalidateCompanies = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.admin.companiesFull });
    queryClient.invalidateQueries({ queryKey: ["admin-companies-summary"] });
  };

  const logCompanyAudit = async (action: string, details: Record<string, unknown>) => {
    if (!user?.id) return;
    await supabase.from("admin_audit_log").insert({
      user_id: user.id,
      action,
      target_type: "company",
      target_id: company.id,
      details: { company_name: company.name, ...details },
    });
  };

  const statusMutation = useMutation({
    mutationFn: async (newStatus: string) => {
      if (!permissions.bulk_actions) {
        throw new Error("Permesso negato: non puoi modificare lo stato aziende");
      }
      if (permissions.allowed_company_ids?.length && !permissions.allowed_company_ids.includes(company.id)) {
        throw new Error("Permesso negato: azienda non autorizzata");
      }
      const { error } = await supabase
        .from("companies")
        .update({ status: newStatus, updated_at: new Date().toISOString() })
        .eq("id", company.id);
      if (error) throw error;
      await logCompanyAudit("company_status_change", {
        old_status: company.status,
        new_status: newStatus,
        source: "admin_companies_quick_actions",
      });
    },
    onSuccess: (_, newStatus) => {
      invalidateCompanies();
      toast.success(`Stato aggiornato a "${statusLabels[newStatus] || newStatus}"`);
      setConfirmDialog(null);
    },
    onError: (error: Error) => { toast.error("Errore nel cambio stato", { description: error.message }); setConfirmDialog(null); },
  });

  const extendTrialMutation = useMutation({
    mutationFn: async (days: number) => {
      if (!permissions.billing_write) {
        throw new Error("Permesso negato: non puoi modificare prove e abbonamenti");
      }
      if (permissions.allowed_company_ids?.length && !permissions.allowed_company_ids.includes(company.id)) {
        throw new Error("Permesso negato: azienda non autorizzata");
      }
      // Base = max(oggi, fine prova): una prova scaduta da tempo si allunga da
      // oggi, non dalla data passata (altrimenti resta scaduto).
      const newEnd = fineProva(company.trial_ends_at, days);
      const { error } = await supabase
        .from("companies")
        .update({
          trial_ends_at: newEnd.toISOString(),
          status: "trial",
          updated_at: new Date().toISOString(),
        })
        .eq("id", company.id);
      if (error) throw error;
      await logCompanyAudit("company_trial_extend", {
        days,
        old_trial_ends_at: company.trial_ends_at,
        new_trial_ends_at: newEnd.toISOString(),
        source: "admin_companies_quick_actions",
      });
    },
    onSuccess: (_, days) => {
      invalidateCompanies();
      toast.success(`Prova allungata di ${days} giorni`);
      setConfirmExtend(null);
    },
    onError: (error: Error) => { toast.error("La prova non è stata allungata", { description: error.message }); setConfirmExtend(null); },
  });

  const domanda = confirmDialog && confermaStato(company, confirmDialog.status);
  const nuovaFine = confirmExtend === null ? null : fineProva(company.trial_ends_at, confirmExtend);

  const statusOptions = [
    { value: "active", label: "Attivo", icon: CheckCircle },
    { value: "trial", label: "In prova", icon: Clock },
    { value: "suspended", label: "Sospeso", icon: Pause },
    { value: "expired", label: "Scaduto", icon: XCircle },
  ].filter((s) => s.value !== company.status);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button aria-label={`Azioni per ${company.name}`} variant="ghost" size="icon" className="h-7 w-7" onClick={(e) => e.stopPropagation()}>
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
          <DropdownMenuLabel className="text-xs">{company.name}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="text-xs" disabled={!permissions.bulk_actions}>
              <RefreshCw className="h-3.5 w-3.5 mr-2" />Cambia stato
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {statusOptions.map((s) => (
                <DropdownMenuItem key={s.value} className="text-xs" onClick={() => setConfirmDialog({ status: s.value, label: s.label })}>
                  <s.icon className="h-3.5 w-3.5 mr-2" />{s.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="text-xs" disabled={!permissions.billing_write}>
              <Clock className="h-3.5 w-3.5 mr-2" />Allunga la prova
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {[7, 14, 30].map((d) => (
                <DropdownMenuItem key={d} className="text-xs" onClick={() => setConfirmExtend(d)}>
                  +{d} giorni
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="text-xs" onClick={() => { window.open(`mailto:${company.email}`); toast.success(`Email aperta per ${company.name}`); }}>
            <Mail className="h-3.5 w-3.5 mr-2" />Invia email
          </DropdownMenuItem>
          {permissions.super_admin && onDelete && <><DropdownMenuSeparator /><DropdownMenuItem className="text-xs text-destructive focus:text-destructive" onSelect={onDelete}><Trash2 className="mr-2 h-3.5 w-3.5" aria-hidden="true" />Sposta nel cestino</DropdownMenuItem></>}
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Confirm status change */}
      <AlertDialog open={!!confirmDialog} onOpenChange={(o) => !o && setConfirmDialog(null)}>
        <AlertDialogContent onClick={(e) => e.stopPropagation()}>
          <AlertDialogHeader>
            <AlertDialogTitle>{domanda?.title}</AlertDialogTitle>
            <AlertDialogDescription>
              {domanda?.description}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={statusMutation.isPending}>Annulla</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => confirmDialog && statusMutation.mutate(confirmDialog.status)}
              disabled={statusMutation.isPending}
              className={domanda?.variant === "destructive" ? "bg-destructive text-destructive-foreground hover:bg-destructive/90" : ""}
            >
              {domanda?.confirmLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirm trial extension */}
      <AlertDialog open={confirmExtend !== null} onOpenChange={(o) => !o && setConfirmExtend(null)}>
        <AlertDialogContent onClick={(e) => e.stopPropagation()}>
          <AlertDialogHeader>
            <AlertDialogTitle>Allunga la prova di {company.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {nuovaFine && <>La prova finirà il <strong>{format(nuovaFine, "d MMMM yyyy", { locale: it })}</strong>. </>}
              {company.status !== "trial" && <>Lo stato passa da «{statusLabels[company.status] || company.status}» a «In prova». </>}
              Fino ad allora l’azienda usa l’app senza pagare.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={extendTrialMutation.isPending}>Annulla</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => confirmExtend && extendTrialMutation.mutate(confirmExtend)}
              disabled={extendTrialMutation.isPending}
            >
              Allunga di {confirmExtend} giorni
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
