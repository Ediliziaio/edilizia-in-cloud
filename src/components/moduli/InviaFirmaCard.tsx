import { emailVera } from "@/lib/preventivatore/selezionaCliente";
import { FaseCommerciale } from "@/components/marketing/preventivi/FaseCommerciale";
import {RiepilogoCommerciale} from "./RiepilogoCommerciale";
import { DEMO_COMPANY_2_ID } from "@/lib/constants/demoCompany";
import { ControlloPreventivo } from "./ControlloPreventivo";
import { verificaInvio } from "@/lib/preventivi/verificaOfferta";
/**
 * InviaFirmaCard — ciclo di chiusura per i preventivi dei MODULI.
 *
 * Montata nello StepPdf degli 8 wizard: prepara la quote-ombra (quoteBridge),
 * invia l'email di firma col flusso esistente (send-quote-signature) e mostra
 * lo stato vivo (inviata → vista → firmata) con link copiabile. Da qui in poi
 * il reminder di scadenza (quote-expiry-reminder, cron) è automatico.
 *
 * Sul telefono la card sparisce: resta una riga con lo stato e le azioni
 * scendono nella barra in basso del passo — indietro, PDF (da guardare o da
 * mandare con WhatsApp, Mail…) e «Invia per firma».
 */
import { ModuleQuoteWhatsappAction } from "@/components/whatsapp-locale/ModuleQuoteWhatsappAction";
import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Send, Loader2, Copy, CheckCircle2, Eye, PenLine, Clock, Link2, Lock, XCircle } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useIsMobile } from "@/hooks/use-mobile";
import { usePermissions } from "@/hooks/usePermissions";
import { condividiLink } from "@/lib/mobile/condividiFile";
import { cn } from "@/lib/utils";
import { emailSembraAziendale, partitaIvaValida } from "@/lib/fea/tipoFirmatario";
import { conClausoleDelDocumento } from "@/lib/fea/clausoleDelDocumento";
import { chiaveContrattoModulo, type ModuloCommessa } from "@/lib/moduli/convertiInCommessa";
import { ChiediSeInviato } from "@/components/moduli/ChiediSeInviato";
import { statoDocumentoModulo } from "@/lib/preventivi/faseCommerciale";
import { BarraInvioMobile } from "@/components/moduli/BarraInvioMobile";
import { FRASI_OFFERTA_MODULO, esitoOffertaModulo } from "@/lib/moduli/esitoOffertaModulo";
import {
  getModuleQuote, upsertModuleQuote, sendModuleQuoteSignature, signatureLink, resolveModuleSignatureLink,
  firmatariDelPreventivo,
  type ModuleQuoteInput, type ModuleQuoteRow,
} from "@/lib/moduli/quoteBridge";
import { CosaRiceve, ErroreCampo } from "@/components/fea/CosaRiceve";
import { erroreEmail, erroreTelefono } from "@/lib/fea/richiediFirmaValidation";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

export interface PropsInvio {
  commerciale?: import("@/lib/preventivi/controlliCommerciali").DatiCommerciali;
  nomeModello?: string | null;
  companyId: string;
  moduleKey: ModuloCommessa | "computo";
  statoProgetto?: string;
  /** Il numero già scritto sul documento: il preventivo prende quello, se è libero. */
  numeroDocumento?: string | null;
  progettoId: string;
  titolo: string;
  clientName: string;
  clientEmail?: string | null;
  clientPhone?: string | null;
  subtotal: number;
  vatAmount: number;
  total: number;
  validityDays?: number;
  /** Impagina il documento. Solo per la firma si includono sempre le condizioni. */
  generaPdfBlob: (destinazione: "copia" | "firma") => Promise<Blob>;
  /** I preventivi a computo devono salvare anche le righe e le rate prima della firma. */
  preparaPreventivo?: (input: ModuleQuoteInput) => Promise<{ id: string }>;
  /** Es. computo vuoto: blocca l'invio con motivo (niente PDF vuoto al cliente). */
  disabled?: boolean;
  disabledReason?: string;
  /** Il PDF si può già generare (di solito: il computo ha voci). Di base vale `!disabled`. */
  pdfDisponibile?: boolean;
  /** Telefono: con questa la card disegna la barra in basso del passo (indietro · PDF · invia). */
  onIndietro?: () => void;
  /** Quante volte il passo ha scaricato il PDF: dopo ogni scarico si chiede se va al cliente. */
  scaricato?: number;
  /** Preventivo cointestato: firma online anche il secondo intestatario. */
  cointestatario?: { nome: string; email?: string | null; telefono?: string | null } | null;
}

const SERVE_IL_PERMESSO = "Per mandarlo al cliente serve il permesso di modificare i preventivi.";

export function InviaFirmaCard(props: PropsInvio) {
  const demo = import.meta.env.DEV && import.meta.env.VITE_UFFICIO_LOCAL_COPY === "1" && props.companyId === DEMO_COMPANY_2_ID;
  const t = useT();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const campi = useId();
  const isMobile = useIsMobile();
  // Mandare il preventivo al cliente richiede di poterlo modificare (26/09/2026): la
  // copia di firma si scrive coi Preventivi e send-quote-signature lo pretende.
  const permessi = usePermissions();
  const senzaPermesso = !permessi.isLoading && !permessi.canEditPreventivi;
  const [working, setWorking] = useState(false);
  const [consegnatoDalTelefono, setConsegnatoDalTelefono] = useState(0);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [email, setEmail] = useState(emailVera(props.clientEmail) ?? "");
  const noteInvio = verificaInvio(props,email);
  const [telefono, setTelefono] = useState(props.clientPhone ?? "");
  const [messaggio, setMessaggio] = useState("");
  const [mostraErrori, setMostraErrori] = useState(false);
  // Privato o azienda: un'impresa non ha il recesso di 14 giorni, e la pagina di firma non glielo deve chiedere.
  const [chiFirma, setChiFirma] = useState<"privato" | "azienda">("privato");
  const [ragioneSociale, setRagioneSociale] = useState("");
  const [partitaIva, setPartitaIva] = useState("");
  const co = props.cointestatario?.nome?.trim() ? props.cointestatario : null;
  const [coEmail, setCoEmail] = useState(co?.email ?? "");
  const [coTelefono, setCoTelefono] = useState(co?.telefono ?? "");

  // Quote-ombra collegata al progetto (null = mai preparata). React Query:
  // niente fetch-in-effect e refetch pulito dopo l'invio.
  const { data: quote = null, isLoading: loading, isError: erroreFirma, refetch } = useQuery<ModuleQuoteRow | null>({
    queryKey: ["module-quote", props.companyId, props.moduleKey, props.progettoId],
    enabled: !!props.companyId && !!props.progettoId,
    refetchInterval: ({ state }) => state.data?.sent_at && !esitoOffertaModulo(state.data) ? 15_000 : false,
    refetchOnWindowFocus: "always",
    refetchOnMount: "always",
    queryFn: () => getModuleQuote(props.companyId, props.moduleKey, props.progettoId),
  });
  // Chi deve firmare l'ultimo invio e chi l'ha già fatto (due, se cointestato).
  const { data: firmatari = [], refetch: refetchFirmatari } = useQuery({
    queryKey: ["module-quote-firmatari", quote?.id, quote?.sent_at],
    enabled: !!quote?.id && !!quote?.sent_at,
    queryFn: () => firmatariDelPreventivo(quote!.id),
  });
  const refresh = async () => {
    await refetch();
    if (props.moduleKey !== "computo") {
      void queryClient.invalidateQueries({ queryKey: chiaveContrattoModulo(props.moduleKey, props.progettoId) });
    }
    await refetchFirmatari();
  };
  // Offerta già decisa dal cliente (firmata, rifiutata) o chiusa: non si rimanda per la firma.
  const esito = esitoOffertaModulo(quote);

  const handleInvia = async () => {
    if (demo) return;
    if (!user?.id) { toast.error(t("Utente non autenticato")); return; }
    if (esito) { toast.error(FRASI_OFFERTA_MODULO[esito]); return; }
    if (erroreEmail(email) || erroreTelefono(telefono) || (co && (erroreEmail(coEmail) || erroreTelefono(coTelefono)))) { setMostraErrori(true); return; }
    if (co && coEmail.trim().toLowerCase() === email.trim().toLowerCase()) { toast.error(t("Il cointestatario deve avere un'email diversa da quella del cliente")); return; }
    if (props.total <= 0) { toast.error(t("Il preventivo non ha un totale: completa il computo")); return; }
    if (chiFirma === "azienda" && !partitaIvaValida(partitaIva)) { toast.error(t("La partita IVA ha 11 cifre: correggila o lasciala vuota")); return; }
    setWorking(true);
    try {
      // Le clausole da approvare a parte si leggono dal PDF stesso: il cliente approva quelle del suo contratto.
      const { risultato: pdfBlob, clausole, campiNonValidi } = await conClausoleDelDocumento(() => props.generaPdfBlob("firma"));
      if (campiNonValidi.length > 0) {
        throw new Error(t("Nel contratto c'è un dato scritto male: {campi}. Correggilo o lascialo vuoto.", { campi: campiNonValidi.join(", ") }));
      }
      const row = await (props.preparaPreventivo ?? upsertModuleQuote)({
        companyId: props.companyId,
        userId: user.id,
        moduleKey: props.moduleKey,
        progettoId: props.progettoId,
        titolo: props.titolo,
        clientName: props.clientName,
        clientEmail: email.trim(),
        clientPhone: telefono.trim() || null,
        clientTipo: chiFirma,
        clientCompany: chiFirma === "azienda" ? ragioneSociale.trim() || null : null,
        clientVat: chiFirma === "azienda" ? partitaIva.trim() || null : null,
        subtotal: props.subtotal,
        vatAmount: props.vatAmount,
        total: props.total,
        validityDays: props.validityDays ?? 30,
        pdfBlob,
        numeroDocumento: props.numeroDocumento,
      });
      const esitoInvio = await sendModuleQuoteSignature(row.id, email.trim(), props.clientName, messaggio.trim() || undefined, telefono.trim() || undefined,
        co ? { nome: co.nome.trim(), email: coEmail.trim(), telefono: coTelefono.trim() || null } : null, clausole);
      if (co && esitoInvio.invitoCointestatarioInviato === false) {
        // La richiesta del cointestatario c'è, la sua email no: serve dirlo, non fingere che siano partite due email.
        toast.warning(t("Inviato al cliente, ma non al cointestatario"), {
          description: t("L'email a {coEmail} non è partita. Copia il link di {nome} da qui sotto e mandaglielo tu.", { coEmail: coEmail.trim(), nome: String(co.nome ?? "") }),
        });
      } else {
        toast.success(t("Preventivo inviato per firma"), {
          description: co
            ? t("Email a {email} e a {coEmail}: è accettato quando firmano tutti e due.", { email: email.trim(), coEmail: coEmail.trim() })
            : t("Email a {email} · il reminder di scadenza è automatico.", { email: email.trim() }),
        });
      }
      setDialogOpen(false);
      await refresh();
    } catch (e) {
      toast.error(t("Invio non riuscito"), { description: e instanceof Error ? e.message : t("Riprova.") });
      // Il server può aver detto di no perché il cliente ha deciso mentre la pagina era aperta:
      // si rilegge lo stato e, se l'offerta è chiusa, la finestra d'invio non ha più senso.
      const { data: aggiornata } = await refetch();
      if (esitoOffertaModulo(aggiornata)) setDialogOpen(false);
    } finally {
      setWorking(false);
    }
  };

  const apriInvio = () => {
    if (senzaPermesso) {
      toast.error(t(SERVE_IL_PERMESSO));
      return;
    }
    if (props.disabled) {
      toast.error(props.disabledReason || t("Completa il preventivo per poterlo inviare."));
      return;
    }
    // Riallinea l'email al valore corrente del cliente ad ogni apertura:
    // se il venditore l'ha compilata/cambiata in un altro step, il dialog
    // non deve mostrare il valore vecchio catturato al mount.
    const emailCliente = emailVera(props.clientEmail);
    if (emailCliente && !email.trim()) setEmail(emailCliente);
    if (co?.email && !coEmail.trim()) setCoEmail(co.email);
    if (co?.telefono && !coTelefono.trim()) setCoTelefono(co.telefono);
    setDialogOpen(true);
  };

  const errore = (testo: string | null) => (mostraErrori && testo ? t(testo) : null);

  const linkFirma = async () => {
    if (!quote) return null;
    const link = (await resolveModuleSignatureLink(quote.id))
      ?? (quote.signature_token ? signatureLink(quote.signature_token) : null);
    if (!link) toast.error(t("Nessun link di firma: invia prima il preventivo"));
    return link;
  };

  const copiaLink = async () => {
    const link = await linkFirma();
    if (!link) return;
    await navigator.clipboard.writeText(link);
    toast.success(t("Link di firma copiato"));
  };

  // Dal telefono il link si manda col foglio di condivisione: WhatsApp in un tocco.
  const mandaLink = async () => {
    const link = await linkFirma();
    if (!link) return;
    const esito = await condividiLink(link, props.titolo);
    if (esito === "non-supportato") {
      await navigator.clipboard.writeText(link);
      toast.success(t("Link di firma copiato"));
    } else if (esito === "serve-un-tocco") {
      toast.success(t("Link di firma pronto"), {
        action: { label: t("Manda"), onClick: () => { void condividiLink(link, props.titolo); } },
        duration: 10000,
      });
    }
  };

  const firmatiDelGruppo = firmatari.filter((f) => f.stato === "firmato").length;
  // Modificato dopo l'invio: il vecchio link non fa più firmare, quindi non si offre da copiare.
  const daRimandare = !esito && quote?.status === "bozza" && !!quote.sent_at;
  const parziale = !esito && !daRimandare && firmatari.length > 1 && firmatiDelGruppo > 0;
  const stato = parziale
    ? { label: t("Firmato {firmatiDelGruppo} di {n}", { firmatiDelGruppo: String(firmatiDelGruppo ?? ""), n: firmatari.length }), icon: PenLine, cls: "bg-orange-100 text-orange-800" }
    : esito === "accettata"
    ? { label: t("Firmato dal cliente"), icon: PenLine, cls: "bg-emerald-100 text-emerald-800" }
    : esito === "rifiutata"
    ? { label: t("Rifiutato dal cliente"), icon: XCircle, cls: "bg-red-100 text-red-800" }
    : esito === "convertita"
    ? { label: t("Diventato commessa"), icon: CheckCircle2, cls: "bg-emerald-100 text-emerald-800" }
    : esito === "annullata"
    ? { label: t("Annullato"), icon: XCircle, cls: "bg-slate-100 text-slate-700" }
    : daRimandare
      ? { label: t("Modificato dopo l'invio: da rimandare"), icon: Send, cls: "bg-orange-100 text-orange-800" }
    : quote?.viewed_at
      ? { label: t("Visto dal cliente"), icon: Eye, cls: "bg-sky-100 text-sky-800" }
      : quote?.sent_at
        ? { label: t("Inviato — in attesa"), icon: Clock, cls: "bg-orange-100 text-orange-800" }
        : null;

  const dialogInvio = (
    <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
      <DialogContent struttura="scorrevole" className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("Invia per firma")}</DialogTitle>
          <DialogDescription className="max-sm:sr-only">
            {t("Controlla i dati: niente parte finché non premi «Invia ora». Allora {nome} riceve il PDF aggiornato e il link di firma.", { nome: props.clientName || t("il cliente") })}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <div className="mb-3 rounded-lg border p-3 text-xs" aria-live="polite">
              <strong>{t("Controllo prima dell’invio")}</strong>
              <p>{props.clientName} · {props.total.toLocaleString("it-IT",{style:"currency",currency:"EUR"})} · {props.validityDays ?? 30} {t("giorni")}</p>
              <RiepilogoCommerciale dati={props.commerciale} totale={props.total}/>
              {noteInvio.map(n=><p key={n} className="text-orange-800">{t(n)}</p>)}
            </div>
            <Label htmlFor={`${campi}-email`}>{t("Email del cliente")}</Label>
            <Input
              id={`${campi}-email`}
              type="email"
              autoComplete="email"
              className="mt-1 min-h-11"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="cliente@esempio.it"
              aria-describedby={`${campi}-email-errore`}
            />
            <ErroreCampo id={`${campi}-email-errore`}>{errore(erroreEmail(email))}</ErroreCampo>
          </div>
          <div className="space-y-2">
            <Label className="text-xs">{t("Chi firma")}</Label>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t("Chi firma")}>
              {(["privato", "azienda"] as const).map((v) => (
                <Button key={v} type="button" role="radio" aria-checked={chiFirma === v} size="sm" className="min-h-11"
                  variant={chiFirma === v ? "scelta" : "outline"} onClick={() => setChiFirma(v)}>
                  {v === "privato" ? t("Privato") : t("Azienda (con P.IVA)")}
                </Button>
              ))}
            </div>
            {chiFirma === "privato" && emailSembraAziendale(email) && (
              <p className="text-[11px] text-orange-800">{t("L'email sembra di un'azienda: se firma per un'impresa scegli «Azienda», così non gli chiediamo il recesso di 14 giorni dei consumatori.")}</p>
            )}
            {chiFirma === "privato" && !emailSembraAziendale(email) && (
              <p className="text-[11px] text-muted-foreground">{t("Al privato la pagina di firma mostra anche il diritto di recesso di 14 giorni.")}</p>
            )}
            {chiFirma === "azienda" && (
              <div className="grid gap-2 sm:grid-cols-2">
                <Input className="h-9" value={ragioneSociale} onChange={(e) => setRagioneSociale(e.target.value)} placeholder={t("Ragione sociale")} aria-label={t("Ragione sociale")} />
                <Input className="h-9" value={partitaIva} onChange={(e) => setPartitaIva(e.target.value)} placeholder={t("Partita IVA (facoltativa)")} aria-label={t("Partita IVA")} inputMode="numeric" />
              </div>
            )}
          </div>
          {co && (
            <div className="space-y-2 rounded-lg border p-3">
              <p className="text-xs font-medium">{t("Firma anche {nome} (cointestatario)", { nome: String(co.nome ?? "") })}</p>
              <div>
                <Label htmlFor={`${campi}-co-email`}>{t("Email del cointestatario")}</Label>
                <Input id={`${campi}-co-email`} type="email" className="mt-1 min-h-11" value={coEmail} onChange={(e) => setCoEmail(e.target.value)} placeholder="cointestatario@esempio.it" aria-describedby={`${campi}-co-email-errore`} />
                <ErroreCampo id={`${campi}-co-email-errore`}>{errore(erroreEmail(coEmail))}</ErroreCampo>
              </div>
              <div>
                <Label htmlFor={`${campi}-co-telefono`}>{t("Cellulare del cointestatario (opzionale)")}</Label>
                <Input id={`${campi}-co-telefono`} type="tel" inputMode="tel" className="mt-1 min-h-11" value={coTelefono} onChange={(e) => setCoTelefono(e.target.value)} placeholder="333 123 4567" aria-describedby={`${campi}-co-telefono-errore`} />
                <ErroreCampo id={`${campi}-co-telefono-errore`}>{errore(erroreTelefono(coTelefono))}</ErroreCampo>
              </div>
              <p className="text-[11px] text-muted-foreground">{t("Ognuno riceve il suo link: il preventivo è accettato quando firmano tutti e due.")}</p>
            </div>
          )}
            <div>
              <Label htmlFor={`${campi}-telefono`}>{t("Cellulare (opzionale)")}</Label>
              <Input id={`${campi}-telefono`} type="tel" inputMode="tel" autoComplete="tel" className="mt-1 min-h-11"
                value={telefono} onChange={(e) => setTelefono(e.target.value)} placeholder="333 123 4567" aria-describedby={`${campi}-telefono-errore`} />
              <ErroreCampo id={`${campi}-telefono-errore`}>{errore(erroreTelefono(telefono))}</ErroreCampo>
              <p className="mt-1 text-xs text-muted-foreground">{t("Il codice può arrivare anche via SMS se l'azienda ha credito.")}</p>
            </div>
          <details className="rounded-lg border px-3">
            <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">{t("Opzioni di invio")}</summary>
            <div className="space-y-3 pb-3">
              <div>
                <Label htmlFor={`${campi}-messaggio`}>{t("Messaggio (opzionale)")}</Label>
                <Input id={`${campi}-messaggio`} className="mt-1 min-h-11" value={messaggio} onChange={(e) => setMessaggio(e.target.value)} />
              </div>
            </div>
          </details>
          <CosaRiceve telefono={telefono} />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setDialogOpen(false)} disabled={working} className="max-sm:hidden">{t("Annulla")}</Button>
          <Button onClick={() => void handleInvia()} disabled={working} className="min-h-11">
            {working ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Send className="h-4 w-4 mr-1.5" />}
            {t("Invia ora")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  const whatsappPdf = <ModuleQuoteWhatsappAction {...props}
    clientTipo={chiFirma} clientCompany={chiFirma === "azienda" ? ragioneSociale.trim() || null : null}
    clientVat={chiFirma === "azienda" ? partitaIva.trim() || null : null}
    validityDays={props.validityDays ?? 30} closed={!!esito} savedQuoteId={quote?.id} onPrepared={refresh} />;

  const controllo = <ControlloPreventivo {...props}
    key={JSON.stringify([user?.id, props.companyId, props.moduleKey, props.progettoId, props.clientName, props.clientEmail, props.cointestatario, props.total, props.subtotal, props.vatAmount, props.validityDays, props.nomeModello])}
    utente={user?.id} demo={demo} mobile={demo && isMobile && !!props.onIndietro}
    abilitato={!!user?.id && !loading && !permessi.isLoading && !senzaPermesso && !esito} />;
  if (demo && !(isMobile && props.onIndietro)) {
    return <div className="flex flex-wrap items-center gap-2 rounded-lg border p-3 text-xs">
      {controllo}
      <span>{props.disabled ? props.disabledReason : senzaPermesso ? t(SERVE_IL_PERMESSO) : esito ? FRASI_OFFERTA_MODULO[esito] : t("Solo prova locale")}</span>
    </div>;
  }
  const progettoAperto = props.moduleKey === "computo" || ["bozza", "da_consegnare", "consegnato", "in_valutazione"].includes(props.statoProgetto ?? "");
  const faseCommerciale = progettoAperto && !demo && !loading && !erroreFirma && !esito && permessi.canEditPreventivi && !permessi.solaLettura && (
    <FaseCommerciale companyId={props.companyId} id={props.progettoId}
      computo={props.moduleKey === "computo"} modulo={props.moduleKey === "computo" ? undefined : props.moduleKey}
      status={quote?.status ?? "bozza"} disabilitato={props.moduleKey === "computo" && props.disabled} />
  );
  const scaricato = (props.scaricato ?? 0) + consegnatoDalTelefono;
  const chiediSeInviato = scaricato > 0 && props.moduleKey !== "computo" && progettoAperto && !demo && !loading && !erroreFirma && !esito && (
    <ChiediSeInviato companyId={props.companyId} id={props.progettoId} modulo={props.moduleKey}
      statoDocumento={statoDocumentoModulo(props.statoProgetto, quote)} cliente={props.clientName} titolo={props.titolo} scaricato={scaricato} />
  );
  if (isMobile && props.onIndietro) {
    const pdfDisponibile = props.pdfDisponibile ?? !props.disabled;
    return (
      <>
        {faseCommerciale}
        {stato && (
          <div className={cn("flex items-center gap-2 rounded-xl px-3 py-2", stato.cls)}>
            <stato.icon className="h-4 w-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
              {stato.label}
              {quote?.signed_at && t(" il {valore}", { valore: new Date(quote.signed_at).toLocaleDateString(intlCampo()) })}
            </span>
            {!esito && !daRimandare && (quote?.sent_at || quote?.signature_token) && !senzaPermesso && (
              <Button
                variant="ghost"
                size="sm"
                className="tap-compact -my-1 h-8 gap-1.5 px-2 text-xs"
                onClick={() => { void mandaLink(); }}
              >
                <Link2 className="h-3.5 w-3.5" /> {t("Link firma")}
              </Button>
            )}
          </div>
        )}

        {!demo && <>{controllo}{whatsappPdf}</>}
        <BarraInvioMobile
          onIndietro={props.onIndietro}
          titolo={props.titolo}
          onConsegnato={() => setConsegnatoDalTelefono((n) => n + 1)}
          generaPdf={() => props.generaPdfBlob("copia")}
          pdfBloccato={pdfDisponibile ? null : props.disabledReason || t("Completa il preventivo per generare il PDF.")}
        >
          {demo ? controllo : esito === "accettata" ? (
            <Button disabled className="h-11 flex-1 gap-1.5 bg-emerald-600">
              <CheckCircle2 className="h-4 w-4" /> {t("Firmato")}
            </Button>
          ) : esito ? (
            <Button disabled variant="secondary" className="h-11 flex-1 gap-1.5">
              <XCircle className="h-4 w-4" />
              {esito === "rifiutata" ? t("Rifiutato") : esito === "convertita" ? t("Diventato commessa") : t("Annullato")}
            </Button>
          ) : (
            <Button
              className={cn("h-11 flex-1 gap-1.5 bg-orange-500 hover:bg-orange-600", (props.disabled || senzaPermesso) && "opacity-60")}
              disabled={loading || working}
              onClick={apriInvio}
            >
              {working ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {quote?.sent_at ? t("Reinvia") : t("Invia per firma")}
            </Button>
          )}
        </BarraInvioMobile>
        {dialogInvio}
        {chiediSeInviato}
      </>
    );
  }

  // Da computer lo stato commerciale sta nella testata (StatoCommercialeModulo); dal telefono il computo lo tiene qui.
  return (
    <>
    {props.moduleKey === "computo" && isMobile && faseCommerciale}
    {chiediSeInviato}
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5">
            <Send className="h-4 w-4 text-orange-600" />
            {t("Invia e fai firmare online")}
          </span>
          {stato && (
            <Badge className={`text-[10px] ${stato.cls}`} variant="secondary">
              <stato.icon className="h-3 w-3 mr-1" />
              {stato.label}
            </Badge>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {controllo}
        {whatsappPdf}
        <p className="text-xs text-muted-foreground lg:block max-lg:hidden">
          {t("Il cliente riceve il PDF e un link per firmare online.")}
        </p>
        {props.disabled && (
          <p className="text-[11px] text-orange-700 flex items-center gap-1">
            <Clock className="h-3 w-3 shrink-0" />
            {props.disabledReason || t("Completa il preventivo per poterlo inviare.")}
          </p>
        )}
        {senzaPermesso && (
          <p className="text-[11px] text-orange-700 flex items-center gap-1">
            <Lock className="h-3 w-3 shrink-0" />
            {t(SERVE_IL_PERMESSO)}
          </p>
        )}
        {esito && (
          <p className="text-[11px] text-muted-foreground flex items-center gap-1">
            <Lock className="h-3 w-3 shrink-0" />
            {FRASI_OFFERTA_MODULO[esito]}
          </p>
        )}
        {firmatari.length > 1 && (
          <ul className="space-y-1 rounded-md border bg-background p-2 text-xs">
            {firmatari.map((f) => (
              <li key={f.link} className="flex items-center justify-between gap-2">
                <span className="truncate">{f.nome}</span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className={f.stato === "firmato" ? "text-emerald-700" : f.stato === "rifiutato" ? "text-red-700" : "text-muted-foreground"}>
                    {f.stato === "firmato" ? t("Firmato") : f.stato === "rifiutato" ? t("Rifiutato") : f.stato === "in_attesa" ? t("In attesa") : t("Chiuso")}
                  </span>
                  {f.stato === "in_attesa" && !senzaPermesso && (
                    <Button size="sm" variant="ghost" className="h-6 px-1.5 text-[11px]"
                      onClick={() => { void navigator.clipboard.writeText(f.link).then(() => toast.success(t("Link di {nome} copiato", { nome: String(f.nome ?? "") }))); }}>
                      <Copy className="h-3 w-3 mr-1" /> {t("Link")}
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            className="h-8"
            disabled={loading || working || props.disabled || senzaPermesso || permessi.isLoading || !!esito}
            onClick={apriInvio}
          >
            {working ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Send className="h-3.5 w-3.5 mr-1.5" />}
            {quote?.sent_at ? t("Reinvia aggiornato") : t("Invia per firma")}
          </Button>
          {!daRimandare && (quote?.sent_at || quote?.signature_token) && !senzaPermesso && (
            <Button size="sm" variant="outline" className="h-8" onClick={() => { void copiaLink(); }}>
              <Copy className="h-3.5 w-3.5 mr-1.5" /> {t("Copia link firma")}
            </Button>
          )}
          {quote?.signed_at && (
            <span className="flex items-center gap-1 text-xs text-emerald-700 font-medium">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {new Date(quote.signed_at).toLocaleDateString(intlCampo())}
            </span>
          )}
        </div>

        {dialogInvio}
      </CardContent>
    </Card>
    </>
  );
}
