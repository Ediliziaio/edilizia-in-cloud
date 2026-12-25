import { useState } from "react";
import { Button } from "@/components/ui/button";
import { CompanyDeleteDialog } from "./CompanyDeleteDialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ArrowLeft, Mail, LogIn, Calendar, MapPin, Globe, Pencil, PauseCircle, PlayCircle, Trash2, Download } from "lucide-react";
import { format, differenceInDays } from "date-fns";
import { it } from "date-fns/locale";
import { useIsMobile } from "@/hooks/use-mobile";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { BOTTONE_NUOVO, BOTTONE_SECONDARIO, type VoceAltre } from "@/components/orders/TestataScheda";
import { cn } from "@/lib/utils";
import type { Company, CompanyStatus } from "@/types/auth";
import { statusConfig, sectorLabels } from "@/lib/companyUtils";

const COLORE_STATO: Partial<Record<CompanyStatus, string>> = {
  active: "text-emerald-700 dark:text-emerald-400", trial: "text-foreground", free: "text-foreground", expired: "text-destructive",
};

interface CompanyDetailHeaderProps {
  company: Company;
  onBack: () => void;
  onImpersonate: () => void;
  onEdit?: () => void;
  onSuspend?: () => void;
  onReactivate?: () => void;
  onDelete?: () => Promise<void>;
  onExport?: () => void;
  isUpdatingStatus?: boolean;
}

export function CompanyDetailHeader({
  company, onBack, onImpersonate, onEdit, onSuspend, onReactivate, onDelete, onExport, isUpdatingStatus,
}: CompanyDetailHeaderProps) {
  const companyStatus = (company.status || "trial") as CompanyStatus;
  const statusCfg = statusConfig[companyStatus] || statusConfig.trial;
  const sectorLabel = sectorLabels[company.sector] || company.sector;

  const createdDate = format(new Date(company.created_at), "d MMM yyyy", { locale: it });
  const daysSinceCreation = differenceInDays(new Date(), new Date(company.created_at));

  const trialDaysLeft = company.trial_ends_at
    ? differenceInDays(new Date(company.trial_ends_at), new Date())
    : null;

  const telefono = useIsMobile();
  // Delete confirmation state
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  // Suspend confirmation state
  const [showSuspendDialog, setShowSuspendDialog] = useState(false);

  const isSuspended = companyStatus === "suspended";

  const { city, province } = company as Company & { city?: string | null; province?: string | null };
  const altre: VoceAltre[] = [
    ...(onEdit ? [{ etichetta: "Modifica", icona: Pencil, onSelect: onEdit }] : []),
    ...(onExport && !telefono ? [{ etichetta: "Esporta Dati", icona: Download, onSelect: onExport }] : []),
    ...(isSuspended && onReactivate
      ? [{ etichetta: "Riattiva Azienda", icona: PlayCircle, disabled: isUpdatingStatus, onSelect: onReactivate }]
      : onSuspend ? [{ etichetta: "Sospendi Azienda", icona: PauseCircle, disabled: isUpdatingStatus, onSelect: () => setShowSuspendDialog(true) }] : []),
    ...(onDelete ? [{ etichetta: "Elimina Azienda", icona: Trash2, onSelect: () => setShowDeleteDialog(true) }] : []),
  ];

  return (
    <>
      <ComandiPagina
        azioni={<Button variant="ghost" size="sm" className={cn(BOTTONE_SECONDARIO, "max-sm:hidden")} onClick={onBack} aria-label="Torna all’elenco clienti"><ArrowLeft />Clienti</Button>}
        altre={altre}
        nuovo={<Button size="sm" className={BOTTONE_NUOVO} onClick={onImpersonate} aria-label="Accedi come Admin"><LogIn className="h-3.5 w-3.5" /><span className="sm:hidden">Accedi</span><span className="max-sm:hidden">Accedi come Admin</span></Button>}
      />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {company.logo_url && <img width={24} height={24} loading="lazy" src={company.logo_url} alt={company.name} className="h-6 w-6 rounded object-cover" />}
        <span className={cn("text-sm font-semibold", COLORE_STATO[companyStatus])}>{statusCfg.label}
          {companyStatus === "trial" && trialDaysLeft !== null && (
            <span className={cn("font-medium", trialDaysLeft <= 3 && "text-destructive")}> · {trialDaysLeft > 0 ? `${trialDaysLeft}gg rimanenti` : "Scaduto"}</span>
          )}
        </span>
        <span className="flex min-w-0 items-center gap-1.5"><Mail className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{company.email}</span></span>
        {sectorLabel && <span className="flex items-center gap-1.5"><Globe className="h-3.5 w-3.5" />{sectorLabel}</span>}
        {city && <span className="flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" />{city}{province ? ` (${province})` : ""}</span>}
        <span className="flex items-center gap-1.5"><Calendar className="h-3.5 w-3.5" />Creata il {createdDate} ({daysSinceCreation}gg fa)</span>
        {company.business_name && company.business_name !== company.name && (
          <span>Ragione sociale: {company.business_name}{company.vat_number ? ` · P.IVA: ${company.vat_number}` : ""}</span>
        )}
      </div>

      {/* Suspend Confirmation Dialog */}
      <AlertDialog open={showSuspendDialog} onOpenChange={setShowSuspendDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Sospendi {company.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              L'azienda non potrà più accedere alla piattaforma. Potrai riattivare l'accesso in qualsiasi momento.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction
              className="bg-orange-600 hover:bg-orange-700"
              onClick={() => {
                onSuspend?.();
                setShowSuspendDialog(false);
              }}
            >
              <PauseCircle className="h-4 w-4 mr-2" />
              Sospendi
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {onDelete && <CompanyDeleteDialog key={company.id} companyId={company.id} companyName={company.name} open={showDeleteDialog} onOpenChange={setShowDeleteDialog} onDelete={onDelete} />}
    </>
  );
}
