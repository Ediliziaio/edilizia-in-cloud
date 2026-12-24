import { SalExtra } from "./SalExtra";
import { tutteLePagine } from "@/lib/fatturazione/registroVendite";
import { useState, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { refreshWorkQueries } from "@/lib/orders/refreshWorkQueries";
import { useOrderVariations } from "@/hooks/useOrderVariations";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { RiquadroCommessa, StatoPill, TabellaCommessa, type ColonnaTabella, type TonoStato } from "./TabellaCommessa";
import { FiltriPillola, NumeriCosti } from "./VisteCosti";
import { CercaSezione } from "./SezioneCommessa";
import { EmptyRow } from "./EmptyRow";
import { Skeleton } from "@/components/ui/skeleton";
import { ChevronDown, Copy, ExternalLink, FileInput, GitBranch, Loader2, MoreHorizontal, Plus, ScanText, Send, SlidersHorizontal, Sparkles, Trash2 } from "lucide-react";
import { formatCurrency } from "@/lib/formatters";
import { EntityCustomFieldsSection } from "@/components/shared/EntityCustomFieldsSection";
import { usePermissions } from "@/hooks/usePermissions";
import { type VariationContext } from "./VariationEditor";
import type { VariationDraft } from "@/lib/orders/variationDraft";
import { variationEventDate } from "@/lib/orders/pendingVariationDocument";
import { dettagliImpresa } from "@/lib/orders/variationDocumentContext";
import { caricaDatiSocietari, righeSocietarie } from "../../../supabase/functions/_shared/datiSocietari";
import { useCompanyAnagraficaForTemplate } from "@/hooks/useCompanyAnagraficaForTemplate";
import { PendingVariationPdf } from "./PendingVariationPdf";
import { VariationLifecycleDialog } from "./VariationLifecycleDialog";
import { VarianteDaDocumento } from "./VarianteDaDocumento";
import { useVariationWorkflow, type WorkflowVariation } from "@/hooks/useVariationWorkflow";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface OdVSectionProps {
  onArea?: (area:"sal"|"fatture"|"cronoprogramma")=>void;
  onFase?: (id: string) => void;
  orderId: string;
  companyId: string;
  context?: VariationContext;
  onOpenDocuments?:()=>void;
  /** Le altre strade per arrivare a una variante, nel menu «Importa»: le finestre le apre la scheda commessa. */
  importa?: { daPreventivo?: () => void; daContratto?: () => void };
  /** Un lavoro extra già scritto (dal preventivo accettato del committente): si apre subito, da salvare. */
  bozzaIniziale?: { id: string; bozza: VariationDraft };
  /** Chiamata alla chiusura del lavoro extra aperto con `bozzaIniziale`. */
  onBozzaChiusa?: () => void;
  /** È il riquadro principale della sotto-scheda. */
  vista?: boolean;
}

const STATUS_CONFIG: Record<string, { label: string; tono: TonoStato }> = {
  bozza: { label: "Bozza", tono: "grigio" },
  in_attesa: { label: "In attesa", tono: "ambra" },
  approvato: { label: "Approvata", tono: "verde" },
  rifiutato: { label: "Rifiutata", tono: "rosso" },
  annullato: { label: "Annullata", tono: "grigio" },
};

/** Niente da dire: in tabella un trattino, sul telefono la riga della scheda sparisce (cost-workspace.css). */
const VUOTO = <span data-vuoto className="text-muted-foreground">—</span>;
/** L'importo c'è ma chi guarda non lo può vedere: il trattino resta anche sul telefono. */
const NASCOSTO = <span className="text-muted-foreground">—</span>;

/** Il link di firma si può ancora usare: non revocato e non scaduto (30 giorni se la scadenza non è scritta). */
function linkAttivo(odv: WorkflowVariation): boolean {
  const scadenza = odv.link_expires_at ? Date.parse(odv.link_expires_at) : Date.parse(odv.created_at ?? "") + 30 * 86400000;
  return odv.status === "in_attesa" && !!odv.firma_token && !odv.link_revoked_at && scadenza > Date.now();
}

export function OdVSection({ onArea, onFase, orderId, companyId, context: contestoCommessa = {}, onOpenDocuments, importa, bozzaIniziale, onBozzaChiusa, vista }: OdVSectionProps) {
  const t = useT();
  // Senza i dati dell'impresa il riquadro nel PDF restava col solo nome.
  const anagrafica = useCompanyAnagraficaForTemplate();
  const { data: societarie } = useQuery({
    queryKey: ["dati-societari", companyId], staleTime: 5 * 60_000, enabled: !!companyId,
    queryFn: async () => righeSocietarie(await caricaDatiSocietari(supabase, companyId)),
  });
  const context: VariationContext = { ...contestoCommessa, societarie, companyId, companyDetails: contestoCommessa.companyDetails ?? dettagliImpresa(anagrafica) };
  const permissions = usePermissions();
  const queryClient = useQueryClient();
  const chiediConferma = useConfirm();
  const { request } = useVariationWorkflow(orderId, companyId);
  const [editing, setEditing] = useState<{id:string;existing:boolean}|null>(() => bozzaIniziale ? { id: bozzaIniziale.id, existing: false } : null);
  // La variante scritta dall'AI da un documento (15/11/2026): si apre come una nuova, da salvare.
  const [bozzaAi, setBozzaAi] = useState<{ id: string; bozza: VariationDraft } | null>(null);
  const sending = useRef(new Set<string>());
  const [leggiDocumento, setLeggiDocumento] = useState(false);
  const [campiDi, setCampiDi] = useState<string | null>(null);
  const [invioEmailLoading, setInvioEmailLoading] = useState<string | null>(null);

  const { data: odvList = [], isLoading, isError, refetch } = useOrderVariations(orderId, companyId);
  // Il totale si scrive solo se arrivano tutti gli importi: chi non li può vedere li riceve vuoti, e vuoto non è zero (24/12/2026).
  const vedeImporti = permissions.canViewOrderAmounts !== false;
  const somma = (varianti: typeof odvList) => !vedeImporti || varianti.some(o => o.impatto_economico === null) ? null
    : varianti.reduce((totale, o) => totale + Number(o.impatto_economico || 0), 0);
  const totaleApprovato = somma(odvList.filter(o => o.status === "approvato"));
  // Riepilogo in testa: da dove si parte, cosa è approvato, cosa aspetta la firma, dove si arriva.
  const [cerca, setCerca] = useState("");
  const [filtro, setFiltro] = useState("tutti");
  const inAttesa = odvList.filter(o => o.status === "in_attesa");
  const totaleInAttesa = somma(inAttesa);
  const giorniApprovati = odvList.filter(o => o.status === "approvato").reduce((sum, o) => sum + Number(o.impatto_giorni || 0), 0);
  const contrattoAggiornato = typeof context.currentNet === "number" ? context.currentNet : null;
  const contrattoIniziale = contrattoAggiornato != null && totaleApprovato != null ? contrattoAggiornato - totaleApprovato : null;

  const copyFirmaLink = async (token: string) => {
    const url = `${window.location.origin}/firma-odv/${token}`;
    try { await navigator.clipboard.writeText(url); toast.success(t("Link di firma copiato!")); }
    catch { toast.error(t("Copia non riuscita. Apri il link e copialo dalla barra degli indirizzi.")); }
  };
  const approvate = odvList.filter(o => o.status === "approvato");
  // La fase che ogni variante approvata ha creato nelle Lavorazioni (06/11/2026): dalle sue voci, origine «variante».
  const fasiDaVarianti = useQuery({
    queryKey: ["varianti-fasi", orderId, companyId, approvate.map(v => v.id).sort()],
    enabled: approvate.length > 0,
    staleTime: 0,
    refetchInterval: 30000,
    queryFn: async () => {
      type Fase = { id: string; name: string; status: string; percentuale: number };
      const data = await tutteLePagine<{origine_codice: string | null; phase: Fase | null}>((from,to) =>
        supabase.from("order_work_phase_voci").select("origine_codice, phase:order_work_phases(id,name,status,percentuale)")
          .eq("company_id", companyId).eq("order_id", orderId).eq("origine", "variante").order("id").range(from,to));
      const m = new Map<string, Fase>();
      for (const v of data) if (v.origine_codice && v.phase) m.set(v.origine_codice, v.phase);
      return m;
    },
  });
  const stati = [
    ["tutti", "Tutte"], ["bozza", "Bozze"], ["in_attesa", "In attesa di firma"],
    ["approvato", "Approvate"], ["completati", "Fasi completate"], ["archivio", "Rifiutate e annullate"],
  ];
  const corrisponde = (o: WorkflowVariation, stato: string) => stato === "tutti" || o.status === stato ||
    (stato === "completati" && o.status === "approvato" && fasiDaVarianti.data?.get(o.id)?.status === "completata") ||
    (stato === "archivio" && ["rifiutato","annullato"].includes(o.status));
  const termini = cerca.trim().toLowerCase().split(/\s+/);
  const visibili = (odvList as WorkflowVariation[]).filter(o => corrisponde(o, filtro) &&
    termini.every(termine => [o.titolo, o.descrizione, o.richiesto_da, "#"+o.numero_odv, fasiDaVarianti.data?.get(o.id)?.name]
      .join(" ").toLowerCase().includes(termine))).reverse();
  const creaFase = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await (supabase.rpc as unknown as (f: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)("variante_crea_lavori_da_ufficio", { p_variante: id });
      if (error) throw new Error(/does not exist|schema cache/i.test(error.message) ? t("La creazione della fase non è ancora attiva su questo database.") : error.message);
      if (!data) throw new Error(t("Questa variante non crea lavori (è una riduzione o un importo negativo)."));
    },
    onSuccess: () => {
      toast.success(t("Fase creata nelle Lavorazioni"));
      void queryClient.invalidateQueries({ queryKey: ["varianti-fasi", orderId] });
      refreshWorkQueries(queryClient, orderId);
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const inviaEmail = async (odv: WorkflowVariation) => {
    if (sending.current.has(odv.id) || !permissions.canEditOrders) return;
    sending.current.add(odv.id);
    setInvioEmailLoading(odv.id);
    try {
      const { data, error } = await supabase.functions.invoke("invia-odv", { body: { odv_id: odv.id } });
      if (error || data?.success !== true) throw error || new Error(t("Invio non confermato"));
      toast.success(t("Email inviata al cliente"));
      queryClient.invalidateQueries({ queryKey: ["ordini-variazione", orderId] });
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : t("Errore nell'invio email"));
    } finally {
      sending.current.delete(odv.id);
      setInvioEmailLoading(null);
    }
  };
  /** Una bozza nata per sbaglio si toglie dal registro senza aprirla (22/12/2026). Se ha già un PDF lo dice il server. */
  const eliminaBozza = async (odv: WorkflowVariation) => {
    const ok = await chiediConferma({
      title: t("Eliminare questa bozza?"), description: t("Sparisce dal registro e non si può recuperare. Al cliente non è mai arrivata."),
      confirmLabel: t("Elimina bozza"), cancelLabel: t("Lasciala com'è"), variant: "destructive",
    });
    if (!ok) return;
    // Se la rete è lenta passano secondi: si vede subito che sta lavorando.
    const avviso = toast.loading(t("Elimino…"));
    try { await request(odv.id, "delete_draft"); toast.success(t("Bozza eliminata"), { id: avviso }); }
    catch (e) { toast.error(e instanceof Error ? t(e.message) : t("Bozza non eliminata. Riprova."), { id: avviso }); }
  };
  const colonne: ColonnaTabella<WorkflowVariation>[] = [
    { titolo: t("Variante"), principale: true, cella: odv => (
      <div className="min-w-0">
        <p className="font-medium sm:truncate" title={odv.titolo}><span className="mr-1.5 text-xs font-normal tabular-nums text-muted-foreground">#{odv.numero_odv}</span>{odv.titolo}</p>
        <p className="truncate text-xs font-normal text-muted-foreground" title={odv.descrizione}>{odv.richiesto_da ? t("Richiesto da: {nome}", { nome: odv.richiesto_da }) : odv.descrizione}</p>
      </div>
    ) },
    { titolo: t("Importo"), destra: true, cella: odv => odv.impatto_economico === null ? NASCOSTO : <span className="font-medium">{formatCurrency(odv.impatto_economico)}</span> },
    { titolo: t("Giorni"), destra: true, cella: odv => (odv.impatto_giorni > 0 ? `+${odv.impatto_giorni}` : VUOTO) },
    { titolo: t("Stato"), cella: odv => {
      const cfg = STATUS_CONFIG[odv.status] || STATUS_CONFIG.in_attesa;
      const quando = variationEventDate(odv.offline_signed_on ?? odv.firmato_il);
      // La data sta nella pillola: scritta sotto ripeteva «Approvata» e alzava la riga.
      const chiusa = quando && (odv.status === "approvato" || odv.status === "rifiutato");
      return <div><StatoPill tono={cfg.tono}>{chiusa ? `${t(cfg.label)} ${quando}` : t(cfg.label)}</StatoPill>
        {odv.status === "in_attesa" && odv.firma_token && !linkAttivo(odv) && <p className="mt-0.5 text-xs text-orange-800 dark:text-orange-300">{odv.link_revoked_at ? t("Link revocato") : t("Link scaduto o non valido")}</p>}
        {quando && !chiusa && <p className="mt-0.5 text-xs text-muted-foreground">{t("Elaborato")} {quando}</p>}</div>;
    } },
    // Che fine ha fatto in cantiere: prima stava ammucchiato sotto lo stato (22/12/2026).
    { titolo: t("Lavorazioni"), cella: odv => {
      if (odv.status === "in_attesa") return <span className="text-xs text-muted-foreground" title={t("Quando il cliente accetta diventa una fase delle Lavorazioni")}>{t("dopo la firma")}</span>;
      if (odv.status !== "approvato" || Number(odv.impatto_economico) < 0) return VUOTO;
      const fase = fasiDaVarianti.data?.get(odv.id);
      // Senza l'importo non si sa se è una riduzione, che lavori non ne crea: la fase la crea chi lo vede.
      if (!fase) return fasiDaVarianti.isSuccess && permissions.canEditOrders && odv.impatto_economico !== null
        ? <Button variant="outline" size="sm" className="commessa-azione" disabled={creaFase.isPending} onClick={() => creaFase.mutate(odv.id)} title={t("Crea la fase nelle Lavorazioni")}>
          {creaFase.isPending && creaFase.variables === odv.id ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}{t("Crea la fase")}</Button>
        : VUOTO;
      return <div className="min-w-0">
        {onFase
          ? <button type="button" className="commessa-troncato font-medium text-primary hover:underline max-sm:ml-auto" title={t("Apri fase")} onClick={() => onFase(fase.id)}>{fase.name}</button>
          : <span className="commessa-troncato max-sm:ml-auto" title={t("Nelle Lavorazioni: {fase}", { fase: fase.name })}>{fase.name}</span>}
        <p className="text-xs text-muted-foreground">{fase.status === "completata" ? t("Fase completata") : fase.status === "in_corso" ? t("Fase in corso") : t("Fase da iniziare")} · {fase.status === "completata" ? 100 : fase.percentuale}%</p>
        {onArea && <SalExtra order={orderId} company={companyId} extra={odv.id} fatture={permissions.canViewBilling} apri={onArea}/>}
      </div>;
    } },
    // Un comando in vista, quello del momento; il resto nel menu (22/12/2026: prima erano fino a sei in fila).
    { titolo: t("Azioni"), intestazione: <span className="sr-only">{t("Azioni")}</span>, destra: true, senzaEtichetta: true, cella: odv => {
      const conLink = permissions.canEditOrders && linkAttivo(odv);
      return (
        <div className="flex flex-wrap items-center justify-end gap-1 sm:flex-nowrap">
          {permissions.canEditOrders && odv.status === "in_attesa" && !odv.current_document_id && odv.impatto_economico !== null && <PendingVariationPdf compatto variation={odv} orderId={orderId} companyId={companyId} context={context} onOpenDocuments={onOpenDocuments} />}
          {permissions.canEditOrders && <Button variant="outline" size="sm" className="commessa-azione" aria-label={odv.status === "bozza" ? undefined : t("Documento e approvazione")} title={odv.status === "bozza" ? undefined : t("Documento e approvazione")}
            onClick={() => setEditing({id:odv.id,existing:true})}>{odv.status === "bozza" ? t("Riprendi bozza") : t("Documento")}</Button>}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-7 w-7 p-0" aria-label={t("Altre azioni su {nome}", { nome: `#${odv.numero_odv} ${odv.titolo}` })}>
                {invioEmailLoading === odv.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <MoreHorizontal className="h-4 w-4" />}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {conLink && <>
                <DropdownMenuItem disabled={invioEmailLoading === odv.id} onSelect={() => void inviaEmail(odv)}><Send className="mr-2 h-3.5 w-3.5" />{t("Invia per email")}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void copyFirmaLink(odv.firma_token as string)}><Copy className="mr-2 h-3.5 w-3.5" />{t("Copia link")}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => { window.open(`/firma-odv/${odv.firma_token}`, "_blank"); }}><ExternalLink className="mr-2 h-3.5 w-3.5" />{t("Apri link firma")}</DropdownMenuItem>
                <DropdownMenuSeparator />
              </>}
              <DropdownMenuItem onSelect={() => setCampiDi(odv.id)}><SlidersHorizontal className="mr-2 h-3.5 w-3.5" />{t("Campi personalizzati")}</DropdownMenuItem>
              {permissions.canEditOrders && odv.status === "bozza" && <>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => void eliminaBozza(odv)}><Trash2 className="mr-2 h-3.5 w-3.5" />{t("Elimina bozza")}</DropdownMenuItem>
              </>}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      );
    } },
  ];
  const pronto = !isLoading && !isError;
  const nuova = () => setEditing({ id: crypto.randomUUID(), existing: false });

  return (
    <div className="commessa-cost-workspace commessa-varianti">
      <RiquadroCommessa vista={vista} icona={<GitBranch aria-hidden />} titolo={t("Registro varianti")} conteggio={odvList.length}
        azioni={permissions.canEditOrders ? <>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline" disabled={!pronto}><FileInput className="h-4 w-4" />{t("Importa")}<ChevronDown className="h-3.5 w-3.5" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setLeggiDocumento(true)}><Sparkles className="mr-2 h-4 w-4" />{t("Variante da PDF, foto o email")}</DropdownMenuItem>
              {importa?.daPreventivo && <DropdownMenuItem onSelect={importa.daPreventivo}><FileInput className="mr-2 h-4 w-4" />{t("Variante da un preventivo accettato")}</DropdownMenuItem>}
              {importa?.daContratto && <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={importa.daContratto}><ScanText className="mr-2 h-4 w-4" />{t("Importo, voci e rate dal contratto")}</DropdownMenuItem>
              </>}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button size="sm" disabled={!pronto} onClick={nuova}><Plus className="h-4 w-4" />{t("Nuova variante")}</Button>
        </> : undefined}
        numeri={pronto ? (
          <NumeriCosti etichetta={t("Riepilogo varianti")} voci={[
            { titolo: t("Contratto iniziale"), valore: contrattoIniziale == null ? "—" : contrattoIniziale },
            { titolo: t("Varianti approvate ({n})", { n: approvate.length }), valore: totaleApprovato === null ? "—" : `${totaleApprovato > 0 ? "+" : ""}${formatCurrency(totaleApprovato)}`,
              tono: totaleApprovato === null ? undefined : totaleApprovato < 0 ? "rosso" : totaleApprovato > 0 ? "verde" : undefined,
              nota: giorniApprovati > 0 ? t("+{n} giorni dichiarati", { n: giorniApprovati }) : undefined },
            { titolo: t("In attesa di firma ({n})", { n: inAttesa.length }), valore: totaleInAttesa ?? "—", tono: inAttesa.length > 0 && totaleInAttesa !== null ? "ambra" : undefined,
              nota: inAttesa.length > 0 ? t("non ancora nel contratto") : undefined },
            { titolo: t("Contratto aggiornato"), valore: contrattoAggiornato == null ? "—" : contrattoAggiornato, nota: t("iniziale + approvate, IVA esclusa") },
          ]} />
        ) : undefined}>
        {isError ? <div role="alert" className="text-sm text-destructive">{t("Varianti non disponibili.")} <Button variant="outline" size="sm" onClick={() => refetch()}>{t("Riprova")}</Button></div> : isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : odvList.length === 0 ? (
          <EmptyRow icon={GitBranch}>
            {t("Nessuna variante registrata.")}<span className="max-sm:hidden"> {t("Un lavoro in più, uno in meno o un cambio di materiale: scrivi cosa cambia e quanto costa, il cliente firma e l'importo entra nel contratto.")}</span>
          </EmptyRow>
        ) : (
          <div className="min-w-0">
            {fasiDaVarianti.isError && <p role="alert" className="mb-2 text-sm">{t("Avanzamento delle fasi non disponibile.")} <Button size="sm" variant="outline" onClick={()=>void fasiDaVarianti.refetch()}>{t("Riprova")}</Button></p>}
            <TabellaCommessa etichetta={t("Varianti della commessa")} colonne={colonne} righe={visibili} chiave={odv => odv.id}
              barra={<>
                <FiltriPillola etichetta={t("Filtra le varianti per stato")} attivo={filtro} onScegli={(k) => setFiltro(k ?? "tutti")}
                  voci={stati.map(([id, nome]) => ({ chiave: id, etichetta: t(nome), sempre: id === "tutti", avviso: id === "in_attesa",
                    valore: (odvList as WorkflowVariation[]).filter(o => corrisponde(o, id)).length }))} />
                <CercaSezione valore={cerca} onCambia={setCerca} etichetta={t("Cerca varianti")} suggerimento={t("Numero, titolo, fase o richiedente")} />
              </>}
              vuoto={<EmptyRow action={<Button variant="link" size="sm" onClick={()=>{setCerca("");setFiltro("tutti");}}>{t("Azzera filtri")}</Button>}>{t("Nessuna corrispondenza.")}</EmptyRow>} />
          </div>
        )}
      </RiquadroCommessa>

      {leggiDocumento && <VarianteDaDocumento companyId={companyId} orderId={orderId} context={context} aperto onAperto={setLeggiDocumento}
        onBozza={(bozza) => { const id = crypto.randomUUID(); setBozzaAi({ id, bozza }); setEditing({ id, existing: false }); }} />}
      <Dialog open={!!campiDi} onOpenChange={aperto => { if (!aperto) setCampiDi(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("Campi personalizzati")}</DialogTitle><DialogDescription>{t("I campi che l'azienda ha aggiunto alle varianti.")}</DialogDescription></DialogHeader>
          {campiDi && <EntityCustomFieldsSection entityType="ordini_variazione" entityId={campiDi} />}
        </DialogContent>
      </Dialog>
      {editing && <VariationLifecycleDialog key={`${companyId}:${orderId}:${editing.id}`} id={editing.id} existing={editing.existing} order={orderId} company={companyId} context={context} canEdit={permissions.canEditOrders}
        bozzaIniziale={editing.id === bozzaIniziale?.id ? bozzaIniziale.bozza : editing.id === bozzaAi?.id ? bozzaAi.bozza : undefined}
        onClose={() => { const daBozza = editing.id === bozzaIniziale?.id; setEditing(null); setBozzaAi(null); if (daBozza) onBozzaChiusa?.(); }} />}
    </div>
  );
}
