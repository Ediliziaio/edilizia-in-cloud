import { useState } from "react";
import { Button } from "@/components/ui/button";
import { CompanyDeleteDialog } from "./CompanyDeleteDialog";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { confermaStato } from "@/lib/admin/effettiAzienda";
import { ArrowLeft, Mail, Phone, LogIn, Calendar, MapPin, Globe, Pencil, PauseCircle, PlayCircle, Trash2, Download } from "lucide-react";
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

const PERICOLOSE = "Azioni delicate";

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

  const finita = !!company.trial_ends_at && new Date(company.trial_ends_at) < new Date();
  const telefono = useIsMobile();
  // Delete confirmation state
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const confirm = useConfirm();

  const isSuspended = companyStatus === "suspended";

  const telefonoAzienda = (company as Company & { phone?: string | null }).phone;
  const { city, province } = company as Company & { city?: string | null; province?: string | null };
  const altre: VoceAltre[] = [
    ...(onEdit ? [{ etichetta: "Modifica", icona: Pencil, onSelect: onEdit }] : []),
    ...(onExport && !telefono ? [{ etichetta: "Esporta i dati", icona: Download, onSelect: onExport }] : []),
    ...(isSuspended && onReactivate
      ? [{ gruppo: PERICOLOSE, etichetta: "Riattiva", icona: PlayCircle, disabled: isUpdatingStatus, onSelect: async () => { if (await confirm({ ...confermaStato(company, "active"), confirmLabel: "Riattiva" })) onReactivate(); } }]
      : onSuspend ? [{ gruppo: PERICOLOSE, etichetta: "Sospendi", icona: PauseCircle, disabled: isUpdatingStatus, onSelect: async () => { if (await confirm(confermaStato(company, "suspended"))) onSuspend(); } }] : []),
    ...(onDelete ? [{ gruppo: PERICOLOSE, etichetta: "Sposta nel cestino", icona: Trash2, classe: "text-destructive focus:text-destructive", onSelect: () => setShowDeleteDialog(true) }] : []),
  ];

  return (
    <>
      <ComandiPagina
        azioni={<Button variant="ghost" size="sm" className={cn(BOTTONE_SECONDARIO, "max-sm:hidden")} onClick={onBack} aria-label="Torna all’elenco clienti"><ArrowLeft />Clienti</Button>}
        altre={altre}
        nuovo={telefono ? { etichetta: "Entra nell’azienda", icona: LogIn, onClick: onImpersonate }
          : <Button size="sm" className={BOTTONE_NUOVO} onClick={onImpersonate}><LogIn className="h-3.5 w-3.5" />Entra nell’azienda</Button>}
      />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {company.logo_url && <img width={24} height={24} loading="lazy" src={company.logo_url} alt={company.name} className="h-6 w-6 rounded object-cover" />}
        <span className={cn("text-sm font-semibold", COLORE_STATO[companyStatus])}>{statusCfg.label}
          {companyStatus === "trial" && trialDaysLeft !== null && (
            <span className={cn("font-medium", trialDaysLeft <= 3 && "text-destructive")}> · {finita ? "prova finita" : trialDaysLeft === 0 ? "finisce oggi" : trialDaysLeft === 1 ? "finisce tra 1 giorno" : `finisce tra ${trialDaysLeft} giorni`}</span>
          )}
        </span>
        {company.email && <a href={`mailto:${company.email}`} className="flex min-w-0 items-center gap-1.5 hover:underline"><Mail className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{company.email}</span></a>}
        {telefonoAzienda && <a href={`tel:${telefonoAzienda.replace(/[^\d+]/g, "")}`} className="flex items-center gap-1.5 hover:underline"><Phone className="h-3.5 w-3.5" />{telefonoAzienda}</a>}
        {sectorLabel && <span className="flex items-center gap-1.5"><Globe className="h-3.5 w-3.5" />{sectorLabel}</span>}
        {city && <span className="flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" />{city}{province ? ` (${province})` : ""}</span>}
        <span className="flex items-center gap-1.5"><Calendar className="h-3.5 w-3.5" />Creata il {createdDate} ({daysSinceCreation === 1 ? "1 giorno fa" : `${daysSinceCreation} giorni fa`})</span>
        {company.business_name && company.business_name !== company.name && (
          <span>Ragione sociale: {company.business_name}{company.vat_number ? ` · P.IVA: ${company.vat_number}` : ""}</span>
        )}
      </div>

      {onDelete && <CompanyDeleteDialog key={company.id} companyId={company.id} companyName={company.name} open={showDeleteDialog} onOpenChange={setShowDeleteDialog} onDelete={onDelete} />}
    </>
  );
}
