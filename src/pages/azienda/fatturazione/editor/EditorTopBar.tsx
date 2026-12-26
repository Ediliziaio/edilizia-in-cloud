import { ArrowLeft, Check, Clock, Loader2, Trash2, MoreHorizontal, Copy, Download, Eye, AlertCircle, Mail, Printer, FileText, Save } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useState } from "react";
import { formatRelativeTime } from "@/lib/formatters";
import type { EditorState } from "./useEditorState";
import type { TipoDocumento, StatoDocumento } from "@/types/fatturazione";
import type { Company } from "@/types/auth";

import { useIsMobile } from "@/hooks/use-mobile";
import { SdiStatoBanner } from "@/components/fatturazione/SdiStatoBanner";
import { FaseSdiBadge } from "@/components/fatturazione/FaseSdiBadge";
import { faseSdi } from "@/lib/fatturazione/sdiCassetto";
import { avvisoEmissione, emissioneConDataOdierna } from "@/lib/fatturazione/emissioneBozza";
import { ScegliDataEmissione, oggiIso } from "@/components/fatturazione/ScegliDataEmissione";
import { AvvisoNumerazione } from "@/components/fatturazione/AvvisoNumerazione";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
const TIPO_LABELS: Record<string, string> = {
  fattura: "Fattura",
  fattura_pa: "Fattura PA",
  nota_credito: "Nota di Credito",
  nota_debito: "Nota di Debito",
  autofattura: "Autofattura",
  fattura_riepilogativa: "Fatt. Riepilogativa",
  proforma: "Proforma",
  preventivo: "Preventivo",
  ddt: "DDT",
  parcella: "Parcella",
  fattura_accompagnatoria: "Fatt. Accompagnatoria",
  integrazione_servizi_estero: "TD17",
  integrazione_beni_ue: "TD18",
  integrazione_beni_extra_ue: "TD19",
  acconto_fattura: "Acconto Fattura (TD02)",
  acconto_parcella: "Acconto Parcella (TD03)",
  reverse_charge_interno: "Integrazione RC ricevuta (TD16)",
  autofattura_splafonamento: "Autofattura Splafonamento (TD21)",
  fattura_differita_b: "Fatt. Differita lett.b (TD25)",
  autoconsumo: "Autoconsumo (TD27)",
};

const STATO_CONFIG: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  bozza: { label: "Bozza", variant: "secondary" },
  emessa: { label: "Emessa", variant: "default" },
  in_invio: { label: "Invio in corso", variant: "outline" },
  inviata_sdi: { label: "Inviata SDI", variant: "default" },
  consegnata: { label: "Consegnata", variant: "default" },
  accettata: { label: "Accettata", variant: "default" },
  rifiutata: { label: "Rifiutata", variant: "destructive" },
  scaduta: { label: "Scaduta", variant: "destructive" },
  pagata: { label: "Pagata", variant: "default" },
  parzialmente_pagata: { label: "Parz. Pagata", variant: "outline" },
  stornata: { label: "Stornata", variant: "secondary" },
  annullata: { label: "Annullata", variant: "secondary" },
};

const TIPO_TO_TD: Record<string, string> = {
  fattura: "TD01", fattura_pa: "TD01", nota_credito: "TD04", nota_debito: "TD05",
  autofattura: "TD20", fattura_riepilogativa: "TD24", ddt: "TD24",
  fattura_accompagnatoria: "TD24", parcella: "TD06",
  integrazione_servizi_estero: "TD17", integrazione_beni_ue: "TD18", integrazione_beni_extra_ue: "TD19",
  acconto_fattura: "TD02", acconto_parcella: "TD03",
  reverse_charge_interno: "TD16", autofattura_splafonamento: "TD21",
  fattura_differita_b: "TD25", autoconsumo: "TD27",
};

interface Props {
  authorization?: {edit:boolean;emit:boolean;remove:boolean;export:boolean;send:boolean;recover:boolean;create:boolean;credit:boolean};
  state: EditorState;
  isSaving: boolean;
  isDirty: boolean;
  lastSaved: Date | null;
  bozzaProvvisoria?: boolean;
  onSalva?: () => void;
  /** Emette; con una data, il documento prende quella (fine mese). */
  onEmetti: (data?: string) => void;
  onDelete: () => void;
  onFieldChange: (field: string, value: unknown) => void;
  validationErrorCount?: number;
  /** Dopo un tentativo di emissione le mancanze si mostrano in rosso. */
  erroriInEvidenza?: boolean;
  /** L'elenco delle mancanze sta nel riepilogo: l'indicatore in alto porta lì. */
  onVaiAlRiepilogo?: () => void;
  /** «Emetti» premuto con dati mancanti: non si emette, si mostrano le mancanze. */
  onEmissioneBloccata?: () => void;
  onPreview?: () => void;
  onBack?: () => void;
  onInviaSDI?: () => void;
  /** «Aggiorna stato»: chiede subito l'esito allo SDI. */
  onAggiornaStatoSdi?: () => void;
  onDownloadPDF?: () => void;
  onDownloadXML?: () => void;
  onSendEmail?: () => void;
  onDuplicate?: () => void;
  onConvertToFattura?: () => void;
  isInviaSDILoading?: boolean;
  isAggiornaStatoLoading?: boolean;
  isConvertLoading?: boolean;
  isEmitting?: boolean;
}

export function EditorTopBar({
  state, isSaving, lastSaved, isDirty, bozzaProvvisoria, onSalva, onEmetti, onDelete, validationErrorCount,
  erroriInEvidenza, onVaiAlRiepilogo, onEmissioneBloccata,
  onPreview, onBack, onInviaSDI, onAggiornaStatoSdi, onDownloadPDF, onDownloadXML, onSendEmail, onDuplicate,
  onConvertToFattura, isInviaSDILoading, isAggiornaStatoLoading, isConvertLoading, isEmitting, authorization,
}: Props) {
  const t = useT();
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const { effectiveCompany } = useAuth();
  const tipo = state.tipo as TipoDocumento;
  const isBozza = state.stato === "bozza";
  const canExport=authorization?.export??true;
  const canEmit=authorization?.emit??true;
  const canRemove=authorization?.remove??true;
  const canDuplicate=(state.tipo==="nota_credito"?authorization?.credit:authorization?.create)??true;
  // La fase verso lo SDI (24/09/2026): prima il pulsante c'era solo con lo stato
  // «emessa», e dopo l'invio la fascia diceva ancora «non inviata al SDI».
  const fase = faseSdi(state);
  const statoConfig = STATO_CONFIG[(state.stato as StatoDocumento) ?? "bozza"] ?? STATO_CONFIG.bozza;
  // L'avviso sulla numerazione nel popup di «Emetti»: una bozza prende la data di oggi, quindi
  // l'anno della serie è quello della data scritta, se c'è, altrimenti l'anno corrente.
  const companyId = (effectiveCompany as Company | null)?.id ?? null;
  const annoEmissione = Number(String(state.data_emissione ?? "").slice(0, 4)) || new Date().getFullYear();
  const companyLogo = (effectiveCompany as Company | null)?.logo_url;
  const [confermaEmissione, setConfermaEmissione] = useState(false);
  // La data con cui emettere: oggi, salvo che la si cambi nel dialogo.
  const [dataEmissione, setDataEmissione] = useState(oggiIso);

  return (
    <>
      {/* Da telefono due righe sole: la testata resta fissa e non deve mangiarsi lo schermo. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 sm:px-6 py-3 border-b bg-card shadow-sm shrink-0 max-sm:gap-x-2 max-sm:gap-y-1.5 max-sm:px-3 max-sm:py-2">
        {/* Back */}
        <Button aria-label={t("Torna ai documenti")}
          variant="ghost"
          size="icon"
          className="h-9 w-9 rounded-full"
          onClick={() => onBack ? onBack() : navigate("/azienda/documenti")}
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>

        {/* Company logo */}
        {companyLogo && (
          <img loading="lazy"
            src={companyLogo}
            alt={t("Logo")}
            className="h-6 object-contain shrink-0 max-sm:hidden"
          />
        )}

        {/* Doc type + number */}
        <div className="flex items-center gap-2.5 min-w-0 max-sm:flex-1 max-sm:gap-1.5">
          <Badge variant="outline" className="font-semibold text-xs uppercase tracking-wide border-primary/30 text-primary">
            {TIPO_LABELS[tipo] ? t(TIPO_LABELS[tipo]) : tipo}
          </Badge>
          {TIPO_TO_TD[tipo] && (
            <Badge variant="outline" className="text-[10px] font-mono font-medium px-1.5 py-0 h-5 bg-muted/50 text-muted-foreground max-sm:hidden">
              {TIPO_TO_TD[tipo]}
            </Badge>
          )}

          {state.numero && (
            <span className="font-mono text-base font-bold text-foreground tracking-tight max-sm:min-w-0 max-sm:truncate max-sm:text-sm">
              {state.numero}
            </span>
          )}

          {/* Fattura elettronica: la fase SDI, e l'incasso accanto quando c'è. */}
          {(!fase || ["pagata", "parzialmente_pagata", "scaduta", "stornata"].includes(state.stato)) && (
            <Badge
              variant={statoConfig.variant}
              className={`text-[11px] font-medium ${state.stato === "bozza" && state.numero?.startsWith("Bozza") ? "max-sm:hidden " : ""}${
                state.stato === "pagata"
                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400 border-emerald-200"
                  : ""
              }`}
            >
              {t(statoConfig.label)}
            </Badge>
          )}
          {fase && <FaseSdiBadge doc={state} />}
        </div>

        {/* Center spacer + autosave indicator */}
        <div className="ml-auto flex items-center gap-3 max-sm:gap-1.5">
          {/* Quante mancanze: l'elenco è nel riepilogo, il clic porta lì. */}
          {(validationErrorCount ?? 0) > 0 && (
            <button
              type="button"
              onClick={onVaiAlRiepilogo}
              className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium transition-colors ${erroriInEvidenza || !isBozza ? "bg-destructive/10 text-destructive hover:bg-destructive/20" : "bg-muted text-muted-foreground hover:bg-muted/70"}`}
            >
              <AlertCircle className="h-3 w-3" />
              <span className="max-sm:sr-only">{t("{validationErrorCount} da completare", { validationErrorCount: String(validationErrorCount ?? "") })}</span>
              <span className="sm:hidden" aria-hidden="true">{validationErrorCount}</span>
            </button>
          )}

          {/* Autosave indicator */}
          <div aria-live="polite" className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {isSaving ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span className="hidden sm:inline">{t("Salvataggio...")}</span>
              </>
            ) : !isDirty && state.id && !bozzaProvvisoria ? (
              <>
                <div className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                <span className="hidden sm:inline">{lastSaved ? t("Salvata {lastSaved}", { lastSaved: formatRelativeTime(lastSaved) }) : isBozza ? t("Bozza salvata") : t("Documento salvato")}</span>
              </>
            ) : isDirty ? (
              <>
                <Clock className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t("Modifiche non salvate")}</span>
              </>
            ) : null}
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2 sm:border-l sm:pl-3 sm:ml-1 max-sm:w-full max-sm:gap-1">
          {/* Preview button */}
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs gap-1.5 max-sm:w-9 max-sm:px-0"
            onClick={onPreview}
          >
            <Eye className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t("Anteprima")}</span>
          </Button>

          {/* Email — always visible */}
          {onSendEmail && (
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs gap-1.5 hidden md:flex"
              onClick={onSendEmail}
            >
              <Mail className="h-3.5 w-3.5" />
              <span>Email</span>
            </Button>
          )}

          {/* Post-emission actions: PDF, Stampa */}
          {!isBozza && onDownloadPDF && (
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs gap-1.5 hidden md:flex"
              onClick={onDownloadPDF}
              disabled={!canExport}
            >
              <Download className="h-3.5 w-3.5" />
              <span>PDF</span>
            </Button>
          )}

          {/* More menu */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={t("Altre azioni sul documento")} className="h-8 w-8">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {onDuplicate && (
              <DropdownMenuItem onClick={onDuplicate} disabled={!canDuplicate}>
                <Copy className="h-3.5 w-3.5 mr-2" />
                {t("Duplica")}
              </DropdownMenuItem>
              )}
              {/* Niente export su telefono. */}
              {!isMobile && (
                <DropdownMenuItem onClick={onDownloadPDF} disabled={!canExport}>
                  <Download className="h-3.5 w-3.5 mr-2" />
                  {t("Scarica PDF")}
                </DropdownMenuItem>
              )}
              {onSendEmail && (
                <DropdownMenuItem onClick={onSendEmail}>
                  <Mail className="h-3.5 w-3.5 mr-2" />
                  {t("Invia per email")}
                </DropdownMenuItem>
              )}
              {!isBozza && (
                <DropdownMenuItem onClick={() => {if(canExport)window.print();}} disabled={!canExport}>
                  <Printer className="h-3.5 w-3.5 mr-2" />
                  {t("Stampa")}
                </DropdownMenuItem>
              )}
              {!isMobile && !isBozza && !["proforma", "preventivo", "ddt"].includes(state.tipo) && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={onDownloadXML} disabled={!onDownloadXML||!canExport}>
                    <FileText className="h-3.5 w-3.5 mr-2" />
                    {t("Scarica XML")}
                  </DropdownMenuItem>
                </>
              )}
              {["proforma", "preventivo"].includes(state.tipo) && state.stato !== "annullata" && onConvertToFattura && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-emerald-600 font-medium"
                    onClick={onConvertToFattura}
                    disabled={isConvertLoading||(authorization&&(!authorization.create||!authorization.edit))}
                  >
                    <FileText className="h-3.5 w-3.5 mr-2" />
                    {isConvertLoading ? t("Conversione...") : t("Converti in Fattura")}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          {onSalva && (
            <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 max-sm:px-2.5"
              disabled={isSaving || isEmitting || isInviaSDILoading} onClick={onSalva}>
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              {isBozza ? t("Salva bozza") : t("Salva modifiche")}
            </Button>
          )}

          {isBozza && (
            <>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={isSaving || isEmitting || !canRemove}
                    className="text-destructive hover:text-destructive/80 h-8 text-xs gap-1 max-sm:w-8 max-sm:px-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span className="hidden md:inline">{t("Elimina")}</span>
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{t("Eliminare questa bozza?")}</AlertDialogTitle>
                    <AlertDialogDescription>{t("Questa bozza di {valore} verrà eliminata. L'azione non può essere annullata.", { valore: (TIPO_LABELS[tipo] ? t(TIPO_LABELS[tipo]) : tipo) })}</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
                    <AlertDialogAction onClick={onDelete} disabled={isSaving || isEmitting || !canRemove} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                      {t("Elimina bozza")}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>

              <Button
                size="sm"
                className="h-8 gap-1.5 shadow-sm max-sm:ml-auto max-sm:px-2.5"
                disabled={isSaving || isEmitting || !canEmit}
                onClick={() => {
                  // Le regole di blocco non cambiano: con dati mancanti non si emette.
                  if ((validationErrorCount ?? 0) > 0) onEmissioneBloccata?.();
                  else setConfermaEmissione(true);
                }}
              >
                <Check className="h-3.5 w-3.5" />
                {isEmitting ? t("Emissione…") : t("Emetti")}
              </Button>
              <AlertDialog open={confermaEmissione} onOpenChange={setConfermaEmissione}>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{t("Emetti documento")}</AlertDialogTitle>
                    <AlertDialogDescription>{t("Emetti questa {valore}? {state} L'emissione non può essere annullata.", { valore: (TIPO_LABELS[tipo] ? t(TIPO_LABELS[tipo]) : tipo), state: String(avvisoEmissione(state) ?? "") })}</AlertDialogDescription>
                    {/* La numerazione, finché si è in tempo: dopo l'emissione il numero è bloccato
                        (16/11/2026). Fuori dalla descrizione, che è un <p>. */}
                    <AvvisoNumerazione companyId={companyId} tipo={state.tipo} anno={annoEmissione} />
                    {/* Fine mese: la fattura si data 30/11 anche se la emetti il 1º dicembre. */}
                    {emissioneConDataOdierna(state) && (
                      <ScegliDataEmissione valore={dataEmissione} onChange={setDataEmissione} disabled={isEmitting} />
                    )}
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
                    <AlertDialogAction onClick={() => onEmetti(emissioneConDataOdierna(state) ? dataEmissione : undefined)} disabled={isSaving || isEmitting || !canEmit || (validationErrorCount ?? 0) > 0}>
                      {isEmitting ? t("Emissione in corso…") : t("Emetti documento")}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </>
          )}

          {/* Converti in Fattura — visibile per proforma/preventivo emesse */}
          {!isBozza && ["proforma", "preventivo"].includes(state.tipo) && state.stato !== "annullata" && onConvertToFattura && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  size="sm"
                  className="h-8 gap-1.5 shadow-sm bg-emerald-600 hover:bg-emerald-700 text-white"
                  disabled={isConvertLoading}
                >
                  {isConvertLoading
                    ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    : <FileText className="h-3.5 w-3.5" />
                  }
                  <span className="hidden sm:inline">{t("Converti in Fattura")}</span>
                  <span className="sm:hidden">{t("Fattura")}</span>
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t("Convertire in fattura?")}</AlertDialogTitle>
                  <AlertDialogDescription>{t("Verrà creata una nuova fattura con gli stessi dati di {valore} N° {numero}. Il documento originale verrà segnato come annullato.", { valore: (TIPO_LABELS[tipo] ? t(TIPO_LABELS[tipo]) : tipo), numero: String(state.numero ?? "") })}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
                  <AlertDialogAction onClick={onConvertToFattura} className="bg-emerald-600 hover:bg-emerald-700">
                    {t("Converti in Fattura")}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}

        </div>
      </div>

      {/* La fattura verso lo SDI: fase, cosa vuol dire, cosa fare. */}
      <SdiStatoBanner
        doc={state}
        tipoLabel={TIPO_LABELS[tipo] ?? tipo}
        onInvia={authorization&&!authorization.send?undefined:onInviaSDI}
        isInvio={isInviaSDILoading}
        onAggiorna={authorization&&!authorization.recover&&state.stato==="in_invio"?undefined:onAggiornaStatoSdi}
        isAggiorna={isAggiornaStatoLoading}
        onScaricaXml={isMobile||!canExport ? undefined : onDownloadXML}
        variante="barra"
      />
    </>
  );
}
