/**
 * IntegrationsGrid — la griglia delle integrazioni: una scheda uguale per
 * ciascuna, filtro per categoria, popup di gestione.
 *
 * Stile GHL: card di uguale altezza, icona brand 40x40, descrizione breve,
 * kebab menu (3 puntini) in alto a destra.
 *
 * Riordino del 05/10/2026: ogni scheda dice lo stato con le stesse parole
 * (Collegato · Da sistemare · Errore · Non collegato) e il pulsante è uno
 * solo, piccolo e contornato; prima ogni scheda scollegata aveva un pulsante
 * blu largo quanto lei, e la griglia gridava tutta allo stesso modo. Niente più ricerca interna: con una dozzina
 * di schede bastano le categorie, e la pagina ha già la ricerca delle
 * Impostazioni. Il popup aperto si può comandare da fuori (avvisi delle
 * schede, ritorno dalla banca o da Stripe).
 *
 * Riceve come props lo stato di connessione (calcolato a monte da
 * SettingsIntegrations.tsx con le query esistenti) — la grid non fa nessun
 * fetch.
 */
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { MoreVertical, ExternalLink, Plug, Wrench, ListChecks } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useDialogFocusReturn } from "@/hooks/useDialogFocusReturn";
import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  renderLogo,
  type IntegrationCategory,
  type IntegrationItem,
  type PopupComponentProps,
  type ExternalWizardProps,
} from "./IntegrationsCatalog";
import { PallinoStato, type Tono } from "./StatoCollegamento";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export type IntegrationConnectionStatus = "connected" | "disconnected" | "error" | "pending" | "warning" | "checking" | "unknown";

export type IntegrationStatusMap = Record<
  string,
  {
    status: IntegrationConnectionStatus;
    /** Dettaglio compatto sotto lo stato (es: "Numero: +39 ...", "3 caselle · 1 da ricollegare") */
    detail?: string | null;
    /** Al posto di «Collegato» / «Non collegato», per i servizi che si usano caricando un file. */
    label?: string;
    /** Il testo del pulsante, quando «Collega» prometterebbe qualcosa che ancora non si può fare. */
    azione?: string;
    /**
     * Il collegamento è stato chiuso dal fornitore (es. Meta: token scaduto o revocato):
     * la scheda dice «Scollegato» e il pulsante è «Ricollega», che apre subito il collegamento.
     */
    daRicollegare?: boolean;
  }
>;

/** Un problema da dire dentro la scheda, con il pulsante che lo risolve. */
export type AvvisoScheda = {
  /** `IntegrationItem.id` della scheda a cui appartiene. */
  scheda: string;
  /** Di chi si parla, se non basta il nome della scheda: «Qonto». */
  titolo?: string;
  /** Cosa succede e cosa comporta, in una frase. */
  messaggio: string;
  /** Il pulsante: «Ricollega», «Vedi», «Risolvi». */
  azione: string;
  onAzione: () => void;
};

/** Il popup aperto: quale scheda e, se il popup ne ha, quale sua sezione. */
export type PopupAperto = { id: string; scheda?: string } | null;

export type IntegrationsGridProps = {
  items: IntegrationItem[];
  statuses: IntegrationStatusMap;
  avvisi?: AvvisoScheda[];
  canManage: boolean;
  /**
   * Registry di componenti popup. La key è `IntegrationItem.id`.
   * Per gestisciMode="popup": il componente è renderizzato dentro un Dialog gestito dalla grid.
   */
  popupRegistry?: Record<string, React.FC<PopupComponentProps>>;
  /**
   * Registry di componenti "external wizard" (es. MetaIntegrationWizard) che
   * gestiscono internamente la propria Dialog. La grid passa solo open/onOpenChange.
   */
  externalWizardRegistry?: Record<string, React.FC<ExternalWizardProps>>;
  /** Hook per disconnessione (chiamato dal kebab menu) — opzionale. */
  onDisconnect?: (item: IntegrationItem) => void;
  /** "Risolvi problemi" nel kebab per gli item con troubleshoot=true. */
  onTroubleshoot?: (item: IntegrationItem) => void;
  /** "Moduli lead" nel kebab per gli item con leadFormsMenu=true (se connessi). */
  onManageForms?: (item: IntegrationItem) => void;
  /** «Ricollega» su una scheda con `daRicollegare`: apre subito il collegamento. */
  onRicollega?: (item: IntegrationItem) => void;
  /** «Riprova» su una scheda di cui non si è potuto leggere lo stato (`unknown`). */
  onRiprova?: (item: IntegrationItem) => void;
  /** Popup comandato da fuori: con `onPopupChange` la grid non lo tiene per sé. */
  popup?: PopupAperto;
  onPopupChange?: (popup: PopupAperto) => void;
};

const STATO: Record<IntegrationConnectionStatus, { tono: Tono; label: string }> = {
  connected: { tono: "ok", label: "Collegato" },
  warning: { tono: "attenzione", label: "Da sistemare" },
  pending: { tono: "attenzione", label: "In sospeso" },
  error: { tono: "errore", label: "Errore" },
  disconnected: { tono: "spento", label: "Non collegato" },
  // Finché la risposta non arriva non si dice «Non collegato»: sarebbe falso.
  checking: { tono: "spento", label: "Verifica in corso" },
  // La lettura è fallita: non si sa se è collegata, quindi non si conta e non si offre «Disconnetti».
  unknown: { tono: "attenzione", label: "Non verificabile" },
};

/** Collegata = funziona, anche se con qualcosa da sistemare. */
export function eCollegata(status: IntegrationConnectionStatus | undefined): boolean {
  return status === "connected" || status === "warning" || status === "pending";
}

function haProblemi(status: IntegrationConnectionStatus): boolean {
  return status === "warning" || status === "pending" || status === "error";
}

const NESSUN_AVVISO: AvvisoScheda[] = [];

export default function IntegrationsGrid({
  items,
  statuses,
  canManage,
  popupRegistry = {},
  externalWizardRegistry = {},
  onDisconnect,
  onTroubleshoot,
  onManageForms,
  onRicollega,
  onRiprova,
  avvisi = NESSUN_AVVISO,
  popup: popupDaFuori,
  onPopupChange,
}: IntegrationsGridProps) {
  const t = useT();
  const navigate = useNavigate();
  const [activeCategory, setActiveCategory] = useState<IntegrationCategory | "tutte">("tutte");
  // Popup: un solo item alla volta. Comandato da fuori se c'è onPopupChange.
  const [popupInterno, setPopupInterno] = useState<PopupAperto>(null);
  const popup = onPopupChange ? popupDaFuori ?? null : popupInterno;
  const apriPopup = (p: PopupAperto) => (onPopupChange ? onPopupChange(p) : setPopupInterno(p));
  // Chiuso il popup, la tastiera riparte dal pulsante che l'aveva aperto.
  const ritornoFuoco = useDialogFocusReturn();
  // External wizard state (es. Meta)
  const [externalWizardId, setExternalWizardId] = useState<string | null>(null);

  const filteredItems = useMemo(
    () => (activeCategory === "tutte" ? items : items.filter((i) => i.category === activeCategory)),
    [items, activeCategory],
  );

  // Prima quelle in uso (con davanti chi ha un problema), poi quelle da collegare.
  // Finché qualcuna si sta ancora leggendo non si sa in che gruppo va: restano tutte insieme, senza titolo.
  const gruppi = useMemo(() => {
    if (filteredItems.some((i) => statuses[i.id]?.status === "checking")) return [{ titolo: "", inUso: false, voci: filteredItems }];
    const spenta = (i: IntegrationItem) => (statuses[i.id]?.status ?? "disconnected") === "disconnected" && !statuses[i.id]?.daRicollegare;
    const problema = (i: IntegrationItem) => (haProblemi(statuses[i.id]?.status ?? "disconnected") || statuses[i.id]?.status === "unknown" || !!statuses[i.id]?.daRicollegare || avvisi.some((a) => a.scheda === i.id) ? 0 : 1);
    return [
      { titolo: "In uso", inUso: true, voci: filteredItems.filter((i) => !spenta(i)).sort((a, b) => problema(a) - problema(b)) },
      { titolo: "Da collegare", inUso: false, voci: filteredItems.filter(spenta) },
    ].filter((g) => g.voci.length > 0);
  }, [filteredItems, statuses, avvisi]);

  // Counter per pillole (basato sull'intero catalogo, non sul filtro corrente)
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { tutte: items.length };
    for (const cat of CATEGORY_ORDER) {
      if (cat === "tutte") continue;
      counts[cat] = items.filter((i) => i.category === cat).length;
    }
    return counts;
  }, [items]);

  const handleAction = (item: IntegrationItem) => {
    if (!canManage && !item.apribileInLettura) {
      toast.error(t("Solo un amministratore aziendale può gestire le integrazioni."));
      return;
    }
    if (statuses[item.id]?.status === "unknown" && onRiprova) {
      onRiprova(item);
      return;
    }
    // Se la scheda dice cosa non va, il pulsante porta dritto lì.
    const avviso = avvisi.find((a) => a.scheda === item.id);
    if (avviso) {
      avviso.onAzione();
      return;
    }
    // Un collegamento chiuso dal fornitore si ricollega con un clic.
    if (statuses[item.id]?.daRicollegare && onRicollega) {
      onRicollega(item);
      return;
    }
    // Un collegamento che non va (Meta) si apre sulla diagnosi, non sul
    // wizard da capo: lì ci sono i permessi mancanti e «Ricollega».
    const status = statuses[item.id]?.status ?? "disconnected";
    if (haProblemi(status) && item.troubleshoot && onTroubleshoot) {
      onTroubleshoot(item);
      return;
    }
    if (item.gestisciMode === "navigate") {
      if (item.pageHref) navigate(item.pageHref);
      return;
    }
    if (item.gestisciMode === "external-wizard") {
      if (!externalWizardRegistry[item.id]) {
        toast.error(t("Wizard non disponibile per questa integrazione."));
        return;
      }
      setExternalWizardId(item.id);
      return;
    }
    // popup
    if (!popupRegistry[item.id]) {
      // Fallback: naviga alla pagina dedicata se non c'è il popup component
      if (item.pageHref) navigate(item.pageHref);
      return;
    }
    apriPopup({ id: item.id });
  };

  const activePopupItem = popup ? items.find((i) => i.id === popup.id) ?? null : null;
  const ActivePopupComponent = activePopupItem ? popupRegistry[activePopupItem.id] ?? null : null;

  const activeWizardItem = externalWizardId
    ? items.find((i) => i.id === externalWizardId) ?? null
    : null;
  const ActiveWizardComponent = activeWizardItem
    ? externalWizardRegistry[activeWizardItem.id] ?? null
    : null;

  return (
    <div className="space-y-4">
      {/* Pillole filtro */}
      <div className="flex flex-wrap items-center gap-2">
        {CATEGORY_ORDER.map((cat) => {
          const active = activeCategory === cat;
          const count = categoryCounts[cat] ?? 0;
          if (cat !== "tutte" && count === 0) return null;
          return (
            <button
              key={cat}
              type="button"
              data-guide-id={cat === "marketing" ? "integrazioni-categoria-marketing" : undefined}
              onClick={() => setActiveCategory(cat)}
              aria-pressed={active}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                active
                  ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300"
                  : "bg-background text-muted-foreground hover:bg-muted",
              )}
            >
              {t(CATEGORY_LABELS[cat])}
              <span
                className={cn(
                  "rounded-full px-1.5 text-[10px] tabular-nums",
                  active ? "bg-orange-100 dark:bg-orange-500/25" : "bg-muted text-muted-foreground",
                )}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Grid */}
      {filteredItems.length === 0 ? (
        <div className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">
          <Plug className="mx-auto mb-2 h-6 w-6 opacity-50" />
          {t("Nessuna integrazione in questa categoria.")}
        </div>
      ) : (
        gruppi.map((gruppo) => (
        <section key={gruppo.titolo} className="space-y-2">
          {gruppo.titolo && <h2 className="text-sm font-semibold">
            {t(gruppo.titolo)} <span className="font-normal text-muted-foreground tabular-nums">{gruppo.voci.length}</span>
          </h2>}
        <div className="grid gap-2 sm:gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {gruppo.voci.map((item) => {
            const status = statuses[item.id]?.status ?? "disconnected";
            const detail = statuses[item.id]?.detail;
            const daRicollegare = !!statuses[item.id]?.daRicollegare && !!onRicollega;
            const stato = daRicollegare ? { tono: "errore" as Tono, label: "Scollegato" } : STATO[status];
            const connected = eCollegata(status);
            const problemi = haProblemi(status);
            const suoiAvvisi = avvisi.filter((a) => a.scheda === item.id);
            const ctaLabel = !canManage && item.apribileInLettura
              ? "Vedi"
              : status === "unknown" && onRiprova
              ? "Riprova"
              : suoiAvvisi[0]
              ? suoiAvvisi[0].azione
              : daRicollegare
              ? "Ricollega"
              : problemi
              ? "Risolvi"
              : connected || status === "checking"
                ? item.manageCtaLabel ?? "Gestisci"
                : statuses[item.id]?.azione ?? item.connectCtaLabel ?? "Collega";
            const conDisconnetti = connected && !!onDisconnect && !item.senzaDisconnetti;
            // Con un collegamento guasto il pulsante apre la diagnosi: il pannello resta raggiungibile da qui.
            const conDettagli = !!item.dettagliLabel && !!popupRegistry[item.id] && status !== "disconnected";
            const conMenu = !!item.pageHref || conDettagli || (connected && !!item.leadFormsMenu && !!onManageForms)
              || (!!item.troubleshoot && !!onTroubleshoot) || conDisconnetti;

            return (
              <Card
                key={item.id}
                className={cn(
                  "relative flex flex-col p-3 transition-colors hover:border-primary/40",
                  (stato.tono === "attenzione" || suoiAvvisi.length > 0) && "border-amber-300 dark:border-amber-800",
                  stato.tono === "errore" && "border-rose-300 dark:border-rose-900",
                )}
              >
                {/* Kebab menu */}
                {conMenu && (
                  <div className="absolute right-2 top-2">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-muted-foreground"
                          data-guide-id={item.id === "meta" ? "integrazioni-meta-menu" : undefined}
                          aria-label={t("Altre azioni per {name}", { name: String(item.name ?? "") })}
                        >
                          <MoreVertical className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-48">
                        {item.pageHref && (
                          <DropdownMenuItem onClick={() => navigate(item.pageHref!)}>
                            <ExternalLink className="mr-2 h-4 w-4" />
                            {item.pageLabel ? t(item.pageLabel) : t("Vai alla pagina")}
                          </DropdownMenuItem>
                        )}
                        {conDettagli && (
                          <DropdownMenuItem onClick={() => apriPopup({ id: item.id })}>
                            <ListChecks className="mr-2 h-4 w-4" />
                            {t(item.dettagliLabel!)}
                          </DropdownMenuItem>
                        )}
                        {connected && item.leadFormsMenu && onManageForms && (
                          <DropdownMenuItem onClick={() => onManageForms(item)}>
                            <ListChecks className="mr-2 h-4 w-4" />
                            {t("Moduli lead")}
                          </DropdownMenuItem>
                        )}
                        {item.troubleshoot && onTroubleshoot && (
                          <DropdownMenuItem onClick={() => onTroubleshoot(item)}>
                            <Wrench className="mr-2 h-4 w-4" />
                            {t("Risolvi problemi")}
                          </DropdownMenuItem>
                        )}
                        {conDisconnetti && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              className="text-destructive focus:text-destructive"
                              onClick={() => onDisconnect!(item)}
                              disabled={!canManage}
                            >
                              {t("Disconnetti")}
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                )}

                {/* Header: icona + nome */}
                <div className="flex items-center gap-2.5 pr-6">
                  {renderLogo(item.Logo)}
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-semibold leading-snug line-clamp-2">{item.name}</h3>
                  </div>
                </div>

                {/* Cosa non va; a cosa serve solo a chi non la usa ancora */}
                {suoiAvvisi.length > 0 ? (
                  <div className="mt-2 space-y-1">
                    {suoiAvvisi.map((a) => (
                      <p key={`${a.titolo ?? ""}${a.messaggio}`} className="text-xs leading-relaxed text-amber-800 dark:text-amber-300">
                        {a.titolo && <span className="font-medium">{a.titolo}: </span>}{a.messaggio}
                      </p>
                    ))}
                  </div>
                ) : gruppo.inUso ? null : (
                  <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-muted-foreground max-sm:hidden">
                    {t(item.description)}
                  </p>
                )}

                {/* Stato + azione in basso */}
                <div className="mt-auto flex items-end justify-between gap-3 pt-2.5">
                  <div className="min-w-0">
                    <PallinoStato tono={stato.tono}>{t(statuses[item.id]?.label ?? stato.label)}</PallinoStato>
                    {detail && (
                      <p className="mt-0.5 truncate text-[11px] text-muted-foreground" title={detail}>
                        {detail}
                      </p>
                    )}
                  </div>
                  {/* Pulsante sempre contornato: chi ha problemi lo dice già il
                      bordo della scheda e l'avviso qui sopra. */}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 shrink-0"
                    data-guide-id={(status === "unknown" && onRiprova) || daRicollegare || suoiAvvisi.length > 0 || (problemi && item.troubleshoot) || (!canManage && !item.apribileInLettura) ? undefined : `integrazioni-apri-${item.id}`}
                    onClick={() => handleAction(item)}
                    disabled={!canManage && !item.apribileInLettura}
                  >
                    {suoiAvvisi[0]?.azione === ctaLabel ? ctaLabel : t(ctaLabel)}
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
        </section>
        ))
      )}

      {/* Popup wrapper (per gestisciMode="popup") */}
      <Dialog
        open={!!activePopupItem}
        onOpenChange={(open) => {
          if (!open) apriPopup(null);
        }}
      >
        <DialogContent
          {...ritornoFuoco}
          className={cn(
            "max-h-[90vh] overflow-y-auto",
            activePopupItem?.popupLargo ? "sm:max-w-3xl" : "sm:max-w-2xl",
          )}
        >
          {activePopupItem && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  {renderLogo(activePopupItem.Logo, "h-8 w-8")}
                  {activePopupItem.name}
                </DialogTitle>
              </DialogHeader>
              {ActivePopupComponent && (
                <ActivePopupComponent onClose={() => apriPopup(null)} scheda={popup?.scheda} />
              )}
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* External wizard (es. MetaIntegrationWizard — gestisce internamente la Dialog) */}
      {ActiveWizardComponent && (
        <ActiveWizardComponent
          open={!!activeWizardItem}
          onOpenChange={(open) => {
            if (!open) setExternalWizardId(null);
          }}
        />
      )}
    </div>
  );
}
