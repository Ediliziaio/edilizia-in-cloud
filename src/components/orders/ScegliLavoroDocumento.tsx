import { useRef, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useOrderAuthorization } from "@/hooks/useOrderAuthorization";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { useCompanyCustomers, type CompanyCustomer } from "@/hooks/useCompanyCustomers";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CommessaCombobox } from "./CommessaCombobox";
import { ClienteCombobox } from "./ClienteCombobox";
import { CreateCustomerDialog } from "./CreateCustomerDialog";
import { AssistenzaCombobox, type AssistenzaScelta } from "./AssistenzaCombobox";
import { ManutenzioneCombobox, type ManutenzioneScelta } from "./ManutenzioneCombobox";
import { creaInterventoDocumento, InterventoDocumentoRifiutato, type NuovoInterventoDocumento } from "@/lib/orders/interventoDocumento";
import { campoWorkDay, shiftWorkDay } from "@/lib/campo/workDay";
import { creaLavoroRapido, LavoroRapidoRifiutato, type NuovoLavoroRapido } from "@/lib/orders/lavoroRapido";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { cn } from "@/lib/utils";
import { PILLOLA, PILLOLA_ATTIVA, PILLOLA_SPENTA, RIGA_PILLOLE } from "@/lib/ui/pillole";

export type DestinazioneDocumento = { tipo: "commessa"; orderId: string; giorno: string }
  | { tipo: "assistenza"; assistenza: AssistenzaScelta; giorno: string };
export type ContestoDocumento = "commessa" | "assistenza" | "manutenzione" | "nuovo";

/** Avvio comune: la scelta del lavoro non obbliga più a creare prima una commessa altrove. */
export function ScegliLavoroDocumento({ open, onOpenChange, titolo, children, trasporti, rendiconto, onContinua, contestoIniziale = "commessa" }: {
  open: boolean; onOpenChange: (v: boolean) => void; titolo: string; children: ReactNode;
  trasporti: boolean; rendiconto?: boolean;
  onContinua: (v: DestinazioneDocumento) => Promise<void> | void;
  contestoIniziale?: ContestoDocumento;
}) {
  const t = useT();
  const qc = useQueryClient();
  const { effectiveCompany } = useAuth();
  const permessi = usePermissions();
  const orderAccess = useOrderAuthorization();
  const limiti = useSubscriptionLimits({ includeUsageCounts: "orders" });
  const [scelta, setContesto] = useState<ContestoDocumento>(contestoIniziale);
  // Tornando a Lavori si ritrova l’intervento, senza applicarlo a un trasporto.
  const contesto = trasporti && (scelta === "assistenza" || scelta === "manutenzione") ? "commessa" : scelta;
  const [commessa, setCommessa] = useState<string | null>(null);
  const [assistenza, setAssistenza] = useState<AssistenzaScelta | null>(null);
  const [manutenzione, setManutenzione] = useState<ManutenzioneScelta | null>(null);
  const [intervento, setIntervento] = useState<AssistenzaScelta | null>(null);
  const [nuovoIntervento, setNuovoIntervento] = useState(false);
  const [lavoroIntervento, setLavoroIntervento] = useState("");
  const [tentativoIntervento, setTentativoIntervento] = useState<NuovoInterventoDocumento | null>(null);
  const tentativoInterventoRef = useRef<NuovoInterventoDocumento | null>(null);
  const interventoCreato = useRef<AssistenzaScelta | null>(null);
  const [cliente, setCliente] = useState("");
  const [extraClienti, setExtraClienti] = useState<CompanyCustomer[]>([]);
  const [nuovoCliente, setNuovoCliente] = useState<string | null>(null);
  const [descrizione, setDescrizione] = useState("");
  const [indirizzo, setIndirizzo] = useState("");
  const [giorno, setGiorno] = useState(() => campoWorkDay());
  // Dopo un errore di rete il tentativo conserva gli stessi dati e lo stesso id:
  // il database restituisce la commessa già creata, senza generarne una seconda.
  const [tentativo, setTentativo] = useState<NuovoLavoroRapido | null>(null);
  const tentativoRef = useRef<NuovoLavoroRapido | null>(null);
  const commessaCreata = useRef<string | null>(null);
  const clienti = useCompanyCustomers(effectiveCompany?.id, open && contesto === "nuovo");
  const opzioniClienti = [...(clienti.data ?? []), ...extraClienti.filter((c) => !clienti.data?.some((x) => x.id === c.id))];
  const puoAssistenza = permessi.canViewTickets && permessi.canEditTickets && (!rendiconto || permessi.canViewCosts);
  const puoManutenzione = puoAssistenza && permessi.canViewManutenzione;
  const scegliCliente = (c: CompanyCustomer) => { setExtraClienti((prev) => [...prev.filter((x) => x.id !== c.id), c]); setCliente(c.id); setNuovoCliente(null); };
  const continua = useMutation({
    mutationFn: async () => {
      if (!giorno) throw new Error(t("Inserisci il giorno del lavoro."));
      if (contesto === "assistenza") {
        if (!assistenza || !puoAssistenza || trasporti) throw new Error(t("Scegli l’assistenza per il documento lavori."));
        await onContinua({ tipo: "assistenza", assistenza, giorno });
      } else if (contesto === "manutenzione") {
        if (!manutenzione || !puoManutenzione || trasporti || !effectiveCompany?.id) throw new Error(t("Scegli la manutenzione per il documento lavori."));
        let scelto = intervento;
        if (nuovoIntervento) {
          const dati = tentativoInterventoRef.current ?? { companyId: effectiveCompany.id, customerId: manutenzione.customer_id, impiantoId: manutenzione.id, descrizione: lavoroIntervento, requestId: crypto.randomUUID() };
          tentativoInterventoRef.current = dati; setTentativoIntervento(dati);
          scelto = interventoCreato.current ?? await creaInterventoDocumento(dati);
          interventoCreato.current = scelto;
          void qc.invalidateQueries({ queryKey: ["interventi-impianto"] });
          void qc.invalidateQueries({ queryKey: ["assistenza-documento-scelta"] });
          void qc.invalidateQueries({ queryKey: ["company-tickets"] });
        }
        if (!scelto || scelto.impianto_id !== manutenzione.id) throw new Error(t("Scegli l’intervento della manutenzione."));
        await onContinua({ tipo: "assistenza", assistenza: scelto, giorno });
      } else {
        let orderId = commessa;
        if (contesto === "nuovo") {
          if (!orderAccess.create || (!tentativo && (limiti.isLoading || !limiti.canCreateOrder))) throw new Error(t("Non puoi creare nuove commesse con il piano attuale."));
          if (!effectiveCompany?.id) throw new Error(t("Seleziona un’azienda prima di continuare."));
          const dati = tentativoRef.current ?? { companyId: effectiveCompany.id, customerId: cliente, descrizione, indirizzo, giorno, requestId: crypto.randomUUID() };
          tentativoRef.current = dati;
          setTentativo(dati);
          orderId = commessaCreata.current ?? await creaLavoroRapido(dati,orderAccess.scoped);
          commessaCreata.current = orderId;
          void qc.invalidateQueries({ queryKey: ["commessa-combobox"] });
          void qc.invalidateQueries({ queryKey: ["orders"] });
          void qc.invalidateQueries({ queryKey: ["prossimo-numero-commessa"] });
          void qc.invalidateQueries({ queryKey: ["order-count", effectiveCompany.id] });
        }
        if (!orderId) throw new Error(t("Scegli la commessa."));
        await onContinua({ tipo: "commessa", orderId, giorno });
      }
    },
    onSuccess: () => {
      onOpenChange(false);
      setContesto(contestoIniziale); setCommessa(null); setAssistenza(null); setCliente("");
      setDescrizione(""); setIndirizzo(""); setGiorno(campoWorkDay()); setTentativo(null);
      commessaCreata.current = null;
      tentativoRef.current = null;
      setManutenzione(null); setIntervento(null); setNuovoIntervento(false); setLavoroIntervento("");
      setTentativoIntervento(null); tentativoInterventoRef.current = null; interventoCreato.current = null;
    },
    onError: (e) => {
      if (e instanceof LavoroRapidoRifiutato && !commessaCreata.current) {
        setTentativo(null); tentativoRef.current = null;
      }
      if (e instanceof InterventoDocumentoRifiutato && !interventoCreato.current) {
        setTentativoIntervento(null); tentativoInterventoRef.current = null;
      }
      toast.error(messaggioErrore(e, t("Documento non aperto. Riprova.")));
    },
  });
  const bloccato = continua.isPending || !!tentativo || !!tentativoIntervento;
  const valido = !!giorno && (contesto === "commessa" ? !!commessa
    : contesto === "assistenza" ? !!assistenza && puoAssistenza && !trasporti
    : contesto === "manutenzione" ? !!manutenzione && puoManutenzione && !trasporti && (nuovoIntervento
      ? !!lavoroIntervento.trim() && lavoroIntervento.trim().length <= 500 && (manutenzione.attivo !== false || !!tentativoIntervento)
      : !!intervento && intervento.impianto_id === manutenzione.id)
    : orderAccess.create && !!cliente && !!descrizione.trim() && descrizione.trim().length <= 500 && (tentativo || (!limiti.isLoading && limiti.canCreateOrder)));
  // Quasi sempre si scrive il lavoro di oggi o di ieri: due tocchi, senza aprire il calendario.
  const oggi = campoWorkDay();
  const ieri = shiftWorkDay(oggi, -1);
  const campoGiorno = <div className="space-y-1.5">
    <div className="flex h-5 items-center justify-between gap-2">
      <Label htmlFor="documento-giorno">{t("Giorno")}</Label>
      <span className="flex gap-3 text-xs">{([[oggi, t("Oggi")], [ieri, t("Ieri")]] as const).map(([g, nome]) =>
        <button key={g} type="button" aria-pressed={giorno === g} onClick={() => setGiorno(g)}
          className={giorno === g ? "font-semibold text-[color:var(--blu)] dark:text-white" : "text-muted-foreground hover:text-foreground"}>{nome}</button>)}</span>
    </div>
    <Input id="documento-giorno" type="date" value={giorno} onChange={(e) => setGiorno(e.target.value)} />
  </div>;
  const interventoScelto = contesto === "assistenza" ? assistenza : contesto === "manutenzione" && !nuovoIntervento ? intervento : null;

  return <>
    <Dialog open={open} onOpenChange={(v) => { if (!continua.isPending) onOpenChange(v); }}>
      <DialogContent data-silvio-passo="scegli-lavoro" className="max-h-[90dvh] overflow-y-auto max-sm:top-[50%] max-sm:w-[calc(100%-1.5rem)] max-sm:rounded-lg sm:max-w-2xl max-sm:[&_button]:min-h-11 max-sm:[&_button]:min-w-11 max-sm:[&_input:not([type=radio])]:h-11" onInteractOutside={(e) => { if (continua.isPending) e.preventDefault(); }} onEscapeKeyDown={(e) => { if (continua.isPending) e.preventDefault(); }}>
        <DialogHeader className="text-left"><DialogTitle>{titolo}</DialogTitle><DialogDescription className="sr-only">{t("Scegli un lavoro esistente oppure parti da cliente e lavorazione.")}</DialogDescription></DialogHeader>
        <fieldset disabled={bloccato} className="min-w-0 space-y-4">
          {children}
          <div role="group" aria-label={t("A cosa si riferisce")} className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-white/15 dark:bg-white/5 max-sm:grid max-sm:grid-cols-2">
            {([["commessa", t("Commessa esistente")], ["assistenza", t("Assistenza")], ["manutenzione", t("Manutenzione")], ["nuovo", t("Nuovo lavoro")]] as const).map(([v, label]) => {
              if ((v === "assistenza" && !puoAssistenza) || (v === "manutenzione" && !puoManutenzione)) return null;
              return <button type="button" key={v} disabled={(v === "assistenza" || v === "manutenzione") && trasporti}
                aria-pressed={contesto === v} className={cn("flex min-h-10 items-center justify-center gap-1 rounded-lg border px-3 text-[13px] font-medium disabled:cursor-not-allowed disabled:opacity-40",
                  contesto === v ? "border-orange-100 bg-orange-50 font-semibold text-[color:var(--blu)] dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-white" : "border-transparent text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10")}
                onClick={() => setContesto(v)}>
                {v === "nuovo" && <Plus aria-hidden className="h-3.5 w-3.5" />}{label}
              </button>;
            })}
          </div>
          {!rendiconto && (contesto === "assistenza" || contesto === "manutenzione") && <p className="text-sm text-muted-foreground">{t("Aprirai il modulo dell’intervento, con firma del tecnico e scelta dello stato finale.")}</p>}
          {contesto === "commessa" ? <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12.5rem]"><div className="min-w-0 space-y-1.5"><Label className="flex h-5 items-center">{t("Commessa")}</Label><CommessaCombobox obbligatoria conDettagli value={commessa} onChange={setCommessa} nessunaLabel={t("Scegli la commessa")} ariaLabel={t("Scegli la commessa")} /></div>{campoGiorno}</div>
            : contesto === "assistenza" ? <div className="space-y-1.5"><Label>{t("Assistenza")}</Label><AssistenzaCombobox value={assistenza} onChange={setAssistenza} />{trasporti && <p role="alert" className="text-sm">{t("Per un’assistenza scegli Lavori.")}</p>}</div>
            : contesto === "manutenzione" ? <div className="space-y-3">
              <div className="space-y-1.5"><Label>{t("Manutenzione")}</Label><ManutenzioneCombobox value={manutenzione} onChange={(v) => { setManutenzione(v); setIntervento(null); if (v.attivo === false) setNuovoIntervento(false); }} /></div>
              {manutenzione && <>
                <div role="group" aria-label={t("Intervento di manutenzione")} className={cn(RIGA_PILLOLE, "flex-wrap overflow-x-visible")}>
                  <button type="button" aria-pressed={!nuovoIntervento} className={cn(PILLOLA, !nuovoIntervento ? PILLOLA_ATTIVA : PILLOLA_SPENTA)} onClick={() => setNuovoIntervento(false)}>{t("Intervento esistente")}</button>
                  <button type="button" disabled={manutenzione.attivo === false} aria-pressed={nuovoIntervento} className={cn(PILLOLA, "disabled:opacity-50", nuovoIntervento ? PILLOLA_ATTIVA : PILLOLA_SPENTA)} onClick={() => setNuovoIntervento(true)}>{t("Nuovo intervento")}</button>
                </div>
                {nuovoIntervento ? <div className="space-y-1.5"><Label htmlFor="documento-intervento">{t("Lavoro da eseguire o eseguito")}</Label><Input id="documento-intervento" value={lavoroIntervento} maxLength={500} onChange={(e) => setLavoroIntervento(e.target.value)} placeholder={t("Es. Manutenzione annuale della caldaia")} /><p className="text-sm text-muted-foreground">{t("Creo l’intervento su questa manutenzione e apro il documento.")}</p></div>
                  : <div className="space-y-1.5"><Label>{t("Intervento di manutenzione")}</Label><AssistenzaCombobox key={manutenzione.id} impiantoId={manutenzione.id} value={intervento} onChange={setIntervento} /></div>}
                {manutenzione.attivo === false && <p role="status" className="text-sm text-muted-foreground">{t("Manutenzione archiviata: puoi usare un intervento esistente.")}</p>}
              </>}
            </div>
            : <div className="space-y-3">
              <div className="space-y-1.5"><Label htmlFor="documento-committente">{t("Committente")}</Label><div className="flex min-w-0 gap-2"><ClienteCombobox id="documento-committente" clienti={opzioniClienti} value={cliente} onChange={setCliente} onNuovo={permessi.canEditCustomers ? setNuovoCliente : undefined} />
                {permessi.canEditCustomers && <Button type="button" variant="outline" onClick={() => setNuovoCliente("")}><Plus className="mr-1 h-4 w-4" />{t("Nuovo cliente")}</Button>}</div>
                {clienti.isLoading && <p role="status" className="text-xs">{t("Caricamento clienti…")}</p>}
                {clienti.isError && <p role="alert" className="text-sm">{t("Clienti non caricati.")} <Button type="button" variant="link" onClick={() => void clienti.refetch()}>{t("Riprova")}</Button></p>}
              </div>
              <div className="space-y-1.5"><Label htmlFor="documento-lavorazione">{t("Lavoro da eseguire o eseguito")}</Label><Input id="documento-lavorazione" value={descrizione} maxLength={500} onChange={(e) => setDescrizione(e.target.value)} placeholder={t("Es. Riparazione urgente della perdita")} /></div>
              <div className="space-y-1.5"><Label htmlFor="documento-indirizzo">{t("Indirizzo del lavoro · facoltativo")}</Label><Input id="documento-indirizzo" value={indirizzo} maxLength={500} onChange={(e) => setIndirizzo(e.target.value)} /></div>
              <p className="text-sm text-muted-foreground">{t("Creo la commessa collegata al documento. Potrai completarla e chiuderla dalla sezione Commesse.")}</p>
              {!limiti.isLoading && !limiti.canCreateOrder && !tentativo && <p role="alert" className="text-sm text-orange-800 dark:text-orange-300">{t("Hai raggiunto il limite di commesse del piano. Puoi usare una commessa o un’assistenza esistente.")}</p>}
            </div>}
          {rendiconto && interventoScelto?.order_id && <p className="text-sm text-muted-foreground">{t("Questo intervento è collegato a una commessa: il rendiconto verrà aperto lì.")}</p>}
          {rendiconto && interventoScelto && !interventoScelto.order_id && <p className="text-sm text-muted-foreground">{t("Se l’intervento ha già un rendiconto, apro quello esistente.")}</p>}
          {(contesto === "nuovo" || (rendiconto && contesto !== "commessa")) && campoGiorno}
        </fieldset>
        {continua.isError && tentativo && <p role="status" className="text-sm">{t("Riprova l’apertura con gli stessi dati: recupero la commessa del tentativo precedente.")}</p>}
        {continua.isError && tentativoIntervento && <p role="status" className="text-sm">{t("Riprova con gli stessi dati: recupero l’intervento del tentativo precedente.")}</p>}
        <DialogFooter><Button type="button" variant="outline" disabled={continua.isPending} onClick={() => onOpenChange(false)}>{t("Annulla")}</Button><Button type="button" data-silvio-passo="continua-lavoro" className="max-sm:h-auto max-sm:whitespace-normal" disabled={!valido || continua.isPending} onClick={() => continua.mutate()}>
          {continua.isPending && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}{contesto === "manutenzione" && nuovoIntervento && !tentativoIntervento ? t("Crea intervento e continua") : contesto === "nuovo" && !tentativo ? t("Crea commessa e continua") : t("Continua")}
        </Button></DialogFooter>
      </DialogContent>
    </Dialog>
    {nuovoCliente !== null && <CreateCustomerDialog key={nuovoCliente} open onOpenChange={(v) => { if (!v) setNuovoCliente(null); }} defaultCreatePortalAccount={false} initialValues={{ fullName: nuovoCliente }}
      onClienteEsistente={scegliCliente} onCustomerCreated={(id, nome, c) => scegliCliente(c ?? { id, first_name: nome, last_name: null })} />}
  </>;
}
