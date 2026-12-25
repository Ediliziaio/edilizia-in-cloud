/**
 * MobileAppGrid — Schermata "App" full-screen per mobile.
 * Mostra tutte le sezioni accessibili all'utente in una griglia categorizzata.
 * Sostituisce la vecchia sidebar su mobile.
 *
 * v8.6.69 (2026-05-26) — UX upgrade:
 *   1) Colori per categoria (CRUSCOTTO blu, CANTIERI orange, FINANZA verde, etc.)
 *   2) «Preferiti» e «Aperti di recente» in cima, gli stessi del menu laterale (useMenuPersonale)
 *   3) Badge notifiche su icone (chat/email/attività non letti)
 *   4) Layout compatto: meno padding verticale → +30% info a colpo d'occhio
 */
import { isCompanyPathAvailable } from "@/lib/companyManagementMode";
import { useMemo, useState, useCallback } from "react";
import { Link, useLocation } from "react-router-dom";
import { Check, X, Search, Star, Settings as SettingsIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { useGarePilot } from "@/modules/gare-appalti/useGarePilot";
import { macroAreas, type NavItem } from "@/lib/sidebarConfig";
import { usePermissions } from "@/hooks/usePermissions";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { useBillingMode } from "@/contexts/BillingModeContext";
import { useFeatureFlags } from "@/hooks/useFeatureFlags";
import { useAuth } from "@/contexts/AuthContext";
import { useNotifications } from "@/hooks/useNotifications";
import { getSmartCruscottoPath } from "@/lib/dashboardRouting";
import { isDemoCompanyId } from "@/lib/constants/demoCompany";
import { canAccessMediaLibrary } from "@/lib/mediaLibrary";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { ICONA_SCHEDA, NOME_TIPO_SCHEDA, siPuoPreferire, useMenuPersonale, useNomiSchede } from "@/hooks/useMenuPersonale";
import { schedaDaIndirizzo } from "@/lib/menu/menuPersonale";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface MobileAppGridProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Voci nascoste SOLO sul menu app mobile (la sidebar desktop le mostra
 * comunque se l'utente ha i permessi). Richiesta utente: snellire l'app
 * mobile rimuovendo tool marketing/automazione poco usati in mobilità.
 */
const MOBILE_HIDDEN_URLS = new Set<string>([
  "/azienda/marketing/pubblicita",
  "/azienda/marketing/social",
  "/azienda/marketing/reputazione",
  "/azienda/marketing/email",
  // 2026-07-16 (richiesta utente): anche WhatsApp esce dall'app mobile,
  // insieme all'intera sezione "Automazioni & AI" (vedi MOBILE_HIDDEN_AREAS).
  "/azienda/whatsapp",
  "/azienda/agenti-ai",
  "/azienda/sms",
  // 2026-09-05: strumenti da scrivania (analisi, previsionale, contabilità,
  // authoring corsi, simulatore e report commerciali) fuori dal menu mobile.
  // «Il meno c'è, meglio è»: sul telefono resta quello che serve in cantiere
  // e in giro. La sidebar desktop non cambia.
  "/azienda/controllo-gestione",
  "/azienda/analisi-acquisti",
  "/azienda/previsionale",
  "/azienda/prima-nota",
  "/azienda/corsi",
  "/azienda/marketing/reportistica",
  // 23/11/2026 (founder): da telefono non compaiono proprio; da tablet sì. Se ci si arriva da un
  // link, la pagina dice dove trovarla (SoloDaTabletOComputer).
  "/azienda/contabilita-generale",
  "/azienda/planimetrie",
  "/azienda/fabbisogno-materiali",
]);

/**
 * Intere sezioni escluse dal menu app mobile (richiesta utente 2026-07-16:
 * via "Automazioni & AI" e WhatsApp dall'app mobile). La sidebar desktop
 * continua a mostrarle secondo permessi/feature.
 */
const MOBILE_HIDDEN_AREAS = new Set<string>(["area_automazioni"]);

/**
 * Le voci che restano anche dentro una sezione nascosta (richieste utente del
 * 2026-09-25): Centralino — disponibilità, tastierino e storico chiamate;
 * Automazioni (08/11/2026) — l'elenco dei flussi. Restano fuori agenti AI,
 * WhatsApp e SMS. Planimetrie e Render AI sono in Marketing & Vendita → Progettazione.
 */
const MOBILE_VISIBLE_IN_HIDDEN_AREAS = new Set<string>(["/azienda/centralino", "/azienda/automazioni"]);

/**
 * Palette per macroArea — ogni sezione ha il suo colore identificativo.
 * Sfondo icona pastello, icona vivace. Stato attivo: shade più scura.
 */
interface AreaTone {
  iconBg: string;
  iconColor: string;
  iconBorder: string;
  activeBg: string;
  activeColor: string;
  activeBorder: string;
  sectionLabel: string;
}

const AREA_TONES: Record<string, AreaTone> = {
  area_impostazioni: {
    iconBg: "bg-slate-100",
    iconColor: "text-slate-600",
    iconBorder: "border-slate-200",
    activeBg: "bg-slate-600",
    activeColor: "text-white",
    activeBorder: "border-slate-600",
    sectionLabel: "text-slate-600",
  },
  area_cruscotto: {
    iconBg: "bg-blue-50",
    iconColor: "text-blue-600",
    iconBorder: "border-blue-100",
    activeBg: "bg-blue-500",
    activeColor: "text-white",
    activeBorder: "border-blue-500",
    sectionLabel: "text-blue-700",
  },
  area_controllo_gestione: {
    iconBg: "bg-violet-50",
    iconColor: "text-violet-600",
    iconBorder: "border-violet-100",
    activeBg: "bg-violet-500",
    activeColor: "text-white",
    activeBorder: "border-violet-500",
    sectionLabel: "text-violet-700",
  },
  area_cantieri: {
    iconBg: "bg-orange-50",
    iconColor: "text-orange-600",
    iconBorder: "border-orange-100",
    activeBg: "bg-orange-500",
    activeColor: "text-white",
    activeBorder: "border-orange-500",
    sectionLabel: "text-orange-700",
  },
  area_finanza: {
    iconBg: "bg-emerald-50",
    iconColor: "text-emerald-600",
    iconBorder: "border-emerald-100",
    activeBg: "bg-emerald-500",
    activeColor: "text-white",
    activeBorder: "border-emerald-500",
    sectionLabel: "text-emerald-700",
  },
  area_persone: {
    iconBg: "bg-cyan-50",
    iconColor: "text-cyan-600",
    iconBorder: "border-cyan-100",
    activeBg: "bg-cyan-500",
    activeColor: "text-white",
    activeBorder: "border-cyan-500",
    sectionLabel: "text-cyan-700",
  },
  area_formazione: {
    iconBg: "bg-indigo-50",
    iconColor: "text-indigo-600",
    iconBorder: "border-indigo-100",
    activeBg: "bg-indigo-500",
    activeColor: "text-white",
    activeBorder: "border-indigo-500",
    sectionLabel: "text-indigo-700",
  },
  area_marketing: {
    iconBg: "bg-pink-50",
    iconColor: "text-pink-600",
    iconBorder: "border-pink-100",
    activeBg: "bg-pink-500",
    activeColor: "text-white",
    activeBorder: "border-pink-500",
    sectionLabel: "text-pink-700",
  },
  area_automazioni: {
    iconBg: "bg-amber-50",
    iconColor: "text-amber-700",
    iconBorder: "border-amber-100",
    activeBg: "bg-amber-500",
    activeColor: "text-white",
    activeBorder: "border-amber-500",
    sectionLabel: "text-amber-700",
  },
  area_contenuti: {
    iconBg: "bg-slate-100",
    iconColor: "text-slate-600",
    iconBorder: "border-slate-200",
    activeBg: "bg-slate-700",
    activeColor: "text-white",
    activeBorder: "border-slate-700",
    sectionLabel: "text-slate-700",
  },
};

const DEFAULT_TONE: AreaTone = {
  iconBg: "bg-muted/40",
  iconColor: "text-muted-foreground",
  iconBorder: "border-border/40",
  activeBg: "bg-blue-500",
  activeColor: "text-white",
  activeBorder: "border-blue-500",
  sectionLabel: "text-muted-foreground",
};

/** Quanti recenti: una riga di riquadri. */
const RECENTI_SUL_TELEFONO = 5;

/* ── Badge counts per URL ─────────────────────────────────────────────── */

interface NotificationLike {
  is_read: boolean;
  entity_type: string | null;
  type: string;
  action_url?: string | null;
}

function badgeForUrl(url: string, notifications: NotificationLike[]): number {
  if (!notifications.length) return 0;
  const unread = notifications.filter((n) => !n.is_read);
  if (!unread.length) return 0;

  // Match per entity_type / type / action_url prefix
  switch (url) {
    case "/azienda/chat":
      return unread.filter(
        (n) =>
          n.entity_type === "chat_message" ||
          n.entity_type === "chat" ||
          n.type?.toLowerCase().includes("chat") ||
          n.action_url?.startsWith("/azienda/chat"),
      ).length;
    case "/azienda/email":
      return unread.filter(
        (n) =>
          n.entity_type === "email" ||
          n.type?.toLowerCase().includes("email") ||
          n.action_url?.startsWith("/azienda/email"),
      ).length;
    case "/azienda/attivita":
      return unread.filter(
        (n) =>
          n.entity_type === "task" ||
          n.entity_type === "activity" ||
          n.type?.toLowerCase().includes("task") ||
          n.type?.toLowerCase().includes("attivit") ||
          n.action_url?.startsWith("/azienda/attivita"),
      ).length;
    default:
      return 0;
  }
}

/* ── Componente ───────────────────────────────────────────────────────── */

export function MobileAppGrid({ open, onOpenChange }: MobileAppGridProps) {
  const t = useT();
  const permissions = usePermissions();
  const { isModuleEnabled, isLoading: limitsLoading } = useSubscriptionLimits({ includeUsageCounts: false });
  const { mode: billingMode } = useBillingMode();
  const { isFeatureEnabled, isLoading: flagsLoading } = useFeatureFlags();
  const gatingLoading = limitsLoading || flagsLoading;
  const { role, effectiveCompany } = useAuth();
  const { notifications } = useNotifications(open);
  const isDemoBaseline = isDemoCompanyId(effectiveCompany?.id);
  const location = useLocation();
  const [search, setSearch] = useState("");
  /** Si stanno scegliendo i preferiti: toccare un riquadro mette o toglie la stella invece di aprirlo.
   *  Intanto le righe in cima restano com'erano all'inizio: se crescessero, il resto scapperebbe da sotto il dito. */
  const [scelta, setScelta] = useState<{ preferiti: string[]; recenti: string[] } | null>(null);

  const showGarePilot = !!useGarePilot().role;
  const filterNavItems = useMemo(() => {
    return (items: NavItem[]) => {
      if (permissions.isLoading) {
        return items.filter((item) => {
        if (item.garePilotOnly && !showGarePilot) return false;
          if (!isCompanyPathAvailable(effectiveCompany?.management_mode, item.url)) return false;
          if (MOBILE_HIDDEN_URLS.has(item.url) && !(effectiveCompany?.management_mode === "accounting" && item.url === "/azienda/prima-nota")) return false;
          if (item.url === "/azienda/contenuti-multimediali") return true;
          if (item.demoCompanyOnly && !isDemoBaseline) return false;
          if (item.featureKey === "billing_external" && billingMode !== "external") return false;
          if (item.featureKey === "billing_native" && billingMode !== "native") return false;
          if (item.featureKey && item.featureKey !== "billing_external" && item.featureKey !== "billing_native" && !isFeatureEnabled(item.featureKey)) return false;
          return true;
        });
      }
      return items.filter((item) => {
        if (item.garePilotOnly && !showGarePilot) return false;
        if (!isCompanyPathAvailable(effectiveCompany?.management_mode, item.url)) return false;
          if (MOBILE_HIDDEN_URLS.has(item.url) && !(effectiveCompany?.management_mode === "accounting" && item.url === "/azienda/prima-nota")) return false;
        if (item.url === "/azienda/contenuti-multimediali" && !canAccessMediaLibrary(permissions)) return false;
        if (item.demoCompanyOnly && !isDemoBaseline) return false;
        if (item.url === "/azienda/cruscotto") {
          if (!permissions.canViewCruscotto && !permissions.canViewDashboard && !permissions.canViewMarketingDashboard && !permissions.canViewCallcenterDashboard) return false;
        } else if (
          item.permissionKey &&
          permissions[item.permissionKey as keyof typeof permissions] !== true &&
          !(item.orPermissionKey && permissions[item.orPermissionKey as keyof typeof permissions] === true)
        ) {
          return false;
        }
        if (item.moduleKey && !isModuleEnabled(item.moduleKey)) return false;
        // billing_* = billingMode + flag di piano (fatturazione/documenti),
        // come la sidebar desktop e le FeatureRoute.
        if (item.featureKey === "billing_external" && (billingMode !== "external" || !isFeatureEnabled("fatturazione"))) return false;
        if (item.featureKey === "billing_native" && (billingMode !== "native" || !isFeatureEnabled("documenti"))) return false;
        if (item.featureKey && item.featureKey !== "billing_external" && item.featureKey !== "billing_native" && !isFeatureEnabled(item.featureKey)) return false;
        return true;
      });
    };
  }, [showGarePilot, permissions, isModuleEnabled, billingMode, isFeatureEnabled, isDemoBaseline, effectiveCompany?.management_mode]);

  const areeVisibili = useMemo(() => {
    return macroAreas
      .map((area) =>
        MOBILE_HIDDEN_AREAS.has(area.id)
          ? { ...area, items: area.items.filter((item) => MOBILE_VISIBLE_IN_HIDDEN_AREAS.has(item.url)) }
          : area,
      )
      .map((area) => ({ ...area, items: filterNavItems(area.items) }));
  }, [filterNavItems]);

  const filteredAreas = useMemo(() => {
    const aree = areeVisibili
      .map((area) => {
        let items = area.items;
        if (search.trim()) {
          const q = search.toLowerCase();
          // Si cerca sia nel nome italiano sia in quello tradotto.
          items = items.filter((item) => item.title.toLowerCase().includes(q) || t(item.title).toLowerCase().includes(q));
        }
        return { ...area, items };
      })
      .filter((area) => area.items.length > 0);

    /* Impostazioni: era solo la rotellina in alto, e dall'app mobile non si
       raggiungeva da nessun'altra parte. Tolta la rotellina dall'intestazione
       (troppe icone su un telefono), la voce vive qui, dove c'e' tutto il
       resto. Niente permesso: l'hub /azienda/impostazioni mostra gia' solo
       quello che l'utente puo' aprire. */
    const vociImpostazioni: NavItem[] = [
      { title: "Impostazioni", url: "/azienda/impostazioni", icon: SettingsIcon },
    ];
    const q = search.trim().toLowerCase();
    const impostazioni = q
      ? vociImpostazioni.filter((v) => v.title.toLowerCase().includes(q) || t(v.title).toLowerCase().includes(q))
      : vociImpostazioni;

    return impostazioni.length > 0
      ? [...aree, { id: "area_impostazioni", title: "Impostazioni", items: impostazioni }]
      : aree;
  }, [areeVisibili, search, t]);

  const vociVisibili = useMemo(() => areeVisibili.flatMap((a) => a.items), [areeVisibili]);
  const menu = useMenuPersonale(vociVisibili, !permissions.isLoading && !gatingLoading, RECENTI_SUL_TELEFONO);
  const nomeDi = useNomiSchede([...new Set([...menu.preferiti, ...menu.recenti, ...(scelta?.preferiti ?? [])])], open);
  const areaDi = (url: string) => areeVisibili.find((a) => a.items.some((i) => i.url === url))?.id ?? null;

  const chiudi = useCallback(() => {
    onOpenChange(false);
    setSearch("");
    setScelta(null);
  }, [onOpenChange]);

  /**
   * Un riquadro: una pagina del menu, o la scheda di una commessa, di un cliente… (`scheda`).
   */
  const renderTile = (item: NavItem, areaId: string | null, scheda?: { k: string; nome: string; icona: NavItem["icon"] }) => {
    const Icon = scheda?.icona ?? item.icon;
    const k = scheda?.k ?? item.url;
    const nome = scheda?.nome ?? t(item.title);
    const itemUrl = scheda ? scheda.k :
      item.url === "/azienda/cruscotto"
        ? (permissions.isLoading ? item.url : getSmartCruscottoPath(permissions, role))
        : item.url;
    const isActive =
      location.pathname === itemUrl ||
      location.pathname.startsWith(itemUrl + "/") ||
      (item.url === "/azienda/cruscotto" && location.pathname.startsWith("/azienda/cruscotto"));
    const tone = (areaId && AREA_TONES[areaId]) || DEFAULT_TONE;
    const badge = scheda ? 0 : badgeForUrl(item.url, notifications);
    const conStella = areaId !== "area_impostazioni" && siPuoPreferire(item.url);
    const preferito = menu.ePreferito(k);

    const contenuto = (
      <>
        <div className="relative">
          <div
            className={cn(
              "w-[52px] h-[52px] rounded-2xl flex items-center justify-center border transition-colors",
              isActive ? cn(tone.activeBg, tone.activeBorder) : cn(tone.iconBg, tone.iconBorder),
            )}
          >
            <Icon
              className={cn(
                "h-6 w-6",
                isActive ? tone.activeColor : tone.iconColor,
              )}
            />
          </div>
          {scelta && conStella && (
            <span className={cn(
              "absolute -end-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full border bg-background shadow-sm",
              preferito ? "border-orange-300 text-orange-500" : "border-border text-muted-foreground",
            )}>
              <Star className={cn("h-3.5 w-3.5", preferito && "fill-current")} />
            </span>
          )}
          {!scelta && badge > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-red-500 text-white rounded-full flex items-center justify-center text-[9px] font-bold leading-none ring-2 ring-background">
              {badge > 9 ? "9+" : badge}
            </span>
          )}
        </div>
        <span
          className={cn(
            "w-full text-[11px] leading-tight text-center font-medium break-words hyphens-auto",
            // Il nome di una commessa si distingue spesso solo dall'ultima parola.
            scheda ? "line-clamp-3" : "line-clamp-2",
            isActive ? "text-foreground font-semibold" : "text-foreground",
          )}
        >
          {nome}
        </span>
      </>
    );
    const classe = "flex flex-col items-center gap-1 min-w-0 rounded-xl py-1 active:scale-95 transition-transform";
    if (scelta) {
      return (
        <button key={k} type="button" disabled={!conStella} aria-pressed={conStella ? preferito : undefined}
          aria-label={conStella ? t("Aggiungi {nome} ai preferiti", { nome }) : nome}
          onClick={() => menu.alterna(k)} className={cn(classe, "disabled:opacity-40")}>
          {contenuto}
        </button>
      );
    }
    return <Link key={k} to={itemUrl} onClick={chiudi} className={classe}>{contenuto}</Link>;
  };

  /** «Preferiti» o «Aperti di recente»: non durante la ricerca, e senza la riga se non c'è niente. */
  const renderPersonali = (titolo: string, voci: string[]) => {
    if (gatingLoading || search.trim()) return null;
    const riquadri = voci.map((k) => {
      const pagina = menu.voce(k);
      if (!pagina) return null;
      const scheda = schedaDaIndirizzo(k);
      if (!scheda) return renderTile(pagina, areaDi(k));
      const letto = nomeDi(k);
      if (letto === null) return null;
      const nome = letto === undefined ? "…" : letto.nome || t(NOME_TIPO_SCHEDA[scheda.tipo]);
      return renderTile(pagina, areaDi(scheda.voce), { k, nome, icona: ICONA_SCHEDA[scheda.tipo] });
    }).filter((x) => x !== null);
    if (!riquadri.length) return null;
    return (
      <section aria-label={titolo} className="mb-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide mb-1 px-1 text-muted-foreground">{titolo}</p>
        <div className="grid grid-cols-5 gap-x-0.5 gap-y-2">{riquadri}</div>
      </section>
    );
  };

  return (
    <Sheet open={open} onOpenChange={(v) => { if (v) onOpenChange(v); else chiudi(); }}>
      <SheetContent
        side="bottom"
        className="h-[92dvh] rounded-t-3xl p-0 overflow-hidden [&>button]:hidden max-sm:p-0 max-sm:pt-[env(safe-area-inset-top)] max-sm:pb-[env(safe-area-inset-bottom)]"
      >
        <SheetTitle className="sr-only">{t("Menu app")}</SheetTitle>
        <div className="flex flex-col h-full">
          {/* Header */}
          <div className="flex items-center justify-between px-3 sm:px-5 pt-3 sm:pt-5 pb-2">
            {scelta
              ? <p role="status" className="min-w-0 text-[13px] font-medium leading-tight text-foreground">{t("Tocca le app da tenere in cima")}</p>
              : <h2 className="text-lg font-bold text-foreground">{t("App")}</h2>}
            <button
              type="button"
              aria-pressed={!!scelta}
              onClick={() => setScelta(scelta ? null : { preferiti: menu.preferiti, recenti: menu.recenti })}
              className={cn(
                "ms-auto me-1 flex h-10 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold transition-colors",
                scelta ? "bg-orange-100 text-orange-800 dark:bg-orange-500/20 dark:text-orange-200" : "text-muted-foreground hover:bg-muted",
              )}
            >
              {scelta ? <Check className="h-4 w-4" /> : <Star className="h-4 w-4" />}
              {scelta ? t("Fatto") : t("Preferiti")}
            </button>
            <button
              onClick={chiudi}
              className="w-10 h-10 -mr-1 rounded-full flex items-center justify-center hover:bg-muted active:bg-muted/70 transition-colors"
              aria-label={t("Chiudi")}
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Search */}
          <div className="px-3 sm:px-5 pb-2.5">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <input
                type="text"
                placeholder={t("Cerca app")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full h-10 pl-10 pr-4 rounded-xl border border-border/60 bg-muted/30 text-base placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                aria-label={t("Cerca app")}
              />
            </div>
          </div>

          {/* Grid content */}
          <div className="flex-1 overflow-y-auto px-2 sm:px-5 pb-8">
            {gatingLoading && (
              <div className="space-y-3" aria-label={t("Caricamento menu")}>
                {Array.from({ length: 3 }).map((_, areaIdx) => (
                  <div key={areaIdx} className="bg-background border border-border/60 rounded-2xl p-3">
                    <Skeleton className="h-3 w-24 mb-3" />
                    <div className="grid grid-cols-5 gap-x-0.5 gap-y-2">
                      {Array.from({ length: 8 }).map((_, itemIdx) => (
                        <div key={itemIdx} className="flex flex-col items-center gap-1.5">
                          <Skeleton className="w-12 h-12 rounded-2xl" />
                          <Skeleton className="h-3 w-10" />
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {renderPersonali(t("Preferiti"), (scelta ?? menu).preferiti)}
            {renderPersonali(t("Aperti di recente"), (scelta ?? menu).recenti)}

            {!gatingLoading && filteredAreas.map((area) => {
              const tone = AREA_TONES[area.id] || DEFAULT_TONE;
              return (
                <div key={area.id} className="mb-2 border-t border-border/50 pt-2">
                  {/* Senza riquadro per sezione: le cornici e i margini prendevano metà dello
                      schermo (segnalazione del founder, 23/11/2026). */}
                  <div>
                    <p className={cn(
                      "text-[11px] font-semibold uppercase tracking-wide mb-1 px-1",
                      tone.sectionLabel,
                    )}>
                      {t(area.title)}
                    </p>
                    <div className="grid grid-cols-5 gap-x-0.5 gap-y-2">
                      {area.items.map((item) => renderTile(item, area.id))}
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Empty state quando search non trova nulla */}
            {!gatingLoading && search.trim() && filteredAreas.length === 0 && (
              <div className="text-center py-10 text-sm text-muted-foreground">
                {t("Nessuna app trovata per \"{testo}\"", { testo: search })}
              </div>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
