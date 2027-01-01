import { TestataScheda } from "@/components/orders/TestataScheda";
import "./commessa-workspace.css";
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronRight, HardHat, Pencil, ClipboardList } from "lucide-react";
import { Button } from "@/components/ui/button";
import { format } from "date-fns";

import { useIsMobile } from "@/hooks/use-mobile";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
interface OrdineDetailHeaderProps {
  orderCode: string;
  descrizione: string;
  dataCreazione: string;
  nomeCliente: string;
  referente?: string;
  /** Tipo ordine: 'appaltatore_lavoro' mostra badge dedicato. */
  orderType?: "cliente" | "appaltatore_lavoro" | "interna" | null;
  onModifica: () => void;
  /** Le altre voci (registro, PDF, duplica, elimina) stanno in «Altre azioni». */
  canEdit?: boolean;
  /** Telefono (24/12/2026): tutte le azioni rapide stanno nel «⋯» della testata, come nelle altre pagine. */
  azioniTelefono?: ReactNode;
  /** Telefono: il «+» in fondo alla testata. Chi non può creare attività trova «Modifica». */
  onNuovaAttivita?: () => void;
  /** Computer e tablet (23/12/2026): «Completa al 40 %» e le azioni rapide stanno qui, accanto a «Modifica»,
   *  invece di occupare una riga ciascuna sotto la testata. */
  indirizzo?: ReactNode;
  completezza?: ReactNode;
  azioni?: ReactNode;
}

/**
 * Da telefono codice, cliente e data stanno sotto la barra delle schede: nella testata la spingerebbero più in basso
 * che nelle altre pagine.
 */
export function DatiCommessaTelefono({ orderCode, nomeCliente, referente, orderType, dataCreazione }: Pick<OrdineDetailHeaderProps, "orderCode" | "nomeCliente" | "referente" | "orderType" | "dataCreazione">) {
  const t = useT();
  const creata = new Date(dataCreazione);
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-1 text-xs text-muted-foreground">
      <span className="font-mono font-semibold">{orderCode}</span>
      {orderType === "appaltatore_lavoro" && <span className="inline-flex items-center gap-1 rounded-full bg-orange-100 px-2 font-semibold text-orange-800 dark:bg-orange-500/15 dark:text-orange-300"><HardHat className="h-3 w-3" aria-hidden="true" />{t("Lavoro per appaltatore")}</span>}
      <span dir="auto" className="min-w-0 break-words font-medium text-foreground">{nomeCliente}</span>
      {referente?.trim() && referente.trim() !== nomeCliente.trim() && <span>{t("Referente: {nome}", { nome: referente })}</span>}
      {!Number.isNaN(creata.getTime()) && <span>{format(creata, "dd MMM yyyy", { locale: dateFnsCampo() })}</span>}
    </p>
  );
}

export function OrdineDetailHeader({
  orderCode,
  descrizione,
  dataCreazione,
  nomeCliente,
  referente,
  orderType,
  onModifica,
  canEdit = true,
  azioniTelefono,
  onNuovaAttivita,
  indirizzo,
  completezza,
  azioni,
}: OrdineDetailHeaderProps) {
  const isMobile = useIsMobile();
  const t = useT();
  const isAppaltatoreLavoro = orderType === "appaltatore_lavoro";
  const navigate = useNavigate();
  if (isMobile) return (
    <header className="commessa-detail-header pb-1">
      <TestataScheda titolo={<span dir="auto">{descrizione || t("Commessa senza descrizione")}</span>} icona={ClipboardList} azioni={azioniTelefono}
        nuovo={onNuovaAttivita ? { etichetta: t("Nuova attività"), onClick: onNuovaAttivita } : canEdit ? { etichetta: t("Modifica commessa"), icona: Pencil, onClick: onModifica } : undefined} />
      {indirizzo}
    </header>
  );
  return (
    <header className="commessa-detail-header pb-1">
      {/* Breadcrumb */}
      <div className="hidden sm:flex items-center gap-1 text-xs text-slate-500 mb-2 flex-wrap">
        <span
          className="cursor-pointer hover:text-orange-500 font-medium"
          onClick={() => navigate("/azienda/ordini")}
        >
          {t("Commesse")}
        </span>
        <ChevronRight className="h-3 w-3" />
        <span className="font-mono bg-slate-100 text-slate-800 font-semibold px-2 py-0.5 rounded text-[11px]">
          {orderCode}
        </span>
        {isAppaltatoreLavoro && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider">
            <HardHat className="h-2.5 w-2.5" />
            {t("Lavoro per appaltatore")}
          </span>
        )}
      </div>
      {/* Title row */}
      <div className="commessa-heading-row">
        <div className="commessa-heading-copy flex flex-wrap items-start gap-x-5 gap-y-2 min-w-0">
          <div className="flex min-w-0 max-w-full items-start gap-3">
            <div className="commessa-heading-icon hidden sm:flex">
              <ClipboardList className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h1 dir="auto" className="commessa-heading-title">
                {descrizione || t("Commessa senza descrizione")}
              </h1>
              <div className="mt-0.5 flex items-center gap-2">
                <p className="min-w-0 flex-1 break-words text-xs text-slate-500 sm:text-sm">
                  <span>{(() => { try { return format(new Date(dataCreazione), "dd MMM yyyy", { locale: dateFnsCampo() }); } catch { return "—"; } })()} · </span>
                  <span dir="auto" className="font-medium text-slate-700">{nomeCliente}</span>
                </p>
              </div>
              {referente?.trim() && referente.trim() !== nomeCliente.trim() && <p className="mt-1 text-xs text-slate-500">{t("Referente: {nome}", { nome: referente })}</p>}
            </div>
          </div>
          {indirizzo && <div className="min-w-0 max-w-full md:border-s md:ps-4">{indirizzo}</div>}
        </div>
        <div className="commessa-page-actions">
          {completezza}
          {/* Modifica resta nella testata desktop, con i permessi esistenti. */}
          {canEdit && (
            <Button
              variant="outline"
              size="sm"
              onClick={onModifica}
              className="tap-compact h-8 shrink-0 gap-1.5 px-2.5 text-xs font-semibold text-[color:var(--blu)]"
              aria-label={t("Modifica commessa")}
            >
              <Pencil className="h-3.5 w-3.5" />
              <span>{t("Modifica")}</span>
            </Button>
          )}
          {azioni}
        </div>
      </div>
    </header>
  );
}
