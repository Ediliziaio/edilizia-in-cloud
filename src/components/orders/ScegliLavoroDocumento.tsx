import { useRef, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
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
import { campoWorkDay } from "@/lib/campo/workDay";
import { creaLavoroRapido, LavoroRapidoRifiutato, type NuovoLavoroRapido } from "@/lib/orders/lavoroRapido";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { cn } from "@/lib/utils";
import { PILLOLA, PILLOLA_ATTIVA, PILLOLA_SPENTA, RIGA_PILLOLE } from "@/lib/ui/pillole";

export type DestinazioneDocumento = { tipo: "commessa"; orderId: string; giorno: string }
  | { tipo: "assistenza"; assistenza: AssistenzaScelta; giorno: string };

/** Avvio comune: la scelta del lavoro non obbliga più a creare prima una commessa altrove. */
export function ScegliLavoroDocumento({ open, onOpenChange, titolo, children, trasporti, rendiconto, onContinua }: {
  open: boolean; onOpenChange: (v: boolean) => void; titolo: string; children: ReactNode;
  trasporti: boolean; rendiconto?: boolean;
  onContinua: (v: DestinazioneDocumento) => Promise<void> | void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const { effectiveCompany } = useAuth();
  const permessi = usePermissions();
  const limiti = useSubscriptionLimits();
  const [contesto, setContesto] = useState<"commessa" | "assistenza" | "nuovo">("commessa");
  const [commessa, setCommessa] = useState<string | null>(null);
  const [assistenza, setAssistenza] = useState<AssistenzaScelta | null>(null);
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
  const scegliCliente = (c: CompanyCustomer) => { setExtraClienti((prev) => [...prev.filter((x) => x.id !== c.id), c]); setCliente(c.id); setNuovoCliente(null); };
  const continua = useMutation({
    mutationFn: async () => {
      if (!giorno) throw new Error(t("Inserisci il giorno del lavoro."));
      if (contesto === "assistenza") {
        if (!assistenza || !puoAssistenza || trasporti) throw new Error(t("Scegli l’assistenza per il documento lavori."));
        await onContinua({ tipo: "assistenza", assistenza, giorno });
      } else {
        let orderId = commessa;
        if (contesto === "nuovo") {
          if (!permessi.canEditOrders || (!tentativo && (limiti.isLoading || !limiti.canCreateOrder))) throw new Error(t("Non puoi creare nuove commesse con il piano attuale."));
          if (!effectiveCompany?.id) throw new Error(t("Seleziona un’azienda prima di continuare."));
          const dati = tentativoRef.current ?? { companyId: effectiveCompany.id, customerId: cliente, descrizione, indirizzo, giorno, requestId: crypto.randomUUID() };
          tentativoRef.current = dati;
          setTentativo(dati);
          orderId = commessaCreata.current ?? await creaLavoroRapido(dati);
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
      setContesto("commessa"); setCommessa(null); setAssistenza(null); setCliente("");
      setDescrizione(""); setIndirizzo(""); setGiorno(campoWorkDay()); setTentativo(null);
      commessaCreata.current = null;
      tentativoRef.current = null;
    },
    onError: (e) => {
      if (e instanceof LavoroRapidoRifiutato && !commessaCreata.current) {
        setTentativo(null); tentativoRef.current = null;
      }
      toast.error(messaggioErrore(e, t("Documento non aperto. Riprova.")));
    },
  });
  const bloccato = continua.isPending || !!tentativo;
  const valido = !!giorno && (contesto === "commessa" ? !!commessa
    : contesto === "assistenza" ? !!assistenza && puoAssistenza && !trasporti
    : !!cliente && !!descrizione.trim() && descrizione.trim().length <= 500 && (tentativo || (!limiti.isLoading && limiti.canCreateOrder)));

  return <>
    <Dialog open={open} onOpenChange={(v) => { if (!continua.isPending) onOpenChange(v); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" onInteractOutside={(e) => { if (continua.isPending) e.preventDefault(); }} onEscapeKeyDown={(e) => { if (continua.isPending) e.preventDefault(); }}>
        <DialogHeader><DialogTitle>{titolo}</DialogTitle><DialogDescription>{t("Scegli un lavoro esistente oppure parti da cliente e lavorazione.")}</DialogDescription></DialogHeader>
        <fieldset disabled={bloccato} className="min-w-0 space-y-4">
          {children}
          {!rendiconto && contesto === "assistenza" && <p className="text-sm text-muted-foreground">{t("Aprirai il modulo dell’intervento, con firma del tecnico e scelta dello stato finale.")}</p>}
          <div className="space-y-2"><Label>{t("A cosa si riferisce")}</Label><div role="group" aria-label={t("A cosa si riferisce")} className={cn(RIGA_PILLOLE, "flex-wrap overflow-x-visible")}>
            {([["commessa", t("Commessa esistente")], ["assistenza", t("Assistenza")], ["nuovo", t("Nuovo lavoro")]] as const).map(([v, label]) =>
              (v !== "assistenza" || puoAssistenza) && <button type="button" key={v} disabled={v === "assistenza" && trasporti} aria-pressed={contesto === v} className={cn(PILLOLA, "disabled:opacity-50", contesto === v ? PILLOLA_ATTIVA : PILLOLA_SPENTA)} onClick={() => setContesto(v)}>{label}</button>)}
          </div></div>
          {contesto === "commessa" ? <div className="space-y-1.5"><Label>{t("Commessa")}</Label><CommessaCombobox value={commessa} onChange={setCommessa} nessunaLabel={t("Scegli la commessa")} ariaLabel={t("Scegli la commessa")} /></div>
            : contesto === "assistenza" ? <div className="space-y-1.5"><Label>{t("Assistenza")}</Label><AssistenzaCombobox value={assistenza} onChange={setAssistenza} />{trasporti && <p role="alert" className="text-sm">{t("Per un’assistenza scegli Lavori.")}</p>}</div>
            : <div className="space-y-3">
              <div className="space-y-1.5"><Label htmlFor="documento-committente">{t("Committente")}</Label><div className="flex min-w-0 gap-2"><ClienteCombobox id="documento-committente" clienti={opzioniClienti} value={cliente} onChange={setCliente} onNuovo={permessi.canEditCustomers ? setNuovoCliente : undefined} />
                {permessi.canEditCustomers && <Button type="button" variant="outline" onClick={() => setNuovoCliente("")}><Plus className="mr-1 h-4 w-4" />{t("Nuovo cliente")}</Button>}</div>
                {clienti.isLoading && <p role="status" className="text-xs">{t("Caricamento clienti…")}</p>}
                {clienti.isError && <p role="alert" className="text-sm">{t("Clienti non caricati.")} <Button type="button" variant="link" onClick={() => void clienti.refetch()}>{t("Riprova")}</Button></p>}
              </div>
              <div className="space-y-1.5"><Label htmlFor="documento-lavorazione">{t("Lavoro da eseguire o eseguito")}</Label><Input id="documento-lavorazione" value={descrizione} maxLength={500} onChange={(e) => setDescrizione(e.target.value)} placeholder={t("Es. Riparazione urgente della perdita")} /></div>
              <div className="space-y-1.5"><Label htmlFor="documento-indirizzo">{t("Indirizzo del lavoro · facoltativo")}</Label><Input id="documento-indirizzo" value={indirizzo} maxLength={500} onChange={(e) => setIndirizzo(e.target.value)} /></div>
              <p className="text-sm text-muted-foreground">{t("Creo la commessa collegata al documento. Potrai completarla e chiuderla dalla sezione Commesse.")}</p>
              {!limiti.isLoading && !limiti.canCreateOrder && !tentativo && <p role="alert" className="text-sm text-amber-800">{t("Hai raggiunto il limite di commesse del piano. Puoi usare una commessa o un’assistenza esistente.")}</p>}
            </div>}
          {(rendiconto || contesto !== "assistenza") && <div className="space-y-1.5"><Label htmlFor="documento-giorno">{t("Giorno")}</Label><Input id="documento-giorno" type="date" value={giorno} onChange={(e) => setGiorno(e.target.value)} /></div>}
        </fieldset>
        {continua.isError && tentativo && <p role="status" className="text-sm">{t("Riprova l’apertura con gli stessi dati: recupero la commessa del tentativo precedente.")}</p>}
        <DialogFooter><Button type="button" variant="outline" disabled={continua.isPending} onClick={() => onOpenChange(false)}>{t("Annulla")}</Button><Button type="button" disabled={!valido || continua.isPending} onClick={() => continua.mutate()}>
          {continua.isPending && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}{contesto === "nuovo" && !tentativo ? t("Crea commessa e continua") : t("Continua")}
        </Button></DialogFooter>
      </DialogContent>
    </Dialog>
    {nuovoCliente !== null && <CreateCustomerDialog key={nuovoCliente} open onOpenChange={(v) => { if (!v) setNuovoCliente(null); }} defaultCreatePortalAccount={false} initialValues={{ fullName: nuovoCliente }}
      onClienteEsistente={scegliCliente} onCustomerCreated={(id, nome, c) => scegliCliente(c ?? { id, first_name: nome, last_name: null })} />}
  </>;
}
