import { stageCommercialUpload } from "@/lib/commercial/storage";
import { emailDaMostrare } from "@/lib/orders/nuovaCommessaProposte";
/**
 * OrderQuickActions — barra azioni rapide della commessa (OrderDetail).
 * Riduce l'attrito operativo: contatta il cliente (un solo popup per email,
 * WhatsApp, SMS, chiamata e PDF), fissa un appuntamento — senza uscire dalla pagina.
 *
 * Le azioni frequenti hanno etichette visibili su tutti gli schermi.
 * Le altre sono raccolte nel menu, senza duplicare le scorciatoie.
 */
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Phone, Receipt, Mail, FileText, CalendarPlus, Loader2, BellRing, UserCog, FolderOpen, StickyNote, PenLine, ChevronDown, Zap, ListPlus, Sparkles, MoreHorizontal, BookOpen, FileDown, Copy, Trash2, Pencil, HardHat, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { useSoftphoneOptional } from "@/components/telephony/SoftphoneProvider";
import { QuickContactSendDialog, type QuickSendChannel } from "@/components/contacts/QuickContactSendDialog";
import { AnteprimaPdfDialog } from "@/components/orders/AnteprimaPdfDialog";
import { AppointmentDialog } from "@/components/appointments/AppointmentDialog";
import { useQueryClient } from "@tanstack/react-query";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DA_FARE } from "@/components/orders/RiquadroNumero";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Customer {
  id?: string | null;
  name: string;
  phone?: string | null;
  email?: string | null;
}

/** Come si toglie l'impedimento a un'azione spenta: dove andare, detto con un verbo. */
interface Rimedio { label: string; onClick: () => void }

interface Props {
  orderId: string;
  orderCode: string | null;
  companyId: string;
  customer: Customer | null;
  /** Commessa interna: un cliente non c'è per scelta, non manca il recapito. */
  senzaCliente?: boolean;
  workAddress?: string | null;
  workCity?: string | null;
  workProvince?: string | null;
  /** Genera il PDF della commessa come blob (fornito da OrderDetail). */
  canSharePdf?: boolean;
  getPdfBlob: () => Promise<{ blob: Blob; filename: string } | null>;
  /** Importo/scadenza da sollecitare (prossima rata non pagata). */
  paymentDue?: { amount: number; dueDate?: string | null; label?: string | null } | null;
  /** Ponte imperativo: l'alert "rata scaduta" di OrderDetail apre il sollecito
   *  precompilato senza duplicarne la logica (ref riempita a ogni render). */
  sollecitoRef?: React.MutableRefObject<(() => void) | null>;
  /** Apre il popup "Responsabile commessa" (chi segue la commessa). */
  onOpenOps?: () => void;
  /**
   * Telefono (06/10/2026): solo le icone di attività, documenti e «Altro»,
   * accanto ai dati della commessa invece di una fila a parte.
   */
  inline?: boolean;
  /** Computer e tablet: bottoni bassi dentro la testata, senza una fascia propria. Dove lo spazio è poco resta l'icona. */
  inTestata?: boolean;
  /** Apre il popup "Documenti e file" della commessa. */
  onOpenFiles?: () => void;
  /** Apre il popup "Note interne" collaborative (thread + chat team di commessa). */
  onOpenNotes?: () => void;
  /** Il puntatore o la tastiera è sull'azione: chi vuole ne prepara la finestra prima del clic. */
  anticipa?: Partial<Record<"files" | "notes" | "invoice", () => void>>;
  /** Apre il popup "Firma digitale" (invio/gestione firma cliente). */
  onOpenFirma?: () => void;
  /** Da telefono «Modifica» sta nel menu: dal computer è un bottone in testata. */
  onModifica?: () => void;
  onOpenRegistro?: () => void;
  onScaricaPdf?: () => void;
  scaricaPdfBusy?: boolean;
  onDuplica?: () => void;
  onElimina?: () => void;
  onCreateInvoice?: () => void;
  invoiceDisabled?: boolean;
  invoiceHint?: string;
  /** Dove si sistema ciò che tiene spente «Contatta» e «Crea fattura». Assente per chi non può farlo. */
  contattaRimedio?: Rimedio;
  invoiceRimedio?: Rimedio;
  onCreateTask?: () => void;
  /** «Affida e manda il contratto» (11/11/2026): voci alle ditte e contratto, da qualunque scheda della commessa. */
  onAffidaDitte?: () => void;
  onApplyPlaybook?: () => void;
  applyingPlaybook?: boolean;
  playbookLabel?: string;
}

const fmtEur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: true }).format(n);

type Attachment = { name: string; size: number; mime: string; storage_path: string };

/** Descrittore di una singola azione rapida (guida sia le pill inline sia il menu). */
type QuickAction = {
  id: string;
  label: string;
  icon: LucideIcon;
  iconClass: string;
  onClick: () => void;
  group: "comunica" | "gestisci" | "pianifica" | "elimina";
  disabled?: boolean;
  /** Motivo dell'indisponibilità o suggerimento (title/tooltip). */
  hint?: string;
  rimedio?: Rimedio;
  /** Da chiamare quando ci si arriva sopra, prima del clic. */
  anticipa?: () => void;
  /** Spinner al posto dell'icona (azioni async). */
  busy?: boolean;
  /** Tinta d'accento: "warning" per il sollecito, "danger" per l'eliminazione. */
  tone?: "default" | "warning" | "danger";
};

export function OrderQuickActions({
  orderId, orderCode, companyId, customer, senzaCliente = false, workAddress, workCity, workProvince, canSharePdf = true, getPdfBlob, paymentDue, onOpenOps, onOpenFiles, onOpenNotes, onOpenFirma, sollecitoRef,
  onCreateTask, onApplyPlaybook, applyingPlaybook = false, playbookLabel,
  onCreateInvoice, invoiceDisabled = false, invoiceHint, contattaRimedio, invoiceRimedio, inline = false, inTestata = false,
  onModifica, onOpenRegistro, onScaricaPdf, scaricaPdfBusy = false, onDuplica, onElimina, onAffidaDitte, anticipa,
}: Props) {
  const t = useT();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const softphone = useSoftphoneOptional();
  const isMobile = useIsMobile();

  const hasPhone = !!customer?.phone && customer.phone.replace(/\D/g, "").length >= 6;
  const customerEmail = emailDaMostrare(customer?.email);
  const hasEmail = !!customerEmail && customerEmail.includes("@");

  const [quickSend, setQuickSend] = useState<{
    open: boolean;
    channel: QuickSendChannel;
    prefill?: { smsText?: string; emailSubject?: string; emailBody?: string; waText?: string };
    attachments?: Attachment[];
  }>({ open: false, channel: "whatsapp" });
  const [apptOpen, setApptOpen] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfDaInviare, setPdfDaInviare] = useState<{ blob: Blob; filename: string } | null>(null);

  const openContact = () =>
    setQuickSend({ open: true, channel: hasEmail ? "email" : "whatsapp", prefill: undefined, attachments: undefined });

  const openSollecito = () => {
    if (!paymentDue || paymentDue.amount <= 0) return;
    const dueStr = paymentDue.dueDate ? ` con scadenza ${new Date(paymentDue.dueDate).toLocaleDateString("it-IT")}` : "";
    const lbl = paymentDue.label ? `(${paymentDue.label}) ` : "";
    const msg = `Buongiorno, le ricordiamo gentilmente il pagamento ${lbl}di ${fmtEur(paymentDue.amount)} relativo alla commessa ${orderCode ?? ""}${dueStr}. Grazie.`;
    setQuickSend({
      open: true,
      channel: hasPhone ? "whatsapp" : "email",
      prefill: { waText: msg, smsText: msg, emailSubject: `Promemoria pagamento — ${orderCode ?? "commessa"}`, emailBody: msg },
      attachments: undefined,
    });
  };

  // Riempita a ogni render: openSollecito cambia identità.
  useEffect(() => {
    if (sollecitoRef) sollecitoRef.current = openSollecito;
    return () => {
      if (sollecitoRef) sollecitoRef.current = null;
    };
  });

  const handleCall = () => {
    if (!customer?.phone) return;
    setQuickSend((s) => ({ ...s, open: false }));
    if (softphone) softphone.startCall(customer.phone, { name: customer.name, contactId: customer.id ?? undefined });
    else window.open(`tel:${customer.phone}`, "_self");
  };

  // Il PDF per il cliente si guarda prima: parte solo dopo l'anteprima.
  const handleSendPdf = async () => {
    if (!user?.id) { toast.error(t("Sessione non valida")); return; }
    setPdfBusy(true);
    try {
      const res = await getPdfBlob();
      if (!res) return; // il toast l'ha già mostrato l'hook PDF
      // Il popup si riapre da solo: col PDF allegato, o come stava se si annulla.
      setQuickSend((s) => ({ ...s, open: false }));
      setPdfDaInviare(res);
    } finally {
      setPdfBusy(false);
    }
  };

  const allegaPdf = async () => {
    if (!user?.id || !pdfDaInviare) return;
    setPdfBusy(true);
    try {
      const res = pdfDaInviare;
      const safe = res.filename.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
      const storagePath = `${user.id}/ordini/${crypto.randomUUID()}-${safe}`;
      await stageCommercialUpload({companyId,bucket:"email-attachments",path:storagePath,sourceType:"order",sourceId:orderId});
      const { error } = await supabase.storage
        .from("email-attachments")
        .upload(storagePath, res.blob, { contentType: "application/pdf", upsert: false });
      if (error) { toast.error(t("Caricamento del PDF fallito")); return; }
      setPdfDaInviare(null);
      setQuickSend({
        open: true,
        channel: "email",
        prefill: {
          emailSubject: `Documenti commessa ${orderCode ?? ""}`.trim(),
          emailBody: `Buongiorno,\nin allegato trova il riepilogo della commessa ${orderCode ?? ""}.\nRestiamo a disposizione per qualsiasi chiarimento.`,
        },
        attachments: [{ name: res.filename, size: res.blob.size, mime: "application/pdf", storage_path: storagePath }],
      });
    } finally {
      setPdfBusy(false);
    }
  };

  // ── Catalogo azioni (l'ordine è quello mostrato nel menu) ──────────────
  const actions: QuickAction[] = [
    // Stessi callback e dialoghi della commessa, accessibili da tutte le tab.
    ...(onCreateTask ? [{ id: "task", label: t("Nuova attività"), icon: ListPlus, iconClass: "text-primary", onClick: onCreateTask, group: "pianifica" as const }] : []),
    ...(onApplyPlaybook ? [{ id: "playbook", label: applyingPlaybook ? t("Applico…") : t("Applica flusso"), icon: Sparkles, iconClass: "text-primary", onClick: onApplyPlaybook, group: "pianifica" as const, disabled: applyingPlaybook, busy: applyingPlaybook, hint: playbookLabel ? t("Crea le attività del flusso {flusso}", { flusso: playbookLabel }) : t("Crea le attività del flusso della commessa") }] : []),
    // Comunica col cliente: email, WhatsApp, SMS, chiamata e PDF stanno nel popup.
    // Senza un cliente (commessa interna) non c'è nessuno da contattare.
    ...(!senzaCliente ? [{ id: "contatta", label: t("Contatta"), icon: Mail, iconClass: "text-violet-600", onClick: openContact, group: "comunica" as const, disabled: !hasPhone && !hasEmail, hint: hasPhone || hasEmail ? t("Email, WhatsApp, SMS, chiamata o invio del PDF") : t("Telefono ed email del cliente mancanti"), rimedio: contattaRimedio }] : []),
    ...(paymentDue && paymentDue.amount > 0 && (hasPhone || hasEmail)
      ? [{ id: "sollecito", label: t("Sollecita pagamento"), icon: BellRing, iconClass: "text-amber-600", onClick: openSollecito, group: "comunica" as const, tone: "warning" as const, hint: t("Sollecita il pagamento di {importo}", { importo: fmtEur(paymentDue.amount) }) }]
      : []),
    // Gestisci commessa
    ...(onAffidaDitte ? [{ id: "affida", label: t("Offerta e contratto subappalto"), icon: HardHat, iconClass: "text-orange-700", onClick: onAffidaDitte, group: "gestisci" as const, hint: t("Voci alle ditte, prezzi e contratto di subappalto in un passaggio") }] : []),
    ...(isMobile && onModifica ? [{ id: "modifica", label: t("Modifica commessa"), icon: Pencil, iconClass: "text-blue-950", onClick: onModifica, group: "gestisci" as const }] : []),
    ...(onOpenFiles ? [{ id: "files", label: t("Documenti"), icon: FolderOpen, iconClass: "text-amber-600", onClick: onOpenFiles, anticipa: anticipa?.files, group: "gestisci" as const, hint: t("Tutti i file: PDF, fatture, allegati commessa e schede articoli") }] : []),
    ...(onOpenFirma ? [{ id: "firma", label: t("Firma"), icon: PenLine, iconClass: "text-blue-600", onClick: onOpenFirma, group: "gestisci" as const, hint: t("Firma digitale: invia il documento al cliente e gestisci la firma") }] : []),
    ...(onOpenNotes ? [{ id: "notes", label: t("Note interne"), icon: StickyNote, iconClass: "text-violet-600", onClick: onOpenNotes, anticipa: anticipa?.notes, group: "gestisci" as const, hint: t("Note interne e chat di team sulla commessa (@menziona i colleghi)") }] : []),
    ...(onOpenOps ? [{ id: "ops", label: t("Responsabile"), icon: UserCog, iconClass: "text-primary", onClick: onOpenOps, group: "gestisci" as const, hint: t("Assegna chi segue questa commessa") }] : []),
    { id: "appt", label: t("Appuntamento"), icon: CalendarPlus, iconClass: "text-indigo-600", onClick: () => setApptOpen(true), group: "gestisci", hint: t("Fissa un appuntamento/sopralluogo/posa per questa commessa") },
    ...(onCreateInvoice ? [{ id: "invoice", label: t("Crea fattura"), icon: Receipt, iconClass: "text-orange-700", onClick: onCreateInvoice, anticipa: anticipa?.invoice, group: "gestisci" as const, disabled: invoiceDisabled, hint: invoiceHint ?? t("Prepara una fattura collegata alla commessa"), rimedio: invoiceRimedio }] : []),
    ...(onOpenRegistro ? [{ id: "registro", label: t("Registro attività"), icon: BookOpen, iconClass: "text-orange-600", onClick: onOpenRegistro, group: "gestisci" as const, hint: t("Chi ha fatto cosa su questa commessa") }] : []),
    // Niente export su telefono.
    ...(!isMobile && onScaricaPdf ? [{ id: "scarica", label: t("Scarica PDF"), icon: FileDown, iconClass: "text-blue-950", onClick: onScaricaPdf, group: "gestisci" as const, disabled: scaricaPdfBusy, busy: scaricaPdfBusy }] : []),
    ...(onDuplica ? [{ id: "duplica", label: t("Duplica"), icon: Copy, iconClass: "text-blue-950", onClick: onDuplica, group: "gestisci" as const }] : []),
    ...(onElimina ? [{ id: "elimina", label: t("Elimina"), icon: Trash2, iconClass: "text-red-600", onClick: onElimina, group: "elimina" as const, tone: "danger" as const }] : []),
  ];

  // Sul telefono una sola riga: attività, documenti, menu. Stessi callback,
  // nessuna funzione rimossa: contatti, fattura e appuntamento stanno nel menu.
  // Al computer tre azioni: documenti e appuntamenti hanno già i loro riquadri nella Panoramica.
  const primaryActions = (isMobile ? ["task", "files"] : ["task", "contatta", "invoice"]).flatMap((id) => actions.filter((a) => a.id === id));
  // Nel menu solo ciò che non è già sulla barra: un gruppo vuoto non mostra il titolo.
  const nelMenu = (gruppo: QuickAction["group"]) => actions.filter((a) => a.group === gruppo && !primaryActions.some((p) => p.id === a.id));
  const comunica = nelMenu("comunica");
  const gestisci = nelMenu("gestisci");
  const pianifica = nelMenu("pianifica");
  const distruttive = nelMenu("elimina");

  const renderMenuItem = (a: QuickAction) => {
    const Icon = a.icon;
    // Spenta ma rimediabile: la voce si tocca e porta a sistemare ciò che manca.
    const rimedio = a.disabled ? a.rimedio : undefined;
    return (
      <DropdownMenuItem
        key={a.id}
        disabled={a.disabled && !rimedio}
        aria-label={a.label}
        aria-description={a.disabled ? [a.hint, rimedio?.label].filter(Boolean).join(" · ") : undefined}
        onSelect={rimedio?.onClick ?? a.onClick}
        onFocus={a.disabled ? undefined : a.anticipa}
        className={cn("min-h-11 gap-2.5 cursor-pointer", a.tone === "warning" && "text-amber-700 focus:text-amber-700", a.tone === "danger" && "text-red-600 focus:text-red-700")}
      >
        {a.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className={cn("h-4 w-4", a.iconClass)} />}
        <span className="min-w-0"><span className="block">{a.label}</span>{a.disabled && a.hint && <span className="block text-[11px] font-normal">{a.hint}</span>}{rimedio && <span className={cn("block text-[11px] font-bold", DA_FARE)}>{rimedio.label}</span>}</span>
      </DropdownMenuItem>
    );
  };

  return (
    <div role="region" aria-label={t("Azioni rapide commessa")} className={inline || inTestata ? "flex shrink-0 items-center" : "bg-white border-b border-gray-100 px-3 sm:px-6 py-2"}>
      <div className={inline || inTestata ? "flex items-center gap-1.5" : "flex items-center gap-1.5 md:flex-wrap md:gap-2"}>
        {primaryActions.map(a => {
          const Icon = a.icon;
          // Nella testata mobile sono icone: una sola azione principale per riga.
          if (inline) return <Button key={a.id} variant="outline" size="icon" onClick={a.onClick} onPointerEnter={a.anticipa} onFocus={a.anticipa} disabled={a.disabled}
            title={a.label} aria-label={a.label}
            className={cn("size-11 shrink-0 border-slate-300 bg-white hover:bg-blue-50", a.id === "task" ? "text-orange-700" : "text-blue-950")}>
            <Icon className="h-4 w-4" aria-hidden="true" />
          </Button>;
          // Spenta: il pulsante resta grigio ma si tocca, e dice perché e dove si sistema. Un suggerimento
          // al solo passaggio del mouse non lo legge chi usa il tablet o la tastiera.
          const spenta = !!a.disabled && !a.busy && !!a.hint;
          const pulsante = <Button variant="outline" onClick={spenta ? undefined : a.onClick} onPointerEnter={spenta ? undefined : a.anticipa} onFocus={spenta ? undefined : a.anticipa} disabled={a.disabled && !spenta} aria-label={a.label}
            aria-description={spenta ? a.hint : undefined}
            className={cn("h-11 min-h-11 w-full min-w-0 gap-1.5 whitespace-nowrap rounded-lg border-slate-300 px-2 text-xs font-semibold md:h-8 md:min-h-8 md:flex-none md:gap-1.5 md:px-2.5 md:py-0 md:text-xs md:[&_svg]:h-3.5 md:[&_svg]:w-3.5",
              a.id === "task" ? "border-orange-200 bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/40 hover:bg-orange-100 hover:text-orange-800" : spenta ? "bg-white text-slate-500 hover:bg-white hover:text-slate-700" : "bg-white text-blue-950 hover:bg-blue-50")}>
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" /><span className={inTestata ? (a.id === "task" ? "max-xl:sr-only" : "max-[1439px]:sr-only") : undefined}>{isMobile && a.id === "task" ? t("Attività") : a.label}</span>
          </Button>;
          return <span key={a.id} title={a.hint ?? a.label} className="flex min-w-0 flex-1 md:flex-none">
            {spenta ? <Popover>
              <PopoverTrigger asChild>{pulsante}</PopoverTrigger>
              <PopoverContent align="end" aria-label={a.label} className="w-72 space-y-2.5 p-3 text-sm">
                <p>{a.hint}</p>
                {a.rimedio && <Button size="sm" className="h-8" onClick={a.rimedio.onClick}>{a.rimedio.label}</Button>}
              </PopoverContent>
            </Popover> : pulsante}
          </span>;
        })}

        {/* Azioni secondarie raggruppate, uguali su desktop e mobile. */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            {inline ? (
              <Button variant="outline" size="icon" aria-label={t("Altre azioni")} title={t("Altre azioni")} className="size-11 shrink-0 border-slate-300 bg-white text-blue-950">
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
              </Button>
            ) : (
            <Button variant="outline" size="sm" aria-label={t("Altre azioni")} className="group h-11 min-h-11 gap-1.5 rounded-lg border-slate-300 px-2 text-xs font-semibold text-blue-950 md:h-8 md:min-h-8 md:gap-1.5 md:px-2.5 md:text-xs">
              {!isMobile && <Zap className="h-3.5 w-3.5 text-primary" />}
              <span className={inTestata ? "max-xl:sr-only" : undefined}>{isMobile ? t("Altro") : t("Altre azioni")}</span>
              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180" />
            </Button>
            )}
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align={inTestata ? "end" : "start"}
            // collisionPadding: lascia respiro dalla bottom-nav mobile;
            // max-h + overflow: se le azioni non entrano, il menu scrolla
            // (prima le ultime finivano sotto la barra e non erano raggiungibili).
            collisionPadding={{ top: 16, right: 16, bottom: isMobile ? 96 : 16, left: 16 }}
            className="w-60 max-h-[min(60vh,26rem)] overflow-y-auto overscroll-contain"
          >
            {pianifica.length > 0 && <>
              <DropdownMenuLabel className="text-[11px] uppercase tracking-wider text-muted-foreground">
                {t("Flusso di lavoro")}
              </DropdownMenuLabel>
              {pianifica.map(renderMenuItem)}
              <DropdownMenuSeparator />
            </>}
            {comunica.length > 0 && <>
              <DropdownMenuLabel className="text-[11px] uppercase tracking-wider text-muted-foreground">
                {t("Comunica col cliente")}
              </DropdownMenuLabel>
              {comunica.map(renderMenuItem)}
              <DropdownMenuSeparator />
            </>}
            <DropdownMenuLabel className="text-[11px] uppercase tracking-wider text-muted-foreground">
              {t("Gestisci commessa")}
            </DropdownMenuLabel>
            {gestisci.map(renderMenuItem)}
            {distruttive.length > 0 && <>
              <DropdownMenuSeparator />
              {distruttive.map(renderMenuItem)}
            </>}
          </DropdownMenuContent>
        </DropdownMenu>

      </div>

      <AnteprimaPdfDialog
        file={pdfDaInviare}
        titolo={t("PDF per il cliente")}
        descrizione={t("Questo è il documento che riceverà: senza costi, margini, fornitori e dati interni. Lo allego all'email solo se confermi.")}
        azione={t("Allega all'email")}
        inCorso={pdfBusy}
        onConferma={() => { void allegaPdf(); }}
        onChiudi={() => { setPdfDaInviare(null); setQuickSend((s) => ({ ...s, open: true })); }}
      />
      {quickSend.open && (hasPhone || hasEmail) && customer && (
        <QuickContactSendDialog
          open={quickSend.open}
          onOpenChange={(v) => setQuickSend((s) => ({ ...s, open: v }))}
          contactId={customer.id ?? null}
          name={customer.name}
          phone={customer.phone}
          email={customerEmail}
          context={`Commessa ${orderCode ?? orderId}`}
          defaultChannel={quickSend.channel}
          prefill={quickSend.prefill}
          initialAttachments={quickSend.attachments}
          orderId={orderId}
          companyWhatsappContext={{ type: "order", id: orderId }}
          companyWhatsappDocument={canSharePdf ? { name: `Commessa-${orderCode || orderId}.pdf`, generate: async () => {
            const result = await getPdfBlob();
            if (!result?.blob) throw new Error("Impossibile generare il PDF cliente della commessa.");
            return result.blob;
          } } : undefined}
          azioniExtra={<>
            {hasPhone && <Button variant="outline" size="sm" onClick={handleCall} className="h-8 gap-1.5 px-2 text-xs" title={t("Chiama {telefono}", { telefono: customer.phone ?? "" })}><Phone className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" /> {t("Chiama")}</Button>}
            {hasEmail && <Button variant="outline" size="sm" disabled={pdfBusy} onClick={() => { void handleSendPdf(); }} className="h-8 gap-1.5 px-2 text-xs" title={t("Guarda il PDF per il cliente e allegalo all'email")}>{pdfBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <FileText className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />} {t("Invia PDF")}</Button>}
          </>}
          onSent={() => {
            queryClient.invalidateQueries({ queryKey: ["order-messages", orderId] });
            queryClient.invalidateQueries({ queryKey: ["reg-sms"] });
            queryClient.invalidateQueries({ queryKey: ["reg-email-out"] });
          }}
        />
      )}

      {apptOpen && (
        <AppointmentDialog
          open={apptOpen}
          onOpenChange={setApptOpen}
          defaultOrderId={orderId}
          showOrderSelect={false}
          defaultAppointmentType="sopralluogo"
          riferimentoTitolo={orderCode ?? "Commessa"}
          defaultAddress={workAddress ?? null}
          defaultCity={workCity ?? null}
          defaultProvince={workProvince ?? null}
          onSaved={() => {
            setApptOpen(false);
            queryClient.invalidateQueries({ queryKey: ["appointments"] });
            queryClient.invalidateQueries({ queryKey: ["linked-appointments", orderId] });
            toast.success(t("Appuntamento creato"));
          }}
        />
      )}
    </div>
  );
}

export default OrderQuickActions;
